import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Me, Permission } from '@/lib/types'

interface SessionValue {
  /** undefined mientras se resuelve la sesión guardada. */
  session: Session | null | undefined
  me: Me | undefined
  error: unknown
  retry: () => void
  can: (p: Permission) => boolean
  signOut: () => Promise<void>
}
const Context = createContext<SessionValue | null>(null)

export function useSession() {
  const value = use(Context)
  if (!value) throw new Error('useSession fuera de SessionProvider')
  return value
}

export function useMe() {
  const { me } = useSession()
  if (!me) throw new Error('useMe requiere una sesión activa')
  return me
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'SIGNED_OUT') client.clear()
    })
    return () => data.subscription.unsubscribe()
  }, [client])

  const userId = session?.user.id
  const { data: me, error, refetch } = useQuery({
    queryKey: ['me', userId],
    queryFn: () => api.get<Me>('/me'),
    enabled: !!userId,
    staleTime: 60_000,
  })

  const signOut = useCallback(async () => {
    // El registro en bitácora no debe impedir salir.
    await api.logout().catch(() => undefined)
    const { error: failed } = await supabase.auth.signOut()
    if (failed) await supabase.auth.signOut({ scope: 'local' })
    client.clear()
  }, [client])

  const value = useMemo<SessionValue>(
    () => ({
      session,
      me: userId ? me : undefined,
      error,
      retry: () => void refetch(),
      can: (p) => !!me?.permissions.includes(p),
      signOut,
    }),
    [session, userId, me, error, refetch, signOut],
  )
  return <Context value={value}>{children}</Context>
}
