import type { PaymentLedgerItem, PaymentSettings } from './api'

export interface BillWhatsAppData {
  billing_month: string
  building: string
  flat_number: string
  tenant_name: string
  tenant_phone: string
  prev_reading: number
  curr_reading: number
  unit_rate: number
  electricity_amount: number
  base_rent: number
  fixed_charges: number
  extra_charges: number
  extra_charges_note: string | null
  live_prior_arrears: number
  total_amount: number
  paid_amount: number
  grand_payable: number
}

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})
const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' })
const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function currency(amount: number): string {
  return currencyFormatter.format(Math.round(amount))
}

function number(value: number): string {
  return value.toLocaleString('en-IN', { maximumFractionDigits: 3 })
}

function month(value: string): string {
  return monthFormatter.format(new Date(`${value}-01T00:00:00`))
}

function date(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00`))
}

function whatsappUrl(phone: string, lines: string[]): string {
  return buildDirectWhatsAppUrl(phone, lines.join('\n'))
}

export function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  const lastTenDigits = digits.length >= 10 ? digits.slice(-10) : digits
  return `91${lastTenDigits}`
}

export function buildDirectWhatsAppUrl(phone: string, text?: string): string {
  const base = `https://wa.me/${normalizeWhatsAppPhone(phone)}`
  return text ? `${base}?text=${encodeURIComponent(text)}` : base
}

export function buildBillWhatsAppUrl(bill: BillWhatsAppData, settings: PaymentSettings): string {
  const units = Math.max(0, bill.curr_reading - bill.prev_reading)
  const lines = [
    `*Rent Bill — ${month(bill.billing_month)}*`,
    `${bill.building} • Flat ${bill.flat_number}`,
    `Tenant: ${bill.tenant_name}`,
    '',
    `Base Rent: ${currency(bill.base_rent)}`,
    `Electricity: ${number(bill.prev_reading)} → ${number(bill.curr_reading)} = ${number(units)} u × ${currency(bill.unit_rate)} = ${currency(bill.electricity_amount)}`,
  ]
  if (bill.fixed_charges > 0) lines.push(`Fixed Charges: ${currency(bill.fixed_charges)}`)
  if (bill.extra_charges > 0) {
    lines.push(`Extra Charges${bill.extra_charges_note ? ` (${bill.extra_charges_note})` : ''}: ${currency(bill.extra_charges)}`)
  }
  if (bill.live_prior_arrears > 0) lines.push(`Prior Arrears: ${currency(bill.live_prior_arrears)}`)
  lines.push('', `*Current Bill: ${currency(bill.total_amount)}*`)
  if (bill.paid_amount > 0) lines.push(`Paid: ${currency(bill.paid_amount)}`)
  lines.push(`*Total Payable: ${currency(bill.grand_payable)}*`)
  if (settings.upi_id.trim()) lines.push('', `UPI ID: ${settings.upi_id.trim()}`)
  lines.push('', `— ${settings.landlord_name}`)
  return whatsappUrl(bill.tenant_phone, lines)
}

export function buildReceiptWhatsAppUrl(bill: PaymentLedgerItem, settings: PaymentSettings): string {
  const lines = [
    `*Payment Receipt — ${month(bill.billing_month)}*`,
    `${bill.building} • Flat ${bill.flat_number}`,
    `Tenant: ${bill.tenant_name}`,
    '',
    `Amount Paid: ${currency(bill.paid_amount)}`,
  ]
  for (const payment of bill.payments) {
    lines.push(`• ${currency(payment.amount)} • ${payment.mode} • ${date(payment.paid_at)}${payment.note ? ` • ${payment.note}` : ''}`)
  }
  lines.push('')
  if (bill.grand_payable === 0) lines.push('*PAID IN FULL ✓*')
  else lines.push(`Remaining Balance: ${currency(bill.grand_payable)}`)
  lines.push('', `Received by ${settings.landlord_name}`)
  return whatsappUrl(bill.tenant_phone, lines)
}
