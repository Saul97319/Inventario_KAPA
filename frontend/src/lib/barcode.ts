// Espejo de backend/app/shared/barcode.py. Contrato: docs/contracts/barcode-cases.json.
export type CodeKind = 'PART' | 'SERIAL'
export type ParseResult =
  | { ok: true; kind: CodeKind; raw: string; value: string }
  | { ok: false; message: string }
export type NormalizeResult = { ok: true; value: string } | { ok: false; message: string }

export const MAX_CODE_LENGTH = 64
const CONTENT = new RegExp(`^[A-Za-z0-9]{1,${MAX_CODE_LENGTH}}$`)

/** Valor ya sin prefijo (captura manual). Nunca retira una P o S inicial. */
export function normalizeCode(value: string): NormalizeResult {
  const trimmed = value.trim()
  if (!trimmed) return { ok: false, message: 'El código está vacío.' }
  if (!CONTENT.test(trimmed)) {
    return { ok: false, message: `El código solo admite letras y números, hasta ${MAX_CODE_LENGTH} caracteres.` }
  }
  return { ok: true, value: trimmed.toUpperCase() }
}

/** Valor bruto leído de una etiqueta Lexmark, con prefijo P (parte) o S (serie). */
export function parseRaw(raw: string): ParseResult {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, message: 'El código está vacío.' }
  const prefix = trimmed.charAt(0).toUpperCase()
  if (prefix !== 'P' && prefix !== 'S') {
    return { ok: false, message: 'El código no corresponde a un número de parte (P) ni de serie (S).' }
  }
  if (trimmed.length === 1) return { ok: false, message: 'El código solo contiene el prefijo.' }
  const content = normalizeCode(trimmed.slice(1))
  return content.ok ? { ok: true, kind: prefix === 'P' ? 'PART' : 'SERIAL', raw, value: content.value } : content
}

/** Mensaje cuando el código es válido pero no es el que toca en este paso. */
export function mismatchMessage(expected: CodeKind | 'ANY', found: CodeKind, issuing = false): string | null {
  if (expected === 'ANY' || expected === found) return null
  if (found === 'PART') {
    return issuing
      ? 'Este código identifica el tipo de consumible; escanea el número de serie inferior.'
      : 'Ese es el número de parte. Ahora apunta al código inferior, el número de serie.'
  }
  return 'Ese es el número de serie. Primero apunta al código superior, el número de parte.'
}
