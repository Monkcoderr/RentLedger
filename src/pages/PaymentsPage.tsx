import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, CreditCard, MessageCircle, ReceiptText, RotateCw, WalletCards } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PaymentSheet } from '../components/payments/PaymentSheet'
import { ReceiptModal } from '../components/payments/ReceiptModal'
import { Currency } from '../components/ui/Currency'
import { EmptyState } from '../components/ui/PageScaffold'
import { api, type PaymentLedgerItem } from '../lib/api'
import { monthlyDueLabel } from '../lib/due-date'
import { buildBillWhatsAppUrl, buildReceiptWhatsAppUrl } from '../lib/whatsapp'

type StatusFilter = 'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID'

function localMonth(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function validMonth(value: string | null): value is string {
  return Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value))
}

function validStatus(value: string | null): value is StatusFilter {
  return value === 'ALL' || value === 'UNPAID' || value === 'PARTIAL' || value === 'PAID'
}

function shiftMonth(month: string, offset: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const value = new Date(year, monthNumber - 1 + offset, 1)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' })
    .format(new Date(`${month}-01T00:00:00`))
}

function Chip({ active, count, label, onClick }: { active: boolean; count: number; label: string; onClick: () => void }) {
  return <button className={`flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-bold ${active ? 'border-primary bg-primary text-app-bg' : 'border-app-border bg-surface text-secondary'}`} onClick={onClick} type="button"><span>{label}</span><span className={`rounded-full px-1.5 py-0.5 text-[0.62rem] ${active ? 'bg-app-bg/15' : 'bg-app-bg'}`}>{count}</span></button>
}

function statusStyle(status: PaymentLedgerItem['status']): string {
  if (status === 'PAID') return 'bg-emerald-500/12 text-emerald-500'
  if (status === 'PARTIAL') return 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
  return 'bg-red-500/10 text-red-500'
}

