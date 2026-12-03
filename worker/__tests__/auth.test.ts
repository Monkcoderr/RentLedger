import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  hashPin,
  signSessionToken,
  verifyPin,
  verifySessionToken,
} from '../lib/crypto'

const BASE_URL = 'https://flatledger.test'

function cookieFrom(response: Response): string {
  const setCookie = response.headers.get('set-cookie')
  if (!setCookie) throw new Error('Expected a Set-Cookie response header')
  return setCookie.split(';', 1)[0]
}

function jsonRequest(path: string, body?: unknown, cookie?: string): Request {
  const headers = new Headers()
  if (body !== undefined) headers.set('content-type', 'application/json')
  if (cookie) headers.set('cookie', cookie)
  return new Request(`${BASE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe('PIN cryptography', () => {
  it('hashes with a random salt and verifies only the correct PIN', async () => {
    const first = await hashPin('4826')
    const second = await hashPin('4826')

    expect(first.salt).not.toBe(second.salt)
    expect(first.hash).not.toBe(second.hash)
    expect(await verifyPin('4826', first.hash, first.salt)).toBe(true)
    expect(await verifyPin('4827', first.hash, first.salt)).toBe(false)
    expect(await verifyPin('4826', 'malformed!', first.salt)).toBe(false)
  })
})

describe('session tokens', () => {
  it('signs, verifies, expires, and rejects tampering', async () => {
    const secret = 'test-secret-that-is-long-enough-for-hmac'
    const now = 1_800_000_000
    const token = await signSessionToken(secret, now)

    expect(await verifySessionToken(token, secret, now + 1)).toMatchObject({
      sub: 'owner',
      iat: now,
    })
    expect(await verifySessionToken(`${token.slice(0, -1)}x`, secret, now + 1)).toBeNull()
    expect(await verifySessionToken(token, 'different-secret', now + 1)).toBeNull()
    expect(await verifySessionToken(token, secret, now + 60 * 60 * 24 * 31)).toBeNull()
  })
})

describe('authentication API with D1', () => {
  it('runs health, setup, login, protected access, tamper rejection, and logout', async () => {
    const health = await SELF.fetch(`${BASE_URL}/api/health`)
    expect(health.status).toBe(200)
    await expect(health.json()).resolves.toEqual({ ok: true, db: 'connected' })

    const initialStatus = await SELF.fetch(`${BASE_URL}/api/auth/status`)
    await expect(initialStatus.json()).resolves.toEqual({
      pinConfigured: false,
      authenticated: false,
    })

    const invalidSetup = await SELF.fetch(jsonRequest('/api/auth/setup', { pin: '12ab' }))
    expect(invalidSetup.status).toBe(400)

    const setup = await SELF.fetch(jsonRequest('/api/auth/setup', { pin: '4826' }))
    expect(setup.status).toBe(201)
    const setupHeader = setup.headers.get('set-cookie') ?? ''
    expect(setupHeader).toContain('HttpOnly')
    expect(setupHeader).toContain('SameSite=Lax')
    expect(setupHeader).toContain('Secure')
    expect(setupHeader).toContain('Path=/')

    const duplicateSetup = await SELF.fetch(jsonRequest('/api/auth/setup', { pin: '4826' }))
    expect(duplicateSetup.status).toBe(403)

    const badLogin = await SELF.fetch(jsonRequest('/api/auth/login', { pin: '1111' }))
    expect(badLogin.status).toBe(401)

    const login = await SELF.fetch(jsonRequest('/api/auth/login', { pin: '4826' }))
    expect(login.status).toBe(200)
    const sessionCookie = cookieFrom(login)

    const protectedResponse = await SELF.fetch(
      jsonRequest('/api/protected', undefined, sessionCookie),
    )
    expect(protectedResponse.status).toBe(200)
    await expect(protectedResponse.json()).resolves.toEqual({
      ok: true,
      authenticated: true,
    })

    const [name, token] = sessionCookie.split('=', 2)
    const tamperedCookie = `${name}=${token.slice(0, -1)}x`
    const tampered = await SELF.fetch(
      jsonRequest('/api/protected', undefined, tamperedCookie),
    )
    expect(tampered.status).toBe(401)
    expect(tampered.headers.get('set-cookie')).toContain('Max-Age=0')

    const logout = await SELF.fetch(
      new Request(`${BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { cookie: sessionCookie },
      }),
    )
    expect(logout.status).toBe(200)
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0')

    const afterLogout = await SELF.fetch(`${BASE_URL}/api/protected`)
    expect(afterLogout.status).toBe(401)
  })
})
