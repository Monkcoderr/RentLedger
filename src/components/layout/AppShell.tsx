import { AnimatePresence, motion } from 'framer-motion'
import { Outlet, useLocation } from 'react-router-dom'
import { usePrivacy } from '../../context/PrivacyContext'
import { FloatingDock } from './FloatingDock'
import { TopBar } from './TopBar'

export function AppShell() {
  const location = useLocation()
  const { privacyEnabled } = usePrivacy()
  const isFlatDetail = /^\/flats\/\d+$/.test(location.pathname)

  return (
    <div className="min-h-dvh bg-app-bg sm:px-4">
      <div
        className={`theme-surface relative mx-auto min-h-dvh w-full max-w-[480px] bg-app-bg sm:border-x sm:border-app-border sm:shadow-2xl sm:shadow-black/5 ${
          privacyEnabled ? 'privacy-enabled' : ''
        }`}
      >
        {!isFlatDetail ? <TopBar /> : null}
        <main className={isFlatDetail ? 'p-0' : 'px-5 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-4'}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={{ opacity: 0, x: isFlatDetail ? 34 : 0, y: isFlatDetail ? 0 : -8 }}
              initial={{ opacity: 0, x: isFlatDetail ? 34 : 0, y: isFlatDetail ? 0 : 8 }}
              key={location.pathname}
              transition={{ duration: isFlatDetail ? 0.2 : 0.16, ease: 'easeOut' }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
        {!isFlatDetail ? <FloatingDock /> : null}
      </div>
    </div>
  )
}
