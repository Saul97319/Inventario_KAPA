import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { DateRange, LocationSelect, SearchInput } from '@/components/inputs'
import { useToast } from '@/components/toast'
import { Badge, Button, Facts, Field, MovementBadge, Notice, PageHeader, Pagination, QueryView } from '@/components/ui'
import { useSession } from '@/features/auth/session'
import { api } from '@/lib/api'
import { dateTime, MOVEMENT, STATE, units } from '@/lib/format'
import { useActors, useTypes } from '@/lib/queries'
import type { MovementDetail, MovementSummary, MovementType, Page } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'
import { MovementList } from './MovementList'
import { ConfirmMovement } from './parts'
import { useSubmit } from './useSubmit'

export const movementParams = (f: ReturnType<typeof useFilters>) => ({
  q: f.get('q'),
  movement_type: f.get('tipo'),
  actor_id: f.get('responsable'),
  type_code: f.get('categoria'),
  location_id: f.get('lugar'),
  date_from: f.get('desde'),
  date_to: f.get('hasta'),
})

export function MovementFilters({ f }: { f: ReturnType<typeof useFilters> }) {
  const actors = useActors()
  const types = useTypes()
  return (
    <section aria-label="Filtros" className="card mb-5 p-4">
      <SearchInput label="Buscar folio, ticket, parte o serie" value={f.get('q')} onChange={(v) => f.set('q', v)} />
      <details className="mt-3" open={f.active}>
        <summary className="link inline-flex min-h-11 items-center">Más filtros</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Tipo">
            {(p) => (
              <select {...p} className="field" value={f.get('tipo')} onChange={(e) => f.set('tipo', e.target.value)}>
                <option value="">Todos</option>
                {(Object.keys(MOVEMENT) as MovementType[]).map((t) => <option key={t} value={t}>{MOVEMENT[t]}</option>)}
              </select>
            )}
          </Field>
          <Field label="Responsable">
            {(p) => (
              <select {...p} className="field" value={f.get('responsable')} onChange={(e) => f.set('responsable', e.target.value)}>
                <option value="">Todos</option>
                {actors.data?.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Categoría">
            {(p) => (
              <select {...p} className="field" value={f.get('categoria')} onChange={(e) => f.set('categoria', e.target.value)}>
                <option value="">Todas</option>
                {types.data?.map((t) => <option key={t.id} value={t.code}>{t.display_name}</option>)}
              </select>
            )}
          </Field>
          <LocationSelect label="Origen o destino" types={['WAREHOUSE', 'BUILDING', 'FLOOR', 'AREA']} includeInactive emptyLabel="Cualquiera" value={f.get('lugar')} onChange={(v) => f.set('lugar', v)} />
          <DateRange from={f.get('desde')} to={f.get('hasta')} onFrom={(v) => f.set('desde', v)} onTo={(v) => f.set('hasta', v)} />
        </div>
        {f.active && <Button variant="ghost" className="mt-3" onClick={f.clear}>Limpiar filtros</Button>}
      </details>
    </section>
  )
}

export function MovementsPage() {
  const f = useFilters()
  const params = { ...movementParams(f), page: f.page }
  const query = useQuery({ queryKey: ['movements', params], queryFn: () => api.get<Page<MovementSummary>>('/movements', params), placeholderData: keepPreviousData })
  return (
    <>
      <PageHeader title="Movimientos" description="Qué unidades entraron, salieron o cambiaron de estado." />
      <MovementFilters f={f} />
      <div className="card overflow-hidden">
        <QueryView query={query}>
          {(d) => (
            <>
              <MovementList items={d.items} empty={f.active ? 'Ningún movimiento coincide con estos filtros' : undefined} />
              <Pagination page={d.page} pageSize={d.page_size} total={d.total} onPage={(p) => f.set('pagina', String(p))} />
            </>
          )}
        </QueryView>
      </div>
    </>
  )
}

export function MovementPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { can } = useSession()
  const [reversing, setReversing] = useState(false)
  const [reason, setReason] = useState('')
  const query = useQuery({ queryKey: ['movements', id], queryFn: () => api.get<MovementDetail>(`/movements/${id}`) })
  const submit = useSubmit((m) => {
    setReversing(false)
    toast({ text: `Reversión registrada con folio ${m.folio}.` })
    void navigate(`/movimientos/${m.id}`)
  })
  return (
    <QueryView query={query}>
      {(m) => (
        <>
          <PageHeader
            title={m.folio}
            description={<span className="tabular-nums">{dateTime(m.occurred_at)} · {m.actor_name}</span>}
            actions={
              can('ADJUST') && m.movement_type !== 'REVERSAL' && !m.reversed_by && (
                <Button variant="secondary" icon={RotateCcw} onClick={() => { submit.reset(); setReason(''); setReversing(true) }}>Revertir</Button>
              )
            }
          />
          {m.reversed_by && <div className="mb-5"><Notice tone="warn" title="Este movimiento fue revertido">Consulta <Link className="link code" to={`/movimientos/${m.reversed_by.id}`}>{m.reversed_by.folio}</Link>. El registro original se conserva sin cambios.</Notice></div>}
          {m.reversal_of && <div className="mb-5"><Notice tone="info" title="Reversión">Compensa el movimiento <Link className="link code" to={`/movimientos/${m.reversal_of.id}`}>{m.reversal_of.folio}</Link>.</Notice></div>}
          <section className="card mb-5 p-5">
            <div className="mb-5 flex flex-wrap items-center gap-3"><MovementBadge type={m.movement_type} /><Badge tone="neutral">{units(m.quantity)}</Badge></div>
            <Facts
              items={[
                ['Origen', m.source?.path ?? (m.movement_type === 'RECEIPT' || m.movement_type === 'OPENING' ? 'Unidades nuevas' : '—')],
                ['Destino', m.destination?.path ?? '—'],
                ['Efecto en disponibles', <span key="e" className="tabular-nums">{m.stock_effect > 0 ? `+${m.stock_effect}` : m.stock_effect}</span>],
                ['Motivo', m.reason ?? '—'],
                ['Ticket', m.ticket_reference ?? '—'],
                ['Referencia de entrega', m.delivery_reference ?? '—'],
                ['Impresora de destino', m.target_printer_model ? `${m.target_printer_model.brand} ${m.target_printer_model.model}` : 'Sin especificar'],
                ['Observaciones', m.notes ?? '—'],
              ]}
            />
          </section>
          <section className="card overflow-hidden" aria-labelledby="detalle">
            <h2 id="detalle" className="p-5 text-lg font-bold">Unidades</h2>
            <ul className="divide-y divide-line border-t border-line">
              {m.items.map((i) => (
                <li key={i.unit_id} className="grid gap-x-5 gap-y-1 px-5 py-3 sm:grid-cols-3 sm:items-center">
                  <Link to={`/unidades/${i.unit_id}`} className="link code">{i.serial_number}</Link>
                  <span className="min-w-0"><span className="code font-semibold">{i.part_number}</span> <span className="text-muted">{i.type_name}</span></span>
                  <span className="text-muted sm:text-right">{i.from_state ? STATE[i.from_state] : 'Nueva'} → <span className="font-medium text-ink">{STATE[i.to_state]}</span></span>
                </li>
              ))}
            </ul>
          </section>
          <ConfirmMovement
            open={reversing}
            onClose={() => setReversing(false)}
            title={`¿Revertir ${m.folio}?`}
            confirmLabel="Revertir movimiento"
            danger
            disabled={reason.trim().length < 3}
            submit={submit}
            onSend={() => void submit.send(`/movements/${m.id}/reverse`, { reason: reason.trim() })}
          >
            <p>
              {m.movement_type === 'RECEIPT' || m.movement_type === 'OPENING'
                ? `Las ${m.quantity} unidades quedarán en cuarentena y dejarán de contar como disponibles.`
                : `${units(m.quantity)} volverán a su estado y ubicación anteriores (${m.items[0]?.from_state ? STATE[m.items[0].from_state].toLowerCase() : ''}, ${m.source?.path ?? '—'}).`}{' '}
              Se creará un movimiento nuevo; este no se borra.
            </p>
            <Field label="Motivo de la reversión">
              {(p) => <input {...p} className="field" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </ConfirmMovement>
        </>
      )}
    </QueryView>
  )
}
