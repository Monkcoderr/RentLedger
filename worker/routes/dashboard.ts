import { Hono } from 'hono'
import { z } from 'zod'
import { firstZodMessage } from '../lib/validation'
import type { AppEnv } from '../types'

const monthSchema = z.string().regex(
  /^\d{4}-(0[1-9]|1[0-2])$/,
  'Month must use YYYY-MM.',
)
const querySchema = z.object({
  month: monthSchema.optional(),
  building: z.string().trim().min(1).max(120).optional().default('ALL'),
  status: z.enum(['ALL', 'UNPAID', 'PARTIAL', 'PAID']).optional().default('ALL'),
}).strict()

type BillStatus = 'UNPAID' | 'PARTIAL' | 'PAID'

interface SettingsRow {
  landlord_name: string
  upi_id: string
  buildings_json: string
}

interface AggregateRow {
  expected_amount: number
  collected_amount: number
  pending_amount: number
  electricity_amount: number
  billed_flats_count: number
  occupied_flats_count: number
  total_flats_count: number
  prior_arrears_total: number
  pending_billing_count: number
  unpaid_bills_count: number
  partial_bills_count: number
  expiring_leases_count: number
  building: string | null
  building_total_flats: number | null
  building_occupied_flats: number | null
  building_expected_amount: number | null
  building_collected_amount: number | null
  building_pending_amount: number | null
}

interface ActionableRow {
  id: number
  flat_id: number
  building: string
  flat_number: string
  tenant_name: string
  tenant_phone: string
  total_amount: number
  paid_amount: number
  status: BillStatus
  prev_reading: number
  curr_reading: number
  unit_rate: number
  electricity_amount: number
  base_rent: number
  fixed_charges: number
  extra_charges: number
  extra_charges_note: string | null
  live_prior_arrears: number
  billing_month: string
}

function currentMonth(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function percent(collected: number, expected: number): number {
  if (expected <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((collected / expected) * 100)))
}

const dashboard = new Hono<AppEnv>()

