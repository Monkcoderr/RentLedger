import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  dateSchema,
  firstZodMessage,
  httpsLinkSchema,
  meterSchema,
  moneySchema,
  parsePositiveId,
  phoneSchema,
} from '../lib/validation'
import { dueDateForMonth, istDateString } from '../lib/due-date'
import type { AppEnv } from '../types'

const flatCreateSchema = z.object({
  building: z.string().trim().min(1, 'Building is required.').max(120),
  flat_number: z.string().trim().min(1, 'Flat number is required.').max(40),
  base_rent: moneySchema,
  water_charge: moneySchema.default(0),
  maintenance_charge: moneySchema.default(0),
  last_meter_reading: meterSchema.default(0),
}).strict()

const flatUpdateSchema = z.object({
  building: z.string().trim().min(1, 'Building is required.').max(120).optional(),
  flat_number: z.string().trim().min(1, 'Flat number is required.').max(40).optional(),
  base_rent: moneySchema.optional(),
  water_charge: moneySchema.optional(),
  maintenance_charge: moneySchema.optional(),
  last_meter_reading: meterSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.')

const billingMonthSchema = z.string().regex(
  /^\d{4}-(0[1-9]|1[0-2])$/,
  'Billing month must use YYYY-MM.',
)

const historicalMonthSchema = z.object({
  billing_month: billingMonthSchema,
  status: z.enum(['PAID', 'UNPAID', 'PARTIAL']),
  paid_amount: moneySchema.optional(),
  rent_amount: moneySchema.optional(),
}).strict().superRefine((value, context) => {
  if (value.status === 'PARTIAL' && (value.paid_amount === undefined || value.paid_amount <= 0)) {
    context.addIssue({
      code: 'custom',
      message: 'A partial month requires a paid amount greater than zero.',
      path: ['paid_amount'],
    })
  }
})

const onboardTenantSchema = z.object({
  name: z.string().trim().min(1, 'Tenant name is required.').max(120),
  phone: phoneSchema,
  security_deposit: moneySchema,
  move_in_date: dateSchema,
  agreement_end_date: dateSchema.nullable().optional(),
  drive_doc_link: httpsLinkSchema.optional().default(''),
  historical_months: z.array(historicalMonthSchema)
    .max(240, 'Past rent history can contain at most 240 months.')
    .optional()
    .default([]),
}).strict().superRefine((value, context) => {
  const seen = new Set<string>()
  for (const [index, month] of value.historical_months.entries()) {
    if (seen.has(month.billing_month)) {
      context.addIssue({
        code: 'custom',
        message: `${month.billing_month} appears more than once in past rent history.`,
        path: ['historical_months', index, 'billing_month'],
      })
    }
    seen.add(month.billing_month)
  }
})

const moveOutSchema = z.object({
  move_out_date: dateSchema,
  final_meter_reading: meterSchema,
  unit_rate: z.number().finite().min(0),
  prorated_rent: moneySchema,
  deductions: moneySchema.default(0),
  notes: z.string().trim().max(1000).optional().default(''),
}).strict()

interface FlatJoinRow {
  id: number
  building: string
  flat_number: string
  base_rent: number
  water_charge: number
  maintenance_charge: number
  last_meter_reading: number
  status: 'OCCUPIED' | 'VACANT'
  created_at: string
  tenant_id: number | null
  tenant_name: string | null
  tenant_phone: string | null
  tenant_security_deposit: number | null
  tenant_move_in_date: string | null
  tenant_agreement_end_date: string | null
  tenant_drive_doc_link: string | null
}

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

function tenantResponse(row: TenantRow) {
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

function flatResponse(row: FlatJoinRow) {
  return {
    id: row.id,
    building: row.building,
    flat_number: row.flat_number,
    base_rent: row.base_rent,
    water_charge: row.water_charge,
    maintenance_charge: row.maintenance_charge,
    last_meter_reading: row.last_meter_reading,
    status: row.status,
    created_at: row.created_at,
    active_tenant: row.tenant_id === null ? null : {
      id: row.tenant_id,
      flat_id: row.id,
      name: row.tenant_name!,
      phone: row.tenant_phone!,
      security_deposit: row.tenant_security_deposit!,
      move_in_date: row.tenant_move_in_date!,
      agreement_end_date: row.tenant_agreement_end_date,
      drive_doc_link: row.tenant_drive_doc_link,
      is_active: true,
      move_out_date: null,
    },
  }
}

const flatSelect = `
  SELECT
    f.id, f.building, f.flat_number, f.base_rent, f.water_charge,
    f.maintenance_charge, f.last_meter_reading, f.status, f.created_at,
    t.id AS tenant_id, t.name AS tenant_name, t.phone AS tenant_phone,
    t.security_deposit AS tenant_security_deposit,
    t.move_in_date AS tenant_move_in_date,
    t.agreement_end_date AS tenant_agreement_end_date,
    t.drive_doc_link AS tenant_drive_doc_link
  FROM flats f
  LEFT JOIN tenants t ON t.flat_id = f.id AND t.is_active = 1`

async function getFlatRow(db: D1Database, id: number): Promise<FlatJoinRow | null> {
  return db.prepare(`${flatSelect} WHERE f.id = ?`).bind(id).first<FlatJoinRow>()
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

function duplicateFlat(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed:\s*flats\.building,\s*flats\.flat_number/i.test(error.message)
}

const flats = new Hono<AppEnv>()

flats.get('/', async (context) => {
  const result = await context.env.DB.prepare(
    `${flatSelect} ORDER BY f.building ASC, f.flat_number ASC`,
  ).all<FlatJoinRow>()
  const rows = result.results
  const occupiedCount = rows.filter((row) => row.status === 'OCCUPIED').length
  return context.json({
    flats: rows.map(flatResponse),
    summary: {
      totalFlats: rows.length,
      occupiedCount,
      vacantCount: rows.length - occupiedCount,
      buildings: [...new Set(rows.map((row) => row.building))],
    },
  })
})

flats.post('/', async (context) => {
  const parsed = await parseJson(context, flatCreateSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  try {
    const result = await context.env.DB.prepare(
      `INSERT INTO flats (
        building, flat_number, base_rent, water_charge,
        maintenance_charge, last_meter_reading, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'VACANT', ?)`,
    ).bind(
      value.building,
      value.flat_number,
      value.base_rent,
      value.water_charge,
      value.maintenance_charge,
      value.last_meter_reading,
      new Date().toISOString(),
    ).run()
    const row = await getFlatRow(context.env.DB, Number(result.meta.last_row_id))
    return context.json({ flat: flatResponse(row!) }, 201)
  } catch (error) {
    if (duplicateFlat(error)) {
      return context.json({ error: { code: 'FLAT_EXISTS', message: 'Flat already exists in this building' } }, 409)
    }
    throw error
  }
})

flats.get('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid flat ID.' } }, 400)
  const row = await getFlatRow(context.env.DB, id)
  if (!row) return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)

  const past = await context.env.DB.prepare(
    `SELECT id, flat_id, name, phone, security_deposit, move_in_date,
            agreement_end_date, drive_doc_link, is_active, move_out_date, created_at
     FROM tenants
     WHERE flat_id = ? AND is_active = 0
     ORDER BY move_out_date DESC, id DESC`,
  ).bind(id).all<TenantRow>()

  const recent = await context.env.DB.prepare(
    `SELECT id, billing_month, prev_reading, curr_reading, electricity_amount,
            total_amount, paid_amount, arrears, status
     FROM bills
     WHERE flat_id = ?
     ORDER BY billing_month DESC
     LIMIT 12`,
  ).bind(id).all<{
    id: number
    billing_month: string
    prev_reading: number
    curr_reading: number
    electricity_amount: number
    total_amount: number
    paid_amount: number
    arrears: number
    status: 'UNPAID' | 'PARTIAL' | 'PAID'
  }>()

  return context.json({
    flat: flatResponse(row),
    past_tenants: past.results.map(tenantResponse),
    recent_bills: recent.results,
  })
})

