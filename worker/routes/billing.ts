import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { firstZodMessage, meterSchema, moneySchema, parsePositiveId } from '../lib/validation'
import { dueDateForMonth } from '../lib/due-date'
import type { AppEnv } from '../types'

const billingMonthSchema = z.string().regex(
  /^\d{4}-(0[1-9]|1[0-2])$/,
  'Billing month must use YYYY-MM.',
)

const generationSchema = z.object({
  billing_month: billingMonthSchema,
  unit_rate: z.number().finite().positive('Unit rate must be greater than zero.').optional(),
  entries: z.array(z.object({
    flat_id: z.number().int().positive(),
    curr_reading: meterSchema,
    extra_charges: moneySchema.default(0),
    extra_charges_note: z.string().trim().max(120).optional().default(''),
  }).strict()).min(1, 'At least one bill entry is required.').max(90, 'A batch can contain at most 90 flats.'),
}).strict().superRefine((value, context) => {
  const seen = new Set<number>()
  for (const [index, entry] of value.entries.entries()) {
    if (seen.has(entry.flat_id)) {
      context.addIssue({
        code: 'custom',
        message: `Flat ${entry.flat_id} appears more than once.`,
        path: ['entries', index, 'flat_id'],
      })
    }
    seen.add(entry.flat_id)
  }
})

type BillStatus = 'UNPAID' | 'PARTIAL' | 'PAID'

interface SheetRow {
  default_unit_rate: number
  flat_id: number | null
  building: string | null
  flat_number: string | null
  flat_base_rent: number | null
  water_charge: number | null
  maintenance_charge: number | null
  last_meter_reading: number | null
  tenant_id: number | null
  tenant_name: string | null
  tenant_phone: string | null
  tenant_move_in_date: string | null
  live_prior_arrears: number | null
  bill_id: number | null
  bill_tenant_id: number | null
  billing_month: string | null
  prev_reading: number | null
  curr_reading: number | null
  unit_rate: number | null
  electricity_amount: number | null
  bill_base_rent: number | null
  fixed_charges: number | null
  extra_charges: number | null
  extra_charges_note: string | null
  arrears: number | null
  total_amount: number | null
  paid_amount: number | null
  bill_status: BillStatus | null
  bill_created_at: string | null
}

interface GenerationRow {
  flat_id: number
  building: string
  flat_number: string
  base_rent: number
  water_charge: number
  maintenance_charge: number
  last_meter_reading: number
  flat_status: 'OCCUPIED' | 'VACANT'
  tenant_id: number | null
  tenant_name: string | null
  existing_bill_id: number | null
  existing_prev_reading: number | null
  existing_paid_amount: number | null
  live_prior_arrears: number
}

interface GeneratedBillRow {
  id: number
  flat_id: number
  tenant_id: number
  billing_month: string
  prev_reading: number
  curr_reading: number
  unit_rate: number
  electricity_amount: number
  base_rent: number
  fixed_charges: number
  extra_charges: number
  extra_charges_note: string | null
  arrears: number
  total_amount: number
  paid_amount: number
  status: BillStatus
  created_at: string
  live_prior_arrears: number
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7)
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

function existingBill(row: SheetRow) {
  if (row.bill_id === null) return null
  const livePriorArrears = Number(row.live_prior_arrears ?? 0)
  return {
    id: row.bill_id,
    flat_id: row.flat_id!,
    tenant_id: row.bill_tenant_id!,
    billing_month: row.billing_month!,
    prev_reading: row.prev_reading!,
    curr_reading: row.curr_reading!,
    unit_rate: row.unit_rate!,
    electricity_amount: row.electricity_amount!,
    base_rent: row.bill_base_rent!,
    fixed_charges: row.fixed_charges!,
    extra_charges: row.extra_charges!,
    extra_charges_note: row.extra_charges_note,
    arrears: row.arrears!,
    total_amount: row.total_amount!,
    paid_amount: row.paid_amount!,
    status: row.bill_status!,
    created_at: row.bill_created_at!,
    live_prior_arrears: livePriorArrears,
    grand_payable: row.total_amount! - row.paid_amount! + livePriorArrears,
  }
}

