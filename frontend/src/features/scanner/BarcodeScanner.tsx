import { Camera, CameraOff, Flashlight, FlashlightOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, cx, IconButton, Notice } from '@/components/ui'
import { mismatchMessage, parseRaw, type CodeKind } from '@/lib/barcode'
import {
  CAMERA_HELP, cameraSupport, classifyError, listCameras, openCamera, ROI, setTorch, stopStream,
  torchSupported, type CameraProblem,
} from './camera'

export type Expected = CodeKind | 'ANY'
export interface Detected { kind: CodeKind; raw: string; value: string }

type Status = 'idle' | 'requesting' | 'scanning' | 'error'

interface Props {
  expected: Expected
  /** Mientras sea true el video sigue visible pero no se aceptan lecturas. */
  hold: boolean
  holdText: string
  issuing?: boolean
  /** Cambia cuando el flujo está listo para la siguiente lectura. */
  rearmKey: string
  onDetect: (code: Detected) => void
  sound?: boolean
  vibration?: boolean
}

const PROMPT: Record<Expected, string> = {
  PART: 'Código superior: número de parte (P)',
  SERIAL: 'Código inferior: número de serie (S)',
  ANY: 'Número de parte o de serie',
}

function beep() {
  try {
    const audio = new AudioContext()
    const tone = audio.createOscillator()
    tone.frequency.value = 880
    tone.connect(audio.destination)
    tone.start()
    tone.stop(audio.currentTime + 0.08)
    tone.onended = () => void audio.close()
  } catch {
    // El sonido es un complemento; nunca la única señal.
  }
}

