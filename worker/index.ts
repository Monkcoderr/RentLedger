import { Hono } from 'hono'
import { requireAuth } from './middleware/auth'
import authRoutes from './routes/auth'
import billingRoutes from './routes/billing'
import dashboardRoutes from './routes/dashboard'
import exportRoutes from './routes/export'
import flatRoutes from './routes/flats'
import paymentRoutes from './routes/payments'
import notificationRoutes from './routes/notifications'
import reminderRoutes from './routes/reminders'
import settingsRoutes from './routes/settings'
import tenantRoutes from './routes/tenants'
import { runDailyNotifications } from './lib/notifications'
import type { AppEnv, Bindings } from './types'

const app = new Hono<AppEnv>()

const publicApiRoutes = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/setup',
  '/api/auth/login',
])

const mutatingMethods = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

app.use('/api/*', async (context, next) => {
  context.header('X-Content-Type-Options', 'nosniff')
  context.header('X-Frame-Options', 'DENY')
  context.header('Referrer-Policy', 'same-origin')
  context.header('Cache-Control', 'no-store')

  if (mutatingMethods.has(context.req.method.toUpperCase())) {
    const origin = context.req.header('Origin')
    const requestOrigin = new URL(context.req.url).origin
    if (origin) {
      let suppliedOrigin = ''
      try { suppliedOrigin = new URL(origin).origin } catch { suppliedOrigin = '' }
      if (suppliedOrigin !== requestOrigin) {
        return context.json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin request rejected.' } }, 403)
      }
    } else if (context.req.header('Sec-Fetch-Site')?.toLowerCase() === 'cross-site') {
      return context.json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-site request rejected.' } }, 403)
    }
  }
  await next()
})

app.use('/api/*', async (context, next) => {
  if (publicApiRoutes.has(context.req.path)) {
    await next()
    return
  }
  return requireAuth(context, next)
})

app.get('/api/health', async (context) => {
  await context.env.DB.prepare('SELECT 1').first()
  return context.json({ ok: true, db: 'connected' })
})

app.route('/api/auth', authRoutes)
app.route('/api/billing', billingRoutes)
app.route('/api/dashboard', dashboardRoutes)
app.route('/api/export', exportRoutes)
app.route('/api/flats', flatRoutes)
app.route('/api/payments', paymentRoutes)
app.route('/api/notifications', notificationRoutes)
app.route('/api/reminders', reminderRoutes)
app.route('/api/settings', settingsRoutes)
app.route('/api/tenants', tenantRoutes)

app.get('/api/protected', (context) =>
  context.json({ ok: true, authenticated: true }),
)

app.notFound((context) => {
  if (context.req.path.startsWith('/api/')) {
    return context.json(
      { error: { code: 'NOT_FOUND', message: 'API route not found.' } },
      404,
    )
  }
  return context.text('Not found', 404)
})

app.onError((error, context) => {
  console.error('Unhandled Worker error', error)
  return context.json(
    { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } },
    500,
  )
})

export async function scheduled(
  _controller: ScheduledController,
  env: Bindings,
  context: ExecutionContext,
): Promise<void> {
  context.waitUntil(runDailyNotifications(env, new Date()))
}

export { app }
export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Bindings>
