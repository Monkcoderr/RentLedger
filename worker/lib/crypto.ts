import type { SessionPayload } from '../types'

const encoder = new TextEncoder()
const PIN_HASH_BYTES = 32
const SALT_BYTES = 16
export const PBKDF2_ITERATIONS = 100_000
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 30

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function utf8ToBase64Url(value: string): string {
  return bytesToBase64Url(encoder.encode(value))
}

function base64UrlToUtf8(value: string): string {
  return new TextDecoder().decode(base64UrlToBytes(value))
}

export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  const length = Math.max(left.length, right.length)
  let difference = left.length ^ right.length

  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0)
  }

  return difference === 0
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: asArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
    },
    key,
    PIN_HASH_BYTES * 8,
  )
  return new Uint8Array(bits)
}

export async function hashPin(pin: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const hash = await derivePinHash(pin, salt)
  return { hash: bytesToBase64Url(hash), salt: bytesToBase64Url(salt) }
}

export async function verifyPin(pin: string, hash: string, salt: string): Promise<boolean> {
  try {
    const expected = base64UrlToBytes(hash)
    const actual = await derivePinHash(pin, base64UrlToBytes(salt))
    return constantTimeEqual(actual, expected)
  } catch {
    return false
  }
}

async function hmac(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)))
}

export async function signSessionToken(
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  sessionVersion = 1,
): Promise<string> {
  const payload: SessionPayload = {
    sub: 'owner',
    ver: sessionVersion,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_LIFETIME_SECONDS,
  }
  const encodedPayload = utf8ToBase64Url(JSON.stringify(payload))
  const signature = bytesToBase64Url(await hmac(secret, encodedPayload))
  return `${encodedPayload}.${signature}`
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  try {
    const parts = token.split('.')
    if (parts.length !== 2) return null

    const [encodedPayload, encodedSignature] = parts
    const suppliedSignature = base64UrlToBytes(encodedSignature)
    const expectedSignature = await hmac(secret, encodedPayload)
    if (!constantTimeEqual(suppliedSignature, expectedSignature)) return null

    const payload = JSON.parse(base64UrlToUtf8(encodedPayload)) as Partial<SessionPayload>
    if (
      payload.sub !== 'owner' ||
      typeof payload.ver !== 'number' ||
      !Number.isInteger(payload.ver) ||
      payload.ver < 1 ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      !Number.isInteger(payload.iat) ||
      !Number.isInteger(payload.exp) ||
      payload.iat > nowSeconds + 60 ||
      payload.exp <= nowSeconds
    ) {
      return null
    }

    return payload as SessionPayload
  } catch {
    return null
  }
}

export const SESSION_MAX_AGE = SESSION_LIFETIME_SECONDS
