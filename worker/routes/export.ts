import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { verifyPin } from '../lib/crypto'
import { dateSchema, firstZodMessage, httpsLinkSchema, meterSchema, moneySchema } from '../lib/validation'
import type { AppEnv } from '../types'

const idSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const timestampSchema = z.string().min(1).max(100)
const nullableDate = dateSchema.nullable()

const settingsBackupSchema = z.object({
  landlord_name: z.string().trim().min(1).max(80),
  upi_id: z.string().trim().max(100),
  default_unit_rate: z.number().finite().min(0).max(1000),
}).strict()
const flatBackupSchema = z.object({
  id: idSchema,
  building: z.string().trim().min(1).max(120),
  flat_number: z.string().trim().min(1).max(40),
  base_rent: moneySchema,
  water_charge: moneySchema,
  maintenance_charge: moneySchema,
  last_meter_reading: meterSchema,
  status: z.enum(['OCCUPIED', 'VACANT']),
  created_at: timestampSchema,
}).strict()
const tenantBackupSchema = z.object({
  id: idSchema,
  flat_id: idSchema.nullable(),
  name: z.string().trim().min(1).max(120),
  phone: z.string().regex(/^\d{10,15}$/),
  security_deposit: moneySchema,
  move_in_date: dateSchema,
  agreement_end_date: nullableDate,
  drive_doc_link: httpsLinkSchema.nullable(),
  is_active: z.union([z.literal(0), z.literal(1)]),
  move_out_date: nullableDate,
  created_at: timestampSchema,
}).strict()
const billBackupSchema = z.object({
  id: idSchema,
  flat_id: idSchema,
  tenant_id: idSchema,
  billing_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  prev_reading: meterSchema,
  curr_reading: meterSchema,
  unit_rate: z.number().finite().min(0).max(1000),
  electricity_amount: moneySchema,
  base_rent: moneySchema,
  fixed_charges: moneySchema,
  extra_charges: moneySchema,
  extra_charges_note: z.string().max(120).nullable(),
  arrears: moneySchema,
  total_amount: moneySchema,
  paid_amount: moneySchema,
  status: z.enum(['UNPAID', 'PARTIAL', 'PAID']),
  created_at: timestampSchema,
}).strict()
const paymentBackupSchema = z.object({
  id: idSchema,
  bill_id: idSchema,
  amount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  mode: z.enum(['UPI', 'CASH', 'BANK']),
  paid_at: dateSchema,
  note: z.string().max(120).nullable(),
  created_at: timestampSchema,
}).strict()

