import { Hono, type Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import { hashPin, SESSION_MAX_AGE, signSessionToken, verifyPin, verifySessionToken } from '../lib/crypto'
import { clearSessionCookie, cookieIsSecure, SESSION_COOKIE } from '../middleware/auth'
import type { AppEnv } from '../types'

const pinValue = z.string().regex(/^\d{4,6}$/, 'PIN must contain 4 to 6 digits.')
const pinSchema = z.object({ pin: pinValue }).strict()
const changePinSchema = z.object({ current_pin: pinValue, new_pin: pinValue }).strict()
  .refine((value) => value.current_pin !== value.new_pin, {
    message: 'New PIN must be different from the current PIN.',
    path: ['new_pin'],
  })
const MAX_FAILED_ATTEMPTS = 5
const LOCKOUT_SECONDS = 15 * 60
const VERIFICATION_LEASE_SECONDS = 10

interface PinRow {
  pin_hash: string | null
  pin_salt: string | null
  failed_login_attempts: number
  locked_until: string | null
  session_version: number
}

const auth = new Hono<AppEnv>()

function issueSessionCookie(context: Parameters<typeof setCookie>[0], token: string): void {
  setCookie(context, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: cookieIsSecure(context.req.raw),
    path: '/',
    maxAge: SESSION_MAX_AGE,
    expires: new Date(Date.now() + SESSION_MAX_AGE * 1000),
  })
}

function retryAfterSeconds(lockedUntil: string, now = Date.now()): number {
  return Math.max(1, Math.ceil((Date.parse(lockedUntil) - now) / 1000))
}

function lockoutResponse(context: Context<AppEnv>, seconds: number) {
  context.header('Retry-After', String(seconds))
  return context.json({
    error: 'Too many failed attempts. Try again later.',
    retry_after_seconds: seconds,
  }, 429)
}

async function readPinRow(context: Context<AppEnv>): Promise<PinRow | null> {
  return context.env.DB.prepare(
    `SELECT pin_hash, pin_salt, failed_login_attempts, locked_until, session_version
     FROM settings WHERE id = 1`,
  ).first<PinRow>()
}

async function clearExpiredLock(context: Context<AppEnv>, row: PinRow | null): Promise<PinRow | null> {
  if (!row?.locked_until || Date.parse(row.locked_until) > Date.now()) return row
  await context.env.DB.prepare(
    `UPDATE settings SET failed_login_attempts = 0, locked_until = NULL, updated_at = ?
     WHERE id = 1 AND locked_until = ?`,
  ).bind(new Date().toISOString(), row.locked_until).run()
  return { ...row, failed_login_attempts: 0, locked_until: null }
}

async function acquireVerificationLease(context: Context<AppEnv>): Promise<PinRow | null> {
  const now = new Date().toISOString()
  const leaseUntil = new Date(Date.now() + VERIFICATION_LEASE_SECONDS * 1000).toISOString()
  return context.env.DB.prepare(
    `UPDATE settings SET locked_until = ?
     WHERE id = 1 AND (locked_until IS NULL OR locked_until <= ?)
     RETURNING pin_hash, pin_salt, failed_login_attempts, locked_until, session_version`,
  ).bind(leaseUntil, now).first<PinRow>()
}

function activeLockSeconds(row: PinRow, now = Date.now()): number | null {
  if (!row.locked_until) return null
  const seconds = retryAfterSeconds(row.locked_until, now)
  return Date.parse(row.locked_until) > now ? seconds : null
}

async function recordFailedAttempt(context: Context<AppEnv>): Promise<{ locked: boolean; retryAfter: number }> {
  const lockUntil = new Date(Date.now() + LOCKOUT_SECONDS * 1000).toISOString()
  const updated = await context.env.DB.prepare(
    `UPDATE settings
     SET failed_login_attempts = failed_login_attempts + 1,
         locked_until = CASE
           WHEN failed_login_attempts + 1 >= ? THEN ?
           ELSE NULL
         END,
         updated_at = ?
     WHERE id = 1
     RETURNING failed_login_attempts, locked_until`,
  ).bind(MAX_FAILED_ATTEMPTS, lockUntil, new Date().toISOString()).first<{
    failed_login_attempts: number
    locked_until: string | null
  }>()
  const locked = Number(updated?.failed_login_attempts ?? 0) >= MAX_FAILED_ATTEMPTS
  return {
    locked,
    retryAfter: locked && updated?.locked_until ? retryAfterSeconds(updated.locked_until) : 0,
  }
}

async function parsePin(context: Context<AppEnv>) {
  let body: unknown
  try {
    body = await context.req.json()
  } catch {
    return { success: false as const, response: context.json({ error: { code: 'INVALID_PIN', message: 'A 4 to 6 digit PIN is required.' } }, 400) }
  }
  const result = pinSchema.safeParse(body)
  if (!result.success) {
    return { success: false as const, response: context.json({ error: { code: 'INVALID_PIN', message: result.error.issues[0]?.message ?? 'Invalid PIN.' } }, 400) }
  }
  return { success: true as const, pin: result.data.pin }
}

auth.get('/status', async (context) => {
  const row = await readPinRow(context)
  const token = getCookie(context, SESSION_COOKIE)
  const session = token ? await verifySessionToken(token, context.env.SESSION_SECRET) : null
  const authenticated = Boolean(session && row && session.ver === row.session_version)
  if (token && !authenticated) clearSessionCookie(context, cookieIsSecure(context.req.raw))
  return context.json({ pinConfigured: Boolean(row?.pin_hash), authenticated })
})

