import { describe, expect, it } from 'vitest'
import type { PaymentLedgerItem } from '../api'
import { buildBillWhatsAppUrl, buildDirectWhatsAppUrl, buildReceiptWhatsAppUrl, normalizeWhatsAppPhone } from '../whatsapp'

function bill(overrides: Partial<PaymentLedgerItem> = {}): PaymentLedgerItem {
  return {
    id: 4,
    flat_id: 2,
    tenant_id: 3,
    billing_month: '2026-12',
    prev_reading: 100,
    curr_reading: 125,
    unit_rate: 8,
    electricity_amount: 200,
    base_rent: 10000,
    fixed_charges: 1000,
    extra_charges: 500,
    extra_charges_note: 'Plumber repair',
    arrears: 2000,
    total_amount: 11700,
    paid_amount: 2000,
    status: 'PARTIAL',
    created_at: '2026-12-01T00:00:00.000Z',
    balance_due: 9700,
    live_prior_arrears: 2000,
    grand_payable: 11700,
    building: 'Building A',
    flat_number: '101',
    water_charge: 500,
    maintenance_charge: 500,
    tenant_name: 'Anita Sharma',
    tenant_phone: '98765 43210',
    tenant_move_in_date: '2026-01-04',
    payments: [{ id: 9, bill_id: 4, amount: 2000, mode: 'UPI', paid_at: '2026-12-10', note: 'UPI123', created_at: '2026-12-10T10:00:00.000Z' }],
    ...overrides,
  }
}

function message(url: string): string {
  return decodeURIComponent(new URL(url).searchParams.get('text') ?? '')
}

describe('WhatsApp formatting', () => {
  it('normalizes every supported format to an India-only number', () => {
    expect(normalizeWhatsAppPhone('8579826280')).toBe('918579826280')
    expect(normalizeWhatsAppPhone('08579826280')).toBe('918579826280')
    expect(normalizeWhatsAppPhone('+91 85798 26280')).toBe('918579826280')
    expect(normalizeWhatsAppPhone('91-98765-43210')).toBe('919876543210')
    const direct = new URL(buildDirectWhatsAppUrl('08579826280', 'Hello tenant'))
    expect(direct.hostname).toBe(['wa', 'me'].join('.'))
    expect(direct.pathname).toBe('/918579826280')
    expect(direct.searchParams.get('text')).toBe('Hello tenant')
  })

  it('formats an itemized rent bill with arrears and UPI details', () => {
    const url = buildBillWhatsAppUrl(bill(), { landlord_name: 'Raj Kumar', upi_id: 'raj@upi' })
    const parsedUrl = new URL(url)
    expect(parsedUrl.hostname).toBe(['wa', 'me'].join('.'))
    expect(parsedUrl.pathname).toBe('/919876543210')
    const text = message(url)
    expect(text).toContain('*Rent Bill — December 2026*')
    expect(text).toContain('Building A • Flat 101')
    expect(text).toContain('Electricity: 100 → 125 = 25 u × ₹8 = ₹200')
    expect(text).toContain('Extra Charges (Plumber repair): ₹500')
    expect(text).toContain('Prior Arrears: ₹2,000')
    expect(text).toContain('*Current Bill: ₹11,700*')
    expect(text).toContain('*Total Payable: ₹11,700*')
    expect(text).toContain('UPI ID: raj@upi')
    expect(text).toContain('— Raj Kumar')
  })

  it('omits optional bill lines and formats paid receipts', () => {
    const paid = bill({
      extra_charges: 0,
      extra_charges_note: null,
      live_prior_arrears: 0,
      paid_amount: 11700,
      balance_due: 0,
      grand_payable: 0,
      status: 'PAID',
      tenant_phone: '+91 98765 43210',
    })
    const billText = message(buildBillWhatsAppUrl(paid, { landlord_name: 'Owner', upi_id: '' }))
    expect(billText).not.toContain('Extra Charges')
    expect(billText).not.toContain('Prior Arrears')
    expect(billText).not.toContain('UPI ID')

    const receiptText = message(buildReceiptWhatsAppUrl(paid, { landlord_name: 'Owner', upi_id: '' }))
    expect(receiptText).toContain('*Payment Receipt — December 2026*')
    expect(receiptText).toContain('Amount Paid: ₹11,700')
    expect(receiptText).toContain('₹2,000 • UPI • 10 Dec 2026 • UPI123')
    expect(receiptText).toContain('*PAID IN FULL ✓*')
    expect(receiptText).toContain('Received by Owner')
  })
})