export function PaymentsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const statusParam = searchParams.get('status')
  const [month, setMonth] = useState(() => validMonth(searchParams.get('month')) ? searchParams.get('month')! : localMonth())
  const [status, setStatus] = useState<StatusFilter>(() => validStatus(statusParam) ? statusParam : 'ALL')
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null)
  const [receiptBill, setReceiptBill] = useState<PaymentLedgerItem | null>(null)
  const query = useQuery({
    queryKey: ['payments', month, status],
    queryFn: () => api.listPayments(month, status),
  })
  const summary = query.data?.summary
  const selectedBill = query.data?.items.find((item) => item.id === selectedBillId) ?? null

  function changeMonth(offset: number) {
    const next = shiftMonth(month, offset)
    setMonth(next)
    setSearchParams({ month: next, ...(status === 'ALL' ? {} : { status }) }, { replace: true })
    setSelectedBillId(null)
  }

  const counts: Record<StatusFilter, number> = {
    ALL: summary?.total_bills ?? 0,
    UNPAID: summary?.unpaid_count ?? 0,
    PARTIAL: summary?.partial_count ?? 0,
    PAID: summary?.paid_count ?? 0,
  }

  return (
    <div>
      <header><p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Collections</p><h1 className="font-display mt-2 text-[2rem] font-bold tracking-[-0.05em]">Payments</h1><p className="mt-1 text-sm text-secondary">Track partial and full collections against each bill.</p></header>

      <section aria-label="Payment month" className="mt-6 flex justify-center">
        <div className="flex h-11 items-center rounded-full border border-app-border bg-surface p-1 shadow-sm"><button aria-label="Previous month" className="grid size-9 place-items-center rounded-full text-secondary" onClick={() => changeMonth(-1)} type="button"><ChevronLeft size={19} /></button><span className="min-w-28 px-2 text-center font-display text-sm font-bold">{monthLabel(month)}</span><button aria-label="Next month" className="grid size-9 place-items-center rounded-full text-secondary" onClick={() => changeMonth(1)} type="button"><ChevronRight size={19} /></button></div>
      </section>

      {query.isLoading ? <div className="mt-6 space-y-4" role="status"><div className="h-20 animate-pulse rounded-3xl bg-surface" /><div className="h-10 animate-pulse rounded-full bg-surface" /><div className="h-64 animate-pulse rounded-[22px] bg-surface" /></div> : query.error ? <section className="mt-6 rounded-3xl border border-app-border bg-surface p-6 text-center"><p className="text-sm text-secondary">{query.error.message}</p><button className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-app-bg" onClick={() => void query.refetch()} type="button"><RotateCw size={15} /> Retry</button></section> : query.data ? <>
        <section aria-label="Collection summary" className="mt-5 grid grid-cols-3 gap-2 rounded-[22px] border border-app-border bg-surface p-3 shadow-sm">
          <div className="min-w-0 rounded-2xl bg-app-bg px-2 py-3 text-center"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-secondary">Expected</p><Currency amount={query.data.summary.expected_amount} className="mt-1 max-w-full text-xs font-bold" /></div>
          <div className="min-w-0 rounded-2xl bg-emerald-500/8 px-2 py-3 text-center"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Collected</p><Currency amount={query.data.summary.collected_amount} className="mt-1 max-w-full text-xs font-bold text-emerald-600 dark:text-emerald-400" /></div>
          <div className="min-w-0 rounded-2xl bg-coral/8 px-2 py-3 text-center"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-coral">Pending</p><Currency amount={query.data.summary.pending_amount} className="mt-1 max-w-full text-xs font-bold text-coral" /></div>
        </section>

        <div aria-label="Payment status filters" className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(['ALL', 'UNPAID', 'PARTIAL', 'PAID'] as const).map((value) => <Chip active={status === value} count={counts[value]} key={value} label={value === 'ALL' ? 'All' : value === 'UNPAID' ? 'Unpaid' : value === 'PARTIAL' ? 'Partial' : 'Paid'} onClick={() => { setStatus(value); setSearchParams({ month, ...(value === 'ALL' ? {} : { status: value }) }, { replace: true }); setSelectedBillId(null) }} />)}
        </div>

        {query.data.summary.total_bills === 0 ? <EmptyState action={<button className="inline-flex h-11 items-center gap-2 rounded-full bg-coral px-5 text-sm font-semibold text-white" onClick={() => navigate('/billing')} type="button"><ReceiptText size={17} /> Generate bills</button>} description="Generate this month’s bills before recording collections." icon={CreditCard} title="No bills this month" /> : query.data.items.length === 0 ? <section className="mt-7 rounded-[22px] border border-dashed border-app-border p-7 text-center"><WalletCards className="mx-auto text-emerald-500" size={30} /><h2 className="font-display mt-3 font-bold">{status === 'UNPAID' ? 'All bills are settled for this month' : `No ${status.toLowerCase()} bills`}</h2><p className="mt-1 text-sm text-secondary">Choose another filter to inspect the ledger.</p></section> : <div className="mt-6 space-y-4">{query.data.items.map((bill) => {
          const whatsapp = bill.status === 'PAID' ? buildReceiptWhatsAppUrl(bill, query.data.settings) : buildBillWhatsAppUrl(bill, query.data.settings)
          return <article className="theme-surface tactile rounded-[22px] border border-app-border bg-surface p-4 shadow-sm" key={bill.id}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-bold uppercase tracking-[0.12em] text-secondary">{bill.building} • Flat {bill.flat_number}</p><h2 className="mt-1 truncate font-display text-base font-bold">{bill.tenant_name}</h2><span className="mt-2 inline-flex rounded-full bg-coral/10 px-2.5 py-1 text-[0.65rem] font-bold text-coral">{monthlyDueLabel(bill.tenant_move_in_date)}</span></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-bold uppercase ${statusStyle(bill.status)}`}>{bill.status === 'UNPAID' ? 'Unpaid' : bill.status === 'PARTIAL' ? 'Partial' : 'Paid'}</span></div>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-app-bg p-3 text-center"><div><p className="text-[0.62rem] font-semibold uppercase text-secondary">Current bill</p><Currency amount={bill.total_amount} className="mt-1 text-xs font-bold" /></div><div><p className="text-[0.62rem] font-semibold uppercase text-secondary">Paid</p><Currency amount={bill.paid_amount} className="mt-1 text-xs font-bold text-emerald-500" /></div><div><p className="text-[0.62rem] font-semibold uppercase text-secondary">Balance</p><Currency amount={bill.balance_due} className="mt-1 text-xs font-bold text-coral" /></div></div>
            {bill.live_prior_arrears > 0 ? <div className="mt-3 inline-flex rounded-full bg-amber-500/12 px-3 py-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">Prior arrears: <Currency amount={bill.live_prior_arrears} className="ml-1" /></div> : null}
            <div className="mt-4 grid grid-cols-2 gap-3"><a className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#25D366]/12 text-sm font-bold text-[#16a34a]" href={whatsapp} rel="noreferrer" target="_blank"><MessageCircle size={17} /> WhatsApp</a><button className="h-11 rounded-2xl bg-primary px-3 text-sm font-bold text-app-bg" onClick={() => setSelectedBillId(bill.id)} type="button">{bill.status === 'PAID' ? 'View Receipt' : 'Record Payment'}</button></div>
          </article>
        })}</div>}
      </> : null}

      {selectedBill && query.data ? <PaymentSheet bill={selectedBill} onOpenChange={(open) => { if (!open) setSelectedBillId(null) }} onViewReceipt={() => { setReceiptBill(selectedBill); setSelectedBillId(null) }} open={selectedBillId !== null} /> : null}
      {receiptBill && query.data ? <ReceiptModal bill={receiptBill} onClose={() => setReceiptBill(null)} open settings={query.data.settings} /> : null}
    </div>
  )
}
