import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DatabaseBackup, Download, Eye, EyeOff, FileSpreadsheet, KeyRound, LogOut, Moon, Save, ShieldCheck, Sun, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ChangePinSheet } from '../components/settings/ChangePinSheet'
import { PushNotificationsCard } from '../components/settings/PushNotificationsCard'
import { RemindersCard } from '../components/settings/RemindersCard'
import { RestoreBackupSheet } from '../components/settings/RestoreBackupSheet'
import { PageHeader } from '../components/ui/PageScaffold'
import { useAuth } from '../context/AuthContext'
import { usePrivacy } from '../context/PrivacyContext'
import { useTheme } from '../context/ThemeContext'
import { api, type FlatLedgerBackup } from '../lib/api'

const inputClass = 'mt-1.5 h-12 w-full rounded-2xl border border-app-border bg-app-bg px-4 text-sm text-primary outline-none focus:border-coral'
const LAST_BACKUP_KEY = 'flatledger_last_backup_at'
const DAY_MS = 86_400_000

function initialLastBackup(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(LAST_BACKUP_KEY)
}

function backupStatus(timestamp: string | null): { recommended: boolean; text: string } {
  if (!timestamp) return { recommended: true, text: 'Backup recommended — last backup: Never' }
  const time = Date.parse(timestamp)
  if (!Number.isFinite(time)) return { recommended: true, text: 'Backup recommended — last backup: Never' }
  const days = Math.max(0, Math.floor((Date.now() - time) / DAY_MS))
  if (days > 30) return { recommended: true, text: `Backup recommended — last backup: ${days} days ago` }
  return { recommended: false, text: `Last backup: ${new Date(time).toLocaleDateString()}` }
}

