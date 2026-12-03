import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DatabaseBackup } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type FlatLedgerBackup } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'

interface RestoreBackupSheetProps {
  backup: FlatLedgerBackup | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onRestored: () => void
}

export function RestoreBackupSheet({ backup, open, onOpenChange, onRestored }: RestoreBackupSheetProps) {
  const queryClient = useQueryClient()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setPin(''); setError('') } }, [open])

  const mutation = useMutation({
    mutationFn: () => api.restoreBackup(pin, backup!),
    onSuccess: async ({ restored }) => {
      await queryClient.invalidateQueries()
      navigator.vibrate?.([12, 35, 12])
      toast.success(`Restored ${restored.flats} flats and ${restored.bills} bills`)
      onRestored()
      onOpenChange(false)
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not restore this backup.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (!backup) return setError('Choose a valid FlatLedger backup first.')
    if (!/^\d{4,6}$/.test(pin)) return setError('Enter your current 4 to 6 digit PIN.')
    mutation.mutate()
  }

  return <AndroidSheet description="This replaces ledger records while preserving the current PIN and active session." id="restore-backup" onOpenChange={onOpenChange} open={open} title="Confirm restore">{backup ? <form className="space-y-5" onSubmit={submit}><div className="rounded-3xl bg-app-bg p-4"><span className="grid size-12 place-items-center rounded-2xl bg-violet-500/12 text-violet-accent"><DatabaseBackup size={22} /></span><p className="mt-4 font-display font-bold">Backup preview</p><p className="mt-2 text-sm leading-6 text-secondary">Will restore {backup.flats.length} flats, {backup.tenants.length} tenants, {backup.bills.length} bills, and {backup.payments.length} payments.</p></div><label className="block text-sm font-semibold">Current PIN<input aria-label="Restore current PIN" autoComplete="off" className="mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-center text-lg font-bold tracking-[0.28em] outline-none focus:border-coral" inputMode="numeric" maxLength={6} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} type="password" value={pin} /></label>{error ? <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-medium text-red-500" role="alert">{error}</p> : null}<button className="h-13 w-full rounded-2xl bg-red-500 font-display font-bold text-white disabled:opacity-50" disabled={mutation.isPending} type="submit">{mutation.isPending ? 'Restoring…' : 'Replace ledger from backup'}</button></form> : <p className="text-sm text-secondary">No backup selected.</p>}</AndroidSheet>
}
