import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  dateSchema,
  firstZodMessage,
  httpsLinkSchema,
  moneySchema,
  parsePositiveId,
  phoneSchema,
} from '../lib/validation'
import type { AppEnv } from '../types'

const tenantUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Tenant name is required.').max(120).optional(),
  phone: phoneSchema.optional(),
  security_deposit: moneySchema.optional(),
  agreement_end_date: dateSchema.nullable().optional(),
  drive_doc_link: httpsLinkSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.')

interface TenantRow {
  id: number
  flat_id: number | null
  name: string
  phone: string
  security_deposit: number
  move_in_date: string
  agreement_end_date: string | null
  drive_doc_link: string | null
  is_active: number
  move_out_date: string | null
  created_at: string
}

function response(row: TenantRow) {
  return {
    id: row.id,
    flat_id: row.flat_id,
    name: row.name,
    phone: row.phone,
    security_deposit: row.security_deposit,
    move_in_date: row.move_in_date,
    agreement_end_date: row.agreement_end_date,
    drive_doc_link: row.drive_doc_link,
    is_active: row.is_active === 1,
    move_out_date: row.move_out_date,
    created_at: row.created_at,
  }
}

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

const tenants = new Hono<AppEnv>()

tenants.patch('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid tenant ID.' } }, 400)
  const existing = await context.env.DB.prepare('SELECT id FROM tenants WHERE id = ?').bind(id).first()
  if (!existing) {
    return context.json({ error: { code: 'TENANT_NOT_FOUND', message: 'Tenant not found.' } }, 404)
  }
  const parsed = await parseJson(context, tenantUpdateSchema)
  if (!parsed.ok) return parsed.response

  const assignments: string[] = []
  const values: unknown[] = []
  for (const field of ['name', 'phone', 'security_deposit', 'agreement_end_date', 'drive_doc_link'] as const) {
    let value = parsed.data[field]
    if (value !== undefined) {
      if (field === 'drive_doc_link' && value === '') value = null
      assignments.push(`${field} = ?`)
      values.push(value)
    }
  }
  await context.env.DB.prepare(`UPDATE tenants SET ${assignments.join(', ')} WHERE id = ?`)
    .bind(...values, id)
    .run()
  const row = await context.env.DB.prepare(
    `SELECT id, flat_id, name, phone, security_deposit, move_in_date,
            agreement_end_date, drive_doc_link, is_active, move_out_date, created_at
     FROM tenants WHERE id = ?`,
  ).bind(id).first<TenantRow>()
  return context.json({ tenant: response(row!) })
})

export default tenants
