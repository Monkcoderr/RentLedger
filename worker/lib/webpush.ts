import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push'
import type { Bindings } from '../types'

export interface PushNotificationAction {
  action: 'open' | 'dismiss'
  title: string
}

export interface PushNotificationPayload {
  title: string
  body: string
  url: string
  tag: string
  actions?: PushNotificationAction[]
  timestamp?: number
}

interface SubscriptionRow {
  endpoint: string
  p256dh: string
  auth: string
}

export interface PushSendResult {
  delivered: number
  failed: number
  removed: number
  errors: string[]
}

const DEFAULT_VAPID_SUBJECT = 'https://flatledger.my-rent.workers.dev'

export function vapidIsConfigured(env: Bindings): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY?.trim() && env.VAPID_PRIVATE_KEY?.trim())
}

function responseError(status: number, statusText: string, responseText: string): string {
  const detail = responseText.trim() || statusText.trim() || 'Push service rejected the request.'
  return `Push service HTTP ${status}: ${detail}`
}

export async function sendPushNotification(
  env: Bindings,
  notification: PushNotificationPayload,
): Promise<PushSendResult> {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? ''
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? ''
  const subject = env.VAPID_SUBJECT?.trim() || DEFAULT_VAPID_SUBJECT
  const result: PushSendResult = { delivered: 0, failed: 0, removed: 0, errors: [] }

  if (!publicKey || !privateKey) return result

  const rows = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions ORDER BY id ASC',
  ).all<SubscriptionRow>()
  const staleEndpoints: string[] = []
  const payload = JSON.stringify({
    ...notification,
    timestamp: notification.timestamp ?? Date.now(),
  })

  await Promise.all(rows.results.map(async (row) => {
    const subscription: PushSubscription = {
      endpoint: row.endpoint,
      expirationTime: null,
      keys: { p256dh: row.p256dh, auth: row.auth },
    }

    try {
      const request = await buildPushPayload(
        { data: payload, options: { ttl: 86_400, urgency: 'high' } },
        subscription,
        { subject, publicKey, privateKey },
      )
      const response = await fetch(row.endpoint, request)
      if (response.ok) {
        result.delivered += 1
        return
      }

      const responseText = await response.text().catch(() => '')
      const error = responseError(response.status, response.statusText, responseText)
      result.errors.push(error)

      if (response.status === 404 || response.status === 410) {
        staleEndpoints.push(row.endpoint)
        result.removed += 1
      } else {
        result.failed += 1
        console.error('Push service rejected notification', error)
      }
    } catch (caught) {
      result.failed += 1
      const message = caught instanceof Error ? caught.message : String(caught)
      const error = `Push delivery failed: ${message}`
      result.errors.push(error)
      console.error('Push notification failed', error)
    }
  }))

  if (staleEndpoints.length > 0) {
    await env.DB.batch(staleEndpoints.map((endpoint) =>
      env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint),
    ))
  }

  return result
}
