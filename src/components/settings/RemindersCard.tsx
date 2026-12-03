import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellPlus, Check, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { api } from '../../lib/api'

function today(): string {
  const value = new Date()
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

export function RemindersCard() {
  const queryClient = useQueryClient()
  const reminders = useQuery({ queryKey: ['reminders'], queryFn: api.listReminders })
  const flats = useQuery({ queryKey: ['flats'], queryFn: api.listFlats })
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState(today)
  const [repeatMonthly, setRepeatMonthly] = useState(false)
  const [flatId, setFlatId] = useState('')

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['reminders'] })
  const create = useMutation({
    mutationFn: () => api.createReminder({ title: title.trim(), due_date: dueDate, repeat_monthly: repeatMonthly, flat_id: flatId ? Number(flatId) : null }),
    onSuccess: async () => { setTitle(''); setRepeatMonthly(false); await refresh(); toast.success('Reminder added') },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not add reminder.'),
  })
  const complete = useMutation({
    mutationFn: (id: number) => api.updateReminder(id, { is_done: true }),
    onSuccess: async ({ reminder }) => { await refresh(); toast.success(reminder.repeat_monthly ? `Next reminder: ${reminder.due_date}` : 'Reminder completed') },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not update reminder.'),
  })
  const remove = useMutation({
    mutationFn: api.deleteReminder,
    onSuccess: async () => { await refresh(); toast.success('Reminder deleted') },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not delete reminder.'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return toast.error('Reminder title is required.')
    create.mutate()
  }

  const active = reminders.data?.reminders.filter((reminder) => !reminder.is_done) ?? []
  const inputClass = 'mt-1.5 h-11 w-full rounded-2xl border border-app-border bg-app-bg px-3 text-sm text-primary outline-none focus:border-coral'
  return <section className="neo-surface rounded-[22px] p-4">
    <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-violet-500/12 text-violet-accent"><BellPlus size={19} /></span><div><h2 className="font-display text-[15px] font-bold">Reminders</h2><p className="text-xs text-secondary">Maintenance, society dues, and other tasks.</p></div></div>
    <form className="mt-4 space-y-3" onSubmit={submit}>
      <label className="block text-xs font-bold text-secondary">Title<input aria-label="Reminder title" className={inputClass} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="Water motor servicing" value={title} /></label>
      <div className="grid grid-cols-2 gap-3"><label className="block text-xs font-bold text-secondary">Due date<input aria-label="Reminder due date" className={inputClass} onChange={(event) => setDueDate(event.target.value)} type="date" value={dueDate} /></label><label className="block text-xs font-bold text-secondary">Flat<select aria-label="Reminder flat" className={inputClass} onChange={(event) => setFlatId(event.target.value)} value={flatId}><option value="">General</option>{flats.data?.flats.map((flat) => <option key={flat.id} value={flat.id}>{flat.building} • {flat.flat_number}</option>)}</select></label></div>
      <label className="flex min-h-11 items-center gap-3 rounded-2xl bg-app-bg px-3 text-sm font-semibold"><input checked={repeatMonthly} className="size-4 accent-coral" onChange={(event) => setRepeatMonthly(event.target.checked)} type="checkbox" /> Repeat monthly</label>
      <button className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-app-bg disabled:opacity-50" disabled={create.isPending} type="submit"><Plus size={17} /> Add Reminder</button>
    </form>
    <div className="mt-4 space-y-2">{reminders.isLoading ? <div className="h-16 animate-pulse rounded-2xl bg-app-bg" /> : active.length === 0 ? <p className="rounded-2xl border border-dashed border-app-border p-4 text-center text-xs text-secondary">No active reminders.</p> : active.map((reminder) => <article className="rounded-2xl bg-app-bg p-3" key={reminder.id}><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{reminder.title}</p><p className="mt-1 text-xs text-secondary">{new Date(`${reminder.due_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}{reminder.repeat_monthly ? ' • Monthly' : ''}{reminder.building ? ` • ${reminder.building} ${reminder.flat_number}` : ''}</p></div><button aria-label={`Complete ${reminder.title}`} className="grid size-9 place-items-center rounded-full bg-emerald-500/12 text-emerald-500" disabled={complete.isPending} onClick={() => complete.mutate(reminder.id)} type="button"><Check size={17} /></button><button aria-label={`Delete ${reminder.title}`} className="grid size-9 place-items-center rounded-full bg-red-500/10 text-red-500" disabled={remove.isPending} onClick={() => remove.mutate(reminder.id)} type="button"><Trash2 size={16} /></button></div></article>)}</div>
  </section>
}
