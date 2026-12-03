import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Printer, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type PaymentLedgerItem } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'
import { Currency } from '../ui/Currency'

interface PaymentSheetProps {
  bill: PaymentLedgerItem
  open: boolean
  onOpenChange: (open: boolean) => void
  onViewReceipt: () => void
}

type PaymentMode = 'UPI' | 'CASH' | 'BANK'

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none focus:border-coral'
const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function localDate(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' })
    .format(new Date(`${month}-01T00:00:00`))
}

export function PaymentSheet({ bill, open, onOpenChange, onViewReceipt }: PaymentSheetProps) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState(String(bill.balance_due))
  const [mode, setMode] = useState<PaymentMode>('UPI')
  const [paidAt, setPaidAt] = useState(localDate)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setAmount(String(bill.balance_due))
    setPaidAt(localDate())
    setNote('')
    setError('')
  }, [bill.balance_due, bill.id, open])

  async function refreshPaymentData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['payments'] }),
      queryClient.invalidateQueries({ queryKey: ['billing'] }),
      queryClient.invalidateQueries({ queryKey: ['billing-sheet'] }),
      queryClient.invalidateQueries({ queryKey: ['flats'] }),
      queryClient.invalidateQueries({ queryKey: ['flat'] }),
    ])
  }

  async function undo(paymentId: number, successMessage = 'Payment undone') {
    try {
      await api.deletePayment(paymentId)
      await refreshPaymentData()
      navigator.vibrate?.(8)
      toast.success(successMessage)
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not undo the payment.')
    }
  }

  const recording = useMutation({
    mutationFn: (input: { amount: number; mode: PaymentMode; paid_at: string; note: string }) => api.recordPayment({ bill_id: bill.id, ...input }),
    onSuccess: async ({ payment }) => {
      await refreshPaymentData()
      navigator.vibrate?.(12)
      toast.success('Payment recorded', {
        action: { label: 'Undo', onClick: () => { void undo(payment.id) } },
      })
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not record the payment.'),
  })

  const deleting = useMutation({
    mutationFn: (paymentId: number) => api.deletePayment(paymentId),
    onSuccess: async () => {
      await refreshPaymentData()
      navigator.vibrate?.(8)
      toast.success('Payment undone')
    },
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : 'Could not undo the payment.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const parsed = Number(amount)
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      setError('Payment must be a whole rupee amount of at least ₹1.')
      return
    }
    if (parsed > bill.balance_due) {
      setError(`Payment cannot exceed the remaining balance of ₹${bill.balance_due.toLocaleString('en-IN')}.`)
      return
    }
    recording.mutate({ amount: parsed, mode, paid_at: paidAt, note: note.trim() })
  }

  const parsedAmount = Number(amount)
  const buttonAmount = Number.isSafeInteger(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0

  return (
    <AndroidSheet
        description={`${bill.tenant_name} • ${monthLabel(bill.billing_month)}`}
        id={`payment-${bill.id}`}
        onOpenChange={onOpenChange}
        open={open}
        title={`${bill.building} • Flat ${bill.flat_number}`}
      >
        <section className="rounded-3xl bg-app-bg p-4">
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <span className="text-secondary">Current bill</span><Currency amount={bill.total_amount} className="text-right font-bold" />
            <span className="text-secondary">Paid so far</span><Currency amount={bill.paid_amount} className="text-right font-bold text-emerald-500" />
            <span className="font-semibold">Remaining balance</span><Currency amount={bill.balance_due} className="text-right font-display text-lg font-bold" />
          </div>
          {bill.live_prior_arrears > 0 ? <div className="mt-3 flex items-center justify-between rounded-2xl bg-amber-500/12 px-3 py-2 text-xs font-bold text-amber-600 dark:text-amber-400"><span>Prior arrears</span><Currency amount={bill.live_prior_arrears} /></div> : null}
        </section>

        {bill.balance_due > 0 ? (
          <form className="mt-5 space-y-4" onSubmit={submit}>
            <label className="block text-sm font-semibold">Payment amount
              <input aria-label="Payment amount" className={inputClass} inputMode="numeric" min="1" onChange={(event) => setAmount(event.target.value)} step="1" type="number" value={amount} />
            </label>
            <div className="flex gap-2">
              <button className="h-9 rounded-full border border-app-border px-3 text-xs font-bold" onClick={() => setAmount(String(bill.balance_due))} type="button">Full <Currency amount={bill.balance_due} /></button>
              <button className="h-9 rounded-full border border-app-border px-3 text-xs font-bold" onClick={() => setAmount(String(Math.max(1, Math.floor(bill.balance_due / 2))))} type="button">50% <Currency amount={Math.max(1, Math.floor(bill.balance_due / 2))} /></button>
            </div>
            <fieldset><legend className="text-sm font-semibold">Payment mode</legend><div className="mt-2 grid grid-cols-3 gap-2">{(['UPI', 'CASH', 'BANK'] as const).map((value) => <button aria-pressed={mode === value} className={`h-11 rounded-2xl border text-xs font-bold ${mode === value ? 'border-coral bg-coral text-white' : 'border-app-border bg-app-bg text-secondary'}`} key={value} onClick={() => setMode(value)} type="button">{value === 'CASH' ? 'Cash' : value === 'BANK' ? 'Bank' : 'UPI'}</button>)}</div></fieldset>
            <label className="block text-sm font-semibold">Payment date<input aria-label="Payment date" className={inputClass} onChange={(event) => setPaidAt(event.target.value)} type="date" value={paidAt} /></label>
            <label className="block text-sm font-semibold">Reference / note <span className="font-normal text-secondary">(optional)</span><input aria-label="Payment note" className={inputClass} maxLength={120} onChange={(event) => setNote(event.target.value)} placeholder="UPI Ref / UTR" value={note} /></label>
            {error ? <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-500" role="alert">{error}</p> : null}
            <button className="flex h-13 w-full items-center justify-center gap-1.5 rounded-2xl bg-coral px-4 font-display font-bold text-white shadow-lg shadow-coral/20 disabled:opacity-50" disabled={recording.isPending || buttonAmount === 0} type="submit">{recording.isPending ? 'Recording…' : <>Record <Currency amount={buttonAmount} className="text-white" /></>}</button>
          </form>
        ) : <div className="mt-5 rounded-3xl bg-emerald-500/10 p-5 text-center"><p className="font-display text-lg font-bold text-emerald-500">Current bill paid in full</p><p className="mt-1 text-sm text-secondary">The payment history below forms the printable receipt.</p></div>}

        {bill.payments.length > 0 ? (
          <section className="mt-6">
            <div className="flex items-center justify-between"><h3 className="font-display font-bold">Payment history</h3><span className="rounded-full bg-app-bg px-2.5 py-1 text-xs font-semibold text-secondary">{bill.payments.length}</span></div>
            <div className="mt-3 space-y-2">{bill.payments.map((payment) => <article className="flex items-center gap-3 rounded-2xl border border-app-border p-3" key={payment.id}><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><Currency amount={payment.amount} className="font-bold" /><span className="rounded-full bg-app-bg px-2 py-1 text-[0.62rem] font-bold text-secondary">{payment.mode}</span></div><p className="mt-1 truncate text-xs text-secondary">{dateFormatter.format(new Date(`${payment.paid_at}T00:00:00`))}{payment.note ? ` • ${payment.note}` : ''}</p></div><button aria-label={`Undo payment of ₹${payment.amount}`} className="grid size-11 shrink-0 place-items-center rounded-full text-red-500 disabled:opacity-40" disabled={deleting.isPending} onClick={() => { if (window.confirm('Undo this payment? The bill balance will be restored.')) deleting.mutate(payment.id) }} type="button"><Trash2 size={17} /></button></article>)}</div>
            <button className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-app-border text-sm font-bold" onClick={onViewReceipt} type="button"><Printer size={17} /> View / Print Receipt</button>
          </section>
        ) : null}
      </AndroidSheet>
  )
}
