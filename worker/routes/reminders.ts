import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { addMonthsClamped } from '../lib/due-date'
import { dateSchema, firstZodMessage, parsePositiveId } from '../lib/validation'
import type { AppEnv } from '../types'

const titleSchema = z.string().trim().min(1, 'Reminder title is required.').max(120)
const createSchema = z.object({
  title: titleSchema,
  due_date: dateSchema,
  repeat_monthly: z.boolean().default(false),
  flat_id: z.number().int().positive().nullable().optional(),
}).strict()
const updateSchema = z.object({
  title: titleSchema.optional(),
  due_date: dateSchema.optional(),
  repeat_monthly: z.boolean().optional(),
  flat_id: z.number().int().positive().nullable().optional(),
  is_done: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one reminder field to update.')

interface ReminderRow {
  id: number
  title: string
  due_date: string
  repeat_monthly: number
  flat_id: number | null
  is_done: number
  created_at: string
  building: string | null
  flat_number: string | null
}

function reminderResponse(row: ReminderRow) {
  return {
    ...row,
    repeat_monthly: row.repeat_monthly === 1,
    is_done: row.is_done === 1,
  }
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

async function flatExists(db: D1Database, flatId: number | null | undefined): Promise<boolean> {
  if (flatId === null || flatId === undefined) return true
  return Boolean(await db.prepare('SELECT id FROM flats WHERE id = ?').bind(flatId).first())
}

async function getReminder(db: D1Database, id: number): Promise<ReminderRow | null> {
  return db.prepare(
    `SELECT r.id, r.title, r.due_date, r.repeat_monthly, r.flat_id,
            r.is_done, r.created_at, f.building, f.flat_number
     FROM custom_reminders r
     LEFT JOIN flats f ON f.id = r.flat_id
     WHERE r.id = ?`,
  ).bind(id).first<ReminderRow>()
}

const reminders = new Hono<AppEnv>()

reminders.get('/', async (context) => {
  const rows = await context.env.DB.prepare(
    `SELECT r.id, r.title, r.due_date, r.repeat_monthly, r.flat_id,
            r.is_done, r.created_at, f.building, f.flat_number
     FROM custom_reminders r
     LEFT JOIN flats f ON f.id = r.flat_id
     ORDER BY r.is_done ASC, r.due_date ASC, r.id ASC`,
  ).all<ReminderRow>()
  return context.json({ reminders: rows.results.map(reminderResponse) })
})

reminders.post('/', async (context) => {
  const parsed = await parseJson(context, createSchema)
  if (!parsed.ok) return parsed.response
  if (!(await flatExists(context.env.DB, parsed.data.flat_id))) {
    return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  }
  const result = await context.env.DB.prepare(
    `INSERT INTO custom_reminders
       (title, due_date, repeat_monthly, flat_id, is_done, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
  ).bind(
    parsed.data.title,
    parsed.data.due_date,
    parsed.data.repeat_monthly ? 1 : 0,
    parsed.data.flat_id ?? null,
    new Date().toISOString(),
  ).run()
  const row = await getReminder(context.env.DB, Number(result.meta.last_row_id))
  return context.json({ reminder: reminderResponse(row!) }, 201)
})

reminders.patch('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid reminder ID.' } }, 400)
  const existing = await getReminder(context.env.DB, id)
  if (!existing) return context.json({ error: { code: 'REMINDER_NOT_FOUND', message: 'Reminder not found.' } }, 404)
  const parsed = await parseJson(context, updateSchema)
  if (!parsed.ok) return parsed.response
  if (!(await flatExists(context.env.DB, parsed.data.flat_id))) {
    return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  }

  const repeatMonthly = parsed.data.repeat_monthly ?? existing.repeat_monthly === 1
  const requestedDate = parsed.data.due_date ?? existing.due_date
  const completingRecurring = parsed.data.is_done === true && repeatMonthly
  const next = {
    title: parsed.data.title ?? existing.title,
    due_date: completingRecurring ? addMonthsClamped(requestedDate) : requestedDate,
    repeat_monthly: repeatMonthly ? 1 : 0,
    flat_id: parsed.data.flat_id === undefined ? existing.flat_id : parsed.data.flat_id,
    is_done: completingRecurring ? 0 : parsed.data.is_done === undefined ? existing.is_done : parsed.data.is_done ? 1 : 0,
  }
  await context.env.DB.prepare(
    `UPDATE custom_reminders
     SET title = ?, due_date = ?, repeat_monthly = ?, flat_id = ?, is_done = ?
     WHERE id = ?`,
  ).bind(next.title, next.due_date, next.repeat_monthly, next.flat_id, next.is_done, id).run()
  return context.json({ reminder: reminderResponse((await getReminder(context.env.DB, id))!) })
})

reminders.delete('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid reminder ID.' } }, 400)
  const result = await context.env.DB.prepare('DELETE FROM custom_reminders WHERE id = ?').bind(id).run()
  if (result.meta.changes !== 1) return context.json({ error: { code: 'REMINDER_NOT_FOUND', message: 'Reminder not found.' } }, 404)
  return context.json({ ok: true })
})

export default reminders
