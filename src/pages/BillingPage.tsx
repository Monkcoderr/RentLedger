import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Edit3, LoaderCircle, Lock, Plus, ReceiptText, RotateCw, Trash2, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ExtraChargeSheet } from '../components/billing/ExtraChargeSheet'
import { AndroidSheet } from '../components/ui/AndroidSheet'
import { Currency } from '../components/ui/Currency'
import { EmptyState } from '../components/ui/PageScaffold'
import { api, type BillingSheetItem } from '../lib/api'

interface Draft {
  reading: string
  extraCharges: number
  extraNote: string
  editing: boolean
}

interface CalculatedDraft {
  item: BillingSheetItem
  draft: Draft
  currReading: number
  units: number
  electricity: number
  rentAndFixed: number
  total: number
}

function localMonth(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
}

function validMonth(value: string | null): value is string {
  return Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value))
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

function readingLabel(value: number): string {
  return value.toLocaleString('en-IN', { maximumFractionDigits: 3 })
}

function todayInIst(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function dateDistance(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number)
  const [toYear, toMonth, toDay] = to.split('-').map(Number)
  return Math.round((Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / 86_400_000)
}

function dueDateLabel(date: string, today: string): string {
  if (date === today) return 'Due Today'
  return `Due ${new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))}`
}

function statusClass(status: 'UNPAID' | 'PARTIAL' | 'PAID'): string {
  if (status === 'PAID') return 'bg-emerald-500/12 text-emerald-500'
  if (status === 'PARTIAL') return 'bg-amber-500/12 text-amber-500'
  return 'bg-coral/10 text-coral'
}

export function BillingPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const inputRefs = useRef(new Map<number, HTMLInputElement>())
  const cardRefs = useRef(new Map<number, HTMLElement>())
  const deepLinkHandled = useRef(false)
  const targetFlatIdValue = searchParams.get('flatId')
  const targetFlatId = targetFlatIdValue && /^\d+$/.test(targetFlatIdValue) ? Number(targetFlatIdValue) : null
  const [month, setMonth] = useState(() => validMonth(searchParams.get('month')) ? searchParams.get('month')! : localMonth())
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [extraFlatId, setExtraFlatId] = useState<number | null>(null)
  const [rateOpen, setRateOpen] = useState(false)
  const [rateOverride, setRateOverride] = useState<number | null>(null)
  const [rateInput, setRateInput] = useState('8')
  const [rateError, setRateError] = useState('')
  const [dueFilter, setDueFilter] = useState<'ALL' | 'DUE_SOON'>('ALL')
  const [highlightedFlatId, setHighlightedFlatId] = useState<number | null>(null)

  const query = useQuery({
    queryKey: ['billing-sheet', month],
    queryFn: () => api.billingSheet(month),
  })
  const items = query.data?.items ?? []
  const unitRate = rateOverride ?? query.data?.default_unit_rate ?? 8
  const todayIst = todayInIst()

  useEffect(() => {
    if (!targetFlatId || deepLinkHandled.current || !items.some((item) => item.flat_id === targetFlatId)) return
    deepLinkHandled.current = true
    setDueFilter('ALL')
    setHighlightedFlatId(targetFlatId)
    const focusTimer = window.setTimeout(() => {
      const card = cardRefs.current.get(targetFlatId)
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      window.setTimeout(() => {
        const input = inputRefs.current.get(targetFlatId)
        input?.focus({ preventScroll: true })
        input?.select()
      }, 350)
    }, 50)
    const highlightTimer = window.setTimeout(() => setHighlightedFlatId(null), 3000)
    return () => { window.clearTimeout(focusTimer); window.clearTimeout(highlightTimer) }
  }, [items, targetFlatId])

  function changeMonth(offset: number) {
    const next = shiftMonth(month, offset)
    setMonth(next)
    setSearchParams({ month: next }, { replace: true })
    setDrafts({})
    setExtraFlatId(null)
    setRateOverride(null)
  }

  function setReading(item: BillingSheetItem, reading: string) {
    setDrafts((current) => ({
      ...current,
      [item.flat_id]: {
        reading,
        extraCharges: current[item.flat_id]?.extraCharges ?? 0,
        extraNote: current[item.flat_id]?.extraNote ?? '',
        editing: current[item.flat_id]?.editing ?? false,
      },
    }))
  }

  function beginEdit(item: BillingSheetItem) {
    const bill = item.existing_bill
    if (!bill || bill.paid_amount > 0) return
    setDrafts((current) => ({
      ...current,
      [item.flat_id]: {
        reading: String(bill.curr_reading),
        extraCharges: bill.extra_charges,
        extraNote: bill.extra_charges_note ?? '',
        editing: true,
      },
    }))
    requestAnimationFrame(() => inputRefs.current.get(item.flat_id)?.focus())
  }

  function openExtra(item: BillingSheetItem) {
    setDrafts((current) => ({
      ...current,
      [item.flat_id]: current[item.flat_id] ?? {
        reading: '',
        extraCharges: 0,
        extraNote: '',
        editing: false,
      },
    }))
    setExtraFlatId(item.flat_id)
  }

  const calculations = useMemo(() => {
    const result = new Map<number, CalculatedDraft>()
    for (const item of items) {
      const draft = drafts[item.flat_id]
      if (!draft || draft.reading.trim() === '') continue
      if (item.existing_bill && item.existing_bill.paid_amount > 0) continue
      const currReading = Number(draft.reading)
      if (!Number.isFinite(currReading) || currReading < item.prev_reading) continue
      if (!Number.isSafeInteger(draft.extraCharges) || draft.extraCharges < 0) continue
      const units = Math.max(0, currReading - item.prev_reading)
      const electricity = Math.round(units * unitRate)
      const rentAndFixed = item.base_rent + item.water_charge + item.maintenance_charge
      const total = rentAndFixed + electricity + draft.extraCharges
      if (![electricity, rentAndFixed, total].every(Number.isSafeInteger)) continue
      result.set(item.flat_id, { item, draft, currReading, units, electricity, rentAndFixed, total })
    }
    return result
  }, [drafts, items, unitRate])

  const staged = [...calculations.values()]
  const runningTotal = items.reduce((sum, item) => {
    const calculation = calculations.get(item.flat_id)
    return sum + (calculation?.total ?? item.existing_bill?.total_amount ?? 0)
  }, 0)
  const completedCount = items.filter((item) => calculations.has(item.flat_id) || Boolean(item.existing_bill)).length

  const generation = useMutation({
    mutationFn: () => api.generateBills({
      billing_month: month,
      unit_rate: unitRate,
      entries: staged.map(({ item, draft, currReading }) => ({
        flat_id: item.flat_id,
        curr_reading: currReading,
        extra_charges: draft.extraCharges,
        extra_charges_note: draft.extraNote,
      })),
    }),
    onSuccess: async ({ generated_count }) => {
      setDrafts({})
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing-sheet'] }),
        queryClient.invalidateQueries({ queryKey: ['flats'] }),
        queryClient.invalidateQueries({ queryKey: ['flat'] }),
      ])
      navigator.vibrate?.(12)
      toast.success(`${generated_count} ${generated_count === 1 ? 'bill' : 'bills'} generated`)
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not generate bills.'),
  })

  const deletion = useMutation({
    mutationFn: (billId: number) => api.deleteBill(billId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing-sheet'] }),
        queryClient.invalidateQueries({ queryKey: ['flats'] }),
        queryClient.invalidateQueries({ queryKey: ['flat'] }),
      ])
      navigator.vibrate?.(8)
      toast.success('Bill deleted and meter restored')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not delete the bill.'),
  })

  const displayItems = useMemo(() => {
    const sorted = [...items].sort((left, right) => {
      const leftDistance = dateDistance(todayIst, left.due_date)
      const rightDistance = dateDistance(todayIst, right.due_date)
      const leftScore = leftDistance === 0 ? 0 : leftDistance > 0 && leftDistance <= 2 ? leftDistance : 100 + Math.abs(leftDistance)
      const rightScore = rightDistance === 0 ? 0 : rightDistance > 0 && rightDistance <= 2 ? rightDistance : 100 + Math.abs(rightDistance)
      return leftScore - rightScore || left.building.localeCompare(right.building) || left.flat_number.localeCompare(right.flat_number)
    })
    return dueFilter === 'DUE_SOON'
      ? sorted.filter((item) => { const days = dateDistance(todayIst, item.due_date); return days >= 0 && days <= 2 })
      : sorted
  }, [dueFilter, items, todayIst])

  const grouped = useMemo(() => {
    const groups = new Map<string, BillingSheetItem[]>()
    for (const item of displayItems) groups.set(item.building, [...(groups.get(item.building) ?? []), item])
    return [...groups.entries()]
  }, [displayItems])

  function focusNext(flatId: number) {
    const index = items.findIndex((item) => item.flat_id === flatId)
    const next = items.slice(index + 1).find((item) => !item.existing_bill)
    const input = next ? inputRefs.current.get(next.flat_id) : undefined
    if (input) {
      input.focus()
      input.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else {
      inputRefs.current.get(flatId)?.blur()
    }
  }

  const extraItem = items.find((item) => item.flat_id === extraFlatId) ?? null
  const extraDraft = extraItem ? drafts[extraItem.flat_id] : undefined

  return (
    <div className={staged.length ? 'pb-24' : ''}>
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Monthly cycle</p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div><h1 className="font-display text-[2rem] font-bold tracking-[-0.05em]">Billing</h1><p className="mt-1 text-sm text-secondary">Rapid meter entry for occupied flats.</p></div>
        </div>
      </header>

      <section aria-label="Billing month and rate" className="mt-6 flex items-center justify-between gap-3">
        <div className="flex h-11 items-center rounded-full border border-app-border bg-surface p-1 shadow-sm">
          <button aria-label="Previous month" className="grid size-9 place-items-center rounded-full text-secondary disabled:opacity-40" disabled={generation.isPending} onClick={() => changeMonth(-1)} type="button"><ChevronLeft size={19} /></button>
          <span className="min-w-24 px-2 text-center font-display text-sm font-bold">{monthLabel(month)}</span>
          <button aria-label="Next month" className="grid size-9 place-items-center rounded-full text-secondary disabled:opacity-40" disabled={generation.isPending} onClick={() => changeMonth(1)} type="button"><ChevronRight size={19} /></button>
        </div>
        <button
          aria-label="Override unit rate"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-app-border bg-surface px-3 text-xs font-bold shadow-sm disabled:opacity-40"
          disabled={generation.isPending}
          onClick={() => { setRateInput(String(unitRate)); setRateError(''); setRateOpen(true) }}
          type="button"
        >
          <Zap className="text-amber-500" size={14} /><Currency amount={unitRate} />/u
        </button>
      </section>

      {query.isLoading ? (
        <div className="mt-6 space-y-4" role="status"><div className="h-12 animate-pulse rounded-full bg-surface" /><div className="h-64 animate-pulse rounded-[22px] bg-surface" /><div className="h-64 animate-pulse rounded-[22px] bg-surface" /></div>
      ) : query.error ? (
        <section className="mt-6 rounded-3xl border border-app-border bg-surface p-6 text-center"><p className="text-sm text-secondary">{query.error.message}</p><button className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-app-bg" onClick={() => void query.refetch()} type="button"><RotateCw size={15} /> Retry</button></section>
      ) : items.length === 0 ? (
        <EmptyState
          action={<button className="inline-flex h-11 items-center gap-2 rounded-full bg-coral px-5 text-sm font-semibold text-white" onClick={() => navigate('/flats')} type="button"><Plus size={17} /> Assign a tenant</button>}
          description="Assign tenants to flats before entering monthly meter readings."
          icon={ReceiptText}
          title="No occupied flats"
        />
      ) : (
        <>
          <div className="mt-5 flex items-center justify-between gap-4 rounded-full border border-app-border bg-surface px-4 py-3 text-xs font-semibold shadow-sm">
            <span><strong className="text-primary">{completedCount}</strong> <span className="text-secondary">of {items.length} flats billed</span></span>
            <Currency amount={runningTotal} className="font-display text-sm font-bold text-primary" />
          </div>

          <div aria-label="Due date filter" className="mt-4 grid grid-cols-2 rounded-full border border-app-border bg-surface p-1">
            <button aria-pressed={dueFilter === 'ALL'} className={`h-9 rounded-full text-xs font-bold ${dueFilter === 'ALL' ? 'bg-primary text-app-bg' : 'text-secondary'}`} onClick={() => setDueFilter('ALL')} type="button">All</button>
            <button aria-pressed={dueFilter === 'DUE_SOON'} className={`h-9 rounded-full text-xs font-bold ${dueFilter === 'DUE_SOON' ? 'bg-coral text-white' : 'text-secondary'}`} onClick={() => setDueFilter('DUE_SOON')} type="button">Due Soon</button>
          </div>

          {displayItems.length === 0 ? <section className="mt-6 rounded-[22px] border border-dashed border-app-border p-6 text-center text-sm text-secondary">No meter readings are due in the next two days.</section> : <div className="mt-7 space-y-8">
            {grouped.map(([building, buildingItems]) => (
              <section key={building}>
                <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-base font-bold">{building}</h2><span className="text-xs text-secondary">{buildingItems.length} {buildingItems.length === 1 ? 'meter' : 'meters'}</span></div>
                <div className="space-y-4">
                  {buildingItems.map((item) => {
                    const bill = item.existing_bill
                    const locked = Boolean(bill && bill.paid_amount > 0)
                    const draft = drafts[item.flat_id]
                    const editing = Boolean(draft?.editing)
                    const showInput = !bill || editing
                    const calculation = calculations.get(item.flat_id)
                    const enteredReading = draft?.reading.trim() ?? ''
                    const invalidReading = enteredReading !== '' && (!Number.isFinite(Number(enteredReading)) || Number(enteredReading) < item.prev_reading)
                    const statusLabel = locked
                      ? `Locked • ${bill?.status === 'PAID' ? 'Paid' : 'Partial'}`
                      : bill && !editing ? 'Generated' : 'Not Billed'

                    return (
                      <article className={`theme-surface rounded-[22px] border bg-surface p-4 shadow-sm transition-all duration-500 ${highlightedFlatId === item.flat_id ? 'border-coral ring-4 ring-coral/20' : 'border-app-border'}`} key={item.flat_id} ref={(element) => { if (element) cardRefs.current.set(item.flat_id, element); else cardRefs.current.delete(item.flat_id) }}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.12em] text-secondary">{item.building} • Flat {item.flat_number}</p><h3 className="mt-1 truncate font-display text-base font-bold">{item.tenant_name}</h3><span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[0.65rem] font-bold ${item.due_date === todayIst ? 'bg-coral/10 text-coral' : dateDistance(todayIst, item.due_date) > 0 && dateDistance(todayIst, item.due_date) <= 2 ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400' : 'bg-app-bg text-secondary'}`}>{dueDateLabel(item.due_date, todayIst)}</span></div>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-bold ${locked ? statusClass(bill!.status) : bill && !editing ? 'bg-emerald-500/12 text-emerald-500' : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'}`}>{locked ? <Lock className="mr-1 inline" size={10} /> : null}{statusLabel}</span>
                        </div>

                        {showInput ? (
                          <>
                            <div className="mt-4 grid grid-cols-[1fr_1.15fr] items-end gap-3">
                              <div className="rounded-2xl bg-app-bg px-3 py-3"><p className="text-[0.68rem] font-semibold uppercase tracking-wide text-secondary">Previous</p><p className="tabular-nums mt-1 text-sm font-bold">Prev: {readingLabel(item.prev_reading)} u</p></div>
                              <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-secondary">Current reading
                                <input
                                  aria-label={`Current reading for ${item.building} flat ${item.flat_number}`}
                                  className={`mt-1.5 h-12 w-full rounded-2xl border bg-app-bg px-4 text-right text-lg font-bold tabular-nums text-primary outline-none ${invalidReading ? 'border-red-500' : 'border-app-border focus:border-coral'}`}
                                  enterKeyHint="next"
                                  inputMode="decimal"
                                  onChange={(event) => setReading(item, event.target.value)}
                                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); focusNext(item.flat_id) } }}
                                  placeholder={readingLabel(item.prev_reading)}
                                  ref={(element) => { if (element) inputRefs.current.set(item.flat_id, element); else inputRefs.current.delete(item.flat_id) }}
                                  type="text"
                                  value={draft?.reading ?? ''}
                                />
                              </label>
                            </div>
                            {invalidReading ? <p className="mt-2 text-xs font-semibold text-red-500" role="alert">Reading cannot be lower than {readingLabel(item.prev_reading)}.</p> : null}
                            {calculation ? (
                              <div className="mt-3 rounded-2xl bg-app-bg p-3">
                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary"><span>Units: <strong className="text-primary">{readingLabel(calculation.units)} u</strong></span><span>Elec: <Currency amount={calculation.electricity} className="font-bold text-primary" /></span><span>Rent+Fixed: <Currency amount={calculation.rentAndFixed} className="font-bold text-primary" /></span></div>
                                <div className="mt-3 flex items-center justify-between border-t border-app-border pt-3"><span className="text-xs font-bold uppercase tracking-wide text-secondary">Total</span><Currency amount={calculation.total} className="font-display text-lg font-bold" /></div>
                              </div>
                            ) : null}
                            <div className="mt-3 flex items-center justify-between gap-3">
                              <button className="inline-flex h-9 items-center gap-1 rounded-full border border-app-border px-3 text-xs font-bold text-secondary" onClick={() => openExtra(item)} type="button"><Plus size={13} /> Extra</button>
                              {draft && draft.extraCharges > 0 ? <span className="truncate text-xs text-secondary">Extra: <Currency amount={draft.extraCharges} className="font-bold text-primary" />{draft.extraNote ? ` • ${draft.extraNote}` : ''}</span> : null}
                            </div>
                          </>
                        ) : bill ? (
                          <div className="mt-4">
                            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-app-bg p-3 text-xs"><span className="text-secondary">Meter</span><strong className="text-right tabular-nums">{readingLabel(bill.prev_reading)} → {readingLabel(bill.curr_reading)} u</strong><span className="text-secondary">Electricity</span><Currency amount={bill.electricity_amount} className="text-right font-bold" /><span className="text-secondary">Current charges</span><Currency amount={bill.total_amount} className="text-right font-bold" /></div>
                            {!locked ? <div className="mt-3 grid grid-cols-2 gap-2"><button className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-app-border text-xs font-bold" onClick={() => beginEdit(item)} type="button"><Edit3 size={14} /> Edit</button><button aria-label={`Delete bill for ${item.building} flat ${item.flat_number}`} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-red-500/20 text-xs font-bold text-red-500" disabled={deletion.isPending} onClick={() => { if (window.confirm(`Delete the ${monthLabel(month)} bill for ${item.building} • ${item.flat_number}?`)) deletion.mutate(bill.id) }} type="button"><Trash2 size={14} /> Delete</button></div> : null}
                          </div>
                        ) : null}

                        {item.live_prior_arrears > 0 ? <div className="mt-3 inline-flex rounded-full bg-amber-500/12 px-3 py-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">Prev Arrears: <Currency amount={item.live_prior_arrears} className="ml-1" /></div> : null}
                      </article>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>}
        </>
      )}

      {staged.length > 0 ? (
        <div className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 w-[calc(100%-2rem)] max-w-[448px] -translate-x-1/2">
          <button className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-display text-sm font-bold text-app-bg shadow-[0_16px_36px_rgba(0,0,0,0.28)] disabled:opacity-60" disabled={generation.isPending} onClick={() => generation.mutate()} type="button">
            {generation.isPending ? <LoaderCircle className="animate-spin" size={18} /> : null}
            Generate {staged.length} {staged.length === 1 ? 'Bill' : 'Bills'} • <Currency amount={staged.reduce((sum, entry) => sum + entry.total, 0)} />
          </button>
        </div>
      ) : null}

      {extraItem && extraDraft ? (
        <ExtraChargeSheet
          amount={extraDraft.extraCharges}
          flatId={extraItem.flat_id}
          flatLabel={`${extraItem.building} • ${extraItem.flat_number}`}
          note={extraDraft.extraNote}
          onOpenChange={(open) => { if (!open) setExtraFlatId(null) }}
          onSave={(amount, note) => setDrafts((current) => ({ ...current, [extraItem.flat_id]: { ...current[extraItem.flat_id], extraCharges: amount, extraNote: note } }))}
          open={extraFlatId !== null}
        />
      ) : null}

      <AndroidSheet description="Use one electricity rate for every staged bill in this batch." id="billing-rate" onOpenChange={setRateOpen} open={rateOpen} title="Unit rate">
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault()
          const next = Number(rateInput)
          if (!Number.isFinite(next) || next <= 0) { setRateError('Unit rate must be greater than zero.'); return }
          setRateOverride(next)
          setRateOpen(false)
        }}>
          <label className="block text-sm font-semibold">Rupees per unit<input aria-label="Batch unit rate" className="mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm outline-none focus:border-coral" inputMode="decimal" min="0.01" onChange={(event) => setRateInput(event.target.value)} step="any" type="number" value={rateInput} /></label>
          {rateError ? <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-500" role="alert">{rateError}</p> : null}
          <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white" type="submit">Use this rate</button>
        </form>
      </AndroidSheet>
    </div>
  )
}
