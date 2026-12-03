import {
  dateDifferenceInDays,
  dueDateForMonth,
  formatDateForNotification,
  istDateString,
  shiftBillingMonth,
} from './due-date'
import { sendPushNotification, vapidIsConfigured, type PushNotificationPayload } from './webpush'
import type { Bindings } from '../types'

interface NotificationPreferences {
  notify_enabled: number
  notify_days_before: number
  notify_overdue_days: string
  notify_lease_expiry: number
  notify_backup_day: number
}

interface TenantRow {
  id: number
  flat_id: number
  name: string
  move_in_date: string
  agreement_end_date: string | null
  building: string
  flat_number: string
}

interface BillRow {
  tenant_id: number
  billing_month: string
  status: 'UNPAID' | 'PARTIAL' | 'PAID'
}

interface ReminderRow {
  id: number
  title: string
  building: string | null
  flat_number: string | null
}

export interface DailyNotificationResult {
  skipped: boolean
  reason?: 'disabled' | 'vapid-not-configured' | 'no-subscriptions'
  notifications: number
}

export type PushSender = (env: Bindings, notification: PushNotificationPayload) => Promise<unknown>

const OPEN_ACTION = [{ action: 'open', title: 'Open FlatLedger' }] as const
const METER_ACTIONS = [
  { action: 'open', title: '⚡ Enter Meter' },
  { action: 'dismiss', title: 'Later' },
] as const
const PAYMENT_ACTIONS = [
  { action: 'open', title: '💳 Collect Rent' },
  { action: 'dismiss', title: 'Later' },
] as const

function parseOverdueDays(value: string): Set<number> {
  return new Set(value.split(',')
    .map((entry) => Number(entry.trim()))
    .filter((day) => Number.isInteger(day) && day > 0 && day <= 31))
}

function cleanNotificationTag(dedupeKey: string): string {
  return `flatledger-${dedupeKey.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+$/g, '')}`
}

async function claimAndSend(
  env: Bindings,
  dedupeKey: string,
  notification: Omit<PushNotificationPayload, 'tag'>,
  sentAt: string,
  sender: PushSender,
): Promise<boolean> {
  const claimed = await env.DB.prepare(
    'INSERT OR IGNORE INTO notification_logs (dedupe_key, title, sent_at) VALUES (?, ?, ?)',
  ).bind(dedupeKey, notification.title, sentAt).run()
  if (claimed.meta.changes !== 1) return false
  try {
    await sender(env, { ...notification, tag: cleanNotificationTag(dedupeKey) })
  } catch (error) {
    console.error('Notification delivery failed', error)
  }
  return true
}

