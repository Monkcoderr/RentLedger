import { useQuery } from '@tanstack/react-query'
import { Building2, ChevronRight, Plus, RotateCw, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FlatFormSheet } from '../components/flats/FlatFormSheet'
import { Currency } from '../components/ui/Currency'
import { EmptyState, PageHeader } from '../components/ui/PageScaffold'
import { api, type Flat } from '../lib/api'

type StatusFilter = 'ALL' | 'OCCUPIED' | 'VACANT'

function Chip({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return <button className={`h-9 shrink-0 rounded-full border px-4 text-xs font-semibold transition-[transform,background-color,color,border-color] ${active ? 'border-primary bg-primary text-app-bg' : 'border-app-border bg-surface text-secondary'}`} onClick={onClick} type="button">{children}</button>
}

function FlatCard({ flat }: { flat: Flat }) {
  const navigate = useNavigate()
  return (
    <button
      aria-label={`Open ${flat.building} flat ${flat.flat_number}`}
      className="theme-surface tactile flex w-full items-center gap-4 rounded-[22px] border border-app-border bg-surface p-4 text-left shadow-sm transition-transform active:scale-[0.97]"
      onClick={() => navigate(`/flats/${flat.id}`)}
      type="button"
    >
      <span className="grid size-13 shrink-0 place-items-center rounded-2xl bg-coral/10 font-display text-base font-bold text-coral">{flat.flat_number}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-[0.65rem] font-bold uppercase tracking-wide ${flat.status === 'OCCUPIED' ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'}`}>{flat.status === 'OCCUPIED' ? 'Occupied' : 'Vacant'}</span>
        </span>
        <span className="mt-2 block truncate text-sm font-semibold text-primary">{flat.active_tenant?.name ?? 'Vacant — Tap to assign tenant'}</span>
        <span className="mt-1.5 flex items-center gap-3 text-xs text-secondary">
          <Currency amount={flat.base_rent} className="font-semibold text-primary" />
          <span className="inline-flex items-center gap-1"><Zap size={12} /> {flat.last_meter_reading.toLocaleString('en-IN')} u</span>
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="shrink-0 text-secondary/70" size={20} />
    </button>
  )
}

export function FlatsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [building, setBuilding] = useState(() => searchParams.get('building')?.trim() || 'ALL')
  const [status, setStatus] = useState<StatusFilter>('ALL')
  const [formOpen, setFormOpen] = useState(false)
  const query = useQuery({ queryKey: ['flats'], queryFn: api.listFlats })

  const filtered = useMemo(() => (query.data?.flats ?? []).filter((flat) =>
    (building === 'ALL' || flat.building === building) &&
    (status === 'ALL' || flat.status === status),
  ), [building, query.data?.flats, status])

  const grouped = useMemo(() => {
    const groups = new Map<string, Flat[]>()
    for (const flat of filtered) groups.set(flat.building, [...(groups.get(flat.building) ?? []), flat])
    return [...groups.entries()]
  }, [filtered])

  return (
    <div>
      <PageHeader description="Rent, tenant agreements, and meter readings for every property." eyebrow="Properties" title="Flats" />

      {query.isLoading ? (
        <div className="mt-7 space-y-4" role="status"><div className="h-9 w-full animate-pulse rounded-full bg-surface" /><div className="h-28 animate-pulse rounded-[22px] bg-surface" /><div className="h-28 animate-pulse rounded-[22px] bg-surface" /></div>
      ) : query.error ? (
        <section className="mt-7 rounded-3xl border border-app-border bg-surface p-6 text-center"><p className="text-sm text-secondary">{query.error.message}</p><button className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-app-bg" onClick={() => void query.refetch()} type="button"><RotateCw size={15} /> Retry</button></section>
      ) : query.data?.flats.length === 0 ? (
        <EmptyState action={<button className="inline-flex h-11 items-center gap-2 rounded-full bg-coral px-5 text-sm font-semibold text-white shadow-md shadow-coral/20" onClick={() => setFormOpen(true)} type="button"><Plus size={17} /> Add your first flat</button>} description="Add the first property, then assign its tenant and track the meter." icon={Building2} title="No flats yet" />
      ) : (
        <>
          <section aria-label="Flat filters" className="mt-6 space-y-3">
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Chip active={building === 'ALL'} onClick={() => { setBuilding('ALL'); setSearchParams({}, { replace: true }) }}>All buildings</Chip>
              {query.data?.summary.buildings.map((name) => <Chip active={building === name} key={name} onClick={() => { setBuilding(name); setSearchParams({ building: name }, { replace: true }) }}>{name}</Chip>)}
            </div>
            <div className="flex gap-2">
              {(['ALL', 'OCCUPIED', 'VACANT'] as const).map((value) => <Chip active={status === value} key={value} onClick={() => setStatus(value)}>{value === 'ALL' ? 'All status' : value === 'OCCUPIED' ? 'Occupied' : 'Vacant'}</Chip>)}
            </div>
          </section>

          <div className="mt-5 inline-flex rounded-full border border-app-border bg-surface px-4 py-2 text-xs font-semibold text-secondary">
            <span className="text-emerald-600 dark:text-emerald-400">{query.data?.summary.occupiedCount} Occupied</span><span className="mx-2 opacity-40">•</span><span className="text-amber-600 dark:text-amber-400">{query.data?.summary.vacantCount} Vacant</span>
          </div>

          {grouped.length ? <div className="mt-7 space-y-8">{grouped.map(([name, flats]) => <section key={name}><div className="mb-3 flex items-center justify-between"><h2 className="font-display text-base font-bold tracking-[-0.03em]">{name}</h2><span className="text-xs font-medium text-secondary">{flats.length} {flats.length === 1 ? 'flat' : 'flats'}</span></div><div className="space-y-3">{flats.map((flat) => <FlatCard flat={flat} key={flat.id} />)}</div></section>)}</div> : <div className="mt-8 rounded-3xl border border-dashed border-app-border p-8 text-center text-sm text-secondary">No flats match these filters.</div>}
        </>
      )}

      {query.data?.flats.length ? <button aria-label="Add flat" className="fixed bottom-[calc(6.75rem+env(safe-area-inset-bottom))] right-[max(1.25rem,calc((100vw-480px)/2+1.25rem))] z-30 grid size-14 place-items-center rounded-full bg-primary text-app-bg shadow-xl transition-transform active:scale-90" onClick={() => setFormOpen(true)} type="button"><Plus size={24} strokeWidth={2.5} /></button> : null}
      <FlatFormSheet onOpenChange={setFormOpen} open={formOpen} />
    </div>
  )
}
