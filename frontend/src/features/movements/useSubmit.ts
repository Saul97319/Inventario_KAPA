import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { refreshInventory } from '@/lib/queries'
import type { MovementDetail } from '@/lib/types'

export type SubmitState =
  | { step: 'idle' }
  | { step: 'sending' }
  | { step: 'checking' }
  /** No se sabe si se registró: ni éxito ni error. */
  | { step: 'unknown' }
  /** El servidor confirmó que la clave no existe: reintentar con la misma clave es seguro. */
  | { step: 'not-saved' }
  | { step: 'failed'; error: unknown }

/** Envío idempotente. La clave se conserva mientras no cambie el contenido. */
export function useSubmit(onDone: (m: MovementDetail) => void) {
  const client = useQueryClient()
  const [state, setState] = useState<SubmitState>({ step: 'idle' })
  const key = useRef<{ id: string; content: string } | null>(null)
  const running = useRef(false)

  const finish = (movement: MovementDetail) => {
    key.current = null
    setState({ step: 'idle' })
    void refreshInventory(client)
    onDone(movement)
  }

  const check = async () => {
    if (!key.current) return
    setState({ step: 'checking' })
    try {
      finish(await api.get<MovementDetail>(`/movements/by-idempotency-key/${key.current.id}`))
    } catch (e) {
      setState({ step: e instanceof ApiError && e.status === 404 ? 'not-saved' : 'unknown' })
    }
  }

  const send = async (path: string, body: unknown) => {
    if (running.current) return
    running.current = true
    const content = path + JSON.stringify(body)
    if (key.current?.content !== content) key.current = { id: crypto.randomUUID(), content }
    setState({ step: 'sending' })
    try {
      finish(await api.post<MovementDetail>(path, body, key.current.id))
    } catch (e) {
      if (e instanceof ApiError && e.uncertain) await check()
      else {
        setState({ step: 'failed', error: e })
        void refreshInventory(client)
      }
    } finally {
      running.current = false
    }
  }

  return {
    state,
    busy: state.step === 'sending' || state.step === 'checking',
    send,
    check,
    reset: () => setState({ step: 'idle' }),
  }
}
