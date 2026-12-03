import { motion } from 'framer-motion'
import { CreditCard, Home, ReceiptText, TowerControl } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

const tabs = [
  { label: 'Home', path: '/', icon: Home },
  { label: 'Flats', path: '/flats', icon: TowerControl },
  { label: 'Billing', path: '/billing', icon: ReceiptText },
  { label: 'Payments', path: '/payments', icon: CreditCard },
]

export function FloatingDock() {
  const location = useLocation()

  return (
    <nav aria-label="Primary navigation" className="fixed bottom-[calc(0.875rem+env(safe-area-inset-bottom))] left-1/2 z-40 grid h-16 w-[calc(100%-1.5rem)] max-w-[456px] -translate-x-1/2 grid-cols-4 rounded-full border border-[var(--dock-border)] bg-dock p-1.5 shadow-[0_16px_38px_rgba(0,0,0,0.32)]">
      {tabs.map(({ label, path, icon: Icon }) => {
        const isActive = location.pathname === path
        return <NavLink aria-label={label} className={`relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-semibold transition-colors ${isActive ? 'text-coral [text-shadow:0_0_12px_rgba(255,94,126,0.42)]' : 'text-[#8E95A9] hover:text-[#E4E6EE]'}`} key={path} to={path}>
          {isActive ? <motion.span className="absolute inset-x-2 inset-y-0.5 rounded-full bg-coral/10" layoutId="dock-active-indicator" transition={{ type: 'spring', stiffness: 420, damping: 32 }} /> : null}
          <Icon aria-hidden="true" className="relative" size={20} strokeWidth={isActive ? 2.5 : 2} />
          <span className="relative truncate">{label}</span>
        </NavLink>
      })}
    </nav>
  )
}
