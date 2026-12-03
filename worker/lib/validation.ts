import { z } from 'zod'

export const moneySchema = z.number().int().min(0).max(
  Number.MAX_SAFE_INTEGER,
  'Currency amount is too large.',
)
export const meterSchema = z.number().finite().min(0)

export const dateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}, 'Date must use a valid YYYY-MM-DD value.')

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\d{10,15}$/, 'Phone number must contain 10 to 15 digits.')

export const httpsLinkSchema = z.string().trim().refine((value) => {
  if (value === '') return true
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}, 'Document link must be an HTTPS URL or empty.')

export function parsePositiveId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function firstZodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Invalid request payload.'
}
