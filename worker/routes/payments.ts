import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { dateSchema, firstZodMessage, parsePositiveId } from '../lib/validation'
import type { AppEnv } from '../types'

const monthSchema = z.string().regex(
  /^\d{4}-(0[1-9]|1[0-2])$/,
  'Month must use YYYY-MM.',
)
const statusSchema = z.enum(['ALL', 'UNPAID', 'PARTIAL', 'PAID'])
const paymentSchema = z.object({
  bill_id: z.number().int().positive(),
  amount: z.number().int().min(1, 'Payment amount must be at least ₹1.').max(
    Number.MAX_SAFE_INTEGER,
    'Payment amount is too large.',
  ),
  mode: z.enum(['UPI', 'CASH', 'BANK']),
  paid_at: dateSchema,
  note: z.string().trim().max(120).optional().default(''),
}).strict()

type BillStatus = 'UNPAID' | 'PARTIAL' | 'PAID'
type PaymentMode = 'UPI' | 'CASH' | 'BANK'

interface LedgerRow {
  landlord_name: string
  upi_id: string
  expected_amount: number
  collected_amount: number
  pending_amount: number
  total_bills: number
  paid_count: number
  partial_count: number
  unpaid_count: number
  id: number | null
  flat_id: number | null
  tenant_id: number | null
  billing_month: string | null
  prev_reading: number | null
  curr_reading: number | null
  unit_rate: number | null
  electricity_amount: number | null
  base_rent: number | null
  fixed_charges: number | null
  extra_charges: number | null
  extra_charges_note: string | null
  arrears: number | null
  total_amount: number | null
  paid_amount: number | null
  status: BillStatus | null
  created_at: string | null
  building: string | null
  flat_number: string | null
  water_charge: number | null
  maintenance_charge: number | null
  tenant_name: string | null
  tenant_phone: string | null
  tenant_move_in_date: string | null
  live_prior_arrears: number | null
}

interface PaymentRow {
  id: number
  bill_id: number
  amount: number
  mode: PaymentMode
  paid_at: string
  note: string | null
  created_at: string
}

interface BillState {
  id: number
  total_amount: number
  paid_amount: number
  status: BillStatus
}

