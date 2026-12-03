import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { firstZodMessage } from '../lib/validation'
import { sendPushNotification, vapidIsConfigured } from '../lib/webpush'
import type { AppEnv } from '../types'

const endpointSchema = z.string().max(2048).refine((value) => {
  try { return new URL(value).protocol === 'https:' } catch { return false }
}, 'Push endpoint must be a valid HTTPS URL.')
const subscribeSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }).strict(),
}).strict()
const unsubscribeSchema = z.object({ endpoint: endpointSchema }).strict()
const overdueSchema = z.string().max(80).refine((value) => {
  if (value === '') return true
  const entries = value.split(',').map((entry) => entry.trim())
  const days = entries.map(Number)
  return entries.every((entry) => /^\d{1,2}$/.test(entry))
    && days.every((day) => day >= 1 && day <= 31)
    && new Set(days).size === days.length
}, 'Overdue days must be unique comma-separated values from 1 to 31.')
const prefsSchema = z.object({
  notify_enabled: z.union([z.literal(0), z.literal(1)]).optional(),
  notify_days_before: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  notify_overdue_days: overdueSchema.optional(),
  notify_lease_expiry: z.union([z.literal(0), z.literal(1)]).optional(),
  notify_backup_day: z.number().int().min(0).max(28).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one preference to update.')

type Preferences = z.infer<typeof prefsSchema> & {
  notify_enabled: 0 | 1
  notify_days_before: 0 | 1 | 2
  notify_overdue_days: string
  notify_lease_expiry: 0 | 1
  notify_backup_day: number
}

async function parseJson<T extends z.ZodType>(context: Context<AppEnv>, schema: T) {
  let body: unknown
  try { body = await context.req.json() } catch {
    return { ok: false as const, response: context.json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } }, 400) }
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) return { ok: false as const, response: context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsed.error) } }, 400) }
  return { ok: true as const, data: parsed.data }
}

async function getPreferences(db: D1Database): Promise<Preferences> {
  const row = await db.prepare(
    `SELECT notify_enabled, notify_days_before, notify_overdue_days,
            notify_lease_expiry, notify_backup_day
     FROM settings WHERE id = 1`,
  ).first<Preferences>()
  return row ?? {
    notify_enabled: 1,
    notify_days_before: 1,
    notify_overdue_days: '3,7',
    notify_lease_expiry: 1,
    notify_backup_day: 10,
  }
}

const notifications = new Hono<AppEnv>()

notifications.get('/status', async (context) => {
  const count = await context.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM push_subscriptions',
  ).first<{ count: number }>()
  return context.json({
    vapidConfigured: vapidIsConfigured(context.env),
    vapidPublicKey: context.env.VAPID_PUBLIC_KEY?.trim() || null,
    subscribedCount: Number(count?.count ?? 0),
    prefs: await getPreferences(context.env.DB),
  })
})

notifications.post('/subscribe', async (context) => {
  const parsed = await parseJson(context, subscribeSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  const saved = await context.env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent`,
  ).bind(
    value.endpoint,
    value.keys.p256dh,
    value.keys.auth,
    context.req.header('User-Agent')?.slice(0, 500) ?? null,
    new Date().toISOString(),
  ).run()
  if (!saved.success) throw new Error('D1 did not persist the push subscription.')

  const count = await context.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM push_subscriptions',
  ).first<{ count: number }>()
  return context.json({ subscribed: true, subscribedCount: Number(count?.count ?? 0) }, 201)
})

notifications.delete('/subscribe', async (context) => {
  const parsed = await parseJson(context, unsubscribeSchema)
  if (!parsed.ok) return parsed.response
  const result = await context.env.DB.prepare(
    'DELETE FROM push_subscriptions WHERE endpoint = ?',
  ).bind(parsed.data.endpoint).run()
  return context.json({ ok: true, removed: result.meta.changes > 0 })
})

notifications.patch('/prefs', async (context) => {
  const parsed = await parseJson(context, prefsSchema)
  if (!parsed.ok) return parsed.response
  const assignments: string[] = []
  const values: unknown[] = []
  for (const field of ['notify_enabled', 'notify_days_before', 'notify_overdue_days', 'notify_lease_expiry', 'notify_backup_day'] as const) {
    const value = parsed.data[field]
    if (value !== undefined) {
      assignments.push(`${field} = ?`)
      values.push(value)
    }
  }
  assignments.push('updated_at = ?')
  values.push(new Date().toISOString())
  await context.env.DB.prepare(
    `UPDATE settings SET ${assignments.join(', ')} WHERE id = 1`,
  ).bind(...values).run()
  return context.json({ prefs: await getPreferences(context.env.DB) })
})

notifications.post('/test', async (context) => {
  if (!vapidIsConfigured(context.env)) {
    return context.json({ error: { code: 'VAPID_NOT_CONFIGURED', message: 'Configure VAPID keys before sending notifications.' } }, 503)
  }

  const count = await context.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM push_subscriptions',
  ).first<{ count: number }>()
  if (Number(count?.count ?? 0) === 0) {
    return context.json({ error: 'No active push subscription found on server. Toggle Push Notifications off and on again.' }, 400)
  }

  const result = await sendPushNotification(context.env, {
    title: '🔔 FlatLedger Alerts Are Ready',
    body: 'Rent, meter, and payment reminders will arrive on this device.',
    url: '/',
    tag: 'flatledger-test',
    actions: [{ action: 'open', title: 'Open FlatLedger' }],
  })
  return context.json(result, result.delivered === 0 && result.failed > 0 ? 502 : 200)
})

export default notifications