export function BarcodeScanner({ expected, hold, holdText, issuing, rearmKey, onDetect, sound, vibration }: Props) {
  const [status, setStatus] = useState<Status>('idle')
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [torch, setTorchState] = useState<boolean | null>(null)
  const [slow, setSlow] = useState(false)

  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const stopDecoder = useRef<(() => void) | null>(null)
  const attempt = useRef(0)
  // Bloqueo inmediato: impide que dos cuadros seguidos disparen dos lecturas antes de renderizar.
  const locked = useRef(false)
  const latest = useRef({ expected, hold, issuing, onDetect, sound, vibration })

  useEffect(() => {
    latest.current = { expected, hold, issuing, onDetect, sound, vibration }
  })

  useEffect(() => {
    locked.current = false
  }, [rearmKey])

  const release = useCallback(() => {
    attempt.current++ // invalida solicitudes de permiso que terminen después
    stopDecoder.current?.()
    stopDecoder.current = null
    stopStream(stream.current)
    stream.current = null
    if (video.current) video.current.srcObject = null
  }, [])

  const close = useCallback(() => {
    release()
    setStatus('idle')
    setHint(null)
    setTorchState(null)
  }, [release])

  useEffect(() => release, [release])

  useEffect(() => {
    const onHide = () => {
      if (document.hidden && stream.current) close()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [close])

  useEffect(() => {
    if (status !== 'scanning' || hold) return
    const timer = window.setTimeout(() => setSlow(true), 9000)
    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [status, hold, rearmKey])

  const onRead = useCallback((raw: string) => {
    const now = latest.current
    if (locked.current || now.hold) return
    const parsed = parseRaw(raw)
    if (!parsed.ok) return setHint(parsed.message)
    const wrong = mismatchMessage(now.expected, parsed.kind, now.issuing)
    if (wrong) return setHint(wrong)
    locked.current = true
    setHint(null)
    if (now.vibration) navigator.vibrate?.(60)
    if (now.sound) beep()
    now.onDetect({ kind: parsed.kind, raw: parsed.raw, value: parsed.value })
  }, [])

  const open = async (device?: string) => {
    release()
    const unsupported = cameraSupport()
    if (unsupported) {
      setProblem(unsupported)
      return setStatus('error')
    }
    const mine = ++attempt.current
    setProblem(null)
    setStatus('requesting')
    try {
      const decoder = import('./decoder') // se descarga mientras se concede el permiso
      decoder.catch(() => undefined)
      const next = await openCamera(device)
      if (mine !== attempt.current || !video.current) return stopStream(next)
      stream.current = next
      next.getVideoTracks()[0]?.addEventListener('ended', close)
      video.current.srcObject = next
      await video.current.play()
      const { startDecoding } = await decoder
      if (mine !== attempt.current) return
      stopDecoder.current = startDecoding(video.current, onRead)
      setTorchState(torchSupported(next) ? false : null)
      setDeviceId(next.getVideoTracks()[0]?.getSettings().deviceId ?? '')
      setStatus('scanning')
      setCameras(await listCameras())
    } catch (e) {
      if (mine !== attempt.current) return
      release()
      setProblem(classifyError(e))
      setStatus('error')
    }
  }

  const toggleTorch = async () => {
    if (!stream.current || torch === null) return
    try {
      await setTorch(stream.current, !torch)
      setTorchState(!torch)
    } catch {
      setTorchState(null)
    }
  }

  const live = status === 'scanning' || status === 'requesting'
  return (
    <section aria-label="Lector de códigos">
      <div className={cx('relative overflow-hidden rounded-card bg-ink', !live ? 'hidden' : hold ? 'h-28 w-full lg:h-auto lg:aspect-4/3' : 'aspect-4/3 max-h-[58dvh] w-full')}>
        <video ref={video} playsInline muted autoPlay className="size-full object-cover" />
        {status === 'scanning' && (
          <div
            aria-hidden
            className={cx('absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 transition-colors', hold ? 'border-white/40' : 'border-white')}
            style={{ width: `${ROI.width * 100}%`, height: `${ROI.height * 100}%` }}
          >
            {!hold && <span className="absolute inset-x-3 top-1/2 h-0.5 bg-red-500" />}
          </div>
        )}
        <p className="absolute inset-x-0 top-0 bg-ink/80 px-4 py-2 text-center font-semibold text-white">
          {status === 'requesting' ? 'Solicitando permiso de cámara…' : hold ? holdText : PROMPT[expected]}
        </p>
        {status === 'scanning' && hold && (
          <IconButton icon={CameraOff} label="Cerrar cámara" onClick={close} className="absolute bottom-1 right-1 bg-ink/80 text-white hover:bg-ink hover:text-white" />
        )}
      </div>

      {status === 'idle' && (
        <button
          type="button"
          onClick={() => void open()}
          className="grid min-h-40 w-full place-items-center rounded-card border-2 border-dashed border-control bg-canvas p-6 text-center hover:border-primary hover:bg-primary-soft"
        >
          <span>
            <Camera className="mx-auto mb-2 size-9 text-primary" aria-hidden />
            <span className="block text-lg font-semibold text-primary-dark">Abrir cámara</span>
            <span className="text-muted">El video se procesa en tu dispositivo; no se guarda ni se envía.</span>
          </span>
        </button>
      )}
      {status === 'error' && problem && (
        <Notice tone="warn" title="La cámara no está disponible" action={<Button variant="secondary" onClick={() => void open()}>Volver a intentar</Button>}>
          {CAMERA_HELP[problem]} Puedes continuar con la captura manual.
        </Notice>
      )}

      <p aria-live="polite" className={cx('mt-2 font-medium', !hold && 'min-h-6', hint ? 'text-warn' : 'font-normal text-muted')}>
        {status === 'scanning' && !hold
          ? (hint ?? (slow ? 'Si cuesta leerlo, acerca la caja, evita reflejos y mantén el código horizontal.' : 'Centra un solo código de barras en el recuadro.'))
          : ''}
      </p>

      {status === 'scanning' && !hold && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" icon={CameraOff} onClick={close}>Cerrar cámara</Button>
          {torch !== null && (
            <IconButton icon={torch ? FlashlightOff : Flashlight} label={torch ? 'Apagar linterna' : 'Encender linterna'} onClick={() => void toggleTorch()} />
          )}
          {cameras.length > 1 && (
            <select aria-label="Cámara" className="field max-w-60" value={deviceId} onChange={(e) => void open(e.target.value)}>
              {cameras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Cámara ${i + 1}`}</option>)}
            </select>
          )}
        </div>
      )}
    </section>
  )
}
