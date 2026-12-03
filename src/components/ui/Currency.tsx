import { usePrivacy } from '../../context/PrivacyContext'

const formatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

export function formatINR(amount: number): string {
  return formatter.format(Math.round(amount))
}

export function Currency({ amount, className = '' }: { amount: number; className?: string }) {
  const { privacyEnabled } = usePrivacy()
  const formatted = formatINR(amount)
  return (
    <span
      aria-label={privacyEnabled ? 'Amount hidden for privacy' : formatted}
      className={`tabular-nums inline-block whitespace-nowrap align-middle leading-none transition-[filter] duration-200 ${
        privacyEnabled ? 'select-none blur-[6px]' : ''
      } ${className}`}
    >
      {formatted}
    </span>
  )
}
