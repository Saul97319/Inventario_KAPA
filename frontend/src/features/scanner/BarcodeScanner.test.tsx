import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { BarcodeScanner, type Expected } from './BarcodeScanner'

let emit: (raw: string) => void
const stopDecoder = vi.fn()
vi.mock('./decoder', () => ({
  startDecoding: (_: unknown, cb: (raw: string) => void) => {
    emit = cb
    return stopDecoder
  },
}))

const stopTrack = vi.fn()
const getUserMedia = vi.fn()
const track = { stop: stopTrack, addEventListener: vi.fn(), getSettings: () => ({ deviceId: 'a' }) }
const stream = { getTracks: () => [track], getVideoTracks: () => [track] }

beforeEach(() => {
  vi.clearAllMocks()
  getUserMedia.mockResolvedValue(stream)
  vi.stubGlobal('isSecureContext', true)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices: () => Promise.resolve([]) },
  })
  HTMLMediaElement.prototype.play = () => Promise.resolve()
})

const onDetect = vi.fn()
const ui = (expected: Expected, rearmKey = '0', hold = false) => (
  <BarcodeScanner expected={expected} hold={hold} holdText="En pausa" rearmKey={rearmKey} issuing onDetect={onDetect} />
)
const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: /abrir cámara/i }))
  await screen.findByRole('button', { name: 'Cerrar cámara' })
}
const read = (raw: string) => act(() => emit(raw))

it('una ráfaga del mismo código produce una sola captura y se rearma (CA-010)', async () => {
  const view = render(ui('SERIAL'))
  await open()
  read('SCAB1')
  read('SCAB1')
  read('SCAB2')
  expect(onDetect).toHaveBeenCalledTimes(1)
  view.rerender(ui('SERIAL', '1'))
  read('SCAB2')
  expect(onDetect).toHaveBeenLastCalledWith({ kind: 'SERIAL', raw: 'SCAB2', value: 'CAB2' })
})

it('rechaza un código P en salida sin capturarlo (CA-009)', async () => {
  render(ui('SERIAL'))
  await open()
  read('P66S4X00')
  expect(onDetect).not.toHaveBeenCalled()
  expect(screen.getByText(/identifica el tipo de consumible/)).toBeInTheDocument()
  read('X123')
  expect(onDetect).not.toHaveBeenCalled()
})

it('no acepta lecturas en pausa', async () => {
  const view = render(ui('SERIAL'))
  await open()
  view.rerender(ui('SERIAL', '0', true))
  read('SCAB1')
  expect(onDetect).not.toHaveBeenCalled()
})

it('libera la cámara al cerrar y al desmontar (CA-038)', async () => {
  const view = render(ui('PART'))
  await open()
  await userEvent.click(screen.getByRole('button', { name: 'Cerrar cámara' }))
  expect(stopTrack).toHaveBeenCalledTimes(1)
  expect(stopDecoder).toHaveBeenCalledTimes(1)
  await open()
  view.unmount()
  expect(stopTrack).toHaveBeenCalledTimes(2)
})

it('libera la cámara si el permiso llega después de salir', async () => {
  let grant: (s: unknown) => void = () => undefined
  getUserMedia.mockReturnValue(new Promise((r) => (grant = r)))
  const view = render(ui('PART'))
  await userEvent.click(screen.getByRole('button', { name: /abrir cámara/i }))
  view.unmount()
  await act(async () => { grant(stream); await Promise.resolve() })
  expect(stopTrack).toHaveBeenCalledTimes(1)
})

it.each([
  ['NotAllowedError', /permiso de cámara está bloqueado/],
  ['NotFoundError', /no se encontró ninguna cámara/i],
  ['NotReadableError', /otra aplicación/i],
])('explica %s y ofrece captura manual (CA-037)', async (name, text) => {
  getUserMedia.mockRejectedValue(new DOMException('', name))
  render(ui('PART'))
  await userEvent.click(screen.getByRole('button', { name: /abrir cámara/i }))
  expect(await screen.findByText(text)).toHaveTextContent('captura manual')
})

it('avisa si la página no es HTTPS', async () => {
  vi.stubGlobal('isSecureContext', false)
  render(ui('PART'))
  await userEvent.click(screen.getByRole('button', { name: /abrir cámara/i }))
  expect(screen.getByText(/HTTPS/)).toBeInTheDocument()
  expect(getUserMedia).not.toHaveBeenCalled()
})
