import { useEffect, useState } from 'react'

const SIZE = 42
const STROKE = 4.5
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function DonutRing({ percent, color = '#FF5E7E' }: { percent: number; color?: string }) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)))
  const [renderedPercent, setRenderedPercent] = useState(0)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setRenderedPercent(safePercent)
      return
    }
    const frame = requestAnimationFrame(() => setRenderedPercent(safePercent))
    return () => cancelAnimationFrame(frame)
  }, [safePercent])

  return <svg aria-label={`${safePercent}% collected`} className="size-[42px] shrink-0 -rotate-90" height={SIZE} role="img" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE}><circle cx={SIZE / 2} cy={SIZE / 2} fill="none" r={RADIUS} stroke="var(--donut-track)" strokeWidth={STROKE} /><circle cx={SIZE / 2} cy={SIZE / 2} fill="none" r={RADIUS} stroke={color} strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - renderedPercent / 100)} strokeLinecap="round" strokeWidth={STROKE} style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.16, 1, 0.3, 1)' }} /></svg>
}
