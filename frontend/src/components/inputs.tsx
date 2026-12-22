import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocations } from '@/lib/queries'
import { LOCATION } from '@/lib/format'
import type { LocationType } from '@/lib/types'
import { Field } from './ui'

/** Campo de búsqueda con espera breve, para no consultar en cada tecla. */
export function SearchInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [text, setText] = useState(value)
  const [synced, setSynced] = useState(value)
  if (value !== synced) {
    setSynced(value)
    setText(value)
  }
  useEffect(() => {
    if (text === value) return
    const t = window.setTimeout(() => onChange(text.trim()), 350)
    return () => window.clearTimeout(t)
  }, [text, value, onChange])
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-3 size-5 text-muted" aria-hidden />
      <input type="search" aria-label={label} placeholder={label} className="field pl-10" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
    </div>
  )
}

interface LocationSelectProps {
  label: string
  value: string
  onChange: (id: string) => void
  types: LocationType[]
  error?: string
  emptyLabel?: string
  includeInactive?: boolean
}

export function LocationSelect({ label, value, onChange, types, error, emptyLabel = 'Selecciona…', includeInactive }: LocationSelectProps) {
  const query = useLocations()
  const options = (query.data ?? []).filter((l) => types.includes(l.type) && (includeInactive || l.is_active))
  return (
    <Field label={label} error={error ?? (query.isError ? 'No fue posible cargar las ubicaciones.' : undefined)}>
      {(p) => (
        <select {...p} className="field" value={value} onChange={(e) => onChange(e.target.value)} disabled={query.isPending}>
          <option value="">{query.isPending ? 'Cargando…' : emptyLabel}</option>
          {options.map((l) => (
            <option key={l.id} value={l.id}>{l.path} · {LOCATION[l.type]}{l.is_active ? '' : ' (inactiva)'}</option>
          ))}
        </select>
      )}
    </Field>
  )
}

export function DateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <>
      <Field label="Desde">{(p) => <input {...p} type="date" className="field" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} />}</Field>
      <Field label="Hasta">{(p) => <input {...p} type="date" className="field" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} />}</Field>
    </>
  )
}
