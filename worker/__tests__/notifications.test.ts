import { env, SELF } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dueDateForMonth, istDateString } from '../lib/due-date'
import { runDailyNotifications } from '../lib/notifications'
import notificationRoutes from '../routes/notifications'
import type { PushNotificationPayload } from '../lib/webpush'
import type { Bindings } from '../types'

const BASE_URL = 'https://flatledger.test'
const TEST_VAPID_PUBLIC_KEY = 'BDk_KrHBhmKPNhx4Tt-WsNI8vNYxXpiR7IWqA8eRtc5NwvxHOc493dZ94gCJm541XFI6_1BImwLEIdgjyhxzw3g'
const TEST_VAPID_PRIVATE_KEY = '0DzMp1FGjtuDgLn4Afmkq-mC0vx0iZSfI1p5i_Sizc8'
const TEST_SUBSCRIPTION_KEY = 'BJ1FBOiLt2BFj4bvINAlCsdevQxaw9ADYgp96eDXIn7-NcTMdIBGU7cM95kIBWTFZstVdcBJxjQRtJeo1RznVxg'
const TEST_AUTH_SECRET = 'NsoaoHvwm-IVTeiBLdVo-g'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function request(path: string, options: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers = new Headers()
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  if (options.cookie) headers.set('cookie', options.cookie)
  return SELF.fetch(new Request(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }))
}

async function json<T>(response: Response): Promise<T> { return response.json() as Promise<T> }
function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie')
  if (!value) throw new Error('Expected a session cookie')
  return value.split(';', 1)[0]
}

async function seedTenant(input: {
  name: string
  flatNumber: string
  moveIn: string
  agreementEnd?: string | null
  billStatus?: 'UNPAID' | 'PARTIAL' | 'PAID'
}) {
  const now = '2026-01-01T00:00:00.000Z'
  const flatResult = await env.DB.prepare(
    `INSERT INTO flats (building, flat_number, base_rent, status, created_at)
     VALUES ('Notify Tower', ?, 10000, 'OCCUPIED', ?)`,
  ).bind(input.flatNumber, now).run()
  const flatId = Number(flatResult.meta.last_row_id)
  const tenantResult = await env.DB.prepare(
    `INSERT INTO tenants
       (flat_id, name, phone, security_deposit, move_in_date, agreement_end_date, is_active, created_at)
     VALUES (?, ?, '9876543210', 20000, ?, ?, 1, ?)`,
  ).bind(flatId, input.name, input.moveIn, input.agreementEnd ?? null, now).run()
  const tenantId = Number(tenantResult.meta.last_row_id)
  if (input.billStatus) {
    const paidAmount = input.billStatus === 'PAID' ? 10000 : input.billStatus === 'PARTIAL' ? 5000 : 0
    await env.DB.prepare(
      `INSERT INTO bills
       (flat_id, tenant_id, billing_month, prev_reading, curr_reading, unit_rate,
        electricity_amount, base_rent, fixed_charges, extra_charges, arrears,
        total_amount, paid_amount, status, created_at)
       VALUES (?, ?, '2026-12', 0, 0, 8, 0, 10000, 0, 0, 0, 10000, ?, ?, ?)`,
    ).bind(flatId, tenantId, paidAmount, input.billStatus, now).run()
  }
  return { flatId, tenantId }
}

describe('Phase 7 per-tenant due dates', () => {
  it('anchors every month to move-in day and clamps short months', () => {
    expect(dueDateForMonth('2025-06-04', '2026-12')).toBe('2026-12-04')
    // A late payment on December 10 is deliberately not an input to the calculation.
    expect(dueDateForMonth('2025-06-04', '2027-01')).toBe('2027-01-04')
    expect(dueDateForMonth('2025-01-31', '2025-02')).toBe('2025-02-28')
    expect(dueDateForMonth('2024-01-31', '2024-02')).toBe('2024-02-29')
    expect(dueDateForMonth('2025-01-31', '2025-04')).toBe('2025-04-30')
    expect(dueDateForMonth('2025-01-31', '2025-05')).toBe('2025-05-31')
    expect(istDateString(new Date('2026-12-03T20:00:00.000Z'))).toBe('2026-12-04')
  })
})

