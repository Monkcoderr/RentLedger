import { MessageCircle, Printer, X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { usePrivacy } from '../../context/PrivacyContext'
import type { PaymentLedgerItem, PaymentSettings } from '../../lib/api'
import { buildReceiptWhatsAppUrl } from '../../lib/whatsapp'
import { formatINR } from '../ui/Currency'

interface ReceiptModalProps {
  bill: PaymentLedgerItem
  settings: PaymentSettings
  open: boolean
  onClose: () => void
}

const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' })
const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function ReceiptAmount({ amount, className = '' }: { amount: number; className?: string }) {
  const { privacyEnabled } = usePrivacy()
  return <span className={`receipt-sensitive inline-block whitespace-nowrap tabular-nums ${privacyEnabled ? 'select-none blur-[6px]' : ''} ${className}`}>{formatINR(amount)}</span>
}

export function ReceiptModal({ bill, settings, open, onClose }: ReceiptModalProps) {
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose, open])

  if (!open) return null
  const month = monthFormatter.format(new Date(`${bill.billing_month}-01T00:00:00`))

  return createPortal(
    <div aria-label="Printable rent receipt" aria-modal="true" className="receipt-modal-shell fixed inset-0 overflow-y-auto bg-black/60 p-4 backdrop-blur-sm" role="dialog" style={{ pointerEvents: 'auto', zIndex: 2147483647 }}>
      <div className="mx-auto flex min-h-full max-w-md items-center justify-center py-4">
        <div className="w-full">
          <div className="receipt-screen-actions mb-3 flex justify-end"><button aria-label="Close receipt" className="grid size-11 place-items-center rounded-full bg-white text-black shadow-lg" onClick={onClose} type="button"><X size={20} /></button></div>
          <article className="receipt-print-root bg-white p-7 text-black shadow-2xl">
            <header className="border-b-2 border-black pb-5 text-center">
              <p className="text-xs font-bold uppercase tracking-[0.24em]">Rent Receipt</p>
              <h1 className="mt-2 text-2xl font-bold">{settings.landlord_name}</h1>
              <p className="mt-1 text-sm">Receipt #{bill.id} • {month}</p>
            </header>
            <section className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-black/25 py-5 text-sm">
              <span className="text-black/60">Received from</span><strong className="text-right">{bill.tenant_name}</strong>
              <span className="text-black/60">Property</span><strong className="text-right">{bill.building} • Flat {bill.flat_number}</strong>
              <span className="text-black/60">Current bill</span><strong className="text-right"><ReceiptAmount amount={bill.total_amount} /></strong>
              <span className="text-black/60">Amount received</span><strong className="text-right text-base"><ReceiptAmount amount={bill.paid_amount} /></strong>
              <span className="text-black/60">Current balance</span><strong className="text-right"><ReceiptAmount amount={bill.balance_due} /></strong>
              {bill.live_prior_arrears > 0 ? <><span className="text-black/60">Prior arrears</span><strong className="text-right"><ReceiptAmount amount={bill.live_prior_arrears} /></strong></> : null}
            </section>
            <section className="py-5">
              <h2 className="text-xs font-bold uppercase tracking-[0.18em]">Payment history</h2>
              <div className="mt-3 space-y-3">
                {bill.payments.map((payment) => <div className="flex items-start justify-between gap-4 border-b border-black/10 pb-3 text-sm" key={payment.id}><div><strong>{payment.mode}</strong><p className="mt-0.5 text-xs text-black/60">{dateFormatter.format(new Date(`${payment.paid_at}T00:00:00`))}{payment.note ? ` • ${payment.note}` : ''}</p></div><strong><ReceiptAmount amount={payment.amount} /></strong></div>)}
              </div>
            </section>
            <footer className="border-t-2 border-black pt-5 text-center">
              <p className="text-lg font-bold">{bill.grand_payable === 0 ? 'PAID IN FULL ✓' : <>Outstanding: <ReceiptAmount amount={bill.grand_payable} /></>}</p>
              <p className="mt-4 text-xs text-black/55">Computer-generated receipt from FlatLedger</p>
            </footer>
          </article>
          <div className="receipt-screen-actions mt-3 grid grid-cols-2 gap-3">
            <button className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-bold text-black" onClick={() => window.print()} type="button"><Printer size={18} /> Print / Save PDF</button>
            <a className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366] text-sm font-bold text-white" href={buildReceiptWhatsAppUrl(bill, settings)} rel="noreferrer" target="_blank"><MessageCircle size={18} /> Share Receipt</a>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
