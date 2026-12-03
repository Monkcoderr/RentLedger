import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, BellRing, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api, type NotificationPreferences } from '../../lib/api'

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

function applicationServerKeyMatches(subscription: PushSubscription, vapidPublicKey: string): boolean {
  const currentKey = subscription.options.applicationServerKey
  if (!currentKey) return false
  const expected = urlBase64ToUint8Array(vapidPublicKey)
  const current = new Uint8Array(currentKey)
  return current.length === expected.length && current.every((value, index) => value === expected[index])
}

function subscriptionPayload(subscription: PushSubscription) {
  const json = subscription.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('Browser returned an incomplete push subscription.')
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }
}

export function PushNotificationsCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['notification-status'], queryFn: api.notificationStatus })
  const [deviceSubscribed, setDeviceSubscribed] = useState(false)
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

  useEffect(() => {
    if (!supported || !status.data?.vapidPublicKey) {
      setDeviceSubscribed(false)
      return
    }
    const vapidPublicKey = status.data.vapidPublicKey
    void navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => setDeviceSubscribed(Boolean(
        subscription && applicationServerKeyMatches(subscription, vapidPublicKey),
      )))
  }, [supported, status.data?.subscribedCount, status.data?.vapidPublicKey])

  const prefs = useMutation({
    mutationFn: (input: Partial<NotificationPreferences>) => api.updateNotificationPreferences(input),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['notification-status'] }) },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not save notification preferences.'),
  })

  const toggle = useMutation({
    mutationFn: async (enable: boolean) => {
      if (!supported) throw new Error('This browser does not support Web Push.')
      const registration = await navigator.serviceWorker.ready
      const existing = await registration.pushManager.getSubscription()
      if (!enable) {
        if (existing) {
          await api.unsubscribeNotifications(existing.endpoint)
          await existing.unsubscribe()
        }
        await api.updateNotificationPreferences({ notify_enabled: 0 })
        return false
      }
      const vapidPublicKey = status.data?.vapidPublicKey
      if (!vapidPublicKey) throw new Error('VAPID keys are not configured on the Worker.')
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Notification permission was denied. Enable it in Android Chrome site settings.')

      let subscription = existing
      if (subscription && !applicationServerKeyMatches(subscription, vapidPublicKey)) {
        const staleEndpoint = subscription.endpoint
        await api.unsubscribeNotifications(staleEndpoint)
        await subscription.unsubscribe()
        subscription = null
      }
      subscription ??= await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      })
      await api.subscribeNotifications(subscriptionPayload(subscription))
      await api.updateNotificationPreferences({ notify_enabled: 1 })
      return true
    },
    onSuccess: async (enabled) => {
      setDeviceSubscribed(enabled)
      await queryClient.invalidateQueries({ queryKey: ['notification-status'] })
      toast.success(enabled ? 'Push notifications enabled' : 'Push notifications disabled on this device')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not update push notifications.'),
  })

  const test = useMutation({
    mutationFn: api.testNotification,
    onSuccess: (result) => {
      if (result.delivered > 0) {
        toast.success('Test notification delivered')
        return
      }
      toast.error(result.errors[0] ?? 'No active push subscription received the test.')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not send test notification.'),
  })

  const data = status.data
  const enabled = Boolean(data?.prefs.notify_enabled && deviceSubscribed)
  const permissionDenied = supported && Notification.permission === 'denied'
  const controlClass = 'h-11 rounded-2xl border border-app-border bg-app-bg px-3 text-sm font-semibold text-primary'

  return <section className="neo-surface rounded-[22px] p-4">
    <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-2xl bg-coral/10 text-coral"><BellRing size={19} /></span><div><h2 className="font-display text-[15px] font-bold">Push notifications</h2><p className="text-xs text-secondary">Daily rent &amp; meter alerts at 9:00 AM IST.</p></div></div>
    {!supported ? <p className="mt-4 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">Web Push is unavailable in this browser. Install the app with Android Chrome.</p> : !data?.vapidConfigured && !status.isLoading ? <p className="mt-4 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">VAPID keys are not configured. Add the three Worker secrets described in DEPLOY.md.</p> : null}
    <button aria-pressed={enabled} className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-app-bg px-4 text-left disabled:opacity-50" disabled={!supported || !data?.vapidConfigured || toggle.isPending} onClick={() => toggle.mutate(!enabled)} type="button"><Bell className="text-coral" size={18} /><span className="flex-1"><span className="block text-sm font-bold">Enable Push Notifications</span><span className="block text-xs text-secondary">{enabled ? 'Enabled on this device' : permissionDenied ? 'Permission denied in browser settings' : `${data?.subscribedCount ?? 0} registered device(s)`}</span></span><span className={`h-6 w-11 rounded-full p-1 ${enabled ? 'bg-coral' : 'bg-secondary/25'}`}><span className={`block size-4 rounded-full bg-white transition-transform ${enabled ? 'translate-x-5' : ''}`} /></span></button>
    {data ? <div className="mt-4 space-y-3">
      <label className="block text-xs font-bold text-secondary">Rent reminder<select aria-label="Rent reminder timing" className={`mt-1.5 w-full ${controlClass}`} disabled={prefs.isPending} onChange={(event) => prefs.mutate({ notify_days_before: Number(event.target.value) as 0 | 1 | 2 })} value={data.prefs.notify_days_before}><option value={0}>On due day only</option><option value={1}>1 day before</option><option value={2}>2 days before</option></select></label>
      <button aria-pressed={data.prefs.notify_overdue_days === '3,7'} className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-app-border px-3 text-left text-sm font-semibold" onClick={() => prefs.mutate({ notify_overdue_days: data.prefs.notify_overdue_days ? '' : '3,7' })} type="button"><span><span className="block">Overdue follow-up</span><span className="block text-xs font-normal text-secondary">3 and 7 days after rent is due</span></span><span className={`h-6 w-11 rounded-full p-1 ${data.prefs.notify_overdue_days ? 'bg-coral' : 'bg-secondary/25'}`}><span className={`block size-4 rounded-full bg-white transition-transform ${data.prefs.notify_overdue_days ? 'translate-x-5' : ''}`} /></span></button>
      <button aria-pressed={Boolean(data.prefs.notify_lease_expiry)} className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-app-border px-3 text-left text-sm font-semibold" onClick={() => prefs.mutate({ notify_lease_expiry: data.prefs.notify_lease_expiry ? 0 : 1 })} type="button"><span><span className="block">Lease expiry alerts</span><span className="block text-xs font-normal text-secondary">30 days and 7 days before expiry</span></span><span className={`h-6 w-11 rounded-full p-1 ${data.prefs.notify_lease_expiry ? 'bg-coral' : 'bg-secondary/25'}`}><span className={`block size-4 rounded-full bg-white transition-transform ${data.prefs.notify_lease_expiry ? 'translate-x-5' : ''}`} /></span></button>
      <label className="block text-xs font-bold text-secondary">Monthly backup reminder<select aria-label="Monthly backup reminder day" className={`mt-1.5 w-full ${controlClass}`} onChange={(event) => prefs.mutate({ notify_backup_day: Number(event.target.value) })} value={data.prefs.notify_backup_day}><option value={0}>Off</option>{Array.from({ length: 28 }, (_, index) => <option key={index + 1} value={index + 1}>Day {index + 1}</option>)}</select></label>
      <button className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-coral/25 text-sm font-bold text-coral disabled:opacity-50" disabled={!enabled || test.isPending} onClick={() => test.mutate()} type="button"><Send size={17} /> {test.isPending ? 'Sending…' : 'Send Test Notification'}</button>
    </div> : null}
  </section>
}
