import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type Tenant, type TenantInput, type TenantUpdateInput } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'

interface TenantFormSheetProps {
  flatId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  tenant?: Tenant | null
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none placeholder:text-secondary/60 focus:border-coral'

function today(): string {
  const value = new Date()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

export function TenantFormSheet({ flatId, open, onOpenChange, tenant }: TenantFormSheetProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [deposit, setDeposit] = useState('0')
  const [moveInDate, setMoveInDate] = useState(today())
  const [agreementEndDate, setAgreementEndDate] = useState('')
  const [driveLink, setDriveLink] = useState('')
  const [error, setError] = useState('')
  const isEditing = Boolean(tenant)

  useEffect(() => {
    if (!open) return
    setName(tenant?.name ?? '')
    setPhone(tenant?.phone ?? '')
    setDeposit(String(tenant?.security_deposit ?? 0))
    setMoveInDate(tenant?.move_in_date ?? today())
    setAgreementEndDate(tenant?.agreement_end_date ?? '')
    setDriveLink(tenant?.drive_doc_link ?? '')
    setError('')
  }, [open, tenant])

  const mutation = useMutation({
    mutationFn: (input: TenantInput | TenantUpdateInput) => tenant
      ? api.updateTenant(tenant.id, input as TenantUpdateInput)
      : api.onboardTenant(flatId, input as TenantInput),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['flats'] }),
        queryClient.invalidateQueries({ queryKey: ['flat', flatId] }),
      ])
      navigator.vibrate?.(10)
      toast.success(tenant ? 'Tenant updated' : 'Tenant assigned')
      onOpenChange(false)
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save the tenant.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const amount = Number(deposit)
    if (!name.trim()) return setError('Tenant name is required.')
    if (!/^\d{10,15}$/.test(phone.trim())) return setError('Phone number must contain 10 to 15 digits.')
    if (!Number.isInteger(amount) || amount < 0) return setError('Security deposit must be a whole rupee amount.')
    if (!isEditing && !/^\d{4}-\d{2}-\d{2}$/.test(moveInDate)) return setError('Move-in date is required.')
    if (driveLink.trim()) {
      try {
        if (new URL(driveLink.trim()).protocol !== 'https:') throw new Error()
      } catch {
        return setError('Document link must start with https://')
      }
    }

    const shared = {
      name: name.trim(),
      phone: phone.trim(),
      security_deposit: amount,
      agreement_end_date: agreementEndDate || null,
      drive_doc_link: driveLink.trim(),
    }
    mutation.mutate(isEditing ? shared : { ...shared, move_in_date: moveInDate })
  }

  return (
    <AndroidSheet
      description={isEditing ? 'Keep tenant contact, deposit, agreement, and document details current.' : 'Record the agreement and deposit before marking this flat occupied.'}
      id={isEditing ? `edit-tenant-${tenant!.id}` : `onboard-tenant-${flatId}`}
      onOpenChange={onOpenChange}
      open={open}
      title={isEditing ? 'Edit tenant' : 'Assign new tenant'}
    >
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm font-semibold">Tenant name
          <input aria-label="Tenant name" className={inputClass} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Full name" value={name} />
        </label>
        <label className="block text-sm font-semibold">Phone number
          <input aria-label="Phone number" className={inputClass} inputMode="tel" maxLength={15} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="10–15 digits" value={phone} />
        </label>
        <label className="block text-sm font-semibold">Security deposit
          <input aria-label="Security deposit" className={inputClass} inputMode="numeric" min="0" onChange={(e) => setDeposit(e.target.value)} step="1" type="number" value={deposit} />
        </label>
        {!isEditing ? (
          <label className="block text-sm font-semibold">Move-in date
            <input aria-label="Move-in date" className={inputClass} onChange={(e) => setMoveInDate(e.target.value)} type="date" value={moveInDate} />
          </label>
        ) : null}
        <label className="block text-sm font-semibold">Agreement end <span className="font-normal text-secondary">(optional)</span>
          <input aria-label="Agreement end date" className={inputClass} onChange={(e) => setAgreementEndDate(e.target.value)} type="date" value={agreementEndDate} />
        </label>
        <label className="block text-sm font-semibold">Google Drive document <span className="font-normal text-secondary">(optional)</span>
          <input aria-label="Google Drive document link" className={inputClass} inputMode="url" onChange={(e) => setDriveLink(e.target.value)} placeholder="https://drive.google.com/…" type="url" value={driveLink} />
        </label>
        {error ? <p className="rounded-2xl bg-coral/10 px-4 py-3 text-sm font-medium text-coral" role="alert">{error}</p> : null}
        <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white shadow-lg shadow-coral/20 transition-transform disabled:opacity-50" disabled={mutation.isPending} type="submit">
          {mutation.isPending ? 'Saving…' : isEditing ? 'Save tenant' : 'Assign tenant'}
        </button>
      </form>
    </AndroidSheet>
  )
}
