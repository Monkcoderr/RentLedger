import { useMutation } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'

interface ChangePinSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-center text-lg font-bold tracking-[0.28em] outline-none focus:border-coral'

export function ChangePinSheet({ open, onOpenChange }: ChangePinSheetProps) {
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setCurrentPin(''); setNewPin(''); setConfirmPin(''); setError('')
  }, [open])

  const mutation = useMutation({
    mutationFn: () => api.changePin(currentPin, newPin),
    onSuccess: () => {
      navigator.vibrate?.(12)
      toast.success('PIN changed. Other sessions were revoked.')
      onOpenChange(false)
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not change the PIN.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (!/^\d{4,6}$/.test(currentPin) || !/^\d{4,6}$/.test(newPin)) return setError('PINs must contain 4 to 6 digits.')
    if (newPin === currentPin) return setError('New PIN must be different from the current PIN.')
    if (newPin !== confirmPin) return setError('New PIN confirmation does not match.')
    mutation.mutate()
  }

  const pinInput = (label: string, value: string, setValue: (value: string) => void) => <label className="block text-sm font-semibold">{label}<input aria-label={label} autoComplete="off" className={inputClass} inputMode="numeric" maxLength={6} onChange={(event) => setValue(event.target.value.replace(/\D/g, ''))} type="password" value={value} /></label>

  return <AndroidSheet description="Changing your PIN revokes every older signed session and keeps this device logged in." id="change-pin" onOpenChange={onOpenChange} open={open} title="Change PIN"><form className="space-y-4" onSubmit={submit}>{pinInput('Current PIN', currentPin, setCurrentPin)}{pinInput('New PIN', newPin, setNewPin)}{pinInput('Confirm New PIN', confirmPin, setConfirmPin)}{error ? <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-500" role="alert">{error}</p> : null}<button className="h-13 w-full rounded-2xl bg-primary font-display font-bold text-app-bg disabled:opacity-50" disabled={mutation.isPending} type="submit">{mutation.isPending ? 'Changing…' : 'Change PIN'}</button></form></AndroidSheet>
}