describe('Phase 7 daily notification scheduler', () => {
  it('routes meter and payment alerts, skips paid bills, and deduplicates retries', async () => {
    await env.DB.prepare(
      `UPDATE settings SET notify_enabled = 1, notify_days_before = 1,
       notify_overdue_days = '3,7', notify_lease_expiry = 1, notify_backup_day = 0
       WHERE id = 1`,
    ).run()
    await env.DB.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at)
       VALUES ('https://push.example/subscription', 'public-key', 'auth-key', ?)`,
    ).bind(new Date().toISOString()).run()

    const upcoming = await seedTenant({ name: 'Upcoming Tenant', flatNumber: '101', moveIn: '2026-11-05' })
    const unbilledDue = await seedTenant({ name: 'Meter Tenant', flatNumber: '102', moveIn: '2026-11-04', agreementEnd: '2026-12-11' })
    await seedTenant({ name: 'Billed Tenant', flatNumber: '103', moveIn: '2026-11-04', billStatus: 'UNPAID' })
    const overdue = await seedTenant({ name: 'Overdue Tenant', flatNumber: '104', moveIn: '2026-11-01' })
    await seedTenant({ name: 'Paid Tenant', flatNumber: '105', moveIn: '2026-11-04', billStatus: 'PAID' })
    await seedTenant({ name: 'Joining Tenant', flatNumber: '106', moveIn: '2026-12-04' })
    await env.DB.prepare(
      `INSERT INTO custom_reminders (title, due_date, repeat_monthly, is_done, created_at)
       VALUES ('Society dues', '2026-12-04', 0, 0, ?)`,
    ).bind(new Date().toISOString()).run()

    const delivered: PushNotificationPayload[] = []
    const testEnv = {
      ...env,
      VAPID_PUBLIC_KEY: 'configured-public-key',
      VAPID_PRIVATE_KEY: 'configured-private-key',
      VAPID_SUBJECT: 'mailto:test@example.com',
    } as unknown as Bindings
    const sender = async (_bindings: Bindings, payload: PushNotificationPayload) => { delivered.push(payload) }
    const now = new Date('2026-12-04T03:30:00.000Z')

    const first = await runDailyNotifications(testEnv, now, sender)
    expect(first.skipped).toBe(false)
    expect(delivered).toEqual(expect.arrayContaining([
      expect.objectContaining({
        title: '⏰ Rent Due in 1 Day • Flat 101',
        body: expect.stringContaining("Upcoming Tenant's rent is due"),
        url: `/billing?month=2026-12&flatId=${upcoming.flatId}`,
        actions: [{ action: 'open', title: '⚡ Enter Meter' }, { action: 'dismiss', title: 'Later' }],
      }),
      expect.objectContaining({
        title: '🏠 Meter & Rent Day • Flat 102',
        body: expect.stringContaining("Meter Tenant's monthly rent is due today"),
        url: `/billing?month=2026-12&flatId=${unbilledDue.flatId}`,
        actions: [{ action: 'open', title: '⚡ Enter Meter' }, { action: 'dismiss', title: 'Later' }],
      }),
      expect.objectContaining({
        title: '💳 Rent Collection Day • Flat 103',
        body: expect.stringContaining("Billed Tenant's monthly rent is due today"),
        url: '/payments?month=2026-12',
        actions: [{ action: 'open', title: '💳 Collect Rent' }, { action: 'dismiss', title: 'Later' }],
      }),
      expect.objectContaining({
        title: '🚨 Rent Overdue 3 Days • Flat 104',
        body: expect.stringContaining("Overdue Tenant's rent was due"),
        url: `/billing?month=2026-12&flatId=${overdue.flatId}`,
      }),
      expect.objectContaining({ title: '📄 Lease Expires in 7 Days • Flat 102', url: `/flats/${unbilledDue.flatId}` }),
      expect.objectContaining({ title: '🔔 Society dues', url: '/settings' }),
    ]))
    expect(delivered.some((entry) => entry.body.includes('Paid Tenant'))).toBe(false)
    expect(delivered.some((entry) => entry.body.includes('Joining Tenant'))).toBe(false)

    const deliveredCount = delivered.length
    const second = await runDailyNotifications(testEnv, now, sender)
    expect(second.notifications).toBe(0)
    expect(delivered).toHaveLength(deliveredCount)
    const logs = await env.DB.prepare('SELECT COUNT(*) AS count FROM notification_logs').first<{ count: number }>()
    expect(logs?.count).toBe(deliveredCount)
  })
})

describe('Phase 7 push subscription and delivery API', () => {
  it('persists subscriptions and reports the server subscription count', async () => {
    await env.DB.prepare('DELETE FROM push_subscriptions').run()
    const response = await notificationRoutes.request('/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        endpoint: 'https://push.example/device-one',
        keys: { p256dh: TEST_SUBSCRIPTION_KEY, auth: TEST_AUTH_SECRET },
      }),
    }, env)

    expect(response.status).toBe(201)
    expect(await json(response)).toEqual({ subscribed: true, subscribedCount: 1 })
    const saved = await env.DB.prepare(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ?',
    ).bind('https://push.example/device-one').first()
    expect(saved).toMatchObject({
      endpoint: 'https://push.example/device-one',
      p256dh: TEST_SUBSCRIPTION_KEY,
      auth: TEST_AUTH_SECRET,
    })
  })

  it('returns a clear 400 response when the server has no subscription', async () => {
    await env.DB.prepare('DELETE FROM push_subscriptions').run()
    const pushEnv = {
      ...env,
      VAPID_PUBLIC_KEY: TEST_VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: TEST_VAPID_PRIVATE_KEY,
    } as unknown as Bindings

    const response = await notificationRoutes.request('/test', { method: 'POST' }, pushEnv)
    expect(response.status).toBe(400)
    expect(await json(response)).toEqual({
      error: 'No active push subscription found on server. Toggle Push Notifications off and on again.',
    })
  })

  it('propagates the push service status and response text with HTTP 502', async () => {
    await env.DB.prepare('DELETE FROM push_subscriptions').run()
    await env.DB.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?)`,
    ).bind(
      'https://fcm.googleapis.com/fcm/send/test-device',
      TEST_SUBSCRIPTION_KEY,
      TEST_AUTH_SECRET,
      new Date().toISOString(),
    ).run()

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('invalid VAPID subject', {
      status: 403,
      statusText: 'Forbidden',
    }))
    vi.stubGlobal('fetch', fetchMock)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const pushEnv = {
      ...env,
      VAPID_PUBLIC_KEY: `  ${TEST_VAPID_PUBLIC_KEY}\n`,
      VAPID_PRIVATE_KEY: `\n${TEST_VAPID_PRIVATE_KEY}  `,
      VAPID_SUBJECT: '  ',
    } as unknown as Bindings

    const response = await notificationRoutes.request('/test', { method: 'POST' }, pushEnv)
    expect(response.status).toBe(502)
    expect(await json(response)).toEqual({
      delivered: 0,
      failed: 1,
      removed: 0,
      errors: ['Push service HTTP 403: invalid VAPID subject'],
    })
    expect(fetchMock).toHaveBeenCalledOnce()

    const requestInit = fetchMock.mock.calls[0]?.[1]
    const authorization = new Headers(requestInit?.headers).get('authorization') ?? ''
    const token = /t=([^,]+)/.exec(authorization)?.[1]
    expect(token).toBeTruthy()
    const encodedPayload = token?.split('.')[1] ?? ''
    const paddedPayload = encodedPayload.replace(/-/g, '+').replace(/_/g, '/')
      .padEnd(Math.ceil(encodedPayload.length / 4) * 4, '=')
    const claims = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(atob(paddedPayload), (character) => character.charCodeAt(0)),
    )) as { sub: string }
    expect(claims.sub).toBe('https://flatledger.my-rent.workers.dev')
    errorSpy.mockRestore()
  })
})

