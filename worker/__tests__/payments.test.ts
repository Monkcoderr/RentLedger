import { env, SELF } from 'cloudflare:test'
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

async function occupiedFlat(cookie: string, building: string, flatNumber: string, meter: number, phone: string) {
  const created = await request('/api/flats', {
    method: 'POST', cookie,
    body: { building, flat_number: flatNumber, base_rent: 10000, water_charge: 500, maintenance_charge: 500, last_meter_reading: meter },
  })
  expect(created.status).toBe(201)
  const flat = (await json<{ flat: { id: number } }>(created)).flat
  const onboarded = await request(`/api/flats/${flat.id}/tenants`, {
    method: 'POST', cookie,
    body: { name: `${building} Tenant`, phone, security_deposit: 20000, move_in_date: '2026-01-01', agreement_end_date: null, drive_doc_link: '' },
  })
  expect(onboarded.status).toBe(201)
  return flat
}

describe('Phase 4 payments ledger API', () => {
  it('records partial/full payments, prevents overpayment, and atomically undoes payments', async () => {
    expect((await request('/api/payments?month=2026-12')).status).toBe(401)
    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '8642' } })
    expect(setup.status).toBe(201)
    const cookie = cookieFrom(setup)

    const first = await occupiedFlat(cookie, 'Payments A', '101', 100, '9876543210')
    const second = await occupiedFlat(cookie, 'Payments B', '201', 200, '919876543211')

    const prior = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: { billing_month: '2026-11', unit_rate: 8, entries: [{ flat_id: first.id, curr_reading: 110 }] },
    })
    expect(prior.status).toBe(200)
    const priorBill = (await json<{ bills: Array<{ total_amount: number }> }>(prior)).bills[0]
    expect(priorBill.total_amount).toBe(11080)

    const current = await request('/api/billing/generate', {
      method: 'POST', cookie,
      body: {
        billing_month: '2026-12', unit_rate: 8,
        entries: [
          { flat_id: first.id, curr_reading: 120, extra_charges: 200, extra_charges_note: 'Repair' },
          { flat_id: second.id, curr_reading: 205 },
        ],
      },
    })
    expect(current.status).toBe(200)
    const generated = await json<{ bills: Array<{ id: number; flat_id: number; total_amount: number }> }>(current)
    const firstBill = generated.bills.find((bill) => bill.flat_id === first.id)!
    const secondBill = generated.bills.find((bill) => bill.flat_id === second.id)!
    expect(firstBill.total_amount).toBe(11280)
    expect(secondBill.total_amount).toBe(11040)

    const initial = await request('/api/payments?month=2026-12&status=ALL', { cookie })
    expect(initial.status).toBe(200)
    const initialLedger = await json<{
      summary: Record<string, number>
      items: Array<{ id: number; live_prior_arrears: number; grand_payable: number; payments: unknown[] }>
    }>(initial)
    expect(initialLedger.summary).toEqual({
      expected_amount: 22320,
      collected_amount: 0,
      pending_amount: 22320,
      total_bills: 2,
      paid_count: 0,
      partial_count: 0,
      unpaid_count: 2,
    })
    expect(initialLedger.items.find((bill) => bill.id === firstBill.id)).toMatchObject({
      live_prior_arrears: 11080,
      grand_payable: 22360,
      payments: [],
    })

    const zero = await request('/api/payments', {
      method: 'POST', cookie,
      body: { bill_id: firstBill.id, amount: 0, mode: 'UPI', paid_at: '2026-12-10' },
    })
    expect(zero.status).toBe(400)

    const overpay = await request('/api/payments', {
      method: 'POST', cookie,
      body: { bill_id: firstBill.id, amount: firstBill.total_amount + 1, mode: 'UPI', paid_at: '2026-12-10' },
    })
    expect(overpay.status).toBe(409)
    expect(await json(overpay)).toMatchObject({ error: { code: 'PAYMENT_EXCEEDS_BALANCE', remaining_balance: firstBill.total_amount } })

    const partial = await request('/api/payments', {
      method: 'POST', cookie,
      body: { bill_id: firstBill.id, amount: 1000, mode: 'UPI', paid_at: '2026-12-10', note: 'UPI-ONE' },
    })
    expect(partial.status).toBe(201)
    const partialBody = await json<{
      payment: { id: number; amount: number }
      bill: { paid_amount: number; balance_due: number; status: string }
    }>(partial)
    expect(partialBody.bill).toEqual({ id: firstBill.id, total_amount: 11280, paid_amount: 1000, balance_due: 10280, status: 'PARTIAL' })

    const partialFilter = await request('/api/payments?month=2026-12&status=PARTIAL', { cookie })
    const partialLedger = await json<{
      summary: Record<string, number>
      items: Array<{ id: number; status: string; payments: Array<{ id: number }> }>
    }>(partialFilter)
    expect(partialLedger.items).toEqual([expect.objectContaining({ id: firstBill.id, status: 'PARTIAL' })])
    expect(partialLedger.summary).toEqual({
      expected_amount: 22320,
      collected_amount: 1000,
      pending_amount: 21320,
      total_bills: 2,
      paid_count: 0,
      partial_count: 1,
      unpaid_count: 1,
    })

    const remaining = 10280
    const [doubleOne, doubleTwo] = await Promise.all([
      request('/api/payments', { method: 'POST', cookie, body: { bill_id: firstBill.id, amount: remaining, mode: 'BANK', paid_at: '2026-12-11', note: 'UTR-A' } }),
      request('/api/payments', { method: 'POST', cookie, body: { bill_id: firstBill.id, amount: remaining, mode: 'BANK', paid_at: '2026-12-11', note: 'UTR-B' } }),
    ])
    expect([doubleOne.status, doubleTwo.status].sort()).toEqual([201, 409])
    const successfulFull = doubleOne.status === 201 ? doubleOne : doubleTwo
    const rejectedFull = doubleOne.status === 409 ? doubleOne : doubleTwo
    const fullBody = await json<{ payment: { id: number }; bill: { paid_amount: number; balance_due: number; status: string } }>(successfulFull)
    expect(fullBody.bill).toMatchObject({ paid_amount: 11280, balance_due: 0, status: 'PAID' })
    expect(await json(rejectedFull)).toMatchObject({ error: { code: 'PAYMENT_EXCEEDS_BALANCE', remaining_balance: 0 } })

    const paidRow = await env.DB.prepare('SELECT paid_amount, status FROM bills WHERE id = ?')
      .bind(firstBill.id).first<{ paid_amount: number; status: string }>()
    expect(paidRow).toEqual({ paid_amount: 11280, status: 'PAID' })
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM payments WHERE bill_id = ?').bind(firstBill.id).first<{ count: number }>()).toEqual({ count: 2 })

    const undoFull = await request(`/api/payments/${fullBody.payment.id}`, { method: 'DELETE', cookie })
    expect(undoFull.status).toBe(200)
    expect(await json(undoFull)).toMatchObject({ bill: { paid_amount: 1000, balance_due: 10280, status: 'PARTIAL' } })

    const undoOnly = await request(`/api/payments/${partialBody.payment.id}`, { method: 'DELETE', cookie })
    expect(undoOnly.status).toBe(200)
    expect(await json(undoOnly)).toMatchObject({ bill: { paid_amount: 0, balance_due: 11280, status: 'UNPAID' } })

    const deleteUnlockedBill = await request(`/api/billing/${firstBill.id}`, { method: 'DELETE', cookie })
    expect(deleteUnlockedBill.status).toBe(200)
    expect(await env.DB.prepare('SELECT id FROM bills WHERE id = ?').bind(firstBill.id).first()).toBeNull()

    const missingPayment = await request('/api/payments/999999', { method: 'DELETE', cookie })
    expect(missingPayment.status).toBe(404)
    const invalidFilter = await request('/api/payments?month=2026-12&status=OVERDUE', { cookie })
    expect(invalidFilter.status).toBe(400)
    expect(secondBill.id).toBeGreaterThan(0)
  })
})
