import { useRegisterSW } from 'virtual:pwa-register/react'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

const RELOAD_GUARD = 'flatledger_pwa_reload_guard'

export function PwaUpdater() {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null)
  const updateRef = useRef<(reloadPage?: boolean) => Promise<void>>(async () => undefined)
  const reloadStarted = useRef(false)

  const { updateServiceWorker } = useRegisterSW({
    immediate: true,
    onRegisteredSW: (_url, registration) => {
      registrationRef.current = registration ?? null
      void registration?.update()
    },
    onNeedRefresh: () => { void updateRef.current(false) },
    onRegisterError: (error) => console.error('Service worker registration failed', error),
  })
  updateRef.current = updateServiceWorker

  useEffect(() => {
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registrationRef.current?.update()
    }
    document.addEventListener('visibilitychange', checkForUpdate)
    checkForUpdate()
    return () => document.removeEventListener('visibilitychange', checkForUpdate)
  }, [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    let hadController = Boolean(navigator.serviceWorker.controller)
    const guardedReload = window.sessionStorage.getItem(RELOAD_GUARD) === '1'
    const clearGuard = guardedReload
      ? window.setTimeout(() => window.sessionStorage.removeItem(RELOAD_GUARD), 5000)
      : null

    const handleControllerChange = () => {
      if (!hadController) {
        hadController = true
        return
      }
      if (reloadStarted.current || guardedReload) return
      reloadStarted.current = true
      window.sessionStorage.setItem(RELOAD_GUARD, '1')
      toast.info('Updating to latest version...')
      window.setTimeout(() => window.location.reload(), 450)
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
      if (clearGuard !== null) window.clearTimeout(clearGuard)
    }
  }, [])

  return null
}