function generatedBill(row: GeneratedBillRow) {
  const livePriorArrears = Number(row.live_prior_arrears ?? 0)
  return {
    id: row.id,
    flat_id: row.flat_id,
    tenant_id: row.tenant_id,
    billing_month: row.billing_month,
    prev_reading: row.prev_reading,
    curr_reading: row.curr_reading,
    unit_rate: row.unit_rate,
    electricity_amount: row.electricity_amount,
    base_rent: row.base_rent,
    fixed_charges: row.fixed_charges,
    extra_charges: row.extra_charges,
    extra_charges_note: row.extra_charges_note,
    arrears: row.arrears,
    total_amount: row.total_amount,
    paid_amount: row.paid_amount,
    status: row.status,
    created_at: row.created_at,
    live_prior_arrears: livePriorArrears,
    grand_payable: row.total_amount - row.paid_amount + livePriorArrears,
  }
}

const billing = new Hono<AppEnv>()

billing.get('/sheet', async (context) => {
  const rawMonth = context.req.query('month') ?? currentMonth()
  const parsedMonth = billingMonthSchema.safeParse(rawMonth)
  if (!parsedMonth.success) {
    return context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsedMonth.error) } }, 400)
  }
  const month = parsedMonth.data
  const rows = await context.env.DB.prepare(
    `WITH prior AS (
       SELECT flat_id, tenant_id, SUM(total_amount - paid_amount) AS live_prior_arrears
       FROM bills
       WHERE billing_month < ? AND status IN ('UNPAID', 'PARTIAL')
       GROUP BY flat_id, tenant_id
     ), occupied AS (
       SELECT
         f.id AS flat_id, f.building, f.flat_number,
         f.base_rent AS flat_base_rent, f.water_charge, f.maintenance_charge,
         f.last_meter_reading, t.id AS tenant_id, t.name AS tenant_name,
         t.phone AS tenant_phone, t.move_in_date AS tenant_move_in_date,
         COALESCE(p.live_prior_arrears, 0) AS live_prior_arrears,
         b.id AS bill_id, b.tenant_id AS bill_tenant_id, b.billing_month,
         b.prev_reading, b.curr_reading, b.unit_rate, b.electricity_amount,
         b.base_rent AS bill_base_rent, b.fixed_charges, b.extra_charges,
         b.extra_charges_note, b.arrears, b.total_amount, b.paid_amount,
         b.status AS bill_status, b.created_at AS bill_created_at
       FROM flats f
       JOIN tenants t ON t.flat_id = f.id AND t.is_active = 1
       LEFT JOIN bills b ON b.flat_id = f.id AND b.billing_month = ?
       LEFT JOIN prior p ON p.flat_id = f.id AND p.tenant_id = t.id
       WHERE f.status = 'OCCUPIED'
     )
     SELECT s.default_unit_rate, o.*
     FROM settings s
     LEFT JOIN occupied o ON 1 = 1
     WHERE s.id = 1
     ORDER BY o.building ASC, o.flat_number ASC`,
  ).bind(month, month).all<SheetRow>()

  const occupiedRows = rows.results.filter((row) => row.flat_id !== null)
  const items = occupiedRows.map((row) => {
    const bill = existingBill(row)
    return {
      flat_id: row.flat_id!,
      building: row.building!,
      flat_number: row.flat_number!,
      base_rent: row.flat_base_rent!,
      water_charge: row.water_charge!,
      maintenance_charge: row.maintenance_charge!,
      last_meter_reading: row.last_meter_reading!,
      tenant_id: row.tenant_id!,
      tenant_name: row.tenant_name!,
      tenant_phone: row.tenant_phone!,
      move_in_date: row.tenant_move_in_date!,
      due_date: dueDateForMonth(row.tenant_move_in_date!, month),
      prev_reading: bill?.prev_reading ?? row.last_meter_reading!,
      live_prior_arrears: Number(row.live_prior_arrears ?? 0),
      grand_payable: bill?.grand_payable ?? Number(row.live_prior_arrears ?? 0),
      existing_bill: bill,
    }
  })
  const bills = items.flatMap((item) => item.existing_bill ? [item.existing_bill] : [])

  return context.json({
    month,
    default_unit_rate: Number(rows.results[0]?.default_unit_rate ?? 8),
    summary: {
      occupied_flats: items.length,
      billed_count: bills.length,
      pending_generation_count: items.length - bills.length,
      total_billed_amount: bills.reduce((sum, bill) => sum + bill.total_amount, 0),
      total_electricity_amount: bills.reduce((sum, bill) => sum + bill.electricity_amount, 0),
    },
    items,
  })
})