const backupSchema = z.object({
  schema_version: z.literal(1),
  exported_at: timestampSchema,
  settings: settingsBackupSchema,
  flats: z.array(flatBackupSchema).max(5000),
  tenants: z.array(tenantBackupSchema).max(5000),
  bills: z.array(billBackupSchema).max(5000),
  payments: z.array(paymentBackupSchema).max(5000),
}).strict().superRefine((backup, context) => {
  if (backup.flats.length + backup.tenants.length + backup.bills.length + backup.payments.length > 10000) {
    context.addIssue({ code: 'custom', message: 'Backup contains too many records for one atomic restore.', path: [] })
  }
  function uniqueIds(rows: Array<{ id: number }>, path: string) {
    const ids = new Set<number>()
    rows.forEach((row, index) => {
      if (ids.has(row.id)) context.addIssue({ code: 'custom', message: `Duplicate ${path} ID ${row.id}.`, path: [path, index, 'id'] })
      ids.add(row.id)
    })
    return ids
  }
  const flatIds = uniqueIds(backup.flats, 'flats')
  const tenantIds = uniqueIds(backup.tenants, 'tenants')
  const billIds = uniqueIds(backup.bills, 'bills')
  uniqueIds(backup.payments, 'payments')

  const flatKeys = new Set<string>()
  for (const [index, flat] of backup.flats.entries()) {
    const key = `${flat.building}\0${flat.flat_number}`
    if (flatKeys.has(key)) context.addIssue({ code: 'custom', message: 'Duplicate building and flat number.', path: ['flats', index] })
    flatKeys.add(key)
  }
  const activeFlats = new Set<number>()
  const tenantById = new Map(backup.tenants.map((tenant) => [tenant.id, tenant]))
  for (const [index, tenant] of backup.tenants.entries()) {
    if (tenant.flat_id !== null && !flatIds.has(tenant.flat_id)) context.addIssue({ code: 'custom', message: 'Tenant references a missing flat.', path: ['tenants', index, 'flat_id'] })
    if (tenant.is_active === 1 && tenant.flat_id === null) context.addIssue({ code: 'custom', message: 'An active tenant must reference a flat.', path: ['tenants', index, 'flat_id'] })
    if (tenant.is_active === 1 && tenant.move_out_date !== null) context.addIssue({ code: 'custom', message: 'An active tenant cannot have a move-out date.', path: ['tenants', index, 'move_out_date'] })
    if (tenant.is_active === 1 && tenant.flat_id !== null) {
      if (activeFlats.has(tenant.flat_id)) context.addIssue({ code: 'custom', message: 'A flat cannot have multiple active tenants.', path: ['tenants', index, 'flat_id'] })
      activeFlats.add(tenant.flat_id)
    }
  }
  for (const [index, flat] of backup.flats.entries()) {
    const hasActiveTenant = activeFlats.has(flat.id)
    if ((flat.status === 'OCCUPIED') !== hasActiveTenant) context.addIssue({ code: 'custom', message: 'Flat status does not match its active tenant state.', path: ['flats', index, 'status'] })
  }
  const billKeys = new Set<string>()
  for (const [index, bill] of backup.bills.entries()) {
    if (!flatIds.has(bill.flat_id)) context.addIssue({ code: 'custom', message: 'Bill references a missing flat.', path: ['bills', index, 'flat_id'] })
    if (!tenantIds.has(bill.tenant_id)) context.addIssue({ code: 'custom', message: 'Bill references a missing tenant.', path: ['bills', index, 'tenant_id'] })
    const tenant = tenantById.get(bill.tenant_id)
    if (tenant?.flat_id !== null && tenant?.flat_id !== bill.flat_id) context.addIssue({ code: 'custom', message: 'Bill tenant belongs to a different flat.', path: ['bills', index, 'tenant_id'] })
    if (bill.curr_reading < bill.prev_reading) context.addIssue({ code: 'custom', message: 'Current meter reading cannot be below the previous reading.', path: ['bills', index, 'curr_reading'] })
    const expectedElectricity = Math.round(Math.max(0, bill.curr_reading - bill.prev_reading) * bill.unit_rate)
    if (bill.electricity_amount !== expectedElectricity) context.addIssue({ code: 'custom', message: 'Electricity amount does not match meter usage.', path: ['bills', index, 'electricity_amount'] })
    const expectedTotal = bill.base_rent + bill.electricity_amount + bill.fixed_charges + bill.extra_charges
    if (!Number.isSafeInteger(expectedTotal) || bill.total_amount !== expectedTotal) context.addIssue({ code: 'custom', message: 'Bill total does not match its charge components.', path: ['bills', index, 'total_amount'] })
    if (bill.paid_amount > bill.total_amount) context.addIssue({ code: 'custom', message: 'Bill paid amount exceeds its total.', path: ['bills', index, 'paid_amount'] })
    const expectedStatus = bill.paid_amount === 0 ? 'UNPAID' : bill.paid_amount === bill.total_amount ? 'PAID' : 'PARTIAL'
    if (bill.status !== expectedStatus) context.addIssue({ code: 'custom', message: 'Bill status does not match its paid amount.', path: ['bills', index, 'status'] })
    const key = `${bill.flat_id}:${bill.billing_month}`
    if (billKeys.has(key)) context.addIssue({ code: 'custom', message: 'Duplicate flat billing month.', path: ['bills', index] })
    billKeys.add(key)
  }
  const paymentTotals = new Map<number, number>()
  for (const [index, payment] of backup.payments.entries()) {
    if (!billIds.has(payment.bill_id)) context.addIssue({ code: 'custom', message: 'Payment references a missing bill.', path: ['payments', index, 'bill_id'] })
    paymentTotals.set(payment.bill_id, (paymentTotals.get(payment.bill_id) ?? 0) + payment.amount)
  }
  for (const [index, bill] of backup.bills.entries()) {
    if ((paymentTotals.get(bill.id) ?? 0) !== bill.paid_amount) context.addIssue({ code: 'custom', message: 'Bill paid amount does not equal its payment records.', path: ['bills', index, 'paid_amount'] })
  }
})

