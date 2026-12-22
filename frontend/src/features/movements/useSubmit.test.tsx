import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '@/lib/api'
import type { MovementDetail } from '@/lib/types'
import { useSubmit } from './useSubmit'

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
const post = vi.spyOn(api, 'post')
const get = vi.spyOn(api, 'get')
const done = vi.fn()
const movement = { folio: 'MOV-000001' } as MovementDetail
const offline = new ApiError(0, { code: 'NETWORK' })
const setup = () => renderHook(() => useSubmit(done), { wrapper }).result

beforeEach(() => { vi.resetAllMocks() })

it('si se pierde la respuesta, recupera el folio por la clave (CA-041)', async () => {
  post.mockRejectedValue(offline)
  get.mockResolvedValue(movement)
  const hook = setup()
  await act(() => hook.current.send('/x', { a: 1 }))
  expect(get).toHaveBeenCalledWith(`/movements/by-idempotency-key/${post.mock.calls[0]![2]}`)
  expect(done).toHaveBeenCalledWith(movement)
})

it('sin red no afirma éxito ni error, y reintenta con la misma clave (CA-042)', async () => {
  post.mockRejectedValueOnce(offline).mockResolvedValueOnce(movement)
  get.mockRejectedValueOnce(offline).mockRejectedValueOnce(new ApiError(404, {}))
  const hook = setup()
  await act(() => hook.current.send('/x', { a: 1 }))
  expect(hook.current.state.step).toBe('unknown')
  expect(done).not.toHaveBeenCalled()
  await act(() => hook.current.check())
  expect(hook.current.state.step).toBe('not-saved')
  await act(() => hook.current.send('/x', { a: 1 }))
  expect(post.mock.calls[1]![2]).toBe(post.mock.calls[0]![2])
  expect(done).toHaveBeenCalledOnce()
})

it('usa otra clave si cambió el contenido y no envía dos veces a la vez', async () => {
  post.mockRejectedValue(new ApiError(409, { code: 'UNIT_NOT_AVAILABLE' }))
  const hook = setup()
  await act(async () => { await Promise.all([hook.current.send('/x', { a: 1 }), hook.current.send('/x', { a: 1 })]) })
  expect(post).toHaveBeenCalledTimes(1)
  expect(hook.current.state.step).toBe('failed')
  await act(() => hook.current.send('/x', { a: 2 }))
  expect(post.mock.calls[1]![2]).not.toBe(post.mock.calls[0]![2])
})
