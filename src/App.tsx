import { MotionConfig } from 'framer-motion'
import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthGate } from './components/auth/AuthGate'
import { AppShell } from './components/layout/AppShell'
import { PwaUpdater } from './components/pwa/PwaUpdater'

const HomePage = lazy(() => import('./pages/HomePage').then((module) => ({ default: module.HomePage })))
const FlatsPage = lazy(() => import('./pages/FlatsPage').then((module) => ({ default: module.FlatsPage })))
const FlatDetailPage = lazy(() => import('./pages/FlatDetailPage').then((module) => ({ default: module.FlatDetailPage })))
const BillingPage = lazy(() => import('./pages/BillingPage').then((module) => ({ default: module.BillingPage })))
const PaymentsPage = lazy(() => import('./pages/PaymentsPage').then((module) => ({ default: module.PaymentsPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })))

function RouteFallback() {
  return <div className="grid min-h-52 place-items-center" role="status"><div className="size-8 animate-spin rounded-full border-3 border-app-border border-t-coral" /></div>
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthGate>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<AppShell />}>
              <Route element={<HomePage />} index />
              <Route element={<FlatsPage />} path="flats" />
              <Route element={<FlatDetailPage />} path="flats/:id" />
              <Route element={<BillingPage />} path="billing" />
              <Route element={<PaymentsPage />} path="payments" />
              <Route element={<SettingsPage />} path="settings" />
              <Route element={<Navigate replace to="/" />} path="*" />
            </Route>
          </Routes>
        </Suspense>
      </AuthGate>
      <PwaUpdater />
      <Toaster closeButton position="top-center" richColors />
    </MotionConfig>
  )
}
