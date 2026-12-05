import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, Droplets, FileText, MessageCircle, Pencil, Phone, ReceiptText, Trash2, UserPlus, Wrench, Zap } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { FlatFormSheet } from '../components/flats/FlatFormSheet'
import { MoveOutSheet } from '../components/flats/MoveOutSheet'
import { TenantFormSheet } from '../components/flats/TenantFormSheet'
import { Currency } from '../components/ui/Currency'
import { api, type RecentBill, type Tenant } from '../lib/api'
import { monthlyDueLabel } from '../lib/due-date'
import { buildDirectWhatsAppUrl } from '../lib/whatsapp'

const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function formatDate(value: string | null): string {
  return value ? dateFormatter.format(new Date(`${value}T00:00:00`)) : 'Not set'
}

function agreementState(date: string | null): { label: string; className: string } | null {
  if (!date) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const target = new Date(`${date}T00:00:00`)
  const days = Math.ceil((target.getTime() - today.getTime()) / 86_400_000)
  if (days < 0) return { label: 'Agreement expired', className: 'bg-red-500/12 text-red-500' }
  if (days <= 30) return { label: `${days} days remaining`, className: 'bg-amber-500/12 text-amber-500' }
  return null
}

function Spec({ icon: Icon, label, children }: { icon: typeof Zap; label: string; children: React.ReactNode }) {
  return <div className="rounded-2xl bg-app-bg p-4"><Icon className="text-coral" size={17} /><p className="mt-3 text-[0.68rem] font-semibold uppercase tracking-wide text-secondary">{label}</p><div className="mt-1 text-sm font-bold text-primary">{children}</div></div>
}

function PastTenant({ tenant }: { tenant: Tenant }) {
  return <article className="rounded-[22px] border border-app-border bg-surface p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold">{tenant.name}</h3><p className="mt-1 text-xs text-secondary">{formatDate(tenant.move_in_date)} → {formatDate(tenant.move_out_date)}</p></div><Currency amount={tenant.security_deposit} className="text-sm font-bold" /></div></article>
}

function billMonth(value: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' })
    .format(new Date(`${value}-01T00:00:00`))
}

function RecentBillCard({ bill }: { bill: RecentBill }) {
  const navigate = useNavigate()
  const units = Math.max(0, bill.curr_reading - bill.prev_reading)
  const badge = bill.status === 'PAID'
    ? 'bg-emerald-500/12 text-emerald-500'
    : bill.status === 'PARTIAL'
      ? 'bg-amber-500/12 text-amber-500'
      : 'bg-coral/10 text-coral'
  return <button aria-label={`Open payments for ${billMonth(bill.billing_month)}`} className="tactile w-full rounded-[22px] border border-app-border bg-surface p-4 text-left shadow-sm" onClick={() => navigate(`/payments?month=${bill.billing_month}`)} type="button"><div className="flex items-start justify-between gap-3"><div><h3 className="font-display font-bold">{billMonth(bill.billing_month)}</h3><p className="mt-1 text-xs text-secondary">{units.toLocaleString('en-IN', { maximumFractionDigits: 3 })} units • Electricity <Currency amount={bill.electricity_amount} /></p></div><span className={`rounded-full px-2.5 py-1 text-[0.62rem] font-bold uppercase ${badge}`}>{bill.status === 'UNPAID' ? 'Unpaid' : bill.status === 'PARTIAL' ? 'Partial' : 'Paid'}</span></div><div className="mt-3 flex items-center justify-between border-t border-app-border pt-3"><span className="text-xs font-semibold text-secondary">Bill total</span><Currency amount={bill.total_amount} className="font-display text-base font-bold" /></div></button>
}

