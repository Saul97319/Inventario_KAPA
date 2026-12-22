import { Camera, Keyboard } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button, cx, Field } from '@/components/ui'
import { useMe } from '@/features/auth/session'
import { mismatchMessage, normalizeCode, parseRaw, type CodeKind } from '@/lib/barcode'
import type { CaptureMethod } from '@/lib/types'
import { BarcodeScanner, type Expected } from './BarcodeScanner'

export interface Capture { kind: CodeKind; value: string; raw: string | null; method: CaptureMethod }

interface Props {
  expected: Expected
  hold: boolean
  holdText: string
  rearmKey: string
  issuing?: boolean
  onCapture: (c: Capture) => void
}

const LABEL: Record<Expected, string> = { PART: 'Número de parte', SERIAL: 'Número de serie', ANY: 'Número' }

/** Cámara, teclado o lector físico. El método queda registrado con la unidad. */
export function CodeCapture({ expected, hold, holdText, rearmKey, issuing, onCapture }: Props) {
  const { preferences } = useMe()
  const [mode, setMode] = useState<'camera' | 'manual'>('camera')
  const [withPrefix, setWithPrefix] = useState(false)
  const [kind, setKind] = useState<CodeKind>('SERIAL')
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const manualKind = expected === 'ANY' ? kind : expected

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // El formulario del lector es independiente: su Enter nunca confirma un movimiento.
    e.stopPropagation()
    if (hold) return
    if (withPrefix) {
      const parsed = parseRaw(text)
      if (!parsed.ok) return setError(parsed.message)
      const wrong = mismatchMessage(expected, parsed.kind, issuing)
      if (wrong) return setError(wrong)
      onCapture({ kind: parsed.kind, value: parsed.value, raw: text, method: 'KEYBOARD' })
    } else {
      const normalized = normalizeCode(text)
      if (!normalized.ok) return setError(normalized.message)
      onCapture({ kind: manualKind, value: normalized.value, raw: null, method: 'MANUAL' })
    }
    setText('')
    setError(undefined)
  }

  return (
    <div>
      <div role="group" aria-label="Método de captura" className="mb-4 grid grid-cols-2 gap-1 rounded-control bg-canvas p-1 ring-1 ring-inset ring-line">
        {([['camera', 'Cámara', Camera], ['manual', 'Teclado o lector', Keyboard]] as const).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
            className={cx('flex min-h-11 items-center justify-center gap-2 rounded-[7px] px-2 font-semibold', mode === value ? 'bg-surface text-primary-dark shadow-card' : 'text-muted')}
          >
            <Icon className="size-5" aria-hidden /> {label}
          </button>
        ))}
      </div>
      {mode === 'camera' ? (
        <BarcodeScanner
          expected={expected}
          hold={hold}
          holdText={holdText}
          rearmKey={rearmKey}
          issuing={issuing}
          sound={preferences.scan_sound}
          vibration={preferences.scan_vibration}
          onDetect={(d) => onCapture({ ...d, method: 'CAMERA' })}
        />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {expected === 'ANY' && !withPrefix && (
            <Field label="Tipo de número">
              {(p) => (
                <select {...p} className="field" value={kind} onChange={(e) => setKind(e.target.value as CodeKind)}>
                  <option value="SERIAL">Número de serie</option>
                  <option value="PART">Número de parte</option>
                </select>
              )}
            </Field>
          )}
          <Field
            key={`${expected}-${withPrefix}`}
            label={withPrefix ? 'Código completo de la etiqueta' : LABEL[manualKind]}
            error={error}
            hint={withPrefix ? 'Incluye la P o la S inicial, como lo envía el lector.' : 'Escríbelo como aparece después de (P) o (S), sin esa letra.'}
          >
            {(p) => (
              <input
                {...p}
                autoFocus
                className={cx('field code uppercase', hold && 'bg-canvas')}
                // Solo lectura, no deshabilitado: conserva el foco y evita interpretar una lectura en el paso equivocado.
                readOnly={hold}
                value={text}
                onChange={(e) => { setText(e.target.value); setError(undefined) }}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={80}
              />
            )}
          </Field>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 accent-primary" checked={withPrefix} onChange={(e) => { setWithPrefix(e.target.checked); setError(undefined) }} />
            Uso un lector físico que envía la letra P o S
          </label>
          {hold && <p role="status" className="font-medium text-muted">{holdText}</p>}
          <Button type="submit" variant="secondary" disabled={hold || !text.trim()}>Validar código</Button>
        </form>
      )}
    </div>
  )
}