billing.post('/generate', async (context) => {
  const parsed = await parseJson(context, generationSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  const placeholders = value.entries.map(() => '?').join(', ')
  const ids = value.entries.map((entry) => entry.flat_id)
  const state = await context.env.DB.prepare(
    `WITH prior AS (
       SELECT flat_id, tenant_id, SUM(total_amount - paid_amount) AS live_prior_arrears
       FROM bills
       WHERE billing_month < ? AND status IN ('UNPAID', 'PARTIAL')
       GROUP BY flat_id, tenant_id
     )
     SELECT
       f.id AS flat_id, f.building, f.flat_number, f.base_rent,
       f.water_charge, f.maintenance_charge, f.last_meter_reading,
       f.status AS flat_status, t.id AS tenant_id, t.name AS tenant_name,
       b.id AS existing_bill_id, b.prev_reading AS existing_prev_reading,
       b.paid_amount AS existing_paid_amount,
       COALESCE(p.live_prior_arrears, 0) AS live_prior_arrears
     FROM flats f
     LEFT JOIN tenants t ON t.flat_id = f.id AND t.is_active = 1
     LEFT JOIN bills b ON b.flat_id = f.id AND b.billing_month = ?
     LEFT JOIN prior p ON p.flat_id = f.id AND p.tenant_id = t.id
     WHERE f.id IN (${placeholders})`,
  ).bind(value.billing_month, value.billing_month, ...ids).all<GenerationRow>()

  const byId = new Map(state.results.map((row) => [row.flat_id, row]))
  const settings = await context.env.DB.prepare(
    'SELECT default_unit_rate FROM settings WHERE id = 1',
  ).first<{ default_unit_rate: number }>()
  const unitRate = value.unit_rate ?? settings?.default_unit_rate ?? 8
  const calculated: Array<{
    entry: typeof value.entries[number]
    row: GenerationRow
    prevReading: number
    electricityAmount: number
    fixedCharges: number
    totalAmount: number
    arrears: number
  }> = []

  for (const entry of value.entries) {
    const row = byId.get(entry.flat_id)
    if (!row) {
      return context.json({ error: { code: 'FLAT_NOT_FOUND', message: `Flat ${entry.flat_id} was not found.` } }, 404)
    }
    if (row.flat_status !== 'OCCUPIED' || row.tenant_id === null) {
      return context.json({ error: { code: 'NO_ACTIVE_TENANT', message: `${row.building} • ${row.flat_number} has no active tenant.` } }, 409)
    }
    if (row.existing_bill_id !== null && Number(row.existing_paid_amount) > 0) {
      return context.json({ error: { code: 'BILL_HAS_PAYMENTS', message: 'Cannot overwrite a bill that already has recorded payments' } }, 409)
    }
    const prevReading = row.existing_bill_id !== null
      ? Number(row.existing_prev_reading)
      : Number(row.last_meter_reading)
    if (entry.curr_reading < prevReading) {
      return context.json({ error: { code: 'INVALID_CURRENT_READING', message: `Current reading for ${row.building} • ${row.flat_number} cannot be lower than ${prevReading}.` } }, 400)
    }
    const units = Math.max(0, entry.curr_reading - prevReading)
    const electricityAmount = Math.round(units * unitRate)
    const fixedCharges = row.water_charge + row.maintenance_charge
    const totalAmount = row.base_rent + electricityAmount + fixedCharges + entry.extra_charges
    const arrears = Number(row.live_prior_arrears ?? 0)
    const grandPayable = totalAmount + arrears
    if (
      !Number.isFinite(units) ||
      ![electricityAmount, fixedCharges, totalAmount, arrears, grandPayable].every(Number.isSafeInteger)
    ) {
      return context.json({ error: { code: 'BILL_TOTAL_OUT_OF_RANGE', message: `Bill totals for ${row.building} • ${row.flat_number} are too large to calculate safely.` } }, 400)
    }
    calculated.push({ entry, row, prevReading, electricityAmount, fixedCharges, totalAmount, arrears })
  }

  const now = new Date().toISOString()
  const statements: D1PreparedStatement[] = []
  for (const item of calculated) {
    statements.push(
      context.env.DB.prepare(
        `INSERT INTO bills (
           flat_id, tenant_id, billing_month, prev_reading, curr_reading,
           unit_rate, electricity_amount, base_rent, fixed_charges,
           extra_charges, extra_charges_note, arrears, total_amount,
           paid_amount, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'UNPAID', ?)
         ON CONFLICT(flat_id, billing_month) DO UPDATE SET
           tenant_id = excluded.tenant_id,
           prev_reading = excluded.prev_reading,
           curr_reading = excluded.curr_reading,
           unit_rate = excluded.unit_rate,
           electricity_amount = excluded.electricity_amount,
           base_rent = excluded.base_rent,
           fixed_charges = excluded.fixed_charges,
           extra_charges = excluded.extra_charges,
           extra_charges_note = excluded.extra_charges_note,
           arrears = excluded.arrears,
           total_amount = excluded.total_amount,
           status = 'UNPAID'
         WHERE bills.paid_amount = 0`,
      ).bind(
        item.row.flat_id,
        item.row.tenant_id,
        value.billing_month,
        item.prevReading,
        item.entry.curr_reading,
        unitRate,
        item.electricityAmount,
        item.row.base_rent,
        item.fixedCharges,
        item.entry.extra_charges,
        item.entry.extra_charges_note || null,
        item.arrears,
        item.totalAmount,
        now,
      ),
    )
  }
  for (const item of calculated) {
    statements.push(
      context.env.DB.prepare(
        `UPDATE flats
         SET last_meter_reading = ?
         WHERE id = ?
           AND ? >= COALESCE((SELECT MAX(billing_month) FROM bills WHERE flat_id = ?), ?)
           AND EXISTS (
             SELECT 1 FROM bills
             WHERE flat_id = ? AND billing_month = ? AND curr_reading = ? AND paid_amount = 0
           )`,
      ).bind(
        item.entry.curr_reading,
        item.row.flat_id,
        value.billing_month,
        item.row.flat_id,
        value.billing_month,
        item.row.flat_id,
        value.billing_month,
        item.entry.curr_reading,
      ),
    )
  }
  await context.env.DB.batch(statements)

  const generated = await context.env.DB.prepare(
    `WITH prior AS (
       SELECT flat_id, tenant_id, SUM(total_amount - paid_amount) AS live_prior_arrears
       FROM bills
       WHERE billing_month < ? AND status IN ('UNPAID', 'PARTIAL')
       GROUP BY flat_id, tenant_id
     )
     SELECT b.*, COALESCE(p.live_prior_arrears, 0) AS live_prior_arrears
     FROM bills b
     LEFT JOIN prior p ON p.flat_id = b.flat_id AND p.tenant_id = b.tenant_id
     WHERE b.billing_month = ? AND b.flat_id IN (${placeholders})
     ORDER BY b.flat_id ASC`,
  ).bind(value.billing_month, value.billing_month, ...ids).all<GeneratedBillRow>()

  return context.json({
    generated_count: generated.results.length,
    bills: generated.results.map(generatedBill),
  })
})

billing.delete('/:billId', async (context) => {
  const billId = parsePositiveId(context.req.param('billId'))
  if (!billId) {
    return context.json({ error: { code: 'INVALID_ID', message: 'Invalid bill ID.' } }, 400)
  }
  const bill = await context.env.DB.prepare(
    `SELECT b.id, b.flat_id, b.billing_month, b.prev_reading, b.paid_amount,
            (SELECT MAX(other.billing_month) FROM bills other WHERE other.flat_id = b.flat_id) AS latest_month
     FROM bills b WHERE b.id = ?`,
  ).bind(billId).first<{
    id: number
    flat_id: number
    billing_month: string
    prev_reading: number
    paid_amount: number
    latest_month: string
  }>()
  if (!bill) {
    return context.json({ error: { code: 'BILL_NOT_FOUND', message: 'Bill not found.' } }, 404)
  }
  if (bill.paid_amount > 0) {
    return context.json({ error: { code: 'BILL_HAS_PAYMENTS', message: 'Cannot delete a bill that already has recorded payments' } }, 409)
  }

  const statements: D1PreparedStatement[] = [
    context.env.DB.prepare('DELETE FROM bills WHERE id = ? AND paid_amount = 0').bind(billId),
  ]
  if (bill.billing_month === bill.latest_month) {
    statements.push(
      context.env.DB.prepare(
        `UPDATE flats SET last_meter_reading = ?
         WHERE id = ? AND NOT EXISTS (SELECT 1 FROM bills WHERE id = ?)`,
      ).bind(bill.prev_reading, bill.flat_id, billId),
    )
  }
  const [deleteResult] = await context.env.DB.batch(statements)
  if (deleteResult.meta.changes !== 1) {
    return context.json({ error: { code: 'BILL_HAS_PAYMENTS', message: 'Cannot delete a bill that already has recorded payments' } }, 409)
  }
  return context.json({ ok: true, restored_meter_reading: bill.billing_month === bill.latest_month ? bill.prev_reading : null })
})

export default billing
