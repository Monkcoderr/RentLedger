const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/
const DAY_MS = 86_400_000

function parseDate(value: string): { year: number; month: number; day: number } {
  const match = DATE_PATTERN.exec(value)
  if (!match) throw new Error('Date must use YYYY-MM-DD.')
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error('Date must be a valid calendar date.')
  }
  return { year, month, day }
}

function parseMonth(value: string): { year: number; month: number } {
  const match = MONTH_PATTERN.exec(value)
  if (!match) throw new Error('Month must use YYYY-MM.')
  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) throw new Error('Month must be valid.')
  return { year, month }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function dueDayFromMoveInDate(moveInDate: string): number {
  return parseDate(moveInDate).day
}

export function dueDateForMonth(moveInDate: string, billingMonth: string): string {
  const dueDay = dueDayFromMoveInDate(moveInDate)
  const { year, month } = parseMonth(billingMonth)
  const actualDay = Math.min(dueDay, daysInMonth(year, month))
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(actualDay)}`
}

export function shiftBillingMonth(billingMonth: string, offset: number): string {
  const { year, month } = parseMonth(billingMonth)
  const shifted = new Date(Date.UTC(year, month - 1 + offset, 1))
  return `${String(shifted.getUTCFullYear()).padStart(4, '0')}-${pad(shifted.getUTCMonth() + 1)}`
}

export function addMonthsClamped(date: string, offset = 1): string {
  const { year, month, day } = parseDate(date)
  const shifted = new Date(Date.UTC(year, month - 1 + offset, 1))
  const shiftedYear = shifted.getUTCFullYear()
  const shiftedMonth = shifted.getUTCMonth() + 1
  const actualDay = Math.min(day, daysInMonth(shiftedYear, shiftedMonth))
  return `${String(shiftedYear).padStart(4, '0')}-${pad(shiftedMonth)}-${pad(actualDay)}`
}

export function dateDifferenceInDays(fromDate: string, toDate: string): number {
  const from = parseDate(fromDate)
  const to = parseDate(toDate)
  return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / DAY_MS)
}

export function istDateString(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function formatDateForNotification(date: string): string {
  const { year, month, day } = parseDate(date)
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}
