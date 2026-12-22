import { BrowserMultiFormatOneDReader } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { scanArea } from './camera'

const MAX_WIDTH = 1280
const INTERVAL_MS = 110

/** Recorta la zona central de cada cuadro y busca un Code 128. Nada sale del dispositivo. */
export function startDecoding(video: HTMLVideoElement, onRead: (raw: string) => void) {
  const reader = new BrowserMultiFormatOneDReader(
    new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
      [DecodeHintType.TRY_HARDER, true],
    ]),
  )
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  let timer = 0
  let stopped = false

  const tick = () => {
    if (stopped) return
    const { videoWidth: w, videoHeight: h } = video
    if (context && w && h && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      const { sw, sh } = scanArea(w, h, video.clientWidth, video.clientHeight)
      const scale = Math.min(1, MAX_WIDTH / sw)
      canvas.width = Math.round(sw * scale)
      canvas.height = Math.round(sh * scale)
      context.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height)
      try {
        const result = reader.decodeFromCanvas(canvas)
        if (result.getBarcodeFormat() === BarcodeFormat.CODE_128) onRead(result.getText())
      } catch {
        // Un cuadro sin código legible es lo normal, no un error.
      }
    }
    timer = window.setTimeout(tick, INTERVAL_MS)
  }
  tick()
  return () => {
    stopped = true
    window.clearTimeout(timer)
  }
}
