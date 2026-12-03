import { env, SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

const BASE_URL = 'https://flatledger.test'

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Promise<Response> {
  const headers = new Headers()
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  if (options.cookie) headers.set('cookie', options.cookie)
  return SELF.fetch(new Request(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }))
}

async function body<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>
}

function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie')
  if (!value) throw new Error('Expected a session cookie')
  return value.split(';', 1)[0]
}

async function createOccupiedFlat(
  cookie: string,
  input: { building: string; flatNumber: string; rent: number; water: number; maintenance: number; meter: number; tenant: string; phone: string },
) {
  const created = await request('/api/flats', {
    method: 'POST',
    cookie,
    body: {
      building: input.building,
      flat_number: input.flatNumber,
      base_rent: input.rent,
      water_charge: input.water,
      maintenance_charge: input.maintenance,
      last_meter_reading: input.meter,
    },
  })
  expect(created.status).toBe(201)
  const flat = (await body<{ flat: { id: number } }>(created)).flat
  const onboarded = await request(`/api/flats/${flat.id}/tenants`, {
    method: 'POST',
    cookie,
    body: {
      name: input.tenant,
      phone: input.phone,
      security_deposit: 20000,
      move_in_date: '2026-01-01',
      agreement_end_date: null,
      drive_doc_link: '',
    },
  })
  expect(onboarded.status).toBe(201)
  const tenant = (await body<{ tenant: { id: number } }>(onboarded)).tenant
  return { flat, tenant }
}

