import { env, SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

const BASE_URL = 'https://flatledger.test'

async function request(path: string, options: { method?: string; body?: unknown; cookie?: string; origin?: string; secFetchSite?: string } = {}) {
  const headers = new Headers()
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  if (options.cookie) headers.set('cookie', options.cookie)
  if (options.origin) headers.set('origin', options.origin)
  if (options.secFetchSite) headers.set('sec-fetch-site', options.secFetchSite)
  return SELF.fetch(new Request(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET', headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }))
}

async function json<T>(response: Response): Promise<T> { return response.json() as Promise<T> }
function cookieFrom(response: Response): string {
  const value = response.headers.get('set-cookie')
  if (!value) throw new Error('Expected session cookie')
  return value.split(';', 1)[0]
}

describe('Phase 6 settings, security, and portable exports', () => {
  it('hardens auth, manages settings, and restores a secret-free backup', async () => {
    const setup = await request('/api/auth/setup', { method: 'POST', body: { pin: '4826' } })
    expect(setup.status).toBe(201)
    const originalCookie = cookieFrom(setup)

    const settings = await request('/api/settings', { cookie: originalCookie })
    expect(settings.status).toBe(200)
    expect(settings.headers.get('x-content-type-options')).toBe('nosniff')
    expect(settings.headers.get('x-frame-options')).toBe('DENY')
    expect(settings.headers.get('referrer-policy')).toBe('same-origin')
    expect(settings.headers.get('cache-control')).toBe('no-store')
    const settingsBody = await json<Record<string, unknown>>(settings)
    expect(settingsBody).toMatchObject({ landlord_name: 'Landlord', upi_id: '', default_unit_rate: 8 })
    expect(settingsBody).not.toHaveProperty('pin_hash')
    expect(settingsBody).not.toHaveProperty('failed_login_attempts')

    const invalidUpi = await request('/api/settings', { method: 'PATCH', cookie: originalCookie, body: { upi_id: 'not-a-upi' } })
    expect(invalidUpi.status).toBe(400)
    const invalidRate = await request('/api/settings', { method: 'PATCH', cookie: originalCookie, body: { default_unit_rate: 1001 } })
    expect(invalidRate.status).toBe(400)
    const patched = await request('/api/settings', {
      method: 'PATCH', cookie: originalCookie,
      body: { landlord_name: 'Secure Owner', upi_id: 'owner@bank', default_unit_rate: 9.5 },
    })
    expect(patched.status).toBe(200)
    expect(await json(patched)).toMatchObject({ landlord_name: 'Secure Owner', upi_id: 'owner@bank', default_unit_rate: 9.5 })

    const csrf = await request('/api/flats', {
      method: 'POST', cookie: originalCookie, origin: 'https://evil.example',
      body: { building: 'Blocked', flat_number: '1', base_rent: 1 },
    })
    expect(csrf.status).toBe(403)
    expect(csrf.headers.get('x-frame-options')).toBe('DENY')
    const crossSite = await request('/api/flats', {
      method: 'POST', cookie: originalCookie, secFetchSite: 'cross-site',
      body: { building: 'Blocked', flat_number: '2', base_rent: 1 },
    })
    expect(crossSite.status).toBe(403)

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await request('/api/auth/login', { method: 'POST', body: { pin: '1111' } })).status).toBe(401)
    }
    const fifth = await request('/api/auth/login', { method: 'POST', body: { pin: '1111' } })
    expect(fifth.status).toBe(429)
    expect(await json(fifth)).toMatchObject({ error: 'Too many failed attempts. Try again later.', retry_after_seconds: expect.any(Number) })
    expect((await request('/api/auth/login', { method: 'POST', body: { pin: '4826' } })).status).toBe(429)

    await env.DB.prepare("UPDATE settings SET locked_until = '2000-01-01T00:00:00.000Z' WHERE id = 1").run()
    const login = await request('/api/auth/login', { method: 'POST', body: { pin: '4826' } })
    expect(login.status).toBe(200)
    const oldCookie = cookieFrom(login)
    expect(await env.DB.prepare('SELECT failed_login_attempts, locked_until FROM settings WHERE id = 1').first()).toEqual({ failed_login_attempts: 0, locked_until: null })

    const changed = await request('/api/auth/change-pin', {
      method: 'POST', cookie: oldCookie, body: { current_pin: '4826', new_pin: '7391' },
    })
    expect(changed.status).toBe(200)
    const freshCookie = cookieFrom(changed)
    expect((await request('/api/protected', { cookie: oldCookie })).status).toBe(401)
    expect((await request('/api/protected', { cookie: freshCookie })).status).toBe(200)
    expect((await request('/api/auth/login', { method: 'POST', body: { pin: '4826' } })).status).toBe(401)
    expect((await request('/api/auth/login', { method: 'POST', body: { pin: '7391' } })).status).toBe(200)

    const flatResponse = await request('/api/flats', {
      method: 'POST', cookie: freshCookie,
      body: { building: '=SUM(A1)', flat_number: '101', base_rent: 10000, water_charge: 500, maintenance_charge: 500, last_meter_reading: 100 },
    })
    expect(flatResponse.status).toBe(201)
    const flat = (await json<{ flat: { id: number } }>(flatResponse)).flat
    const tenantResponse = await request(`/api/flats/${flat.id}/tenants`, {
      method: 'POST', cookie: freshCookie,
      body: { name: '+Formula Tenant', phone: '9876543210', security_deposit: 20000, move_in_date: '2026-01-01', agreement_end_date: null, drive_doc_link: '' },
    })
    expect(tenantResponse.status).toBe(201)
    const generated = await request('/api/billing/generate', {
      method: 'POST', cookie: freshCookie,
      body: { billing_month: '2026-12', entries: [{ flat_id: flat.id, curr_reading: 110 }] },
    })
    expect(generated.status).toBe(200)

    const csv = await request('/api/export/csv?year=2026', { cookie: freshCookie })
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-type')).toContain('text/csv')
    expect(csv.headers.get('content-disposition')).toContain('flatledger-report-2026.csv')
    const csvText = await csv.text()
    expect(csvText).toContain('Billing Month,Building,Flat,Tenant')
    expect(csvText).toContain("'=SUM(A1)")
    expect(csvText).toContain("'+Formula Tenant")

    const backupResponse = await request('/api/export/json', { cookie: freshCookie })
    expect(backupResponse.status).toBe(200)
    expect(backupResponse.headers.get('content-disposition')).toContain('flatledger-backup-')
    const backupText = await backupResponse.text()
    expect(backupText).not.toContain('pin_hash')
    expect(backupText).not.toContain('pin_salt')
    expect(backupText).not.toContain('session_version')
    expect(backupText).not.toContain('failed_login_attempts')
    const backup = JSON.parse(backupText) as { flats: unknown[]; tenants: unknown[]; bills: unknown[]; payments: unknown[]; settings: Record<string, unknown> }
    expect(backup).toMatchObject({ schema_version: 1, settings: { landlord_name: 'Secure Owner', upi_id: 'owner@bank', default_unit_rate: 9.5 } })

    await request('/api/flats', { method: 'POST', cookie: freshCookie, body: { building: 'Temporary', flat_number: '9', base_rent: 1 } })
    await request('/api/settings', { method: 'PATCH', cookie: freshCookie, body: { landlord_name: 'Changed Later' } })
    const wrongRestore = await request('/api/export/restore', { method: 'POST', cookie: freshCookie, body: { current_pin: '1111', backup } })
    expect(wrongRestore.status).toBe(401)
    const restored = await request('/api/export/restore', { method: 'POST', cookie: freshCookie, body: { current_pin: '7391', backup } })
    expect(restored.status).toBe(200)
    expect(await json(restored)).toEqual({ restored: { flats: 1, tenants: 1, bills: 1, payments: 0 } })
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM flats').first()).toEqual({ count: 1 })
    expect(await env.DB.prepare('SELECT landlord_name FROM settings WHERE id = 1').first()).toEqual({ landlord_name: 'Secure Owner' })
    expect((await request('/api/protected', { cookie: freshCookie })).status).toBe(200)

    const secondSession = await request('/api/auth/login', { method: 'POST', body: { pin: '7391' } })
    const secondCookie = cookieFrom(secondSession)
    expect((await request('/api/auth/logout?all=true', { method: 'POST', cookie: freshCookie })).status).toBe(200)
    expect((await request('/api/protected', { cookie: secondCookie })).status).toBe(401)
  })
})
