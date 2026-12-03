import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, MessageCircle } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type Flat, type MoveOutInput, type Settlement } from '../../lib/api'
import { buildDirectWhatsAppUrl } from '../../lib/whatsapp'
import { AndroidSheet } from '../ui/AndroidSheet'
import { Currency, formatINR } from '../ui/Currency'

interface MoveOutSheetProps {
  flat: Flat
  open: boolean
  onOpenChange: (open: boolean) => void
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none focus:border-coral'

function today(): string {
  const value = new Date()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

export function MoveOutSheet({ flat, open, onOpenChange }: MoveOutSheetProps) {
  const queryClient = useQueryClient()
  const [moveOutDate, setMoveOutDate] = useState(today())
  const [finalReading, setFinalReading] = useState(String(flat.last_meter_reading))
  const [unitRate, setUnitRate] = useState('8')
  const [proratedRent, setProratedRent] = useState('0')
  const [deductions, setDeductions] = useState('0')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [settlement, setSettlement] = useState<Settlement | null>(null)

  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: api.settings,
    enabled: open,
  })

  useEffect(() => {
    if (!open) return
    setMoveOutDate(today())
    setFinalReading(String(flat.last_meter_reading))
    setProratedRent('0')
    setDeductions('0')
    setNotes('')
    setError('')
    setSettlement(null)
  }, [flat.id, open])

  useEffect(() => {
    if (open && settings.data) setUnitRate(String(settings.data.default_unit_rate))
  }, [open, settings.data])

  const preview = useMemo(() => {
    const final = Number(finalReading)
    const rate = Number(unitRate)
    const rent = Number(proratedRent)
    const extra = Number(deductions)
    const units = Number.isFinite(final) ? Math.max(0, final - flat.last_meter_reading) : 0
    const electricity = Math.round(units * (Number.isFinite(rate) ? Math.max(0, rate) : 0))
    const total = (Number.isFinite(rent) ? Math.max(0, rent) : 0) + electricity + (Number.isFinite(extra) ? Math.max(0, extra) : 0)
    const net = (flat.active_tenant?.security_deposit ?? 0) - total
    return { units, electricity, total, net }
  }, [deductions, finalReading, flat.active_tenant?.security_deposit, flat.last_meter_reading, proratedRent, unitRate])