describe('Phase 7 custom reminder API', () => {
  it('creates, edits, completes recurring reminders, and deletes reminders', async () => {
    await env.DB.prepare('DELETE FROM custom_reminders').run()
    expect((await request('/api/reminders')).status).toBe(401)
    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '7391' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)

    const created = await request('/api/reminders', {
      method: 'POST', cookie,
      body: { title: 'Water motor servicing', due_date: '2027-01-31', repeat_monthly: true, flat_id: null },
    })
    expect(created.status).toBe(201)
    const reminder = (await json<{ reminder: { id: number } }>(created)).reminder

    const completed = await request(`/api/reminders/${reminder.id}`, {
      method: 'PATCH', cookie, body: { is_done: true },
    })
    expect(completed.status).toBe(200)
    expect(await json(completed)).toMatchObject({
      reminder: { title: 'Water motor servicing', due_date: '2027-02-28', repeat_monthly: true, is_done: false },
    })

    const edited = await request(`/api/reminders/${reminder.id}`, {
      method: 'PATCH', cookie, body: { title: 'Water pump servicing' },
    })
    expect(edited.status).toBe(200)
    expect(await json(edited)).toMatchObject({ reminder: { title: 'Water pump servicing' } })

    const listed = await request('/api/reminders', { cookie })
    expect(listed.status).toBe(200)
    expect(await json(listed)).toMatchObject({ reminders: [expect.objectContaining({ id: reminder.id, due_date: '2027-02-28' })] })

    const removed = await request(`/api/reminders/${reminder.id}`, { method: 'DELETE', cookie })
    expect(removed.status).toBe(200)
    expect(await json(removed)).toEqual({ ok: true })
    expect(await json(await request('/api/reminders', { cookie }))).toEqual({ reminders: [] })
  })
})
