import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { firstZodMessage } from '../lib/validation'
import type { AppEnv } from '../types'

const upiSchema = z.string().trim().max(100).refine(
  (value) => value === '' || /^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(value),
  'UPI ID must use a valid name@bank format.',
)
const updateSchema = z.object({
  landlord_name: z.string().trim().min(1, 'Landlord name is required.').max(80).optional(),
  upi_id: upiSchema.optional(),
  default_unit_rate: z.number().finite().min(0).max(1000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one setting to update.')

async function parseJson<T extends z.ZodType>(context: Context<AppEnv>, schema: T) {
  let body: unknown
  try {
    body = await context.req.json()
  } catch {
    return { ok: false as const, response: context.json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } }, 400) }
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return { ok: false as const, response: context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsed.error) } }, 400) }
  }
  return { ok: true as const, data: parsed.data }
}

const settings = new Hono<AppEnv>()

settings.get('/', async (context) => {
  const row = await context.env.DB.prepare(
    'SELECT landlord_name, upi_id, default_unit_rate, updated_at FROM settings WHERE id = 1',
  ).first<{ landlord_name: string; upi_id: string | null; default_unit_rate: number; updated_at: string }>()
  return context.json({
    landlord_name: row?.landlord_name ?? 'Landlord',
    upi_id: row?.upi_id ?? '',
    default_unit_rate: row?.default_unit_rate ?? 8,
    updated_at: row?.updated_at ?? new Date(0).toISOString(),
  })
})

settings.patch('/', async (context) => {
  const parsed = await parseJson(context, updateSchema)
  if (!parsed.ok) return parsed.response
  const assignments: string[] = []
  const values: unknown[] = []
  for (const field of ['landlord_name', 'upi_id', 'default_unit_rate'] as const) {
    if (parsed.data[field] !== undefined) {
      assignments.push(`${field} = ?`)
      values.push(parsed.data[field])
    }
  }
  assignments.push('updated_at = ?')
  values.push(new Date().toISOString())
  await context.env.DB.prepare(`UPDATE settings SET ${assignments.join(', ')} WHERE id = 1`)
    .bind(...values).run()
  const row = await context.env.DB.prepare(
    'SELECT landlord_name, upi_id, default_unit_rate, updated_at FROM settings WHERE id = 1',
  ).first<{ landlord_name: string; upi_id: string | null; default_unit_rate: number; updated_at: string }>()
  return context.json({
    landlord_name: row!.landlord_name,
    upi_id: row!.upi_id ?? '',
    default_unit_rate: row!.default_unit_rate,
    updated_at: row!.updated_at,
  })
})

export default settings
