import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type Flat, type FlatInput } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'

interface FlatFormSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  flat?: Flat | null
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none transition-colors placeholder:text-secondary/60 focus:border-coral'

export function FlatFormSheet({ open, onOpenChange, flat }: FlatFormSheetProps) {
  const queryClient = useQueryClient()
  const [building, setBuilding] = useState('')
  const [flatNumber, setFlatNumber] = useState('')
  const [baseRent, setBaseRent] = useState('')
  const [waterCharge, setWaterCharge] = useState('0')
  const [maintenanceCharge, setMaintenanceCharge] = useState('0')
  const [meterReading, setMeterReading] = useState('0')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setBuilding(flat?.building ?? '')
    setFlatNumber(flat?.flat_number ?? '')
    setBaseRent(flat ? String(flat.base_rent) : '')
    setWaterCharge(String(flat?.water_charge ?? 0))
    setMaintenanceCharge(String(flat?.maintenance_charge ?? 0))
    setMeterReading(String(flat?.last_meter_reading ?? 0))
    setError('')
  }, [flat, open])

  const mutation = useMutation({
    mutationFn: (input: FlatInput) => flat ? api.updateFlat(flat.id, input) : api.createFlat(input),
    onSuccess: async (result) => {
      queryClient.setQueryData(['flat', result.flat.id], (current: unknown) =>
        current && typeof current === 'object' ? { ...current, flat: result.flat } : current,
      )
      await queryClient.invalidateQueries({ queryKey: ['flats'] })
      if (flat) await queryClient.invalidateQueries({ queryKey: ['flat', flat.id] })
      navigator.vibrate?.(10)
      toast.success(flat ? 'Flat updated' : 'Flat added')
      onOpenChange(false)
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save this flat.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const moneyValues = [baseRent, waterCharge, maintenanceCharge].map(Number)
    const reading = Number(meterReading)
    if (!building.trim() || !flatNumber.trim()) {
      setError('Building and flat number are required.')
      return
    }
    if (moneyValues.some((value) => !Number.isInteger(value) || value < 0)) {
      setError('Rent and charges must be whole rupee amounts of zero or more.')
      return
    }
    if (!Number.isFinite(reading) || reading < 0) {
      setError('Meter reading must be zero or more.')
      return
    }
    mutation.mutate({
      building: building.trim(),
      flat_number: flatNumber.trim(),
      base_rent: moneyValues[0],
      water_charge: moneyValues[1],
      maintenance_charge: moneyValues[2],
      last_meter_reading: reading,
    })
  }

  return (
    <AndroidSheet
      description={flat ? 'Update rent, fixed charges, and the current meter value.' : 'Add a property to start tracking its tenant and rent.'}
      id={flat ? `edit-flat-${flat.id}` : 'add-flat'}
      onOpenChange={onOpenChange}
      open={open}
      title={flat ? 'Edit flat' : 'Add a flat'}
    >
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold text-primary">Building
            <input aria-label="Building" className={inputClass} maxLength={120} onChange={(e) => setBuilding(e.target.value)} placeholder="Building A" value={building} />
          </label>
          <label className="text-sm font-semibold text-primary">Flat number
            <input aria-label="Flat number" className={inputClass} maxLength={40} onChange={(e) => setFlatNumber(e.target.value)} placeholder="101" value={flatNumber} />
          </label>
        </div>
        <label className="block text-sm font-semibold text-primary">Base rent
          <input aria-label="Base rent" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setBaseRent(e.target.value)} placeholder="15000" step="1" type="number" value={baseRent} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold text-primary">Water charge
            <input aria-label="Water charge" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setWaterCharge(e.target.value)} step="1" type="number" value={waterCharge} />
          </label>
          <label className="text-sm font-semibold text-primary">Maintenance
            <input aria-label="Maintenance charge" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setMaintenanceCharge(e.target.value)} step="1" type="number" value={maintenanceCharge} />
          </label>
        </div>
        <label className="block text-sm font-semibold text-primary">Current meter reading
          <input aria-label="Current meter reading" className={inputClass} inputMode="decimal" min="0" onChange={(e) => setMeterReading(e.target.value)} step="any" type="number" value={meterReading} />
        </label>
        {error ? <p className="rounded-2xl bg-coral/10 px-4 py-3 text-sm font-medium text-coral" role="alert">{error}</p> : null}
        <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white shadow-lg shadow-coral/20 transition-transform disabled:opacity-50" disabled={mutation.isPending} type="submit">
          {mutation.isPending ? 'Saving…' : flat ? 'Save changes' : 'Add flat'}
        </button>
      </form>
    </AndroidSheet>
  )
}
