import { getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { verifySessionToken } from '../lib/crypto'
import type { AppEnv } from '../types'

export const SESSION_COOKIE = 'flatledger_session'

export function cookieIsSecure(request: Request): boolean {
  return new URL(request.url).protocol === 'https:'
}

export function clearSessionCookie(
  context: Parameters<typeof setCookie>[0],
  secure: boolean,
): void {
  setCookie(context, SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'Lax',
    secure,
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  })
}

export const requireAuth = createMiddleware<AppEnv>(async (context, next) => {
  const token = getCookie(context, SESSION_COOKIE)
  if (!token) {
    return context.json(
      { error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      401,
    )
  }

  const session = await verifySessionToken(token, context.env.SESSION_SECRET)
  if (!session) {
    clearSessionCookie(context, cookieIsSecure(context.req.raw))
    return context.json(
      { error: { code: 'UNAUTHORIZED', message: 'Session is invalid or expired.' } },
      401,
    )
  }

  const settings = await context.env.DB.prepare(
    'SELECT session_version FROM settings WHERE id = 1',
  ).first<{ session_version: number }>()
  if (!settings || session.ver !== settings.session_version) {
    clearSessionCookie(context, cookieIsSecure(context.req.raw))
    return context.json(
      { error: { code: 'UNAUTHORIZED', message: 'Session has been revoked.' } },
      401,
    )
  }

  context.set('session', session)
  await next()
})
