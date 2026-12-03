import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'

interface PrivacyContextValue {
  privacyEnabled: boolean
  togglePrivacy: () => void
}

const STORAGE_KEY = 'flatledger-privacy-blur'
const PrivacyContext = createContext<PrivacyContextValue | null>(null)

function getInitialPrivacy(): boolean {
  if (typeof window === 'undefined') return false
  return window.localStorage.getItem(STORAGE_KEY) === 'true'
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [privacyEnabled, setPrivacyEnabled] = useState(getInitialPrivacy)

  const value = useMemo<PrivacyContextValue>(
    () => ({
      privacyEnabled,
      togglePrivacy: () => {
        setPrivacyEnabled((current) => {
          const next = !current
          window.localStorage.setItem(STORAGE_KEY, String(next))
          return next
        })
      },
    }),
    [privacyEnabled],
  )

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>
}

export function usePrivacy(): PrivacyContextValue {
  const context = useContext(PrivacyContext)
  if (!context) throw new Error('usePrivacy must be used inside PrivacyProvider')
  return context
}