describe('Phase 3 monthly billing API', () => {
  it('keeps current charges separate from live arrears and enforces bill lifecycle rules', async () => {
    expect((await request('/api/billing/sheet?month=2026-10')).status).toBe(401)

    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '7391' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)

    const settings = await request('/api/settings', { cookie })
    expect(settings.status).toBe(200)
    expect(await body(settings)).toMatchObject({ landlord_name: 'Landlord', upi_id: '', default_unit_rate: 8 })

    const first = await createOccupiedFlat(cookie, {
      building: 'Billing A', flatNumber: '101', rent: 10000, water: 500,
      maintenance: 1000, meter: 100, tenant: 'Billing Tenant One', phone: '919111111111',
    })
    const second = await createOccupiedFlat(cookie, {
      building: 'Billing B', flatNumber: '201', rent: 12000, water: 300,
      maintenance: 700, meter: 200, tenant: 'Billing Tenant Two', phone: '919222222222',
    })

    const initialSheet = await request('/api/billing/sheet?month=2026-10', { cookie })
    expect(initialSheet.status).toBe(200)
    const initial = await body<{
      month: string
      default_unit_rate: number
      summary: Record<string, number>
      items: Array<{ flat_id: number; prev_reading: number; live_prior_arrears: number; existing_bill: unknown }>
    }>(initialSheet)
    expect(initial.month).toBe('2026-10')
    expect(initial.default_unit_rate).toBe(8)
    expect(initial.summary).toEqual({
      occupied_flats: 2,
      billed_count: 0,
      pending_generation_count: 2,
      total_billed_amount: 0,
      total_electricity_amount: 0,
    })
    expect(initial.items.map((item) => item.flat_id)).toEqual([first.flat.id, second.flat.id])
    expect(initial.items.map((item) => item.prev_reading)).toEqual([100, 200])
    expect(initial.items.every((item) => item.live_prior_arrears === 0 && item.existing_bill === null)).toBe(true)

    const duplicate = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: {
        billing_month: '2026-10',
        entries: [
          { flat_id: first.flat.id, curr_reading: 110 },
          { flat_id: first.flat.id, curr_reading: 111 },
        ],
      },
    })
    expect(duplicate.status).toBe(400)

    const octoberGeneration = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: {
        billing_month: '2026-10',
        entries: [
          { flat_id: first.flat.id, curr_reading: 110, extra_charges: 500, extra_charges_note: 'Plumber repair' },
          { flat_id: second.flat.id, curr_reading: 205 },
        ],
      },
    })
    expect(octoberGeneration.status).toBe(200)
    const october = await body<{
      generated_count: number
      bills: Array<{
        id: number
        flat_id: number
        electricity_amount: number
        fixed_charges: number
        extra_charges: number
        total_amount: number
        arrears: number
        live_prior_arrears: number
        grand_payable: number
      }>
    }>(octoberGeneration)
    expect(october.generated_count).toBe(2)
    expect(october.bills).toEqual([
      expect.objectContaining({
        flat_id: first.flat.id,
        electricity_amount: 80,
        fixed_charges: 1500,
        extra_charges: 500,
        total_amount: 12080,
        arrears: 0,
        live_prior_arrears: 0,
        grand_payable: 12080,
      }),
      expect.objectContaining({
        flat_id: second.flat.id,
        electricity_amount: 40,
        fixed_charges: 1000,
        extra_charges: 0,
        total_amount: 13040,
        arrears: 0,
        live_prior_arrears: 0,
        grand_payable: 13040,
      }),
    ])

    const meters = await env.DB.prepare(
      'SELECT id, last_meter_reading FROM flats WHERE id IN (?, ?) ORDER BY id',
    ).bind(first.flat.id, second.flat.id).all<{ id: number; last_meter_reading: number }>()
    expect(meters.results.map((row) => row.last_meter_reading)).toEqual([110, 205])

    const billedSheet = await request('/api/billing/sheet?month=2026-10', { cookie })
    expect(await body(billedSheet)).toMatchObject({
      summary: {
        occupied_flats: 2,
        billed_count: 2,
        pending_generation_count: 0,
        total_billed_amount: 25120,
        total_electricity_amount: 120,
      },
    })

    const novemberSheet = await request('/api/billing/sheet?month=2026-11', { cookie })
    const novemberBefore = await body<{
      items: Array<{ flat_id: number; prev_reading: number; live_prior_arrears: number }>
    }>(novemberSheet)
    expect(novemberBefore.items).toEqual([
      expect.objectContaining({ flat_id: first.flat.id, prev_reading: 110, live_prior_arrears: 12080 }),
      expect.objectContaining({ flat_id: second.flat.id, prev_reading: 205, live_prior_arrears: 13040 }),
    ])

    const lowerReading = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: { billing_month: '2026-11', entries: [{ flat_id: second.flat.id, curr_reading: 204 }] },
    })
    expect(lowerReading.status).toBe(400)
    expect(await body(lowerReading)).toMatchObject({ error: { code: 'INVALID_CURRENT_READING' } })

    const novemberGeneration = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: {
        billing_month: '2026-11',
        unit_rate: 10,
        entries: [{ flat_id: first.flat.id, curr_reading: 120 }],
      },
    })
    expect(novemberGeneration.status).toBe(200)
    const november = await body<{ bills: Array<{ id: number; total_amount: number; arrears: number; live_prior_arrears: number; grand_payable: number }> }>(novemberGeneration)
    expect(november.bills[0]).toMatchObject({
      total_amount: 11600,
      arrears: 12080,
      live_prior_arrears: 12080,
      grand_payable: 23680,
    })
    const novemberBillId = november.bills[0].id

    const decemberSheet = await request('/api/billing/sheet?month=2026-12', { cookie })
    const december = await body<{ items: Array<{ flat_id: number; live_prior_arrears: number }> }>(decemberSheet)
    expect(december.items.find((item) => item.flat_id === first.flat.id)?.live_prior_arrears).toBe(23680)

    const idempotentUpdate = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: {
        billing_month: '2026-11', unit_rate: 10,
        entries: [{ flat_id: first.flat.id, curr_reading: 120, extra_charges: 400, extra_charges_note: 'Gate repair' }],
      },
    })
    expect(idempotentUpdate.status).toBe(200)
    expect(await body(idempotentUpdate)).toMatchObject({
      generated_count: 1,
      bills: [expect.objectContaining({ id: novemberBillId, total_amount: 12000, paid_amount: 0 })],
    })

    const detailResponse = await request(`/api/flats/${first.flat.id}`, { cookie })
    expect(detailResponse.status).toBe(200)
    const detail = await body<{ recent_bills: Array<Record<string, unknown>> }>(detailResponse)
    expect(detail.recent_bills).toEqual([
      expect.objectContaining({ id: novemberBillId, billing_month: '2026-11', total_amount: 12000, arrears: 12080, status: 'UNPAID' }),
      expect.objectContaining({ billing_month: '2026-10', total_amount: 12080, status: 'UNPAID' }),
    ])

    await env.DB.prepare(
      "UPDATE bills SET paid_amount = 100, status = 'PARTIAL' WHERE id = ?",
    ).bind(novemberBillId).run()

    const overwritePaid = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: { billing_month: '2026-11', entries: [{ flat_id: first.flat.id, curr_reading: 121 }] },
    })
    expect(overwritePaid.status).toBe(409)
    expect(await body(overwritePaid)).toMatchObject({
      error: { message: 'Cannot overwrite a bill that already has recorded payments' },
    })

    const deletePaid = await request(`/api/billing/${novemberBillId}`, { method: 'DELETE', cookie })
    expect(deletePaid.status).toBe(409)

    const secondOctoberBill = october.bills.find((bill) => bill.flat_id === second.flat.id)!
    const deleteLatest = await request(`/api/billing/${secondOctoberBill.id}`, { method: 'DELETE', cookie })
    expect(deleteLatest.status).toBe(200)
    expect(await body(deleteLatest)).toEqual({ ok: true, restored_meter_reading: 200 })
    const restored = await env.DB.prepare('SELECT last_meter_reading FROM flats WHERE id = ?')
      .bind(second.flat.id).first<{ last_meter_reading: number }>()
    expect(restored?.last_meter_reading).toBe(200)
    expect(await env.DB.prepare('SELECT id FROM bills WHERE id = ?').bind(secondOctoberBill.id).first()).toBeNull()

    const invalidMonth = await request('/api/billing/sheet?month=2026-13', { cookie })
    expect(invalidMonth.status).toBe(400)
  })
})
