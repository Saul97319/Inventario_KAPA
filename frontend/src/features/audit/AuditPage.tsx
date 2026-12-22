import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Ban, CheckCircle2, Download, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Dialog } from '@/components/dialog'
import { DateRange, SearchInput } from '@/components/inputs'
import { Badge, Button, EmptyState, ErrorNotice, Facts, Field, PageHeader, Skeleton } from '@/components/ui'
import { api } from '@/lib/api'
import { dateTime, ROLE, STATE, today } from '@/lib/format'
import { useActors } from '@/lib/queries'
import type { AuditDetail, AuditRow, Role, UnitState } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'

const OUTCOME = {
  SUCCESS: ['ok', CheckCircle2, 'Éxito'],
  DENIED: ['bad', Ban, 'Denegado'],
  FAILED: ['warn', XCircle, 'Rechazado'],
} as const
const Outcome = ({ value }: { value: AuditRow['outcome'] }) => <Badge tone={OUTCOME[value][0]} icon={OUTCOME[value][1]}>{OUTCOME[value][2]}</Badge>

const LABELS: Record<string, string> = {
  name: 'Nombre', display_name: 'Nombre', role: 'Rol', is_active: 'Activo', minimum_stock: 'Stock mínimo', part_number: 'Número de parte',
  description: 'Descripción', color: 'Color', rated_yield_pages: 'Rendimiento', is_return_program: 'Programa de retorno', brand: 'Marca',
  type: 'Tipo', type_code: 'Categoría', printer_models: 'Modelos compatibles', model: 'Modelo', code: 'Código', parent_id: 'Ubicación superior',
  has_image: 'Tiene imagen', folio: 'Folio', quantity: 'Cantidad', source: 'Origen', destination: 'Destino', reason: 'Motivo', added: 'Agregados',
  movement_type: 'Tipo de movimiento', serials: 'Series', rows: 'Filas', report: 'Reporte', method: 'Método', route: 'Ruta', permission: 'Permiso',
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Sí' : 'No'
  if (Array.isArray(value)) return value.map(show).join(', ') || '—'
  if (typeof value === 'string') return ROLE[value as Role] ?? value
  return typeof value === 'number' ? String(value) : JSON.stringify(value)
}

interface MovedUnit { serial_number: string; part_number: string; from_state: UnitState | null; to_state: UnitState }