flats.patch('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid flat ID.' } }, 400)
  if (!(await getFlatRow(context.env.DB, id))) {
    return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  }
  const parsed = await parseJson(context, flatUpdateSchema)
  if (!parsed.ok) return parsed.response

  const assignments: string[] = []
  const values: unknown[] = []
  for (const field of ['building', 'flat_number', 'base_rent', 'water_charge', 'maintenance_charge', 'last_meter_reading'] as const) {
    const value = parsed.data[field]
    if (value !== undefined) {
      assignments.push(`${field} = ?`)
      values.push(value)
    }
  }

  try {
    await context.env.DB.prepare(`UPDATE flats SET ${assignments.join(', ')} WHERE id = ?`)
      .bind(...values, id)
      .run()
    const row = await getFlatRow(context.env.DB, id)
    return context.json({ flat: flatResponse(row!) })
  } catch (error) {
    if (duplicateFlat(error)) {
      return context.json({ error: { code: 'FLAT_EXISTS', message: 'Flat already exists in this building' } }, 409)
    }
    throw error
  }
})

flats.delete('/:id', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid flat ID.' } }, 400)
  const state = await context.env.DB.prepare(
    `SELECT f.status, (SELECT COUNT(*) FROM bills b WHERE b.flat_id = f.id) AS bill_count
     FROM flats f WHERE f.id = ?`,
  ).bind(id).first<{ status: 'OCCUPIED' | 'VACANT'; bill_count: number }>()
  if (!state) return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  if (state.status === 'OCCUPIED') {
    return context.json({ error: { code: 'FLAT_OCCUPIED', message: 'Move out the active tenant before deleting this flat.' } }, 409)
  }
  if (state.bill_count > 0) {
    return context.json({ error: { code: 'FLAT_HAS_BILLS', message: 'A flat with existing bills cannot be deleted.' } }, 409)
  }
  await context.env.DB.prepare('DELETE FROM flats WHERE id = ?').bind(id).run()
  return context.json({ ok: true })
})

