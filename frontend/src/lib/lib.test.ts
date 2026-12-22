import { describe, expect, it } from 'vitest'
import { safePath } from '@/features/auth/pages'
import { scanArea } from '@/features/scanner/camera'
import cases from '../../../docs/contracts/barcode-cases.json'
import { mismatchMessage, normalizeCode, parseRaw } from './barcode'
import { dateTime, day } from './format'

interface Case { input: string; error?: boolean; kind?: string; value?: string }

describe('códigos de barras (contrato compartido con la API)', () => {
  it.each(cases.raw as Case[])('bruto $input', (c) => {
    const r = parseRaw(c.input)
    if (c.error) expect(r.ok).toBe(false)
    else expect(r).toEqual({ ok: true, kind: c.kind, value: c.value, raw: c.input })
  })
  it.each(cases.manual as Case[])('manual $input', (c) => {
    const r = normalizeCode(c.input)
    if (c.error) expect(r.ok).toBe(false)
    else expect(r).toEqual({ ok: true, value: c.value })
  })
  it('explica el código equivocado según el paso', () => {
    expect(mismatchMessage('SERIAL', 'PART', true)).toContain('tipo de consumible')
    expect(mismatchMessage('PART', 'SERIAL')).toContain('código superior')
    expect(mismatchMessage('ANY', 'PART')).toBeNull()
  })
})

describe('fechas en hora de México', () => {
  it('muestra segundos en America/Mexico_City', () => {
    expect(dateTime('2026-12-21T16:32:18Z')).toBe('21/12/2026 10:32:18')
    expect(dateTime('2026-12-22T05:59:59Z')).toBe('21/12/2026 23:59:59')
  })
  it('no recorre el día en fechas sin hora', () => {
    expect(day('2026-12-01')).toMatch(/^1 dic/)
  })
})

describe('redirección tras iniciar sesión', () => {
  it.each(['https://malo.example', '//malo.example', '/\\malo.example', 'javascript:alert(1)', '/a\\b', ''])('rechaza %s', (p) => {
    expect(safePath(p)).toBe('/')
  })
  it('acepta rutas internas', () => expect(safePath('/movimientos?tipo=ISSUE')).toBe('/movimientos?tipo=ISSUE'))
})

describe('zona de lectura', () => {
  it('usa solo la parte visible con el teléfono en vertical', () => {
    // Video 1080x1920 en una caja 4:3: se ven 1080x810.
    const { sw, sh } = scanArea(1080, 1920, 400, 300)
    expect(sw).toBeCloseTo(1080 * 0.88)
    expect(sh).toBeCloseTo(810 * 0.34)
  })
})