export async function runDailyNotifications(
  env: Bindings,
  now = new Date(),
  sender: PushSender = sendPushNotification,
): Promise<DailyNotificationResult> {
  const prefs = await env.DB.prepare(
    `SELECT notify_enabled, notify_days_before, notify_overdue_days,
            notify_lease_expiry, notify_backup_day
     FROM settings WHERE id = 1`,
  ).first<NotificationPreferences>()

  if (!prefs || prefs.notify_enabled === 0) {
    return { skipped: true, reason: 'disabled', notifications: 0 }
  }
  if (!vapidIsConfigured(env)) {
    return { skipped: true, reason: 'vapid-not-configured', notifications: 0 }
  }
  const subscription = await env.DB.prepare('SELECT id FROM push_subscriptions LIMIT 1').first()
  if (!subscription) {
    return { skipped: true, reason: 'no-subscriptions', notifications: 0 }
  }

  const today = istDateString(now)
  const currentMonth = today.slice(0, 7)
  const candidateMonths = [
    shiftBillingMonth(currentMonth, -1),
    currentMonth,
    shiftBillingMonth(currentMonth, 1),
  ]
  const sentAt = now.toISOString()
  let notifications = 0

  const tenants = await env.DB.prepare(
    `SELECT t.id, t.flat_id, t.name, t.move_in_date, t.agreement_end_date,
            f.building, f.flat_number
     FROM tenants t
     JOIN flats f ON f.id = t.flat_id
     WHERE t.is_active = 1
     ORDER BY t.id ASC`,
  ).all<TenantRow>()

  const bills = await env.DB.prepare(
    `SELECT tenant_id, billing_month, status
     FROM bills
     WHERE billing_month IN (?, ?, ?)`,
  ).bind(...candidateMonths).all<BillRow>()
  const billByTenantMonth = new Map(
    bills.results.map((bill) => [`${bill.tenant_id}:${bill.billing_month}`, bill]),
  )
  const overdueDays = parseOverdueDays(prefs.notify_overdue_days)

  for (const tenant of tenants.results) {
    const moveInMonth = tenant.move_in_date.slice(0, 7)
    const flatLabel = `Flat ${tenant.flat_number}`
    for (const billingMonth of candidateMonths) {
      if (billingMonth < moveInMonth) continue
      const bill = billByTenantMonth.get(`${tenant.id}:${billingMonth}`)
      if (billingMonth === moveInMonth && !bill) continue
      if (bill?.status === 'PAID') continue

      const dueDate = dueDateForMonth(tenant.move_in_date, billingMonth)
      const daysUntilDue = dateDifferenceInDays(today, dueDate)
      const unbilledUrl = `/billing?month=${billingMonth}&flatId=${tenant.flat_id}`
      const billedUrl = `/payments?month=${billingMonth}`

      if (daysUntilDue === prefs.notify_days_before && prefs.notify_days_before > 0) {
        const days = prefs.notify_days_before
        if (await claimAndSend(env, `rent-upcoming:tenant_${tenant.id}:${billingMonth}`, {
          title: `⏰ Rent Due in ${days} Day${days === 1 ? '' : 's'} • ${flatLabel}`,
          body: bill
            ? `${tenant.name}'s rent is due ${formatDateForNotification(dueDate)}. Tap to collect payment.`
            : `${tenant.name}'s rent is due ${formatDateForNotification(dueDate)}. Tap to enter meter reading & send bill.`,
          url: bill ? billedUrl : unbilledUrl,
          actions: bill ? [...PAYMENT_ACTIONS] : [...METER_ACTIONS],
        }, sentAt, sender)) notifications += 1
      } else if (daysUntilDue === 0) {
        if (await claimAndSend(env, `rent-due:tenant_${tenant.id}:${billingMonth}`, bill ? {
          title: `💳 Rent Collection Day • ${flatLabel}`,
          body: `${tenant.name}'s monthly rent is due today. Tap to collect payment.`,
          url: billedUrl,
          actions: [...PAYMENT_ACTIONS],
        } : {
          title: `🏠 Meter & Rent Day • ${flatLabel}`,
          body: `${tenant.name}'s monthly rent is due today. Tap to enter meter reading & send bill.`,
          url: unbilledUrl,
          actions: [...METER_ACTIONS],
        }, sentAt, sender)) notifications += 1
      } else if (daysUntilDue < 0 && overdueDays.has(-daysUntilDue)) {
        const days = -daysUntilDue
        if (await claimAndSend(env, `rent-overdue-${days}:tenant_${tenant.id}:${billingMonth}`, {
          title: `🚨 Rent Overdue ${days} Days • ${flatLabel}`,
          body: bill
            ? `${tenant.name}'s rent was due ${formatDateForNotification(dueDate)}. Tap to collect payment.`
            : `${tenant.name}'s rent was due ${formatDateForNotification(dueDate)}. Tap to enter meter reading & send bill.`,
          url: bill ? `/payments?month=${billingMonth}&status=UNPAID` : unbilledUrl,
          actions: bill ? [...PAYMENT_ACTIONS] : [...METER_ACTIONS],
        }, sentAt, sender)) notifications += 1
      }
    }

    if (prefs.notify_lease_expiry === 1 && tenant.agreement_end_date) {
      const daysUntilExpiry = dateDifferenceInDays(today, tenant.agreement_end_date)
      if (daysUntilExpiry === 30 || daysUntilExpiry === 7) {
        const key = `lease-${daysUntilExpiry}:tenant_${tenant.id}:${tenant.agreement_end_date}`
        if (await claimAndSend(env, key, {
          title: `📄 Lease Expires in ${daysUntilExpiry} Days • ${flatLabel}`,
          body: `${tenant.name}'s lease ends ${formatDateForNotification(tenant.agreement_end_date)}.`,
          url: `/flats/${tenant.flat_id}`,
          actions: [...OPEN_ACTION],
        }, sentAt, sender)) notifications += 1
      }
    }
  }

  const reminders = await env.DB.prepare(
    `SELECT r.id, r.title, f.building, f.flat_number
     FROM custom_reminders r
     LEFT JOIN flats f ON f.id = r.flat_id
     WHERE r.is_done = 0 AND r.due_date = ?
     ORDER BY r.id ASC`,
  ).bind(today).all<ReminderRow>()
  for (const reminder of reminders.results) {
    const location = reminder.building && reminder.flat_number
      ? ` • Flat ${reminder.flat_number}`
      : ''
    if (await claimAndSend(env, `custom:rem_${reminder.id}:${today}`, {
      title: `🔔 ${reminder.title}${location}`,
      body: 'This reminder is due today. Tap to review it in FlatLedger.',
      url: '/settings',
      actions: [...OPEN_ACTION],
    }, sentAt, sender)) notifications += 1
  }

  const todayDay = Number(today.slice(8, 10))
  if (prefs.notify_backup_day > 0 && todayDay === prefs.notify_backup_day) {
    if (await claimAndSend(env, `backup:${currentMonth}`, {
      title: '💾 Monthly FlatLedger Backup',
      body: 'Download a fresh JSON backup from Settings.',
      url: '/settings',
      actions: [...OPEN_ACTION],
    }, sentAt, sender)) notifications += 1
  }

  return { skipped: false, notifications }
}
