/** Zona que se analiza, como fracción del cuadro. La retícula en pantalla dibuja exactamente esta zona. */
export const ROI = { width: 0.88, height: 0.34 }

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'missing' | 'busy' | 'unknown'

export const CAMERA_HELP: Record<CameraProblem, string> = {
  insecure: 'La cámara solo funciona en una página segura (HTTPS). Abre la aplicación con su dirección https.',
  unsupported: 'Este navegador no permite usar la cámara. Usa la captura manual o un navegador actualizado.',
  denied: 'El permiso de cámara está bloqueado. Actívalo en los ajustes del sitio en tu navegador y vuelve a intentar.',
  missing: 'No se encontró ninguna cámara en este dispositivo.',
  busy: 'Otra aplicación está usando la cámara. Ciérrala y vuelve a intentar.',
  unknown: 'No fue posible abrir la cámara.',
}

export function classifyError(error: unknown): CameraProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing'
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy'
  return 'unknown'
}

export function cameraSupport(): CameraProblem | null {
  if (!window.isSecureContext) return 'insecure'
  return (navigator.mediaDevices as MediaDevices | undefined)?.getUserMedia ? null : 'unsupported'
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

export async function openCamera(deviceId?: string) {
  const video: MediaTrackConstraints = {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
  }
  return navigator.mediaDevices.getUserMedia({ video, audio: false })
}

export async function listCameras() {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
}

export const torchSupported = (stream: MediaStream) => {
  const track = stream.getVideoTracks()[0]
  // Safari no implementa getCapabilities en todas las versiones.
  const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() : undefined
  return !!caps && 'torch' in caps && !!caps.torch
}

export const setTorch = (stream: MediaStream, on: boolean) =>
  stream.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })

/** El video se muestra con object-cover: solo cuenta la parte visible, también con el teléfono en vertical. */
export function scanArea(w: number, h: number, boxWidth: number, boxHeight: number) {
  const scale = boxWidth && boxHeight ? Math.max(boxWidth / w, boxHeight / h) : 1
  const visibleW = boxWidth ? Math.min(w, boxWidth / scale) : w
  const visibleH = boxHeight ? Math.min(h, boxHeight / scale) : h
  return { sw: visibleW * ROI.width, sh: visibleH * ROI.height }
}