flats.post('/:id/tenants', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid flat ID.' } }, 400)
  const row = await getFlatRow(context.env.DB, id)
  if (!row) return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  if (row.tenant_id !== null || row.status === 'OCCUPIED') {
    return context.json({ error: { code: 'ACTIVE_TENANT_EXISTS', message: 'This flat already has an active tenant.' } }, 409)
  }
  const parsed = await parseJson(context, onboardTenantSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  const today = istDateString(new Date())
  const currentMonth = today.slice(0, 7)
  const moveInMonth = value.move_in_date.slice(0, 7)

  if (value.move_in_date > today) {
    return context.json({ error: { code: 'INVALID_MOVE_IN_DATE', message: 'Move-in date cannot be in the future.' } }, 400)
  }

  const historicalMonths = value.historical_months
    .map((month) => ({ ...month, rent_amount: month.rent_amount ?? row.base_rent }))
    .sort((left, right) => left.billing_month.localeCompare(right.billing_month))

  let runningArrears = 0
  const normalizedHistory: Array<{
    billing_month: string
    status: 'PAID' | 'UNPAID' | 'PARTIAL'
    rent_amount: number
    paid_amount: number
    arrears: number
  }> = []
  for (const month of historicalMonths) {
    if (month.billing_month < moveInMonth) {
      return context.json({
        error: {
          code: 'HISTORICAL_MONTH_BEFORE_MOVE_IN',
          message: `${month.billing_month} is before the tenant's move-in month.`,
        },
      }, 400)
    }
    if (month.billing_month >= currentMonth) {
      return context.json({
        error: {
          code: 'HISTORICAL_MONTH_NOT_PAST',
          message: `${month.billing_month} is not a completed past month.`,
        },
      }, 400)
    }

    const rentAmount = month.rent_amount
    const paidAmount = month.status === 'PAID'
      ? rentAmount
      : month.status === 'PARTIAL'
        ? month.paid_amount!
        : 0
    if (month.status === 'PARTIAL' && paidAmount >= rentAmount) {
      return context.json({
        error: {
          code: 'INVALID_PARTIAL_AMOUNT',
          message: `Partial payment for ${month.billing_month} must be less than the rent amount.`,
        },
      }, 400)
    }

    normalizedHistory.push({
      billing_month: month.billing_month,
      status: month.status,
      rent_amount: rentAmount,
      paid_amount: paidAmount,
      arrears: runningArrears,
    })
    runningArrears += rentAmount - paidAmount
  }

  if (normalizedHistory.length > 0) {
    const placeholders = normalizedHistory.map(() => '?').join(', ')
    const conflict = await context.env.DB.prepare(
      `SELECT billing_month FROM bills
       WHERE flat_id = ? AND billing_month IN (${placeholders})
       ORDER BY billing_month ASC LIMIT 1`,
    ).bind(id, ...normalizedHistory.map((month) => month.billing_month)).first<{ billing_month: string }>()
    if (conflict) {
      return context.json({
        error: {
          code: 'HISTORICAL_BILL_EXISTS',
          message: `A bill already exists for ${conflict.billing_month}.`,
        },
      }, 409)
    }
  }

  const now = new Date().toISOString()
  const statements: D1PreparedStatement[] = [
    context.env.DB.prepare(
      `INSERT INTO tenants (
        flat_id, name, phone, security_deposit, move_in_date,
        agreement_end_date, drive_doc_link, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?) RETURNING id`,
    ).bind(
      id,
      value.name,
      value.phone,
      value.security_deposit,
      value.move_in_date,
      value.agreement_end_date ?? null,
      value.drive_doc_link || null,
      now,
    ),
    context.env.DB.prepare("UPDATE flats SET status = 'OCCUPIED' WHERE id = ?").bind(id),
  ]

  for (const month of normalizedHistory) {
    statements.push(
      context.env.DB.prepare(
        `INSERT INTO bills (
           flat_id, tenant_id, billing_month, prev_reading, curr_reading,
           unit_rate, electricity_amount, base_rent, fixed_charges,
           extra_charges, extra_charges_note, arrears, total_amount,
           paid_amount, status, created_at
         ) VALUES (
           ?, (SELECT id FROM tenants WHERE flat_id = ? AND is_active = 1), ?, ?, ?,
           0, 0, ?, 0, 0, NULL, ?, ?, ?, ?, ?
         )`,
      ).bind(
        id,
        id,
        month.billing_month,
        row.last_meter_reading,
        row.last_meter_reading,
        month.rent_amount,
        month.arrears,
        month.rent_amount,
        month.paid_amount,
        month.status,
        now,
      ),
    )
    if (month.paid_amount > 0) {
      statements.push(
        context.env.DB.prepare(
          `INSERT INTO payments (bill_id, amount, mode, paid_at, note, created_at)
           SELECT b.id, ?, 'CASH', ?, 'Past rent imported during tenant onboarding', ?
           FROM bills b
           WHERE b.flat_id = ? AND b.billing_month = ?
             AND b.tenant_id = (SELECT id FROM tenants WHERE flat_id = ? AND is_active = 1)`,
        ).bind(
          month.paid_amount,
          dueDateForMonth(value.move_in_date, month.billing_month),
          now,
          id,
          month.billing_month,
          id,
        ),
      )
    }
  }

  try {
    const [insertResult] = await context.env.DB.batch(statements)
    const tenantId = Number((insertResult.results[0] as { id: number }).id)
    const [tenant, historicalBills] = await Promise.all([
      context.env.DB.prepare(
        `SELECT id, flat_id, name, phone, security_deposit, move_in_date,
                agreement_end_date, drive_doc_link, is_active, move_out_date, created_at
         FROM tenants WHERE id = ?`,
      ).bind(tenantId).first<TenantRow>(),
      context.env.DB.prepare(
        `SELECT id, billing_month, prev_reading, curr_reading, electricity_amount,
                total_amount, paid_amount, arrears, status
         FROM bills WHERE tenant_id = ? ORDER BY billing_month ASC`,
      ).bind(tenantId).all(),
    ])
    return context.json({ tenant: tenantResponse(tenant!), historical_bills: historicalBills.results }, 201)
  } catch (error) {
    if (error instanceof Error && /idx_tenants_one_active_per_flat|UNIQUE constraint failed:\s*tenants\.flat_id/i.test(error.message)) {
      return context.json({ error: { code: 'ACTIVE_TENANT_EXISTS', message: 'This flat already has an active tenant.' } }, 409)
    }
    if (error instanceof Error && /UNIQUE constraint failed:\s*bills\.flat_id,\s*bills\.billing_month/i.test(error.message)) {
      return context.json({ error: { code: 'HISTORICAL_BILL_EXISTS', message: 'A bill already exists for one of the selected months.' } }, 409)
    }
    throw error
  }
})

