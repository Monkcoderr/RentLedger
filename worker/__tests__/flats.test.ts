import { env, SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { PBKDF2_ITERATIONS } from '../lib/crypto'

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
  if (!value) throw new Error('Expected session cookie')
  return value.split(';', 1)[0]
}

describe('Phase 2 flats and tenants API', () => {
  it('uses a workerd-safe PBKDF2 iteration count', () => {
    expect(PBKDF2_ITERATIONS).toBe(100_000)
    expect(PBKDF2_ITERATIONS).toBeLessThanOrEqual(100_000)
  })

  it('runs protected flat CRUD, tenant onboarding, and exact move-out settlement', async () => {
    expect((await request('/api/flats')).status).toBe(401)
    expect((await request('/api/settings')).status).toBe(401)

    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '4826' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)

    const settings = await request('/api/settings', { cookie })
    expect(settings.status).toBe(200)
    expect(await body(settings)).toMatchObject({ default_unit_rate: 8 })

    const createB = await request('/api/flats', {
      method: 'POST', cookie,
      body: { building: 'Building B', flat_number: '201', base_rent: 18000, water_charge: 500, maintenance_charge: 1000, last_meter_reading: 50 },
    })
    expect(createB.status).toBe(201)
    const flatB = (await body<{ flat: { id: number } }>(createB)).flat

    const createA102 = await request('/api/flats', {
      method: 'POST', cookie,
      body: { building: 'Building A', flat_number: '102', base_rent: 16000, water_charge: 400, maintenance_charge: 900, last_meter_reading: 25 },
    })
    const flatA102 = (await body<{ flat: { id: number } }>(createA102)).flat

    const createA101 = await request('/api/flats', {
      method: 'POST', cookie,
      body: { building: 'Building A', flat_number: '101', base_rent: 15000, water_charge: 400, maintenance_charge: 900, last_meter_reading: 100 },
    })
    expect(createA101.status).toBe(201)
    const flatA101 = (await body<{ flat: { id: number } }>(createA101)).flat

    const duplicate = await request('/api/flats', {
      method: 'POST', cookie,
      body: { building: 'Building A', flat_number: '101', base_rent: 1 },
    })
    expect(duplicate.status).toBe(409)
    expect(await body(duplicate)).toMatchObject({ error: { message: 'Flat already exists in this building' } })

    const invalidMoney = await request('/api/flats', {
      method: 'POST', cookie,
      body: { building: 'Building C', flat_number: '1', base_rent: 20.5 },
    })
    expect(invalidMoney.status).toBe(400)

    const list = await request('/api/flats', { cookie })
    expect(list.status).toBe(200)
    const listed = await body<{
      flats: Array<{ id: number; building: string; flat_number: string; status: string }>
      summary: { totalFlats: number; occupiedCount: number; vacantCount: number; buildings: string[] }
    }>(list)
    expect(listed.flats.map((flat) => `${flat.building}:${flat.flat_number}`)).toEqual([
      'Building A:101', 'Building A:102', 'Building B:201',
    ])
    expect(listed.summary).toEqual({
      totalFlats: 3,
      occupiedCount: 0,
      vacantCount: 3,
      buildings: ['Building A', 'Building B'],
    })

    const updated = await request(`/api/flats/${flatA101.id}`, {
      method: 'PATCH', cookie,
      body: { base_rent: 15500, maintenance_charge: 950 },
    })
    expect(updated.status).toBe(200)
    expect(await body(updated)).toMatchObject({ flat: { base_rent: 15500, maintenance_charge: 950 } })

    const duplicateUpdate = await request(`/api/flats/${flatB.id}`, {
      method: 'PATCH', cookie,
      body: { building: 'Building A', flat_number: '101' },
    })
    expect(duplicateUpdate.status).toBe(409)

    const deleteVacant = await request(`/api/flats/${flatB.id}`, { method: 'DELETE', cookie })
    expect(deleteVacant.status).toBe(200)
    expect((await request(`/api/flats/${flatB.id}`, { cookie })).status).toBe(404)

    const unsafeLink = await request(`/api/flats/${flatA102.id}/tenants`, {
      method: 'POST', cookie,
      body: { name: 'Unsafe Link', phone: '9876543210', security_deposit: 10000, move_in_date: '2026-01-01', agreement_end_date: null, drive_doc_link: 'javascript:alert(1)' },
    })
    expect(unsafeLink.status).toBe(400)

    const onboard = await request(`/api/flats/${flatA101.id}/tenants`, {
      method: 'POST', cookie,
      body: { name: 'Anita Sharma', phone: '9876543210', security_deposit: 20000, move_in_date: '2026-01-10', agreement_end_date: '2026-12-31', drive_doc_link: 'https://drive.google.com/document/d/test' },
    })
    expect(onboard.status).toBe(201)
    const tenant = (await body<{ tenant: { id: number } }>(onboard)).tenant

    const occupiedDetail = await request(`/api/flats/${flatA101.id}`, { cookie })
    expect(await body(occupiedDetail)).toMatchObject({
      flat: { status: 'OCCUPIED', active_tenant: { id: tenant.id, name: 'Anita Sharma' } },
    })

    const doubleOnboard = await request(`/api/flats/${flatA101.id}/tenants`, {
      method: 'POST', cookie,
      body: { name: 'Second Tenant', phone: '9999999999', security_deposit: 1000, move_in_date: '2026-02-01', agreement_end_date: null, drive_doc_link: '' },
    })
    expect(doubleOnboard.status).toBe(409)

    const deleteOccupied = await request(`/api/flats/${flatA101.id}`, { method: 'DELETE', cookie })
    expect(deleteOccupied.status).toBe(409)

    const editTenant = await request(`/api/tenants/${tenant.id}`, {
      method: 'PATCH', cookie,
      body: { phone: '9876543211', security_deposit: 25000, agreement_end_date: null, drive_doc_link: '' },
    })
    expect(editTenant.status).toBe(200)
    expect(await body(editTenant)).toMatchObject({ tenant: { phone: '9876543211', security_deposit: 25000, drive_doc_link: null } })

    const invalidReading = await request(`/api/flats/${flatA101.id}/move-out`, {
      method: 'POST', cookie,
      body: { move_out_date: '2026-11-30', final_meter_reading: 99, unit_rate: 8, prorated_rent: 5000, deductions: 1000 },
    })
    expect(invalidReading.status).toBe(400)

    const unsafeSettlementRange = await request(`/api/flats/${flatA101.id}/move-out`, {
      method: 'POST', cookie,
      body: { move_out_date: '2026-11-30', final_meter_reading: 1e308, unit_rate: 1e308, prorated_rent: 5000, deductions: 1000 },
    })
    expect(unsafeSettlementRange.status).toBe(400)
    expect(await body(unsafeSettlementRange)).toMatchObject({ error: { code: 'SETTLEMENT_OUT_OF_RANGE' } })

    const moveOut = await request(`/api/flats/${flatA101.id}/move-out`, {
      method: 'POST', cookie,
      body: { move_out_date: '2026-11-30', final_meter_reading: 112.5, unit_rate: 8, prorated_rent: 5000, deductions: 1000, notes: 'Final settlement' },
    })
    expect(moveOut.status).toBe(200)
    expect(await body(moveOut)).toEqual({
      settlement: {
        flat_id: flatA101.id,
        tenant_id: tenant.id,
        tenant_name: 'Anita Sharma',
        tenant_phone: '9876543211',
        move_out_date: '2026-11-30',
        previous_meter_reading: 100,
        final_meter_reading: 112.5,
        units_consumed: 12.5,
        unit_rate: 8,
        electricity_cost: 100,
        prorated_rent: 5000,
        deductions: 1000,
        total_dues: 6100,
        security_deposit: 25000,
        net_settlement: 18900,
        refund_amount: 18900,
        balance_owed: 0,
        notes: 'Final settlement',
      },
    })

    const vacantDetail = await request(`/api/flats/${flatA101.id}`, { cookie })
    const detail = await body<{
      flat: { status: string; last_meter_reading: number; active_tenant: unknown }
      past_tenants: Array<{ id: number; is_active: boolean; move_out_date: string }>
      recent_bills: unknown[]
    }>(vacantDetail)
    expect(detail.flat).toMatchObject({ status: 'VACANT', last_meter_reading: 112.5, active_tenant: null })
    expect(detail.past_tenants).toEqual([
      expect.objectContaining({ id: tenant.id, is_active: false, move_out_date: '2026-11-30' }),
    ])
    expect(detail.recent_bills).toEqual([])

    await env.DB.prepare(
      `INSERT INTO bills (
        flat_id, tenant_id, billing_month, prev_reading, curr_reading, unit_rate,
        electricity_amount, base_rent, total_amount, created_at
      ) VALUES (?, ?, '2026-11', 100, 112.5, 8, 100, 15500, 15600, ?)`,
    ).bind(flatA101.id, tenant.id, new Date().toISOString()).run()
    const deleteWithBill = await request(`/api/flats/${flatA101.id}`, { method: 'DELETE', cookie })
    expect(deleteWithBill.status).toBe(409)
    expect(await body(deleteWithBill)).toMatchObject({ error: { code: 'FLAT_HAS_BILLS' } })
  })
})
