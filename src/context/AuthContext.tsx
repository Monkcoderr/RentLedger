import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { api, type AuthStatus } from '../lib/api'

interface AuthContextValue {
  status: AuthStatus | undefined
  isLoading: boolean
  error: Error | null
  authenticate: (pin: string) => Promise<void>
  logout: (all?: boolean) => Promise<void>
  retry: () => Promise<unknown>
}

const AUTH_QUERY_KEY = ['auth-status'] as const
const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: api.authStatus,
    retry: 1,
  })

  const value = useMemo<AuthContextValue>(
    () => ({
      status: query.data,
      isLoading: query.isLoading,
      error: query.error,
      authenticate: async (pin: string) => {
        if (query.data?.pinConfigured) await api.login(pin)
        else await api.setupPin(pin)
        await queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })
      },
      logout: async (all = false) => {
        await api.logout(all)
        queryClient.setQueryData<AuthStatus>(AUTH_QUERY_KEY, (current) => ({
          pinConfigured: current?.pinConfigured ?? true,
          authenticated: false,
        }))
      },
      retry: query.refetch,
    }),
    [query.data, query.error, query.isLoading, query.refetch, queryClient],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
