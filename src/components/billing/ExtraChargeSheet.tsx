import { useEffect, useState, type FormEvent } from 'react'
import { AndroidSheet } from '../ui/AndroidSheet'

interface ExtraChargeSheetProps {
  flatId: number
  flatLabel: string
  open: boolean
  onOpenChange: (open: boolean) => void
  amount: number
  note: string
  onSave: (amount: number, note: string) => void
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none focus:border-coral'

export function ExtraChargeSheet({
  flatId,
  flatLabel,
  open,
  onOpenChange,
  amount,
  note,
  onSave,
}: ExtraChargeSheetProps) {
  const [amountValue, setAmountValue] = useState(String(amount))
  const [noteValue, setNoteValue] = useState(note)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setAmountValue(String(amount))
    setNoteValue(note)
    setError('')
  }, [amount, note, open])

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = Number(amountValue)
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      setError('Extra charge must be a whole rupee amount of zero or more.')
      return
    }
    if (noteValue.trim().length > 120) {
      setError('The note must be 120 characters or fewer.')
      return
    }
    onSave(parsed, noteValue.trim())
    navigator.vibrate?.(8)
    onOpenChange(false)
  }

  return (
    <AndroidSheet
      description={`Add a one-time charge to ${flatLabel}. This amount belongs only to the selected billing month.`}
      id={`extra-charge-${flatId}`}
      onOpenChange={onOpenChange}
      open={open}
      title="Extra charge"
    >
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm font-semibold text-primary">
          Amount
          <input
            aria-label="Extra charge amount"
            className={inputClass}
            inputMode="numeric"
            min="0"
            onChange={(event) => setAmountValue(event.target.value)}
            step="1"
            type="number"
            value={amountValue}
          />
        </label>
        <label className="block text-sm font-semibold text-primary">
          Note <span className="font-normal text-secondary">(optional)</span>
          <input
            aria-label="Extra charge note"
            className={inputClass}
            maxLength={120}
            onChange={(event) => setNoteValue(event.target.value)}
            placeholder="Plumber repair"
            value={noteValue}
          />
        </label>
        {error ? <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-500" role="alert">{error}</p> : null}
        <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white shadow-lg shadow-coral/20" type="submit">
          Save extra charge
        </button>
      </form>
    </AndroidSheet>
  )
}