function EventDetail({ id }: { id: number }) {
  const query = useQuery({ queryKey: ['audit', 'event', id], queryFn: () => api.get<AuditDetail>(`/audit/events/${id}`) })
  if (query.isPending) return <Skeleton />
  if (query.error) return <ErrorNotice error={query.error} />
  const e = query.data
  const before = e.before_data ?? {}
  const after = e.after_data ?? {}
  const moved = after.units as MovedUnit[] | undefined
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== 'units')
  return (
    <div className="space-y-6">
      <Facts
        items={[
          ['Fecha y hora', <span key="d" className="tabular-nums">{dateTime(e.occurred_at)}</span>],
          ['Responsable', e.actor_name ? `${e.actor_name}${e.actor_role ? ` (${ROLE[e.actor_role]})` : ''}` : 'Sistema'],
          ['Resultado', <Outcome key="o" value={e.outcome} />],
          ['Movimiento', e.movement_id ? <Link key="m" className="link code" to={`/movimientos/${e.movement_id}`}>{e.folio}</Link> : '—'],
          ['Evento', String(e.id)],
          ['Solicitud', <span key="r" className="code text-sm">{e.request_id ?? '—'}</span>],
        ]}
      />
      {keys.length > 0 && (
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full">
            <thead><tr><th className="th">Dato</th>{e.before_data && <th className="th">Antes</th>}<th className="th">{e.before_data ? 'Después' : 'Valor'}</th></tr></thead>
            <tbody>{keys.map((k) => <tr key={k}><td className="td text-muted">{LABELS[k] ?? k}</td>{e.before_data && <td className="td">{show(before[k])}</td>}<td className="td font-medium">{show(after[k])}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {moved && (
        <div>
          <h3 className="mb-2 font-bold">Unidades</h3>
          <ul className="divide-y divide-line rounded-control border border-line px-4">
            {moved.map((u) => <li key={u.serial_number} className="flex flex-wrap justify-between gap-2 py-2"><span className="code font-semibold">{u.serial_number}</span><span className="text-muted">{u.part_number} · {u.from_state ? STATE[u.from_state] : 'Nueva'} → {STATE[u.to_state]}</span></li>)}
          </ul>
        </div>
      )}
      {e.metadata && <Facts items={Object.entries(e.metadata).map(([k, v]) => [LABELS[k] ?? k, show(v)])} />}
    </div>
  )
}

export function AuditPage() {
  const f = useFilters()
  const actors = useActors()
  const actions = useQuery({ queryKey: ['audit', 'actions'], queryFn: () => api.get<{ value: string; label: string }[]>('/audit/actions'), staleTime: Infinity })
  const [open, setOpen] = useState<AuditRow | null>(null)
  const params = { q: f.get('q'), actor_id: f.get('responsable'), action: f.get('accion'), outcome: f.get('resultado'), date_from: f.get('desde'), date_to: f.get('hasta') }
  const query = useInfiniteQuery({
    queryKey: ['audit', 'list', params],
    queryFn: ({ pageParam }) => api.get<{ items: AuditRow[]; next_cursor: number | null }>('/audit/events', { ...params, cursor: pageParam }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_cursor,
  })
  const download = useMutation({ mutationFn: () => api.download('/audit/export', `bitacora-${today()}.csv`, params) })
  const rows = query.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <>
      <PageHeader
        title="Bitácora de actividad"
        description="Quién hizo qué, cuándo y con qué resultado. No se puede editar ni borrar desde el sistema."
        actions={<Button variant="secondary" icon={Download} busy={download.isPending} busyText="Generando…" onClick={() => download.mutate()}>Exportar CSV</Button>}
      />
      {download.error && <div className="mb-4"><ErrorNotice error={download.error} /></div>}
      <section aria-label="Filtros" className="card mb-5 space-y-4 p-4">
        <SearchInput label="Buscar folio, serie o texto" value={f.get('q')} onChange={(v) => f.set('q', v)} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Responsable">{(p) => <select {...p} className="field" value={f.get('responsable')} onChange={(e) => f.set('responsable', e.target.value)}><option value="">Todos</option>{actors.data?.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}</select>}</Field>
          <Field label="Acción">{(p) => <select {...p} className="field" value={f.get('accion')} onChange={(e) => f.set('accion', e.target.value)}><option value="">Todas</option>{actions.data?.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select>}</Field>
          <Field label="Resultado">{(p) => <select {...p} className="field" value={f.get('resultado')} onChange={(e) => f.set('resultado', e.target.value)}><option value="">Todos</option><option value="SUCCESS">Éxito</option><option value="DENIED">Denegado</option><option value="FAILED">Rechazado</option></select>}</Field>
          <DateRange from={f.get('desde')} to={f.get('hasta')} onFrom={(v) => f.set('desde', v)} onTo={(v) => f.set('hasta', v)} />
        </div>
        {f.active && <Button variant="ghost" onClick={f.clear}>Limpiar filtros</Button>}
      </section>
      <div className="card overflow-hidden">
        {query.isPending ? <Skeleton /> : query.error && rows.length === 0 ? <div className="p-4"><ErrorNotice error={query.error} onRetry={() => void query.refetch()} /></div> : rows.length === 0 ? (
          <EmptyState title="Sin eventos para estos filtros" action={f.active && <Button variant="secondary" onClick={f.clear}>Limpiar filtros</Button>} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setOpen(e)} className="grid w-full gap-x-5 gap-y-1 px-5 py-3.5 text-left hover:bg-canvas md:grid-cols-[170px_150px_minmax(0,1fr)_auto] md:items-center">
                  <span className="tabular-nums text-muted">{dateTime(e.occurred_at)}</span>
                  <span className="font-medium">{e.actor_name ?? 'Sistema'}</span>
                  <span className="min-w-0"><span className="block font-semibold">{e.action_label} {e.folio && <span className="code text-primary">{e.folio}</span>}</span><span className="block text-muted md:truncate">{e.message}</span></span>
                  <span><Outcome value={e.outcome} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.hasNextPage && <div className="border-t border-line p-4 text-center"><Button variant="secondary" busy={query.isFetchingNextPage} busyText="Cargando…" onClick={() => void query.fetchNextPage()}>Ver eventos anteriores</Button></div>}
      </div>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.action_label ?? ''} description={open?.message ?? undefined} wide>{open && <EventDetail id={open.id} />}</Dialog>
    </>
  )
}