flats.post('/:id/move-out', async (context) => {
  const id = parsePositiveId(context.req.param('id'))
  if (!id) return context.json({ error: { code: 'INVALID_ID', message: 'Invalid flat ID.' } }, 400)
  const row = await getFlatRow(context.env.DB, id)
  if (!row) return context.json({ error: { code: 'FLAT_NOT_FOUND', message: 'Flat not found.' } }, 404)
  if (row.tenant_id === null) {
    return context.json({ error: { code: 'NO_ACTIVE_TENANT', message: 'This flat has no active tenant to move out.' } }, 409)
  }
  const parsed = await parseJson(context, moveOutSchema)
  if (!parsed.ok) return parsed.response
  const value = parsed.data
  if (value.final_meter_reading < row.last_meter_reading) {
    return context.json({ error: { code: 'INVALID_FINAL_READING', message: `Final meter reading cannot be lower than ${row.last_meter_reading}.` } }, 400)
  }
  if (value.move_out_date < row.tenant_move_in_date!) {
    return context.json({ error: { code: 'INVALID_MOVE_OUT_DATE', message: 'Move-out date cannot be before the tenant move-in date.' } }, 400)
  }

  const unitsConsumed = Math.max(0, value.final_meter_reading - row.last_meter_reading)
  const electricityCost = Math.round(unitsConsumed * value.unit_rate)
  const totalDues = value.prorated_rent + electricityCost + value.deductions
  const netSettlement = row.tenant_security_deposit! - totalDues
  if (
    !Number.isFinite(unitsConsumed) ||
    ![electricityCost, totalDues, netSettlement].every(Number.isSafeInteger)
  ) {
    return context.json({ error: { code: 'SETTLEMENT_OUT_OF_RANGE', message: 'Settlement values are too large to calculate safely.' } }, 400)
  }

  await context.env.DB.batch([
    context.env.DB.prepare(
      'UPDATE tenants SET is_active = 0, move_out_date = ? WHERE id = ? AND is_active = 1',
    ).bind(value.move_out_date, row.tenant_id),
    context.env.DB.prepare(
      "UPDATE flats SET status = 'VACANT', last_meter_reading = ? WHERE id = ?",
    ).bind(value.final_meter_reading, id),
  ])

  return context.json({
    settlement: {
      flat_id: id,
      tenant_id: row.tenant_id,
      tenant_name: row.tenant_name!,
      tenant_phone: row.tenant_phone!,
      move_out_date: value.move_out_date,
      previous_meter_reading: row.last_meter_reading,
      final_meter_reading: value.final_meter_reading,
      units_consumed: unitsConsumed,
      unit_rate: value.unit_rate,
      electricity_cost: electricityCost,
      prorated_rent: value.prorated_rent,
      deductions: value.deductions,
      total_dues: totalDues,
      security_deposit: row.tenant_security_deposit!,
      net_settlement: netSettlement,
      refund_amount: Math.max(0, netSettlement),
      balance_owed: Math.max(0, -netSettlement),
      notes: value.notes,
    },
  })
})

export default flats