export function FlatDetailPage() {
  const params = useParams()
  const flatId = Number(params.id)
  const validId = Number.isSafeInteger(flatId) && flatId > 0
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editFlatOpen, setEditFlatOpen] = useState(false)
  const [tenantOpen, setTenantOpen] = useState(false)
  const [moveOutOpen, setMoveOutOpen] = useState(false)
  const query = useQuery({ queryKey: ['flat', flatId], queryFn: () => api.getFlat(flatId), enabled: validId })
  const flat = query.data?.flat
  const tenant = flat?.active_tenant
  const warning = agreementState(tenant?.agreement_end_date ?? null)
  const pastTenants = query.data?.past_tenants ?? []
  const recentBills = query.data?.recent_bills ?? []

  const deletion = useMutation({
    mutationFn: () => api.deleteFlat(flatId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['flats'] })
      toast.success('Flat deleted')
      navigate('/flats', { replace: true })
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not delete this flat.'),
  })

  if (!validId) return <div className="grid min-h-dvh place-items-center px-6 text-center"><div><h1 className="font-display text-xl font-bold">Invalid flat</h1><button className="mt-4 text-sm font-semibold text-coral" onClick={() => navigate('/flats')} type="button">Back to flats</button></div></div>

  return (
    <div className="min-h-dvh bg-app-bg">
      <header className="theme-surface sticky top-0 z-30 flex h-[calc(4.5rem+env(safe-area-inset-top))] items-end gap-3 border-b border-app-border bg-app-bg/92 px-4 pb-3 backdrop-blur-xl">
        <button aria-label="Back to flats" className="grid size-10 place-items-center rounded-full text-primary" onClick={() => navigate('/flats')} type="button"><ArrowLeft size={22} /></button>
        <div className="min-w-0 flex-1"><p className="text-[0.65rem] font-bold uppercase tracking-[0.18em] text-coral">Flat detail</p><h1 className="font-display truncate text-lg font-bold tracking-[-0.04em]">{flat ? `${flat.building} • ${flat.flat_number}` : 'Loading…'}</h1></div>
        <button aria-label="Edit flat" className="grid size-10 place-items-center rounded-full text-secondary disabled:opacity-40" disabled={!flat} onClick={() => setEditFlatOpen(true)} type="button"><Pencil size={19} /></button>
      </header>

      <main className="px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6">
        {query.isLoading ? <div className="space-y-4"><div className="h-52 animate-pulse rounded-[28px] bg-surface" /><div className="h-64 animate-pulse rounded-[28px] bg-surface" /></div> : query.error || !flat ? <section className="rounded-3xl border border-app-border bg-surface p-7 text-center"><p className="text-sm text-secondary">{query.error?.message ?? 'Flat not found.'}</p><button className="mt-4 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-app-bg" onClick={() => navigate('/flats')} type="button">Back to flats</button></section> : <>
          <section className="theme-surface rounded-[28px] border border-app-border bg-surface p-4 shadow-sm">
            <div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary">Flat specs</p><p className="mt-1 text-sm font-semibold">Current charges & meter</p></div><span className={`rounded-full px-3 py-1.5 text-[0.65rem] font-bold uppercase ${flat.status === 'OCCUPIED' ? 'bg-emerald-500/12 text-emerald-500' : 'bg-amber-500/12 text-amber-500'}`}>{flat.status}</span></div>
            <div className="grid grid-cols-2 gap-3">
              <Spec icon={Zap} label="Base rent"><Currency amount={flat.base_rent} /></Spec>
              <Spec icon={Droplets} label="Water"><Currency amount={flat.water_charge} /></Spec>
              <Spec icon={Wrench} label="Maintenance"><Currency amount={flat.maintenance_charge} /></Spec>
              <Spec icon={Zap} label="Meter"><span className="tabular-nums">{flat.last_meter_reading.toLocaleString('en-IN')} u</span></Spec>
            </div>
            <button className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-red-500/20 text-sm font-semibold text-red-500 transition-transform disabled:cursor-not-allowed disabled:opacity-35" disabled={flat.status === 'OCCUPIED' || deletion.isPending} onClick={() => { if (window.confirm(`Delete ${flat.building} • ${flat.flat_number}? This cannot be undone.`)) deletion.mutate() }} type="button"><Trash2 size={16} /> {deletion.isPending ? 'Deleting…' : flat.status === 'OCCUPIED' ? 'Move tenant out before deleting' : 'Delete flat'}</button>
          </section>

          {tenant ? <section className="theme-surface mt-5 rounded-[28px] border border-app-border bg-surface p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-coral">Active tenant</p><h2 className="font-display mt-1 text-xl font-bold tracking-[-0.04em]">{tenant.name}</h2><span className="mt-2 inline-flex rounded-full bg-coral/10 px-2.5 py-1 text-[0.68rem] font-bold text-coral">{monthlyDueLabel(tenant.move_in_date)}</span></div>{warning ? <span className={`rounded-full px-2.5 py-1 text-[0.62rem] font-bold ${warning.className}`}>{warning.label}</span> : null}</div>
            <div className="mt-4 flex gap-2"><a aria-label={`Call ${tenant.name}`} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-app-bg text-sm font-semibold" href={`tel:${tenant.phone}`}><Phone size={16} /> Call</a><a aria-label={`WhatsApp ${tenant.name}`} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#25D366]/12 text-sm font-semibold text-[#16a34a]" href={buildDirectWhatsAppUrl(tenant.phone)} rel="noreferrer" target="_blank"><MessageCircle size={16} /> WhatsApp</a></div>
            <dl className="mt-5 space-y-3 text-sm"><div className="flex justify-between gap-4"><dt className="text-secondary">Phone</dt><dd className="tabular-nums font-semibold">{tenant.phone}</dd></div><div className="flex justify-between gap-4"><dt className="text-secondary">Move-in</dt><dd className="font-semibold">{formatDate(tenant.move_in_date)}</dd></div><div className="flex justify-between gap-4"><dt className="text-secondary">Agreement end</dt><dd className="font-semibold">{formatDate(tenant.agreement_end_date)}</dd></div><div className="flex justify-between gap-4"><dt className="text-secondary">Security deposit</dt><dd><Currency amount={tenant.security_deposit} className="font-semibold" /></dd></div></dl>
            {tenant.drive_doc_link ? <a className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-app-border text-sm font-semibold" href={tenant.drive_doc_link} rel="noreferrer" target="_blank"><FileText size={16} /> View Docs</a> : null}
            <div className="mt-3 grid grid-cols-2 gap-3"><button className="h-12 rounded-2xl border border-app-border text-sm font-semibold" onClick={() => setTenantOpen(true)} type="button">Edit Tenant</button><button className="h-12 rounded-2xl bg-coral text-sm font-bold text-white shadow-md shadow-coral/20" onClick={() => setMoveOutOpen(true)} type="button">Move-Out & Settle</button></div>
          </section> : <section className="hero-gradient mt-5 rounded-[28px] p-6 text-[#111318] shadow-sm"><span className="grid size-12 place-items-center rounded-2xl bg-white/55"><UserPlus size={22} /></span><h2 className="font-display mt-5 text-xl font-bold tracking-[-0.04em]">Ready for a new tenant</h2><p className="mt-2 text-sm leading-6 opacity-65">Add agreement, contact, and deposit details to mark this flat occupied.</p><button className="mt-5 h-12 w-full rounded-2xl bg-[#111318] font-bold text-white" onClick={() => setTenantOpen(true)} type="button">Assign New Tenant</button></section>}

          <section className="mt-7"><div className="mb-3 flex items-center gap-2"><ReceiptText className="text-coral" size={18} /><h2 className="font-display text-base font-bold">Recent bills</h2><span className="ml-auto rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-secondary">{recentBills.length}</span></div>{recentBills.length ? <div className="space-y-3">{recentBills.map((bill) => <RecentBillCard bill={bill} key={bill.id} />)}</div> : <div className="rounded-[22px] border border-dashed border-app-border p-6 text-center text-sm text-secondary">No bills generated for this flat.</div>}</section>

          <section className="mt-7"><div className="mb-3 flex items-center gap-2"><CalendarDays className="text-coral" size={18} /><h2 className="font-display text-base font-bold">Past tenant history</h2><span className="ml-auto rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-secondary">{pastTenants.length}</span></div>{pastTenants.length ? <div className="space-y-3">{pastTenants.map((past) => <PastTenant key={past.id} tenant={past} />)}</div> : <div className="rounded-[22px] border border-dashed border-app-border p-6 text-center text-sm text-secondary">No past tenants for this flat.</div>}</section>

          <FlatFormSheet flat={flat} onOpenChange={setEditFlatOpen} open={editFlatOpen} />
          <TenantFormSheet baseRent={flat.base_rent} flatId={flat.id} onOpenChange={setTenantOpen} open={tenantOpen} tenant={tenant} />
          {(tenant || moveOutOpen) ? <MoveOutSheet flat={flat} onOpenChange={setMoveOutOpen} open={moveOutOpen} /> : null}
        </>}
      </main>
    </div>
  )
}