function currentMonth(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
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

function billResult(bill: BillState) {
  return {
    id: bill.id,
    total_amount: bill.total_amount,
    paid_amount: bill.paid_amount,
    balance_due: bill.total_amount - bill.paid_amount,
    status: bill.status,
  }
}

const payments = new Hono<AppEnv>()

payments.get('/', async (context) => {
  const parsedMonth = monthSchema.safeParse(context.req.query('month') ?? currentMonth())
  if (!parsedMonth.success) {
    return context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsedMonth.error) } }, 400)
  }
  const parsedStatus = statusSchema.safeParse(context.req.query('status') ?? 'ALL')
  if (!parsedStatus.success) {
    return context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsedStatus.error) } }, 400)
  }
  const month = parsedMonth.data
  const status = parsedStatus.data

  const billRows = await context.env.DB.prepare(
    `WITH prior AS (
       SELECT flat_id, tenant_id, SUM(total_amount - paid_amount) AS live_prior_arrears
       FROM bills
       WHERE billing_month < ? AND status IN ('UNPAID', 'PARTIAL')
       GROUP BY flat_id, tenant_id
     ), summary AS (
       SELECT
         COALESCE(SUM(total_amount), 0) AS expected_amount,
         COALESCE(SUM(paid_amount), 0) AS collected_amount,
         COALESCE(SUM(total_amount - paid_amount), 0) AS pending_amount,
         COUNT(*) AS total_bills,
         SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) AS paid_count,
         SUM(CASE WHEN status = 'PARTIAL' THEN 1 ELSE 0 END) AS partial_count,
         SUM(CASE WHEN status = 'UNPAID' THEN 1 ELSE 0 END) AS unpaid_count
       FROM bills
       WHERE billing_month = ?
     ), filtered AS (
       SELECT
         b.*, f.building, f.flat_number, f.water_charge, f.maintenance_charge,
         t.name AS tenant_name, t.phone AS tenant_phone,
         t.move_in_date AS tenant_move_in_date,
         COALESCE(p.live_prior_arrears, 0) AS live_prior_arrears
       FROM bills b
       JOIN flats f ON f.id = b.flat_id
       JOIN tenants t ON t.id = b.tenant_id
       LEFT JOIN prior p ON p.flat_id = b.flat_id AND p.tenant_id = b.tenant_id
       WHERE b.billing_month = ? AND (? = 'ALL' OR b.status = ?)
     )
     SELECT s.landlord_name, s.upi_id, summary.*, filtered.*
     FROM settings s
     CROSS JOIN summary
     LEFT JOIN filtered ON 1 = 1
     WHERE s.id = 1
     ORDER BY
       CASE filtered.status WHEN 'UNPAID' THEN 0 WHEN 'PARTIAL' THEN 1 ELSE 2 END,
       filtered.building ASC,
       filtered.flat_number ASC`,
  ).bind(month, month, month, status, status).all<LedgerRow>()

  const paymentRows = await context.env.DB.prepare(
    `SELECT p.id, p.bill_id, p.amount, p.mode, p.paid_at, p.note, p.created_at
     FROM payments p
     JOIN bills b ON b.id = p.bill_id
     WHERE b.billing_month = ? AND (? = 'ALL' OR b.status = ?)
     ORDER BY p.bill_id ASC, p.paid_at DESC, p.id DESC`,
  ).bind(month, status, status).all<PaymentRow>()
  const byBill = new Map<number, PaymentRow[]>()
  for (const payment of paymentRows.results) {
    const list = byBill.get(payment.bill_id)
    if (list) list.push(payment)
    else byBill.set(payment.bill_id, [payment])
  }

  const first = billRows.results[0]
  const items = billRows.results.filter((row) => row.id !== null).map((row) => {
    const totalAmount = Number(row.total_amount)
    const paidAmount = Number(row.paid_amount)
    const livePriorArrears = Number(row.live_prior_arrears ?? 0)
    const balanceDue = totalAmount - paidAmount
    return {
      id: row.id!,
      flat_id: row.flat_id!,
      tenant_id: row.tenant_id!,
      billing_month: row.billing_month!,
      prev_reading: row.prev_reading!,
      curr_reading: row.curr_reading!,
      unit_rate: row.unit_rate!,
      electricity_amount: row.electricity_amount!,
      base_rent: row.base_rent!,
      fixed_charges: row.fixed_charges!,
      extra_charges: row.extra_charges!,
      extra_charges_note: row.extra_charges_note,
      arrears: row.arrears!,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      status: row.status!,
      created_at: row.created_at!,
      balance_due: balanceDue,
      live_prior_arrears: livePriorArrears,
      grand_payable: balanceDue + livePriorArrears,
      building: row.building!,
      flat_number: row.flat_number!,
      water_charge: row.water_charge!,
      maintenance_charge: row.maintenance_charge!,
      tenant_name: row.tenant_name!,
      tenant_phone: row.tenant_phone!,
      tenant_move_in_date: row.tenant_move_in_date!,
      payments: byBill.get(row.id!) ?? [],
    }
  })

  return context.json({
    month,
    settings: {
      landlord_name: first?.landlord_name ?? 'Landlord',
      upi_id: first?.upi_id ?? '',
    },
    summary: {
      expected_amount: Number(first?.expected_amount ?? 0),
      collected_amount: Number(first?.collected_amount ?? 0),
      pending_amount: Number(first?.pending_amount ?? 0),
      total_bills: Number(first?.total_bills ?? 0),
      paid_count: Number(first?.paid_count ?? 0),
      partial_count: Number(first?.partial_count ?? 0),
      unpaid_count: Number(first?.unpaid_count ?? 0),
    },
    items,
  })
})