  const mutation = useMutation({
    mutationFn: (input: MoveOutInput) => api.moveOut(flat.id, input),
    onSuccess: async ({ settlement: result }) => {
      setSettlement(result)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['flats'] }),
        queryClient.invalidateQueries({ queryKey: ['flat', flat.id] }),
      ])
      navigator.vibrate?.(12)
      toast.success('Tenant moved out and settlement calculated')
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not complete move-out.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const final = Number(finalReading)
    const rate = Number(unitRate)
    const rent = Number(proratedRent)
    const extra = Number(deductions)
    if (!Number.isFinite(final) || final < flat.last_meter_reading) {
      return setError(`Final meter reading cannot be lower than ${flat.last_meter_reading}.`)
    }
    if (!Number.isFinite(rate) || rate < 0) return setError('Unit rate must be zero or more.')
    if (![rent, extra].every((value) => Number.isInteger(value) && value >= 0)) {
      return setError('Rent and deductions must be whole rupee amounts.')
    }
    mutation.mutate({
      move_out_date: moveOutDate,
      final_meter_reading: final,
      unit_rate: rate,
      prorated_rent: rent,
      deductions: extra,
      notes: notes.trim(),
    })
  }

  const shareMessage = settlement ? [
    `FlatLedger settlement — ${flat.building} • ${flat.flat_number}`,
    `Tenant: ${settlement.tenant_name}`,
    `Move-out: ${settlement.move_out_date}`,
    `Electricity: ${settlement.units_consumed} units × ₹${settlement.unit_rate} = ${formatINR(settlement.electricity_cost)}`,
    `Prorated rent: ${formatINR(settlement.prorated_rent)}`,
    `Deductions: ${formatINR(settlement.deductions)}`,
    `Total dues: ${formatINR(settlement.total_dues)}`,
    `Security deposit: ${formatINR(settlement.security_deposit)}`,
    settlement.net_settlement >= 0
      ? `Refund to tenant: ${formatINR(settlement.refund_amount)}`
      : `Balance owed by tenant: ${formatINR(settlement.balance_owed)}`,
    settlement.notes ? `Notes: ${settlement.notes}` : '',
  ].filter(Boolean).join('\n') : ''

  return (
    <AndroidSheet
      description="Calculate final electricity and deposit dues before making the flat vacant."
      id={`move-out-${flat.id}`}
      onOpenChange={onOpenChange}
      open={open}
      title={settlement ? 'Settlement ready' : 'Move-out & settle'}
    >
      {settlement ? (
        <div className="space-y-5 text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-500/12 text-emerald-500"><CheckCircle2 size={30} /></span>
          <div><p className="text-sm text-secondary">{settlement.net_settlement >= 0 ? 'Refund to tenant' : 'Balance owed by tenant'}</p><Currency amount={settlement.net_settlement >= 0 ? settlement.refund_amount : settlement.balance_owed} className={`font-display mt-1 text-3xl font-bold ${settlement.net_settlement >= 0 ? 'text-emerald-500' : 'text-red-500'}`} /></div>
          <div className="rounded-3xl bg-app-bg p-4 text-left text-sm">
            <div className="flex justify-between py-1.5 text-secondary"><span>Electricity</span><Currency amount={settlement.electricity_cost} className="font-semibold text-primary" /></div>
            <div className="flex justify-between py-1.5 text-secondary"><span>Prorated rent</span><Currency amount={settlement.prorated_rent} className="font-semibold text-primary" /></div>
            <div className="flex justify-between py-1.5 text-secondary"><span>Deductions</span><Currency amount={settlement.deductions} className="font-semibold text-primary" /></div>
            <div className="mt-2 flex justify-between border-t border-app-border pt-3 font-semibold"><span>Total dues</span><Currency amount={settlement.total_dues} /></div>
          </div>
          <a className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-bold text-white transition-transform" href={buildDirectWhatsAppUrl(settlement.tenant_phone, shareMessage)} rel="noreferrer" target="_blank"><MessageCircle size={19} /> Share Settlement on WhatsApp</a>
          <button className="h-12 w-full rounded-2xl border border-app-border font-semibold text-primary" onClick={() => onOpenChange(false)} type="button">Done</button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <div className="rounded-2xl bg-app-bg px-4 py-3 text-sm"><span className="text-secondary">Previous meter reading</span><strong className="tabular-nums float-right">{flat.last_meter_reading.toLocaleString('en-IN')} u</strong></div>
          <label className="block text-sm font-semibold">Move-out date<input aria-label="Move-out date" className={inputClass} onChange={(e) => setMoveOutDate(e.target.value)} type="date" value={moveOutDate} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-semibold">Final meter<input aria-label="Final meter reading" className={inputClass} inputMode="decimal" min={flat.last_meter_reading} onChange={(e) => setFinalReading(e.target.value)} step="any" type="number" value={finalReading} /></label>
            <label className="text-sm font-semibold">Rate / unit<input aria-label="Unit rate" className={inputClass} inputMode="decimal" min="0" onChange={(e) => setUnitRate(e.target.value)} step="any" type="number" value={unitRate} /></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-semibold">Prorated rent<input aria-label="Prorated rent" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setProratedRent(e.target.value)} step="1" type="number" value={proratedRent} /></label>
            <label className="text-sm font-semibold">Deductions<input aria-label="Deductions" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setDeductions(e.target.value)} step="1" type="number" value={deductions} /></label>
          </div>
          <label className="block text-sm font-semibold">Notes <span className="font-normal text-secondary">(optional)</span><textarea aria-label="Settlement notes" className="mt-1.5 min-h-20 w-full resize-none rounded-2xl border border-app-border bg-app-bg px-4 py-3 text-sm outline-none focus:border-coral" maxLength={1000} onChange={(e) => setNotes(e.target.value)} value={notes} /></label>
          <section className="rounded-3xl border border-app-border bg-app-bg p-4">
            <div className="flex justify-between text-sm text-secondary"><span>{preview.units.toLocaleString('en-IN')} electricity units</span><Currency amount={preview.electricity} className="font-semibold text-primary" /></div>
            <div className="mt-2 flex justify-between text-sm text-secondary"><span>Total dues</span><Currency amount={preview.total} className="font-semibold text-primary" /></div>
            <div className="mt-4 flex items-end justify-between border-t border-app-border pt-4"><span className="text-sm font-semibold">{preview.net >= 0 ? 'Refund to Tenant' : 'Balance Owed by Tenant'}</span><Currency amount={Math.abs(preview.net)} className={`font-display text-xl font-bold ${preview.net >= 0 ? 'text-emerald-500' : 'text-red-500'}`} /></div>
          </section>
          {error ? <p className="rounded-2xl bg-coral/10 px-4 py-3 text-sm font-medium text-coral" role="alert">{error}</p> : null}
          <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white shadow-lg shadow-coral/20 transition-transform disabled:opacity-50" disabled={mutation.isPending} type="submit">{mutation.isPending ? 'Settling…' : 'Confirm move-out'}</button>
        </form>
      )}
    </AndroidSheet>
  )
}