auth.post('/setup', async (context) => {
  const existing = await readPinRow(context)
  if (existing?.pin_hash) {
    return context.json({ error: { code: 'PIN_ALREADY_CONFIGURED', message: 'A PIN is already configured.' } }, 403)
  }
  const parsed = await parsePin(context)
  if (!parsed.success) return parsed.response
  const { hash, salt } = await hashPin(parsed.pin)
  const result = await context.env.DB.prepare(
    `UPDATE settings
     SET pin_hash = ?, pin_salt = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
     WHERE id = 1 AND pin_hash IS NULL
     RETURNING session_version`,
  ).bind(hash, salt, new Date().toISOString()).first<{ session_version: number }>()
  if (!result) {
    return context.json({ error: { code: 'PIN_ALREADY_CONFIGURED', message: 'A PIN is already configured.' } }, 403)
  }
  issueSessionCookie(context, await signSessionToken(context.env.SESSION_SECRET, Math.floor(Date.now() / 1000), result.session_version))
  return context.json({ ok: true }, 201)
})

auth.post('/login', async (context) => {
  const parsed = await parsePin(context)
  if (!parsed.success) return parsed.response
  let row = await readPinRow(context)
  row = await clearExpiredLock(context, row)
  if (!row?.pin_hash || !row.pin_salt) {
    return context.json({ error: { code: 'PIN_NOT_CONFIGURED', message: 'Set up a PIN before logging in.' } }, 409)
  }
  const lockSeconds = activeLockSeconds(row)
  if (lockSeconds !== null) return lockoutResponse(context, lockSeconds)
  const leasedRow = await acquireVerificationLease(context)
  if (!leasedRow) {
    const current = await readPinRow(context)
    return lockoutResponse(context, current?.locked_until ? retryAfterSeconds(current.locked_until) : VERIFICATION_LEASE_SECONDS)
  }
  row = leasedRow

  if (!(await verifyPin(parsed.pin, row.pin_hash!, row.pin_salt!))) {
    const failed = await recordFailedAttempt(context)
    if (failed.locked) return lockoutResponse(context, failed.retryAfter)
    return context.json({ error: { code: 'INVALID_CREDENTIALS', message: 'The PIN is incorrect.' } }, 401)
  }

  await context.env.DB.prepare(
    'UPDATE settings SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = 1',
  ).bind(new Date().toISOString()).run()
  issueSessionCookie(context, await signSessionToken(context.env.SESSION_SECRET, Math.floor(Date.now() / 1000), row.session_version))
  return context.json({ ok: true })
})

auth.post('/change-pin', async (context) => {
  let body: unknown
  try {
    body = await context.req.json()
  } catch {
    return context.json({ error: { code: 'INVALID_PIN', message: 'Current and new PINs are required.' } }, 400)
  }
  const parsed = changePinSchema.safeParse(body)
  if (!parsed.success) {
    return context.json({ error: { code: 'INVALID_PIN', message: parsed.error.issues[0]?.message ?? 'Invalid PIN.' } }, 400)
  }
  let row = await readPinRow(context)
  row = await clearExpiredLock(context, row)
  if (!row?.pin_hash || !row.pin_salt) {
    return context.json({ error: { code: 'PIN_NOT_CONFIGURED', message: 'Set up a PIN first.' } }, 409)
  }
  const lockSeconds = activeLockSeconds(row)
  if (lockSeconds !== null) return lockoutResponse(context, lockSeconds)
  if (!(await verifyPin(parsed.data.current_pin, row.pin_hash, row.pin_salt))) {
    const failed = await recordFailedAttempt(context)
    if (failed.locked) return lockoutResponse(context, failed.retryAfter)
    return context.json({ error: { code: 'INVALID_CREDENTIALS', message: 'Current PIN is incorrect.' } }, 401)
  }

  const { hash, salt } = await hashPin(parsed.data.new_pin)
  const currentSession = context.get('session')
  const updated = await context.env.DB.prepare(
    `UPDATE settings
     SET pin_hash = ?, pin_salt = ?, session_version = session_version + 1,
         failed_login_attempts = 0, locked_until = NULL, updated_at = ?
     WHERE id = 1 AND session_version = ? AND pin_hash = ?
     RETURNING session_version`,
  ).bind(hash, salt, new Date().toISOString(), currentSession.ver, row.pin_hash).first<{ session_version: number }>()
  if (!updated) {
    clearSessionCookie(context, cookieIsSecure(context.req.raw))
    return context.json({ error: { code: 'SESSION_REVOKED', message: 'Session changed while updating the PIN. Sign in again.' } }, 409)
  }
  issueSessionCookie(context, await signSessionToken(context.env.SESSION_SECRET, Math.floor(Date.now() / 1000), updated.session_version))
  return context.json({ ok: true })
})

auth.post('/logout', async (context) => {
  if (context.req.query('all') === 'true') {
    await context.env.DB.prepare(
      'UPDATE settings SET session_version = session_version + 1, updated_at = ? WHERE id = 1',
    ).bind(new Date().toISOString()).run()
  }
  clearSessionCookie(context, cookieIsSecure(context.req.raw))
  return context.json({ ok: true })
})

export default auth
