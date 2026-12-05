import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api, type HistoricalMonthInput, type Tenant, type TenantInput, type TenantUpdateInput } from '../../lib/api'
import { AndroidSheet } from '../ui/AndroidSheet'

interface TenantFormSheetProps {
  flatId: number
  baseRent: number
  open: boolean
  onOpenChange: (open: boolean) => void
  tenant?: Tenant | null
}

type HistoricalStatus = HistoricalMonthInput['status'] | ''

interface HistoricalMonthDraft {
  billing_month: string
  status: HistoricalStatus
  rent_amount: string
  paid_amount: string
}

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none placeholder:text-secondary/60 focus:border-coral'

function today(): string {
  const value = new Date()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

function pastMonths(moveInDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(moveInDate)) return []
  const [year, month] = moveInDate.split('-').map(Number)
  const cursor = new Date(year, month - 1, 1)
  const end = new Date()
  end.setDate(1)
  end.setHours(0, 0, 0, 0)
  const result: string[] = []
  while (cursor < end && result.length < 240) {
    result.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`)
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return result
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' })
    .format(new Date(`${month}-01T00:00:00`))
}

function historyForDate(
  moveInDate: string,
  baseRent: number,
  existing: HistoricalMonthDraft[] = [],
): HistoricalMonthDraft[] {
  const byMonth = new Map(existing.map((month) => [month.billing_month, month]))
  return pastMonths(moveInDate).map((billingMonth) => byMonth.get(billingMonth) ?? {
    billing_month: billingMonth,
    status: '',
    rent_amount: String(baseRent),
    paid_amount: '',
  })
}

export function TenantFormSheet({ flatId, baseRent, open, onOpenChange, tenant }: TenantFormSheetProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [deposit, setDeposit] = useState('0')
  const [moveInDate, setMoveInDate] = useState(today())
  const [agreementEndDate, setAgreementEndDate] = useState('')
  const [driveLink, setDriveLink] = useState('')
  const [backfillEnabled, setBackfillEnabled] = useState(false)
  const [historicalMonths, setHistoricalMonths] = useState<HistoricalMonthDraft[]>([])
  const [error, setError] = useState('')
  const isEditing = Boolean(tenant)

  useEffect(() => {
    if (!open) return
    const initialMoveInDate = tenant?.move_in_date ?? today()
    setName(tenant?.name ?? '')
    setPhone(tenant?.phone ?? '')
    setDeposit(String(tenant?.security_deposit ?? 0))
    setMoveInDate(initialMoveInDate)
    setAgreementEndDate(tenant?.agreement_end_date ?? '')
    setDriveLink(tenant?.drive_doc_link ?? '')
    setBackfillEnabled(false)
    setHistoricalMonths(historyForDate(initialMoveInDate, baseRent))
    setError('')
  }, [baseRent, open, tenant])

  useEffect(() => {
    if (!open || isEditing) return
    setHistoricalMonths((current) => historyForDate(moveInDate, baseRent, current))
    if (pastMonths(moveInDate).length === 0) setBackfillEnabled(false)
  }, [baseRent, isEditing, moveInDate, open])

  const mutation = useMutation({
    mutationFn: (input: TenantInput | TenantUpdateInput) => tenant
      ? api.updateTenant(tenant.id, input as TenantUpdateInput)
      : api.onboardTenant(flatId, input as TenantInput),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['flats'] }),
        queryClient.invalidateQueries({ queryKey: ['flat', flatId] }),
        queryClient.invalidateQueries({ queryKey: ['billing-sheet'] }),
        queryClient.invalidateQueries({ queryKey: ['payments'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
      navigator.vibrate?.(10)
      toast.success(tenant ? 'Tenant updated' : backfillEnabled ? 'Tenant and past rent history added' : 'Tenant assigned')
      onOpenChange(false)
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Could not save the tenant.'),
  })

  function updateHistoricalMonth(index: number, patch: Partial<HistoricalMonthDraft>) {
    setHistoricalMonths((current) => current.map((month, monthIndex) => (
      monthIndex === index ? { ...month, ...patch } : month
    )))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const amount = Number(deposit)
    if (!name.trim()) return setError('Tenant name is required.')
    if (!/^\d{10,15}$/.test(phone.trim())) return setError('Phone number must contain 10 to 15 digits.')
    if (!Number.isInteger(amount) || amount < 0) return setError('Security deposit must be a whole rupee amount.')
    if (!isEditing && !/^\d{4}-\d{2}-\d{2}$/.test(moveInDate)) return setError('Move-in date is required.')
    if (!isEditing && moveInDate > today()) return setError('Move-in date cannot be in the future.')
    if (driveLink.trim()) {
      try {
        if (new URL(driveLink.trim()).protocol !== 'https:') throw new Error()
      } catch {
        return setError('Document link must start with https://')
      }
    }

    let history: HistoricalMonthInput[] | undefined
    if (!isEditing && backfillEnabled) {
      history = []
      for (const month of historicalMonths) {
        const rentAmount = Number(month.rent_amount)
        if (!month.status) return setError(`Choose a payment status for ${monthLabel(month.billing_month)}.`)
        if (!Number.isInteger(rentAmount) || rentAmount < 0) {
          return setError(`Rent for ${monthLabel(month.billing_month)} must be a whole rupee amount.`)
        }
        const item: HistoricalMonthInput = {
          billing_month: month.billing_month,
          status: month.status,
          rent_amount: rentAmount,
        }
        if (month.status === 'PARTIAL') {
          const paidAmount = Number(month.paid_amount)
          if (!Number.isInteger(paidAmount) || paidAmount <= 0 || paidAmount >= rentAmount) {
            return setError(`Partial payment for ${monthLabel(month.billing_month)} must be more than ₹0 and less than rent.`)
          }
          item.paid_amount = paidAmount
        }
        history.push(item)
      }
    }

    const shared = {
      name: name.trim(),
      phone: phone.trim(),
      security_deposit: amount,
      agreement_end_date: agreementEndDate || null,
      drive_doc_link: driveLink.trim(),
    }
    mutation.mutate(isEditing ? shared : {
      ...shared,
      move_in_date: moveInDate,
      ...(history ? { historical_months: history } : {}),
    })
  }

  const canBackfill = !isEditing && historicalMonths.length > 0

  return (
    <AndroidSheet
      description={isEditing ? 'Keep tenant contact, deposit, agreement, and document details current.' : 'Record the agreement and optionally add completed months of rent history.'}
      id={isEditing ? `edit-tenant-${tenant!.id}` : `onboard-tenant-${flatId}`}
      onOpenChange={onOpenChange}
      open={open}
      title={isEditing ? 'Edit tenant' : 'Assign tenant'}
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
            <input aria-label="Move-in date" className={inputClass} max={today()} onChange={(e) => setMoveInDate(e.target.value)} type="date" value={moveInDate} />
          </label>
        ) : null}

        {canBackfill ? (
          <section className="rounded-[22px] border border-app-border bg-app-bg p-4">
            <label className="flex items-start gap-3 text-sm font-semibold">
              <input
                checked={backfillEnabled}
                className="mt-0.5 size-5 accent-coral"
                onChange={(event) => setBackfillEnabled(event.target.checked)}
                type="checkbox"
              />
              <span>Add past rent history
                <span className="mt-1 block text-xs font-normal leading-5 text-secondary">
                  Create rent-only ledger entries for completed months since move-in. Review every month before saving.
                </span>
              </span>
            </label>

            {backfillEnabled ? (
              <div className="mt-4 space-y-3 border-t border-app-border pt-4">
                {historicalMonths.map((month, index) => (
                  <fieldset className="rounded-2xl border border-app-border bg-surface p-3" key={month.billing_month}>
                    <legend className="px-1 text-sm font-bold">{monthLabel(month.billing_month)}</legend>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="text-xs font-semibold text-secondary">Rent
                        <input
                          aria-label={`Rent for ${month.billing_month}`}
                          className={inputClass}
                          inputMode="numeric"
                          min="0"
                          onChange={(event) => updateHistoricalMonth(index, { rent_amount: event.target.value })}
                          step="1"
                          type="number"
                          value={month.rent_amount}
                        />
                      </label>
                      <label className="text-xs font-semibold text-secondary">Status
                        <select
                          aria-label={`Status for ${month.billing_month}`}
                          className={inputClass}
                          onChange={(event) => updateHistoricalMonth(index, {
                            status: event.target.value as HistoricalStatus,
                            paid_amount: event.target.value === 'PARTIAL' ? month.paid_amount : '',
                          })}
                          value={month.status}
                        >
                          <option value="">Choose</option>
                          <option value="PAID">Paid</option>
                          <option value="PARTIAL">Partial</option>
                          <option value="UNPAID">Unpaid</option>
                        </select>
                      </label>
                    </div>
                    {month.status === 'PARTIAL' ? (
                      <label className="mt-3 block text-xs font-semibold text-secondary">Amount paid
                        <input
                          aria-label={`Amount paid for ${month.billing_month}`}
                          className={inputClass}
                          inputMode="numeric"
                          min="1"
                          onChange={(event) => updateHistoricalMonth(index, { paid_amount: event.target.value })}
                          step="1"
                          type="number"
                          value={month.paid_amount}
                        />
                      </label>
                    ) : null}
                  </fieldset>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        <label className="block text-sm font-semibold">Agreement end <span className="font-normal text-secondary">(optional)</span>
          <input aria-label="Agreement end date" className={inputClass} onChange={(e) => setAgreementEndDate(e.target.value)} type="date" value={agreementEndDate} />
        </label>
        <label className="block text-sm font-semibold">Google Drive document <span className="font-normal text-secondary">(optional)</span>
          <input aria-label="Google Drive document link" className={inputClass} inputMode="url" onChange={(e) => setDriveLink(e.target.value)} placeholder="https://drive.google.com/…" type="url" value={driveLink} />
        </label>
        {error ? <p className="rounded-2xl bg-coral/10 px-4 py-3 text-sm font-medium text-coral" role="alert">{error}</p> : null}
        <button className="h-13 w-full rounded-2xl bg-coral font-display font-bold text-white shadow-lg shadow-coral/20 transition-transform disabled:opacity-50" disabled={mutation.isPending} type="submit">
          {mutation.isPending ? 'Saving…' : isEditing ? 'Save tenant' : backfillEnabled ? 'Assign & add history' : 'Assign tenant'}
        </button>
      </form>
    </AndroidSheet>
  )
}
