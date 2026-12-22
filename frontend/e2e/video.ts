import { writeFileSync } from 'node:fs'

// Tabla estándar de anchos de Code 128 (valores 0–106).
const PATTERNS =
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ')

function bars(text: string) {
  const values = [104, ...[...text].map((c) => c.charCodeAt(0) - 32)]
  const check = values.reduce((sum, v, i) => sum + v * Math.max(1, i), 0) % 103
  return [...values, check, 106].map((v) => PATTERNS[v]).join('')
}

const W = 640
const H = 480
const FPS = 5

function frame(text: string | null) {
  const y = Buffer.alloc(W * H, 200)
  if (text) {
    const widths = [...bars(text)].map(Number)
    const total = widths.reduce((a, b) => a + b, 0)
    const module = Math.floor((W * 0.8) / total)
    let x = Math.round((W - total * module) / 2)
    y.fill(255, 150 * W, 330 * W)
    widths.forEach((w, i) => {
      if (i % 2 === 0) for (let row = 170; row < 310; row++) y.fill(16, row * W + x, row * W + x + w * module)
      x += w * module
    })
  }
  return Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc((W * H) / 2, 128)])
}

/** Video en bucle que Chrome entrega como si fuera la cámara: cada código se ve 2 s, con pausas sin código. */
export function writeVideo(path: string, codes: string[]) {
  const chunks = [Buffer.from(`YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420\n`)]
  for (const code of codes) {
    const shown = frame(code)
    const blank = frame(null)
    for (let i = 0; i < FPS * 2; i++) chunks.push(shown)
    for (let i = 0; i < 2; i++) chunks.push(blank)
  }
  writeFileSync(path, Buffer.concat(chunks))
}
