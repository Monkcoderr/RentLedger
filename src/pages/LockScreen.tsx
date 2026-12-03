import { AnimatePresence, motion } from 'framer-motion'
import { Delete, LockKeyhole } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError } from '../lib/api'

interface LockScreenProps {
  setupMode: boolean
  onAuthenticate: (pin: string) => Promise<void>
}

const keypad = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export function LockScreen({ setupMode, onAuthenticate }: LockScreenProps) {
  const [pin, setPin] = useState('')
  const [firstPin, setFirstPin] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [lockoutSeconds, setLockoutSeconds] = useState(0)
  const [shakeKey, setShakeKey] = useState(0)

  useEffect(() => {
    if (lockoutSeconds <= 0) return
    const timer = window.setInterval(() => setLockoutSeconds((current) => Math.max(0, current - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [lockoutSeconds])

  const isConfirming = setupMode && firstPin !== null
  const title = setupMode ? (isConfirming ? 'Confirm your PIN' : 'Create your PIN') : 'Welcome back'
  const subtitle = setupMode
    ? isConfirming ? 'Enter the same PIN once more.' : 'Choose 4 to 6 digits to protect your ledger.'
    : 'Enter your PIN to open FlatLedger.'

  function haptic() { navigator.vibrate?.(8) }
  function fail(message: string) {
    setError(message)
    setShakeKey((key) => key + 1)
    navigator.vibrate?.([20, 35, 20])
  }
  function addDigit(digit: string) {
    haptic(); setError('')
    setPin((current) => current.length < 6 ? `${current}${digit}` : current)
  }
  function removeDigit() {
    haptic(); setError('')
    setPin((current) => current.slice(0, -1))
  }

  async function submit() {
    if (lockoutSeconds > 0) return
    if (pin.length < 4) return fail('Enter at least 4 digits.')
    if (setupMode && !isConfirming) {
      setFirstPin(pin); setPin(''); setError(''); haptic(); return
    }
    if (isConfirming && pin !== firstPin) {
      fail('Those PINs don’t match. Try again.'); setPin(''); return
    }
    setIsSubmitting(true); setError('')
    try {
      await onAuthenticate(pin)
      navigator.vibrate?.(12)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 429) {
        setLockoutSeconds(caught.retryAfterSeconds ?? 15 * 60)
        fail(caught.message)
      } else fail(caught instanceof Error ? caught.message : 'Unable to unlock FlatLedger.')
      setPin('')
    } finally { setIsSubmitting(false) }
  }

  const locked = isSubmitting || lockoutSeconds > 0

  return (
    <main className="h-[100dvh] overflow-hidden bg-app-bg text-primary">
      <div className="mx-auto flex h-full w-full max-w-md flex-col justify-between px-6 pb-[max(20px,env(safe-area-inset-bottom))] pt-[max(20px,env(safe-area-inset-top))]">
        <header className="flex shrink-0 items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full bg-coral text-white shadow-md shadow-coral/20"><LockKeyhole aria-hidden="true" size={17} strokeWidth={2.5} /></span>
          <div className="min-w-0"><p className="font-display text-xs font-bold uppercase tracking-[0.12em] text-coral">FlatLedger</p><h1 className="font-display mt-0.5 text-xl font-bold tracking-[-0.035em]">{title}</h1></div>
        </header>

        <motion.section animate={{ x: shakeKey ? [0, -10, 8, -6, 4, 0] : 0 }} className="flex shrink-0 flex-col items-center text-center" key={shakeKey} transition={{ duration: 0.32 }}>
          <p className="max-w-xs text-xs leading-5 text-secondary">{subtitle}</p>
          <div aria-label={`${pin.length} of 6 PIN digits entered`} className="mt-4 flex h-4 items-center justify-center gap-3">
            {Array.from({ length: 6 }, (_, index) => <motion.span animate={{ scale: index < pin.length ? 1 : 0.72, backgroundColor: index < pin.length ? 'var(--accent-coral)' : 'var(--border)' }} className="size-2.5 rounded-full" key={index} transition={{ type: 'spring', stiffness: 500, damping: 32 }} />)}
          </div>
          <div className="mt-2 flex h-10 w-full items-center justify-center overflow-hidden px-2" role="alert">
            <AnimatePresence mode="wait">{error ? <motion.p animate={{ opacity: 1, y: 0 }} className="line-clamp-2 text-xs font-medium leading-4 text-coral" exit={{ opacity: 0 }} initial={{ opacity: 0, y: -2 }} key={error}>{lockoutSeconds > 0 ? `${error} (${Math.floor(lockoutSeconds / 60)}:${String(lockoutSeconds % 60).padStart(2, '0')})` : error}</motion.p> : null}</AnimatePresence>
          </div>
        </motion.section>

        <div className="shrink-0">
          <section aria-label="PIN keypad" className="mx-auto grid w-full max-w-[280px] grid-cols-3 place-items-center gap-2">
            {keypad.map((digit) => <button aria-label={digit} className="theme-surface grid size-14 place-items-center rounded-full border border-app-border bg-surface text-lg font-semibold shadow-sm disabled:opacity-45" disabled={locked} key={digit} onClick={() => addDigit(digit)} type="button">{digit}</button>)}
            <button className="grid size-14 place-items-center rounded-full text-[10px] font-bold uppercase tracking-wider text-secondary disabled:opacity-40" disabled={locked || pin.length === 0} onClick={() => { haptic(); setPin(''); setError('') }} type="button">Clear</button>
            <button aria-label="0" className="theme-surface grid size-14 place-items-center rounded-full border border-app-border bg-surface text-lg font-semibold shadow-sm disabled:opacity-45" disabled={locked} onClick={() => addDigit('0')} type="button">0</button>
            <button aria-label="Delete last digit" className="grid size-14 place-items-center rounded-full text-secondary disabled:opacity-40" disabled={locked || pin.length === 0} onClick={removeDigit} type="button"><Delete aria-hidden="true" size={22} /></button>
          </section>

          <button className="mt-3 h-12 w-full rounded-2xl bg-coral font-display text-sm font-bold text-white shadow-lg shadow-coral/20 disabled:opacity-45" disabled={locked || pin.length < 4} onClick={() => void submit()} type="button">{lockoutSeconds > 0 ? `Try again in ${Math.floor(lockoutSeconds / 60)}:${String(lockoutSeconds % 60).padStart(2, '0')}` : isSubmitting ? 'Checking…' : setupMode && !isConfirming ? 'Continue' : setupMode ? 'Save PIN' : 'Unlock'}</button>
          {isConfirming ? <button className="mt-1 h-8 w-full text-xs font-medium text-secondary" disabled={locked} onClick={() => { setFirstPin(null); setPin(''); setError('') }} type="button">Choose a different PIN</button> : <div className="h-8" aria-hidden="true" />}
        </div>
      </div>
    </main>
  )
}
