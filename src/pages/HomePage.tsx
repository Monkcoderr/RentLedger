import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Building2, ChartNoAxesColumnIncreasing, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Eye, EyeOff, MessageCircle, Plus, ReceiptText, RotateCw, SlidersHorizontal, Users, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatedCurrency } from '../components/dashboard/AnimatedCurrency'
import { DonutRing } from '../components/dashboard/DonutRing'
import { AndroidSheet } from '../components/ui/AndroidSheet'
import { Currency } from '../components/ui/Currency'
import { usePrivacy } from '../context/PrivacyContext'
import { api, type DashboardActionableBill } from '../lib/api'
import { buildBillWhatsAppUrl } from '../lib/whatsapp'

type DashboardStatus = 'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID'
const ringColors = ['#FF5E7E', '#A855F7']

function localMonth(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function shiftMonth(month: string, offset: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const value = new Date(year, monthNumber - 1 + offset, 1)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(month: string, style: 'long' | 'short' | 'pill' = 'short'): string {
  return new Intl.DateTimeFormat('en-IN', {
    month: style === 'long' ? 'long' : 'short',
    year: style === 'pill' ? '2-digit' : 'numeric',
  }).format(new Date(`${month}-01T00:00:00`))
}

function statusLabel(status: DashboardStatus): string {
  return status === 'ALL' ? 'All' : status === 'UNPAID' ? 'Unpaid' : status === 'PARTIAL' ? 'Partial' : 'Paid'
}

function DashboardSkeleton() {
  const block = 'dashboard-shimmer rounded-[22px] border border-app-border'
  return <div className="mt-4 space-y-4" role="status" aria-label="Loading dashboard"><div className={`${block} h-[74px]`} /><div className={`${block} h-[222px] rounded-[28px]`} /><div className="grid grid-cols-3 gap-2.5"><div className={`${block} h-32`} /><div className={`${block} h-32`} /><div className={`${block} h-32`} /></div><div className="grid grid-cols-2 gap-3"><div className={`${block} h-40`} /><div className={`${block} h-40`} /></div></div>
}

function actionableWhatsapp(bill: DashboardActionableBill, landlordName: string, upiId: string): string {
  return buildBillWhatsAppUrl({ ...bill, grand_payable: bill.balance_due + bill.live_prior_arrears }, { landlord_name: landlordName, upi_id: upiId })
}

export function HomePage() {
  const navigate = useNavigate()
  const { privacyEnabled, togglePrivacy } = usePrivacy()
  const [month, setMonth] = useState(localMonth)
  const [building, setBuilding] = useState('ALL')
  const [status, setStatus] = useState<DashboardStatus>('ALL')
  const [buildingSheetOpen, setBuildingSheetOpen] = useState(false)
  const [statusSheetOpen, setStatusSheetOpen] = useState(false)
  const [monthSheetOpen, setMonthSheetOpen] = useState(false)
  const query = useQuery({
    queryKey: ['dashboard', month, building, status],
    queryFn: () => api.dashboard(month, building, status),
  })
  const data = query.data
  const recentMonths = useMemo(() => Array.from({ length: 6 }, (_, index) => shiftMonth(localMonth(), -index)), [])

  function tactileNavigate(path: string) {
    navigator.vibrate?.(8)
    navigate(path)
  }

  function resetOrOpenFilters() {
    if (building !== 'ALL' || status !== 'ALL' || month !== localMonth()) {
      setBuilding('ALL')
      setStatus('ALL')
      setMonth(localMonth())
      navigator.vibrate?.(8)
    } else setBuildingSheetOpen(true)
  }

  const priority = data ? (() => {
    if (data.hero.total_flats_count === 0) return { text: 'No flats added yet. Add your first flat to start tracking rent.', path: '/flats', icon: Building2 }
    if (data.alerts.pending_billing_count > 0) return { text: `${data.alerts.pending_billing_count} ${data.alerts.pending_billing_count === 1 ? 'flat' : 'flats'} pending meter reading for ${monthLabel(month, 'long')}. Tap + to bill.`, path: `/billing?month=${month}`, icon: Zap }
    const pendingPayments = data.alerts.unpaid_bills_count + data.alerts.partial_bills_count
    if (pendingPayments > 0) return { text: `${pendingPayments} ${pendingPayments === 1 ? 'flat' : 'flats'} pending rent payment this month.`, path: `/payments?month=${month}&status=UNPAID`, icon: CircleAlert }
    if (data.alerts.expiring_leases_count > 0) return { text: `${data.alerts.expiring_leases_count} tenant ${data.alerts.expiring_leases_count === 1 ? 'agreement' : 'agreements'} expiring within 30 days.`, path: '/flats', icon: ReceiptText }
    return null
  })() : null

  const pendingCount = data ? data.alerts.unpaid_bills_count + data.alerts.partial_bills_count : 0
  const verdict = data
    ? data.hero.expected_amount > 0 && data.hero.pending_amount === 0
      ? `All ${monthLabel(month, 'long')} rent collected ✓`
      : data.alerts.pending_billing_count > 0 && data.hero.billed_flats_count === 0
        ? `Ready for ${monthLabel(month, 'long')} meter readings`
        : `On track. ${pendingCount} ${pendingCount === 1 ? 'flat' : 'flats'} remaining`
    : ''

  const pill = 'flex h-[34px] min-w-0 items-center gap-1.5 rounded-full border border-app-border bg-surface px-3 text-[11px] font-medium text-primary shadow-[var(--surface-shadow)]'

  return (
    <div>
      <section aria-label="Dashboard filters" className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button aria-label="Choose building" className={`${pill} max-w-[98px] shrink`} onClick={() => setBuildingSheetOpen(true)} type="button"><span className="grid size-4 shrink-0 place-items-center rounded-full bg-coral text-white"><Building2 size={9} /></span><span className="truncate">{building === 'ALL' ? 'All' : building}</span><ChevronDown className="shrink-0 text-secondary" size={11} /></button>
          <button aria-label="Choose dashboard status" className={`${pill} shrink-0`} onClick={() => setStatusSheetOpen(true)} type="button"><span className="size-2.5 rounded-full bg-violet-accent" /><span>{statusLabel(status)}</span><ChevronDown className="text-secondary" size={11} /></button>
          <button aria-label="Choose dashboard month" className={`${pill} shrink-0`} onClick={() => setMonthSheetOpen(true)} type="button"><span className="size-2.5 rounded-full bg-positive" /><span>{monthLabel(month, 'pill')}</span><ChevronDown className="text-secondary" size={11} /></button>
        </div>
        <button aria-label={building !== 'ALL' || status !== 'ALL' || month !== localMonth() ? 'Reset dashboard filters' : 'Open quick filters'} className="neo-surface grid size-[34px] shrink-0 place-items-center rounded-full text-secondary" onClick={resetOrOpenFilters} type="button"><SlidersHorizontal size={15} /></button>
      </section>

      {query.isLoading ? <DashboardSkeleton /> : query.error || !data ? <section className="mt-4 rounded-3xl border border-app-border bg-surface p-6 text-center"><p className="text-sm text-secondary">{query.error?.message ?? 'Could not load the dashboard.'}</p><button className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-app-bg" onClick={() => void query.refetch()} type="button"><RotateCw size={15} /> Retry</button></section> : <>
        <header className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0 pb-1"><h1 className="font-display truncate text-[22px] font-bold tracking-[-0.02em]">Hello, {data.landlord_name}</h1><p className="mt-1 text-[12.5px] text-secondary">{monthLabel(month, 'long')} collection overview</p></div>
          <svg aria-hidden="true" className="shrink-0" height="48" viewBox="0 0 84 48" width="84"><defs><linearGradient id="chart-bars" x1="0" x2="1"><stop offset="0" stopColor="#FF5E7E" /><stop offset="0.55" stopColor="#D946EF" /><stop offset="1" stopColor="#A855F7" /></linearGradient><linearGradient id="bar-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".65" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /></linearGradient></defs><g><rect x="6" y="29" width="11" height="14" rx="5.5" fill="#FF5E7E" opacity=".55" /><rect x="24" y="21" width="11" height="22" rx="5.5" fill="#D946EF" opacity=".72" /><rect x="42" y="11" width="11" height="32" rx="5.5" fill="#A855F7" opacity=".86" /><rect x="7" y="30" width="9" height="5" rx="4" fill="url(#bar-gloss)" /><rect x="25" y="22" width="9" height="7" rx="4" fill="url(#bar-gloss)" /><rect x="43" y="12" width="9" height="9" rx="4" fill="url(#bar-gloss)" /></g><path d="M57 28c7-1 11-6 17-15" fill="none" stroke="url(#chart-bars)" strokeLinecap="round" strokeWidth="3" /><path d="m68.5 13 6-1.4.8 6" fill="none" stroke="#A855F7" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" /></svg>
        </header>

        {priority ? <section className="action-gradient mt-4 flex items-center gap-3 rounded-[22px] border border-white/10 px-4 py-3.5 text-white shadow-[0_12px_28px_rgba(0,0,0,0.14)]"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-white"><priority.icon size={17} /></span><p className="min-w-0 flex-1 text-[12.5px] font-medium leading-[18px] text-[#E4E6EE]">{priority.text}</p><button aria-label="Open smart action" className="grid size-[38px] shrink-0 place-items-center rounded-[13px] bg-white text-[#111318] shadow-sm" onClick={() => tactileNavigate(priority.path)} type="button"><Plus size={19} strokeWidth={2.5} /></button></section> : null}

        <section className="neo-surface mt-4 rounded-[28px] p-2.5">
          <div className="hero-gradient overflow-hidden rounded-[22px] p-4">
            <div className="flex items-center justify-between"><p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/60">Monthly verdict</p><button aria-label={privacyEnabled ? 'Show dashboard amounts' : 'Hide dashboard amounts'} className="grid size-8 place-items-center rounded-full bg-white/35 text-primary/65 backdrop-blur-sm dark:bg-black/20" onClick={togglePrivacy} type="button">{privacyEnabled ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
            <div className="mt-3 flex items-end justify-between gap-3"><AnimatedCurrency className="font-display text-[2.5rem] font-extrabold leading-none tracking-[-0.03em] text-primary" value={data.hero.collected_amount} /><span className="mb-0.5 shrink-0 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[13px] font-semibold text-emerald-600 dark:text-emerald-300">↗ {data.hero.collection_percent}%</span></div>
          </div>
          <div className="px-2 pb-1.5 pt-3"><p className="font-display text-sm font-bold tracking-[-0.01em]">{verdict}</p><p className="mt-1.5 text-xs leading-5 text-secondary">Collected <Currency amount={data.hero.collected_amount} /> of <Currency amount={data.hero.expected_amount} /> expected <span className="opacity-45">•</span> ⚡ <Currency amount={data.hero.electricity_amount} /> electricity{data.hero.prior_arrears_total > 0 ? <> <span className="opacity-45">•</span> <Currency amount={data.hero.prior_arrears_total} /> prior arrears</> : null}</p></div>
        </section>

        <section aria-label="Dashboard KPIs" className="mt-4 grid grid-cols-3 gap-2.5">
          <button className="tactile flex min-w-0 flex-col items-center rounded-[22px] border border-app-border bg-surface p-3.5 text-center shadow-[var(--surface-shadow)]" onClick={() => tactileNavigate(`/payments?month=${month}&status=UNPAID`)} type="button"><span className="grid size-9 place-items-center rounded-full bg-amber-500/12 text-amber-500"><CircleAlert size={17} /></span><span className="mt-2.5 text-[11px] font-medium text-secondary">Pending</span><Currency amount={data.hero.pending_amount} className="mt-1 max-w-full font-display text-base font-bold" /></button>
          <button className="tactile flex min-w-0 flex-col items-center rounded-[22px] border border-app-border bg-surface p-3.5 text-center shadow-[var(--surface-shadow)]" onClick={() => tactileNavigate(`/billing?month=${month}`)} type="button"><span className="grid size-9 place-items-center rounded-full bg-emerald-500/12 text-emerald-500"><Zap size={17} /></span><span className="mt-2.5 text-[11px] font-medium text-secondary">Electricity</span><Currency amount={data.hero.electricity_amount} className="mt-1 max-w-full font-display text-base font-bold" /></button>
          <button className="tactile flex min-w-0 flex-col items-center rounded-[22px] border border-app-border bg-surface p-3.5 text-center shadow-[var(--surface-shadow)]" onClick={() => tactileNavigate('/flats')} type="button"><span className="grid size-9 place-items-center rounded-full bg-violet-500/12 text-violet-accent"><Users size={17} /></span><span className="mt-2.5 text-[11px] font-medium text-secondary">Occupied</span><span className="mt-1 font-display text-base font-bold tabular-nums">{data.hero.occupied_flats_count} / {data.hero.total_flats_count}</span></button>
        </section>

        {data.by_building.length > 0 ? <section className="mt-5"><div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-display text-[15px] font-bold"><ChartNoAxesColumnIncreasing className="text-violet-accent" size={16} /> By building</h2><button className="text-xs font-medium text-secondary" onClick={() => navigate('/flats')} type="button">View all</button></div><div className="grid grid-cols-2 gap-3">{data.by_building.map((item, index) => <button className="tactile min-w-0 rounded-[22px] border border-app-border bg-surface p-4 text-left shadow-[var(--surface-shadow)]" key={item.building} onClick={() => tactileNavigate(`/flats?building=${encodeURIComponent(item.building)}`)} type="button"><span className="flex items-center justify-between"><span className="grid size-8 place-items-center rounded-xl bg-coral/10 text-coral"><Building2 size={17} /></span><ArrowUpRight size={16} className="text-secondary" /></span><span className="mt-4 flex items-end justify-between gap-2"><span className="min-w-0"><span className="block truncate text-xs font-medium text-secondary" title={item.building}>{item.building}</span><Currency amount={item.collected_amount} className="mt-1 font-display text-lg font-bold" /><span className="mt-1 block text-[10px] text-secondary">{item.occupied_flats}/{item.total_flats} occ</span></span><DonutRing color={ringColors[index % ringColors.length]} percent={item.collection_percent} /></span></button>)}</div></section> : null}

        {data.actionable_bills.length > 0 ? <section className="mt-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-display text-[15px] font-bold">Needs attention</h2><button className="text-xs font-medium text-secondary" onClick={() => navigate(`/payments?month=${month}`)} type="button">See all</button></div><div className="space-y-2.5">{data.actionable_bills.map((bill) => <article className="flex cursor-pointer items-center gap-3 rounded-[20px] border border-app-border bg-surface p-3 shadow-[var(--surface-shadow)]" key={bill.id} onClick={() => navigate(`/payments?month=${month}`)} onKeyDown={(event) => { if (event.key === 'Enter') navigate(`/payments?month=${month}`) }} role="button" tabIndex={0}><span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-coral/10 font-display text-xs font-bold text-coral">{bill.flat_number}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{bill.building} • {bill.tenant_name}</span><span className="mt-1 flex items-center gap-2"><Currency amount={bill.balance_due + bill.live_prior_arrears} className="text-sm font-bold" /><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${bill.status === 'PARTIAL' ? 'bg-amber-500/12 text-amber-500' : bill.status === 'PAID' ? 'bg-emerald-500/12 text-emerald-500' : 'bg-red-500/10 text-red-500'}`}>{statusLabel(bill.status)}</span></span></span><a aria-label={`WhatsApp reminder for ${bill.tenant_name}`} className="grid size-10 shrink-0 place-items-center rounded-full bg-[#25D366]/12 text-[#16A34A]" href={actionableWhatsapp(bill, data.landlord_name, data.upi_id)} onClick={(event) => event.stopPropagation()} rel="noreferrer" target="_blank"><MessageCircle size={16} /></a></article>)}</div></section> : null}
      </>}

      <AndroidSheet description="Filter dashboard totals while keeping every building available." id="dashboard-building" onOpenChange={setBuildingSheetOpen} open={buildingSheetOpen} title="Choose building"><div className="space-y-2"><button className={`flex h-12 w-full items-center justify-between rounded-2xl px-4 text-sm font-bold ${building === 'ALL' ? 'bg-primary text-app-bg' : 'bg-app-bg'}`} onClick={() => { setBuilding('ALL'); setBuildingSheetOpen(false) }} type="button">All Buildings {building === 'ALL' ? '✓' : ''}</button>{data?.buildings.map((name) => <button className={`flex h-12 w-full items-center justify-between rounded-2xl px-4 text-sm font-bold ${building === name ? 'bg-primary text-app-bg' : 'bg-app-bg'}`} key={name} onClick={() => { setBuilding(name); setBuildingSheetOpen(false) }} type="button">{name} {building === name ? '✓' : ''}</button>)}</div></AndroidSheet>
      <AndroidSheet description="Filter the quick attention list by payment status." id="dashboard-status" onOpenChange={setStatusSheetOpen} open={statusSheetOpen} title="Payment status"><div className="grid grid-cols-2 gap-2">{(['ALL', 'UNPAID', 'PARTIAL', 'PAID'] as const).map((value) => <button className={`h-12 rounded-2xl text-sm font-bold ${status === value ? 'bg-primary text-app-bg' : 'bg-app-bg'}`} key={value} onClick={() => { setStatus(value); setStatusSheetOpen(false) }} type="button">{statusLabel(value)}</button>)}</div></AndroidSheet>
      <AndroidSheet description="Move between months or jump to a recent billing cycle." id="dashboard-month" onOpenChange={setMonthSheetOpen} open={monthSheetOpen} title="Choose month"><div className="flex items-center justify-between rounded-full bg-app-bg p-1"><button aria-label="Previous dashboard month" className="grid size-11 place-items-center rounded-full" onClick={() => setMonth((current) => shiftMonth(current, -1))} type="button"><ChevronLeft size={19} /></button><span className="font-display text-sm font-bold">{monthLabel(month, 'long')}</span><button aria-label="Next dashboard month" className="grid size-11 place-items-center rounded-full" onClick={() => setMonth((current) => shiftMonth(current, 1))} type="button"><ChevronRight size={19} /></button></div><div className="mt-4 grid grid-cols-2 gap-2">{recentMonths.map((value) => <button className={`h-11 rounded-2xl text-sm font-semibold ${month === value ? 'bg-primary text-app-bg' : 'bg-app-bg'}`} key={value} onClick={() => { setMonth(value); setMonthSheetOpen(false) }} type="button">{monthLabel(value)}</button>)}</div></AndroidSheet>
    </div>
  )
}
