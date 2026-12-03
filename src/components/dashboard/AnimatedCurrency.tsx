import { useEffect, useRef, useState } from 'react'
import { usePrivacy } from '../../context/PrivacyContext'
import { formatINR } from '../ui/Currency'

export function AnimatedCurrency({ value, className = '' }: { value: number; className?: string }) {
  const { privacyEnabled } = usePrivacy()
  const [displayed, setDisplayed] = useState(0)
  const displayedRef = useRef(0)

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      displayedRef.current = value
      setDisplayed(value)
      return
    }
    const start = displayedRef.current
    const difference = value - start
    const duration = 450
    let frame = 0
    let startedAt = 0
    const animate = (time: number) => {
      if (!startedAt) startedAt = time
      const progress = Math.min(1, (time - startedAt) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = Math.round(start + difference * eased)
      displayedRef.current = next
      setDisplayed(next)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [value])

  const formatted = formatINR(displayed)
  return <span aria-label={privacyEnabled ? 'Amount hidden for privacy' : formatted} className={`tabular-nums inline-block whitespace-nowrap transition-[filter] duration-200 ${privacyEnabled ? 'select-none blur-[6px]' : ''} ${className}`}>{formatted}</span>
}