dashboard.get('/', async (context) => {
  const parsed = querySchema.safeParse({
    month: context.req.query('month'),
    building: context.req.query('building'),
    status: context.req.query('status'),
  })
  if (!parsed.success) {
    return context.json({ error: { code: 'VALIDATION_ERROR', message: firstZodMessage(parsed.error) } }, 400)
  }
  const month = parsed.data.month ?? currentMonth()
  const building = parsed.data.building
  const status = parsed.data.status

  const [settingsResult, aggregateResult, actionableResult] = await context.env.DB.batch([
    context.env.DB.prepare(
      `SELECT s.landlord_name, s.upi_id,
              COALESCE((
                SELECT json_group_array(building)
                FROM (SELECT DISTINCT building FROM flats ORDER BY building ASC)
              ), '[]') AS buildings_json
       FROM settings s WHERE s.id = 1`,
    ),
    context.env.DB.prepare(
      `WITH building_stats AS (
         SELECT
           f.building,
           COUNT(*) AS building_total_flats,
           SUM(CASE WHEN f.status = 'OCCUPIED' THEN 1 ELSE 0 END) AS building_occupied_flats,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.total_amount ELSE 0 END), 0) AS building_expected_amount,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.paid_amount ELSE 0 END), 0) AS building_collected_amount,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.total_amount - b.paid_amount ELSE 0 END), 0) AS building_pending_amount
         FROM flats f
         LEFT JOIN bills b ON b.flat_id = f.id AND b.billing_month = ?
         GROUP BY f.building
       ), meta AS (
         SELECT
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.total_amount ELSE 0 END), 0) AS expected_amount,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.paid_amount ELSE 0 END), 0) AS collected_amount,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.total_amount - b.paid_amount ELSE 0 END), 0) AS pending_amount,
           COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN b.electricity_amount ELSE 0 END), 0) AS electricity_amount,
           COUNT(b.id) AS billed_flats_count,
           SUM(CASE WHEN f.status = 'OCCUPIED' THEN 1 ELSE 0 END) AS occupied_flats_count,
           COUNT(f.id) AS total_flats_count,
           COALESCE((
             SELECT SUM(old.total_amount - old.paid_amount)
             FROM bills old
             JOIN flats old_flat ON old_flat.id = old.flat_id
             WHERE old.billing_month < ?
               AND old.status IN ('UNPAID', 'PARTIAL')
               AND (? = 'ALL' OR old_flat.building = ?)
           ), 0) AS prior_arrears_total,
           SUM(CASE WHEN f.status = 'OCCUPIED' AND b.id IS NULL THEN 1 ELSE 0 END) AS pending_billing_count,
           SUM(CASE WHEN b.status = 'UNPAID' THEN 1 ELSE 0 END) AS unpaid_bills_count,
           SUM(CASE WHEN b.status = 'PARTIAL' THEN 1 ELSE 0 END) AS partial_bills_count,
           COALESCE((
             SELECT COUNT(*)
             FROM tenants t
             JOIN flats lease_flat ON lease_flat.id = t.flat_id
             WHERE t.is_active = 1
               AND t.agreement_end_date BETWEEN date('now') AND date('now', '+30 days')
               AND (? = 'ALL' OR lease_flat.building = ?)
           ), 0) AS expiring_leases_count
         FROM flats f
         LEFT JOIN bills b ON b.flat_id = f.id AND b.billing_month = ?
         WHERE (? = 'ALL' OR f.building = ?)
       )
       SELECT meta.*, building_stats.*
       FROM meta
       LEFT JOIN building_stats ON 1 = 1
       ORDER BY building_stats.building ASC`,
    ).bind(month, month, building, building, building, building, month, building, building),
    context.env.DB.prepare(
      `WITH prior AS (
         SELECT flat_id, tenant_id, SUM(total_amount - paid_amount) AS live_prior_arrears
         FROM bills
         WHERE billing_month < ? AND status IN ('UNPAID', 'PARTIAL')
         GROUP BY flat_id, tenant_id
       )
       SELECT
         b.id, b.flat_id, f.building, f.flat_number,
         t.name AS tenant_name, t.phone AS tenant_phone,
         b.total_amount, b.paid_amount, b.status,
         b.prev_reading, b.curr_reading, b.unit_rate, b.electricity_amount,
         b.base_rent, b.fixed_charges, b.extra_charges, b.extra_charges_note,
         COALESCE(p.live_prior_arrears, 0) AS live_prior_arrears,
         b.billing_month
       FROM bills b
       JOIN flats f ON f.id = b.flat_id
       JOIN tenants t ON t.id = b.tenant_id
       LEFT JOIN prior p ON p.flat_id = b.flat_id AND p.tenant_id = b.tenant_id
       WHERE b.billing_month = ?
         AND (? = 'ALL' OR f.building = ?)
         AND ((? = 'ALL' AND b.status IN ('UNPAID', 'PARTIAL')) OR (? <> 'ALL' AND b.status = ?))
       ORDER BY CASE b.status WHEN 'UNPAID' THEN 0 WHEN 'PARTIAL' THEN 1 ELSE 2 END,
                f.building ASC, f.flat_number ASC
       LIMIT 5`,
    ).bind(month, month, building, building, status, status, status),
  ])

  const settings = settingsResult.results[0] as unknown as SettingsRow | undefined
  const aggregateRows = aggregateResult.results as unknown as AggregateRow[]
  const meta = aggregateRows[0]
  const expected = Number(meta?.expected_amount ?? 0)
  const collected = Number(meta?.collected_amount ?? 0)
  const byBuilding = aggregateRows
    .filter((row) => row.building !== null)
    .map((row) => {
      const buildingExpected = Number(row.building_expected_amount ?? 0)
      const buildingCollected = Number(row.building_collected_amount ?? 0)
      return {
        building: row.building!,
        total_flats: Number(row.building_total_flats ?? 0),
        occupied_flats: Number(row.building_occupied_flats ?? 0),
        expected_amount: buildingExpected,
        collected_amount: buildingCollected,
        pending_amount: Number(row.building_pending_amount ?? 0),
        collection_percent: percent(buildingCollected, buildingExpected),
      }
    })
  let buildings: string[] = []
  try {
    const parsedBuildings = JSON.parse(settings?.buildings_json ?? '[]') as unknown
    if (Array.isArray(parsedBuildings)) buildings = parsedBuildings.filter((item): item is string => typeof item === 'string')
  } catch {
    buildings = []
  }

  const actionable = (actionableResult.results as unknown as ActionableRow[]).map((row) => ({
    id: row.id,
    flat_id: row.flat_id,
    building: row.building,
    flat_number: row.flat_number,
    tenant_name: row.tenant_name,
    tenant_phone: row.tenant_phone,
    total_amount: row.total_amount,
    paid_amount: row.paid_amount,
    balance_due: row.total_amount - row.paid_amount,
    status: row.status,
    prev_reading: row.prev_reading,
    curr_reading: row.curr_reading,
    unit_rate: row.unit_rate,
    electricity_amount: row.electricity_amount,
    base_rent: row.base_rent,
    fixed_charges: row.fixed_charges,
    extra_charges: row.extra_charges,
    extra_charges_note: row.extra_charges_note,
    live_prior_arrears: Number(row.live_prior_arrears ?? 0),
    billing_month: row.billing_month,
  }))

  return context.json({
    month,
    landlord_name: settings?.landlord_name ?? 'Landlord',
    upi_id: settings?.upi_id ?? '',
    buildings,
    hero: {
      expected_amount: expected,
      collected_amount: collected,
      pending_amount: Number(meta?.pending_amount ?? 0),
      collection_percent: percent(collected, expected),
      electricity_amount: Number(meta?.electricity_amount ?? 0),
      billed_flats_count: Number(meta?.billed_flats_count ?? 0),
      occupied_flats_count: Number(meta?.occupied_flats_count ?? 0),
      total_flats_count: Number(meta?.total_flats_count ?? 0),
      prior_arrears_total: Number(meta?.prior_arrears_total ?? 0),
    },
    alerts: {
      pending_billing_count: Number(meta?.pending_billing_count ?? 0),
      unpaid_bills_count: Number(meta?.unpaid_bills_count ?? 0),
      partial_bills_count: Number(meta?.partial_bills_count ?? 0),
      expiring_leases_count: Number(meta?.expiring_leases_count ?? 0),
    },
    by_building: byBuilding,
    actionable_bills: actionable,
  })
})

export default dashboard