payments.post('/', async (context) => {
  const parsed = await parseJson(context, paymentSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  const existing = await context.env.DB.prepare(
    'SELECT id, total_amount, paid_amount, status FROM bills WHERE id = ?',
  ).bind(value.bill_id).first<BillState>()
  if (!existing) {
    return context.json({ error: { code: 'BILL_NOT_FOUND', message: 'Bill not found.' } }, 404)
  }
  const initialRemaining = existing.total_amount - existing.paid_amount
  if (value.amount > initialRemaining) {
    return context.json({
      error: {
        code: 'PAYMENT_EXCEEDS_BALANCE',
        message: `Payment exceeds the remaining balance of ₹${initialRemaining.toLocaleString('en-IN')}.`,
        remaining_balance: initialRemaining,
      },
    }, 409)
  }

  const now = new Date().toISOString()
  const [insertResult] = await context.env.DB.batch([
    context.env.DB.prepare(
      `INSERT INTO payments (bill_id, amount, mode, paid_at, note, created_at)
       SELECT b.id, ?, ?, ?, ?, ?
       FROM bills b
       WHERE b.id = ? AND b.paid_amount + ? <= b.total_amount
       RETURNING id, bill_id, amount, mode, paid_at, note, created_at`,
    ).bind(value.amount, value.mode, value.paid_at, value.note || null, now, value.bill_id, value.amount),
    context.env.DB.prepare(
      `UPDATE bills
       SET paid_amount = COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0),
           status = CASE
             WHEN COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0) = 0 THEN 'UNPAID'
             WHEN COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0) >= total_amount THEN 'PAID'
             ELSE 'PARTIAL'
           END
       WHERE id = ?`,
    ).bind(value.bill_id, value.bill_id, value.bill_id, value.bill_id),
  ])

  const payment = insertResult.results[0] as PaymentRow | undefined
  const bill = await context.env.DB.prepare(
    'SELECT id, total_amount, paid_amount, status FROM bills WHERE id = ?',
  ).bind(value.bill_id).first<BillState>()
  if (!payment) {
    const remaining = bill ? bill.total_amount - bill.paid_amount : 0
    return context.json({
      error: {
        code: 'PAYMENT_EXCEEDS_BALANCE',
        message: `Payment exceeds the remaining balance of ₹${remaining.toLocaleString('en-IN')}.`,
        remaining_balance: remaining,
      },
    }, 409)
  }

  return context.json({ payment, bill: billResult(bill!) }, 201)
})

payments.delete('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) {
    return context.json({ error: { code: 'INVALID_ID', message: 'Invalid payment ID.' } }, 400)
  }
  const payment = await context.env.DB.prepare(
    'SELECT id, bill_id FROM payments WHERE id = ?',
  ).bind(id).first<{ id: number; bill_id: number }>()
  if (!payment) {
    return context.json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' } }, 404)
  }

  const [deleteResult] = await context.env.DB.batch([
    context.env.DB.prepare('DELETE FROM payments WHERE id = ?').bind(id),
    context.env.DB.prepare(
      `UPDATE bills
       SET paid_amount = COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0),
           status = CASE
             WHEN COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0) = 0 THEN 'UNPAID'
             WHEN COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id = ?), 0) >= total_amount THEN 'PAID'
             ELSE 'PARTIAL'
           END
       WHERE id = ?`,
    ).bind(payment.bill_id, payment.bill_id, payment.bill_id, payment.bill_id),
  ])
  if (deleteResult.meta.changes !== 1) {
    return context.json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'Payment not found.' } }, 404)
  }
  const bill = await context.env.DB.prepare(
    'SELECT id, total_amount, paid_amount, status FROM bills WHERE id = ?',
  ).bind(payment.bill_id).first<BillState>()
  return context.json({ ok: true, bill: billResult(bill!) })
})

export default payments