const restoreSchema = z.object({
  current_pin: z.string().regex(/^\d{4,6}$/),
  backup: backupSchema,
}).strict()
const yearSchema = z.string().regex(/^\d{4}$/).refine((value) => Number(value) >= 1, 'Year is invalid.')

async function parseJson<T extends z.ZodType>(context: Context<AppEnv>, schema: T) {
  let body: unknown
  try {
    body = await context.req.json()
  } catch {
    return { ok: false as const, response: context.json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } }, 400) }
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) return { ok: false as const, response: context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsed.error) } }, 400) }
  return { ok: true as const, data: parsed.data }
}

function safeCsvString(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const exportRoutes = new Hono<AppEnv>()

exportRoutes.get('/csv', async (context) => {
  const rawYear = context.req.query('year')
  if (rawYear !== undefined) {
    const parsed = yearSchema.safeParse(rawYear)
    if (!parsed.success) return context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsed.error) } }, 400)
  }
  const rows = await context.env.DB.prepare(
    `SELECT b.billing_month, f.building, f.flat_number, t.name AS tenant_name,
            b.base_rent, b.electricity_amount, b.fixed_charges, b.extra_charges,
            b.total_amount, b.paid_amount, b.total_amount - b.paid_amount AS balance_due,
            b.status
     FROM bills b
     JOIN flats f ON f.id = b.flat_id
     JOIN tenants t ON t.id = b.tenant_id
     WHERE (? IS NULL OR substr(b.billing_month, 1, 4) = ?)
     ORDER BY b.billing_month ASC, f.building ASC, f.flat_number ASC`,
  ).bind(rawYear ?? null, rawYear ?? null).all<Record<string, unknown>>()
  const header = ['Billing Month', 'Building', 'Flat', 'Tenant', 'Base Rent', 'Electricity', 'Fixed Charges', 'Extra Charges', 'Total Bill', 'Paid Amount', 'Balance Due', 'Status']
  const lines = [header.map(safeCsvString).join(',')]
  for (const row of rows.results) {
    lines.push([
      row.billing_month, row.building, row.flat_number, row.tenant_name,
      row.base_rent, row.electricity_amount, row.fixed_charges, row.extra_charges,
      row.total_amount, row.paid_amount, row.balance_due, row.status,
    ].map(safeCsvString).join(','))
  }
  const suffix = rawYear ?? 'all'
  context.header('Content-Type', 'text/csv; charset=utf-8')
  context.header('Content-Disposition', `attachment; filename="flatledger-report-${suffix}.csv"`)
  return context.body(lines.join('\r\n'))
})

exportRoutes.get('/json', async (context) => {
  const [settings, flats, tenants, bills, payments] = await context.env.DB.batch([
    context.env.DB.prepare('SELECT landlord_name, upi_id, default_unit_rate FROM settings WHERE id = 1'),
    context.env.DB.prepare('SELECT * FROM flats ORDER BY id ASC'),
    context.env.DB.prepare('SELECT * FROM tenants ORDER BY id ASC'),
    context.env.DB.prepare('SELECT * FROM bills ORDER BY id ASC'),
    context.env.DB.prepare('SELECT * FROM payments ORDER BY id ASC'),
  ])
  const date = new Date().toISOString().slice(0, 10)
  const backup = {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    settings: settings.results[0] ?? { landlord_name: 'Landlord', upi_id: '', default_unit_rate: 8 },
    flats: flats.results,
    tenants: tenants.results,
    bills: bills.results,
    payments: payments.results,
  }
  context.header('Content-Type', 'application/json; charset=utf-8')
  context.header('Content-Disposition', `attachment; filename="flatledger-backup-${date}.json"`)
  return context.body(JSON.stringify(backup))
})

