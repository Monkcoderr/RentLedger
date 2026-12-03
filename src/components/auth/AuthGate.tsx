import type { ReactNode } from 'react'
import { useAuth } from '../../context/AuthContext'
import { LockScreen } from '../../pages/LockScreen'

export function AuthGate({ children }: { children: ReactNode }) {
  const { status, isLoading, error, authenticate, retry } = useAuth()

  if (isLoading) {
    return (
      <main className="grid min-h-dvh place-items-center bg-app-bg px-6 text-primary">
        <div className="flex flex-col items-center gap-4" role="status">
          <div className="size-9 animate-spin rounded-full border-3 border-app-border border-t-coral" />
          <p className="text-sm font-medium text-secondary">Opening your ledger…</p>
        </div>
      </main>
    )
  }

  if (error || !status) {
    return (
      <main className="grid min-h-dvh place-items-center bg-app-bg px-6 text-center text-primary">
        <div className="max-w-sm rounded-3xl border border-app-border bg-surface p-7 shadow-sm">
          <h1 className="font-display text-xl font-bold">Couldn’t open FlatLedger</h1>
          <p className="mt-2 text-sm leading-6 text-secondary">
            Check that the local Worker and D1 database are running, then try again.
          </p>
          <button
            className="mt-6 h-12 w-full rounded-2xl bg-coral font-semibold text-white transition-transform"
            onClick={() => void retry()}
            type="button"
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  if (!status.authenticated) {
    return <LockScreen setupMode={!status.pinConfigured} onAuthenticate={authenticate} />
  }

  return children
}