function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function SettingsPage() {
  const queryClient = useQueryClient()
  const { logout } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const { privacyEnabled, togglePrivacy } = usePrivacy()
  const fileInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [upi, setUpi] = useState('')
  const [unitRate, setUnitRate] = useState('8')
  const [year, setYear] = useState('ALL')
  const [changePinOpen, setChangePinOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [backup, setBackup] = useState<FlatLedgerBackup | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [formInitialized, setFormInitialized] = useState(false)
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(initialLastBackup)
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings })

  useEffect(() => {
    if (!settings.data || formInitialized) return
    setName(settings.data.landlord_name)
    setUpi(settings.data.upi_id)
    setUnitRate(String(settings.data.default_unit_rate))
    setFormInitialized(true)
  }, [formInitialized, settings.data])

  const save = useMutation({
    mutationFn: () => api.updateSettings({ landlord_name: name.trim(), upi_id: upi.trim(), default_unit_rate: Number(unitRate) }),
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['settings'] }), queryClient.invalidateQueries({ queryKey: ['dashboard'] })])
      navigator.vibrate?.(10)
      toast.success('Settings saved')
    },
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : 'Could not save settings.'),
  })

  function submitSettings(event: FormEvent) {
    event.preventDefault()
    const rate = Number(unitRate)
    if (!name.trim()) return toast.error('Landlord name is required.')
    if (!Number.isFinite(rate) || rate < 0 || rate > 1000) return toast.error('Unit rate must be between 0 and 1000.')
    save.mutate()
  }

  async function exportCsv() {
    try {
      const result = await api.exportCsv(year === 'ALL' ? undefined : year)
      downloadFile(result.blob, result.filename)
      navigator.vibrate?.(8)
      toast.success('CSV report downloaded')
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : 'CSV export failed.') }
  }

  async function exportJson() {
    try {
      const result = await api.exportJson()
      downloadFile(result.blob, result.filename)
      const backedUpAt = new Date().toISOString()
      window.localStorage.setItem(LAST_BACKUP_KEY, backedUpAt)
      setLastBackupAt(backedUpAt)
      navigator.vibrate?.(8)
      toast.success('JSON backup downloaded')
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : 'Backup download failed.') }
  }

  async function chooseBackup(file: File | undefined) {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as Partial<FlatLedgerBackup>
      if (parsed.schema_version !== 1 || !Array.isArray(parsed.flats) || !Array.isArray(parsed.tenants) || !Array.isArray(parsed.bills) || !Array.isArray(parsed.payments) || !parsed.settings) throw new Error('This is not a valid FlatLedger backup.')
      setBackup(parsed as FlatLedgerBackup)
      setRestoreOpen(true)
    } catch (caught) { toast.error(caught instanceof Error ? caught.message : 'Could not read this backup.') }
    if (fileInput.current) fileInput.current.value = ''
  }

  async function handleLogout(all: boolean) {
    setIsLoggingOut(true)
    try { await logout(all) } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not sign out.')
      setIsLoggingOut(false)
    }
  }

  const currentYear = new Date().getFullYear()
  const lastBackupStatus = backupStatus(lastBackupAt)
  const card = 'neo-surface rounded-[22px] p-4'

  return <div><PageHeader description="Profile, billing defaults, security, reports, and portable backups." eyebrow="App" title="Settings" />
    {settings.isLoading || !formInitialized ? <div className="mt-6 space-y-4"><div className="h-64 animate-pulse rounded-[22px] bg-surface" /><div className="h-44 animate-pulse rounded-[22px] bg-surface" /></div> : <div className="mt-6 space-y-4">
      <section className={card}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-coral/10 text-coral"><Save size={19} /></span><div><h2 className="font-display text-[15px] font-bold">Profile & billing defaults</h2><p className="text-xs text-secondary">Used on bills, receipts, and WhatsApp reminders.</p></div></div><form className="space-y-4" onSubmit={submitSettings}><label className="block text-sm font-semibold">Landlord Name<input aria-label="Landlord Name" className={inputClass} maxLength={80} onChange={(event) => setName(event.target.value)} value={name} /></label><label className="block text-sm font-semibold">Default Electricity Rate (₹/unit)<input aria-label="Default Electricity Rate" className={inputClass} inputMode="decimal" min="0" max="1000" onChange={(event) => setUnitRate(event.target.value)} step="any" type="number" value={unitRate} /></label><label className="block text-sm font-semibold">UPI ID <span className="font-normal text-secondary">(optional)</span><input aria-label="UPI ID" className={inputClass} maxLength={100} onChange={(event) => setUpi(event.target.value)} placeholder="name@bank" value={upi} /></label><button className="h-12 w-full rounded-full bg-primary font-display text-sm font-bold text-app-bg disabled:opacity-50" disabled={save.isPending} type="submit">{save.isPending ? 'Saving…' : 'Save Changes'}</button></form></section>

      <section className={card}><h2 className="font-display text-[15px] font-bold">Appearance & privacy</h2><div className="mt-4 grid grid-cols-2 gap-3"><button aria-pressed={theme === 'light'} className={`flex h-12 items-center justify-center gap-2 rounded-2xl border text-sm font-bold ${theme === 'light' ? 'border-coral bg-coral/10 text-coral' : 'border-app-border bg-app-bg'}`} onClick={() => { if (theme !== 'light') toggleTheme() }} type="button"><Sun size={17} /> Light</button><button aria-pressed={theme === 'dark'} className={`flex h-12 items-center justify-center gap-2 rounded-2xl border text-sm font-bold ${theme === 'dark' ? 'border-coral bg-coral/10 text-coral' : 'border-app-border bg-app-bg'}`} onClick={() => { if (theme !== 'dark') toggleTheme() }} type="button"><Moon size={17} /> Dark</button></div><button aria-pressed={privacyEnabled} className="mt-3 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-app-bg px-4 text-left" onClick={togglePrivacy} type="button"><span className="grid size-9 place-items-center rounded-full bg-violet-500/12 text-violet-accent">{privacyEnabled ? <EyeOff size={17} /> : <Eye size={17} />}</span><span className="flex-1"><span className="block text-sm font-bold">Privacy Blur</span><span className="block text-xs text-secondary">{privacyEnabled ? 'Financial amounts hidden' : 'Financial amounts visible'}</span></span><span className={`h-6 w-11 rounded-full p-1 ${privacyEnabled ? 'bg-coral' : 'bg-secondary/25'}`}><span className={`block size-4 rounded-full bg-white transition-transform ${privacyEnabled ? 'translate-x-5' : ''}`} /></span></button></section>

      <PushNotificationsCard />
      <RemindersCard />

      <section className={card}><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-500"><ShieldCheck size={19} /></span><div><h2 className="font-display text-[15px] font-bold">Security</h2><p className="text-xs text-secondary">PIN and signed device sessions.</p></div></div><button className="mt-4 flex h-12 w-full items-center gap-3 rounded-2xl bg-app-bg px-4 text-sm font-bold" onClick={() => setChangePinOpen(true)} type="button"><KeyRound className="text-coral" size={18} /> Change PIN</button><div className="mt-3 grid grid-cols-2 gap-3"><button className="h-12 rounded-2xl border border-app-border text-sm font-bold" disabled={isLoggingOut} onClick={() => void handleLogout(false)} type="button">Sign Out</button><button className="h-12 rounded-2xl border border-red-500/25 text-xs font-bold text-red-500" disabled={isLoggingOut} onClick={() => void handleLogout(true)} type="button">Sign Out All Devices</button></div></section>

      <section className={card}><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-amber-500/12 text-amber-500"><DatabaseBackup size={19} /></span><div><h2 className="font-display text-[15px] font-bold">Reports & backup</h2><p className="text-xs text-secondary">Portable files with no paid storage required.</p></div></div><p className={`mt-4 rounded-2xl px-3 py-2 text-xs font-medium ${lastBackupStatus.recommended ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-app-bg text-secondary'}`}>{lastBackupStatus.text}</p><label className="mt-3 block text-xs font-bold text-secondary">CSV report year<select aria-label="CSV report year" className="mt-1.5 h-11 w-full rounded-2xl border border-app-border bg-app-bg px-3 text-sm text-primary" onChange={(event) => setYear(event.target.value)} value={year}><option value="ALL">All Years</option><option value={String(currentYear)}>{currentYear}</option><option value={String(currentYear - 1)}>{currentYear - 1}</option></select></label><div className="mt-3 space-y-2"><button className="flex h-12 w-full items-center gap-3 rounded-2xl bg-app-bg px-4 text-sm font-bold" onClick={() => void exportCsv()} type="button"><FileSpreadsheet className="text-emerald-500" size={18} /> Export CSV Report <Download className="ml-auto text-secondary" size={16} /></button><button className="flex h-12 w-full items-center gap-3 rounded-2xl bg-app-bg px-4 text-sm font-bold" onClick={() => void exportJson()} type="button"><DatabaseBackup className="text-violet-accent" size={18} /> Download JSON Backup <Download className="ml-auto text-secondary" size={16} /></button><button className="flex h-12 w-full items-center gap-3 rounded-2xl border border-app-border px-4 text-sm font-bold" onClick={() => fileInput.current?.click()} type="button"><Upload className="text-coral" size={18} /> Restore from Backup</button><input accept="application/json,.json" className="hidden" onChange={(event) => void chooseBackup(event.target.files?.[0])} ref={fileInput} type="file" /></div></section>
    </div>}
    <p className="mt-5 text-center text-xs leading-5 text-secondary">Your ledger stays in your private Cloudflare D1 database.</p>
    <ChangePinSheet onOpenChange={setChangePinOpen} open={changePinOpen} />
    <RestoreBackupSheet backup={backup} onOpenChange={setRestoreOpen} onRestored={() => setBackup(null)} open={restoreOpen} />
  </div>
}