exportRoutes.post('/restore', async (context) => {
  const parsed = await parseJson(context, restoreSchema)
  if (!parsed.ok) return parsed.response
  const auth = await context.env.DB.prepare(
    'SELECT pin_hash, pin_salt, failed_login_attempts, locked_until FROM settings WHERE id = 1',
  ).first<{ pin_hash: string | null; pin_salt: string | null; failed_login_attempts: number; locked_until: string | null }>()
  const now = Date.now()
  if (auth?.locked_until && Date.parse(auth.locked_until) > now) {
    const retry = Math.max(1, Math.ceil((Date.parse(auth.locked_until) - now) / 1000))
    context.header('Retry-After', String(retry))
    return context.json({ error: 'Too many failed attempts. Try again later.', retry_after_seconds: retry }, 429)
  }
  if (auth?.locked_until && Date.parse(auth.locked_until) <= now) {
    await context.env.DB.prepare('UPDATE settings SET failed_login_attempts = 0, locked_until = NULL WHERE id = 1').run()
    auth.failed_login_attempts = 0
    auth.locked_until = null
  }
  if (!auth?.pin_hash || !auth.pin_salt || !(await verifyPin(parsed.data.current_pin, auth.pin_hash, auth.pin_salt))) {
    const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString()
    const failed = await context.env.DB.prepare(
      `UPDATE settings SET failed_login_attempts = failed_login_attempts + 1,
       locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN ? ELSE locked_until END
       WHERE id = 1 RETURNING failed_login_attempts, locked_until`,
    ).bind(lockUntil).first<{ failed_login_attempts: number; locked_until: string | null }>()
    if ((failed?.failed_login_attempts ?? 0) >= 5) {
      context.header('Retry-After', '900')
      return context.json({ error: 'Too many failed attempts. Try again later.', retry_after_seconds: 900 }, 429)
    }
    return context.json({ error: { code: 'INVALID_CREDENTIALS', message: 'Current PIN is incorrect.' } }, 401)
  }
  await context.env.DB.prepare('UPDATE settings SET failed_login_attempts = 0, locked_until = NULL WHERE id = 1').run()
  const backup = parsed.data.backup
  const statements: D1PreparedStatement[] = [
    context.env.DB.prepare('DELETE FROM payments'),
    context.env.DB.prepare('DELETE FROM bills'),
    context.env.DB.prepare('DELETE FROM tenants'),
    context.env.DB.prepare('DELETE FROM flats'),
  ]
  for (const row of backup.flats) statements.push(context.env.DB.prepare(
    `INSERT INTO flats (id, building, flat_number, base_rent, water_charge, maintenance_charge, last_meter_reading, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.building, row.flat_number, row.base_rent, row.water_charge, row.maintenance_charge, row.last_meter_reading, row.status, row.created_at))
  for (const row of backup.tenants) statements.push(context.env.DB.prepare(
    `INSERT INTO tenants (id, flat_id, name, phone, security_deposit, move_in_date, agreement_end_date, drive_doc_link, is_active, move_out_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.flat_id, row.name, row.phone, row.security_deposit, row.move_in_date, row.agreement_end_date, row.drive_doc_link, row.is_active, row.move_out_date, row.created_at))
  for (const row of backup.bills) statements.push(context.env.DB.prepare(
    `INSERT INTO bills (id, flat_id, tenant_id, billing_month, prev_reading, curr_reading, unit_rate, electricity_amount, base_rent, fixed_charges, extra_charges, extra_charges_note, arrears, total_amount, paid_amount, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.flat_id, row.tenant_id, row.billing_month, row.prev_reading, row.curr_reading, row.unit_rate, row.electricity_amount, row.base_rent, row.fixed_charges, row.extra_charges, row.extra_charges_note, row.arrears, row.total_amount, row.paid_amount, row.status, row.created_at))
  for (const row of backup.payments) statements.push(context.env.DB.prepare(
    `INSERT INTO payments (id, bill_id, amount, mode, paid_at, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.bill_id, row.amount, row.mode, row.paid_at, row.note, row.created_at))
  statements.push(context.env.DB.prepare(
    `UPDATE settings SET landlord_name = ?, upi_id = ?, default_unit_rate = ?, updated_at = ? WHERE id = 1`,
  ).bind(backup.settings.landlord_name, backup.settings.upi_id, backup.settings.default_unit_rate, new Date().toISOString()))
  await context.env.DB.batch(statements)
  return context.json({ restored: {
    flats: backup.flats.length,
    tenants: backup.tenants.length,
    bills: backup.bills.length,
    payments: backup.payments.length,
  } })
})

export default exportRoutes
