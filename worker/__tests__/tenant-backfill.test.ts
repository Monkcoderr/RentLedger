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

async function json<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>
}

function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie')
  if (!value) throw new Error('Expected a session cookie')
  return value.split(';', 1)[0]
}

function currentMonthInIst(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}`
}

function shiftMonth(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, value - 1 + offset, 1))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

async function createFlat(cookie: string, flatNumber: string): Promise<number> {
  const response = await request('/api/flats', {
    method: 'POST',
    cookie,
    body: {
      building: 'Backfill Building',
      flat_number: flatNumber,
      base_rent: 10000,
      water_charge: 500,
      maintenance_charge: 700,
      last_meter_reading: 321,
    },
  })
  expect(response.status).toBe(201)
  return (await json<{ flat: { id: number } }>(response)).flat.id
}

describe('Old tenant past rent backfill', () => {
  it('creates paid, partial, and unpaid rent months atomically and feeds live arrears', async () => {
    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '8642' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)
    const flatId = await createFlat(cookie, '301')
    const currentMonth = currentMonthInIst()
    const firstMonth = shiftMonth(currentMonth, -3)
    const secondMonth = shiftMonth(currentMonth, -2)
    const thirdMonth = shiftMonth(currentMonth, -1)

    const onboard = await request(`/api/flats/${flatId}/tenants`, {
      method: 'POST',
      cookie,
      body: {
        name: 'Existing Tenant',
        phone: '919876543210',
        security_deposit: 25000,
        move_in_date: `${firstMonth}-15`,
        agreement_end_date: null,
        drive_doc_link: '',
        historical_months: [
          { billing_month: firstMonth, status: 'PAID' },
          { billing_month: secondMonth, status: 'PARTIAL', paid_amount: 4000, rent_amount: 12000 },
          { billing_month: thirdMonth, status: 'UNPAID' },
        ],
      },
    })
    expect(onboard.status).toBe(201)
    const result = await json<{
      tenant: { id: number }
      historical_bills: Array<Record<string, unknown>>
    }>(onboard)
    expect(result.historical_bills).toEqual([
      expect.objectContaining({
        billing_month: firstMonth,
        total_amount: 10000,
        paid_amount: 10000,
        arrears: 0,
        status: 'PAID',
        prev_reading: 321,
        curr_reading: 321,
        electricity_amount: 0,
      }),
      expect.objectContaining({
        billing_month: secondMonth,
        total_amount: 12000,
        paid_amount: 4000,
        arrears: 0,
        status: 'PARTIAL',
      }),
      expect.objectContaining({
        billing_month: thirdMonth,
        total_amount: 10000,
        paid_amount: 0,
        arrears: 8000,
        status: 'UNPAID',
      }),
    ])

    const payments = await env.DB.prepare(
      `SELECT p.amount, p.mode, p.paid_at, p.note, b.billing_month
       FROM payments p JOIN bills b ON b.id = p.bill_id
       WHERE b.tenant_id = ? ORDER BY b.billing_month`,
    ).bind(result.tenant.id).all<{
      amount: number
      mode: string
      paid_at: string
      note: string
      billing_month: string
    }>()
    expect(payments.results).toEqual([
      expect.objectContaining({ amount: 10000, mode: 'CASH', paid_at: `${firstMonth}-15`, billing_month: firstMonth }),
      expect.objectContaining({ amount: 4000, mode: 'CASH', paid_at: `${secondMonth}-15`, billing_month: secondMonth }),
    ])

    const sheet = await request(`/api/billing/sheet?month=${currentMonth}`, { cookie })
    expect(sheet.status).toBe(200)
    expect(await json(sheet)).toMatchObject({
      items: [expect.objectContaining({
        flat_id: flatId,
        due_date: `${currentMonth}-15`,
        prev_reading: 321,
        live_prior_arrears: 18000,
        grand_payable: 18000,
      })],
    })

    const invalidFlatId = await createFlat(cookie, '302')
    const invalid = await request(`/api/flats/${invalidFlatId}/tenants`, {
      method: 'POST',
      cookie,
      body: {
        name: 'Invalid History',
        phone: '919999999999',
        security_deposit: 0,
        move_in_date: `${firstMonth}-01`,
        agreement_end_date: null,
        drive_doc_link: '',
        historical_months: [
          { billing_month: firstMonth, status: 'PARTIAL', paid_amount: 10000 },
        ],
      },
    })
    expect(invalid.status).toBe(400)
    expect(await json(invalid)).toMatchObject({ error: { code: 'INVALID_PARTIAL_AMOUNT' } })

    const invalidState = await env.DB.prepare(
      `SELECT f.status,
              (SELECT COUNT(*) FROM tenants t WHERE t.flat_id = f.id) AS tenant_count,
              (SELECT COUNT(*) FROM bills b WHERE b.flat_id = f.id) AS bill_count
       FROM flats f WHERE f.id = ?`,
    ).bind(invalidFlatId).first<{ status: string; tenant_count: number; bill_count: number }>()
    expect(invalidState).toEqual({ status: 'VACANT', tenant_count: 0, bill_count: 0 })
  })
})
