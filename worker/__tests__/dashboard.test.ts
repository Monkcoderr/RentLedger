import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

const BASE_URL = 'https://flatledger.test'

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

async function json<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>
}

function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie')
  if (!value) throw new Error('Expected session cookie')
  return value.split(';', 1)[0]
}

function dateFromToday(days: number): string {
  const value = new Date()
  value.setDate(value.getDate() + days)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

async function createFlat(cookie: string, input: { building: string; flat: string; meter: number; occupied: boolean; agreement?: string | null }) {
  const created = await request('/api/flats', {
    method: 'POST', cookie,
    body: { building: input.building, flat_number: input.flat, base_rent: 10000, water_charge: 500, maintenance_charge: 500, last_meter_reading: input.meter },
  })
  expect(created.status).toBe(201)
  const flat = (await json<{ flat: { id: number } }>(created)).flat
  if (input.occupied) {
    const onboarded = await request(`/api/flats/${flat.id}/tenants`, {
      method: 'POST', cookie,
      body: {
        name: `${input.building} ${input.flat} Tenant`,
        phone: `91987654${input.flat.padStart(4, '0')}`.slice(0, 12),
        security_deposit: 20000,
        move_in_date: '2026-01-01',
        agreement_end_date: input.agreement ?? null,
        drive_doc_link: '',
      },
    })
    expect(onboarded.status).toBe(201)
  }
  return flat
}

describe('Phase 5 dashboard API', () => {
  it('returns zero-safe, filtered dashboard aggregations without double-counting arrears', async () => {
    expect((await request('/api/dashboard?month=2026-12')).status).toBe(401)
    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '9753' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)

    const empty = await request('/api/dashboard?month=2026-12', { cookie })
    expect(empty.status).toBe(200)
    expect(await json(empty)).toMatchObject({
      buildings: [],
      hero: {
        expected_amount: 0, collected_amount: 0, pending_amount: 0,
        collection_percent: 0, electricity_amount: 0, billed_flats_count: 0,
        occupied_flats_count: 0, total_flats_count: 0, prior_arrears_total: 0,
      },
      alerts: { pending_billing_count: 0, unpaid_bills_count: 0, partial_bills_count: 0, expiring_leases_count: 0 },
      by_building: [],
      actionable_bills: [],
    })

    const a101 = await createFlat(cookie, { building: 'Dashboard A', flat: '101', meter: 100, occupied: true, agreement: dateFromToday(10) })
    await createFlat(cookie, { building: 'Dashboard A', flat: '102', meter: 0, occupied: false })
    const b201 = await createFlat(cookie, { building: 'Dashboard B', flat: '201', meter: 200, occupied: true, agreement: dateFromToday(60) })
    await createFlat(cookie, { building: 'Dashboard B', flat: '202', meter: 300, occupied: true, agreement: null })

    const prior = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: { billing_month: '2026-11', unit_rate: 8, entries: [{ flat_id: a101.id, curr_reading: 110 }] },
    })
    expect(prior.status).toBe(200)

    const current = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: { billing_month: '2026-12', unit_rate: 8, entries: [{ flat_id: a101.id, curr_reading: 120 }, { flat_id: b201.id, curr_reading: 205 }] },
    })
    expect(current.status).toBe(200)
    const bills = (await json<{ bills: Array<{ id: number; flat_id: number }> }>(current)).bills
    const aBill = bills.find((bill) => bill.flat_id === a101.id)!
    const payment = await request('/api/payments', {
      method: 'POST', cookie,
      body: { bill_id: aBill.id, amount: 1000, mode: 'UPI', paid_at: '2026-12-10' },
    })
    expect(payment.status).toBe(201)

    const allResponse = await request('/api/dashboard?month=2026-12&building=ALL&status=ALL', { cookie })
    expect(allResponse.status).toBe(200)
    const all = await json<{
      buildings: string[]
      hero: Record<string, number>
      alerts: Record<string, number>
      by_building: Array<Record<string, number | string>>
      actionable_bills: Array<{ flat_id: number; status: string; live_prior_arrears: number; balance_due: number }>
    }>(allResponse)
    expect(all.buildings).toEqual(['Dashboard A', 'Dashboard B'])
    expect(all.hero).toEqual({
      expected_amount: 22120,
      collected_amount: 1000,
      pending_amount: 21120,
      collection_percent: 5,
      electricity_amount: 120,
      billed_flats_count: 2,
      occupied_flats_count: 3,
      total_flats_count: 4,
      prior_arrears_total: 11080,
    })
    expect(all.alerts).toEqual({
      pending_billing_count: 1,
      unpaid_bills_count: 1,
      partial_bills_count: 1,
      expiring_leases_count: 1,
    })
    expect(all.by_building).toEqual([
      {
        building: 'Dashboard A', total_flats: 2, occupied_flats: 1,
        expected_amount: 11080, collected_amount: 1000, pending_amount: 10080, collection_percent: 9,
      },
      {
        building: 'Dashboard B', total_flats: 2, occupied_flats: 2,
        expected_amount: 11040, collected_amount: 0, pending_amount: 11040, collection_percent: 0,
      },
    ])
    expect(all.actionable_bills.map((bill) => bill.status)).toEqual(['UNPAID', 'PARTIAL'])
    expect(all.actionable_bills.find((bill) => bill.flat_id === a101.id)).toMatchObject({
      balance_due: 10080,
      live_prior_arrears: 11080,
    })

    const buildingResponse = await request('/api/dashboard?month=2026-12&building=Dashboard%20A&status=PARTIAL', { cookie })
    const filtered = await json<{
      buildings: string[]
      hero: Record<string, number>
      alerts: Record<string, number>
      actionable_bills: Array<{ flat_id: number; status: string }>
    }>(buildingResponse)
    expect(filtered.buildings).toEqual(['Dashboard A', 'Dashboard B'])
    expect(filtered.hero).toMatchObject({
      expected_amount: 11080,
      collected_amount: 1000,
      pending_amount: 10080,
      collection_percent: 9,
      occupied_flats_count: 1,
      total_flats_count: 2,
      prior_arrears_total: 11080,
    })
    expect(filtered.alerts).toMatchObject({ pending_billing_count: 0, unpaid_bills_count: 0, partial_bills_count: 1, expiring_leases_count: 1 })
    expect(filtered.actionable_bills).toEqual([expect.objectContaining({ flat_id: a101.id, status: 'PARTIAL' })])

    const unpaidOnly = await request('/api/dashboard?month=2026-12&status=UNPAID', { cookie })
    const unpaid = await json<{ actionable_bills: Array<{ flat_id: number; status: string }> }>(unpaidOnly)
    expect(unpaid.actionable_bills).toEqual([expect.objectContaining({ flat_id: b201.id, status: 'UNPAID' })])

    expect((await request('/api/dashboard?month=2026-13', { cookie })).status).toBe(400)
    expect((await request('/api/dashboard?month=2026-12&status=OVERDUE', { cookie })).status).toBe(400)
  })
})
