import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Confirm, Dialog } from '@/components/dialog'
import { SearchInput } from '@/components/inputs'
import { useToast } from '@/components/toast'
import {
  Badge, Button, buttonClass, Chip, cx, EmptyState, Facts, Field, MovementBadge, PageHeader, Pagination, ProductImage,
  QueryView, StateBadge, StockBadge,
} from '@/components/ui'
import { useMe, useSession } from '@/features/auth/session'
import { ConsumableForm } from '@/features/catalog/ConsumableForm'
import { api } from '@/lib/api'
import { dateTime, number, STATE } from '@/lib/format'
import { usePrinterModels, useTypes } from '@/lib/queries'
import type { Consumable, MovementSummary, Page, Unit, UnitDetail, UnitState } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'
import { MovementList } from '../movements/MovementList'

export function InventoryPage() {
  const f = useFilters()
  const { can } = useSession()
  const types = useTypes()
  const models = usePrinterModels()
  const [creating, setCreating] = useState(false)
  const [filters, setFilters] = useState(false)
  const status = f.get('estado')
  const params = {
    q: f.get('q'),
    type_code: f.get('categoria'),
    printer_model_id: f.all('modelo'),
    availability: f.get('stock'),
    is_active: status === 'todas' ? '' : status !== 'inactivas',
    page: f.page,
  }
  const query = useQuery({
    queryKey: ['consumables', params],
    queryFn: () => api.get<Page<Consumable>>('/consumables', params),
    placeholderData: keepPreviousData,
  })
  const chosen = f.all('modelo')
  return (
    <>
      <PageHeader
        title="Inventario"
        description="Existencias por referencia. Cada unidad se cuenta una sola vez."
        actions={can('CATALOG_WRITE') && <Button icon={Plus} onClick={() => setCreating(true)}>Nuevo consumible</Button>}
      />
      <section aria-label="Filtros" className="card mb-5 space-y-4 p-4">
        <SearchInput label="Buscar por parte, nombre o serie" value={f.get('q')} onChange={(v) => f.set('q', v)} />
        <Button variant="secondary" className="w-full md:hidden" aria-expanded={filters} onClick={() => setFilters(!filters)}>
          {filters ? 'Ocultar filtros' : f.active ? 'Filtros (activos)' : 'Filtros'}
        </Button>
        <div className={cx('gap-4 sm:grid-cols-3', filters ? 'grid' : 'hidden md:grid')}>
          <Field label="Categoría">
            {(p) => (
              <select {...p} className="field" value={f.get('categoria')} onChange={(e) => f.set('categoria', e.target.value)}>
                <option value="">Todas</option>
                {types.data?.map((t) => <option key={t.id} value={t.code}>{t.display_name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Disponibilidad">
            {(p) => (
              <select {...p} className="field" value={f.get('stock')} onChange={(e) => f.set('stock', e.target.value)}>
                <option value="">Todas</option><option value="IN_STOCK">Suficiente</option><option value="LOW">Stock bajo</option><option value="OUT">Agotado</option>
              </select>
            )}
          </Field>
          <Field label="Referencias">
            {(p) => (
              <select {...p} className="field" value={status} onChange={(e) => f.set('estado', e.target.value)}>
                <option value="">Activas</option><option value="inactivas">Inactivas</option><option value="todas">Todas</option>
              </select>
            )}
          </Field>
        </div>
        <div className={cx('flex-wrap items-center gap-2', filters ? 'flex' : 'hidden md:flex')} role="group" aria-label="Modelos compatibles">
          {models.data?.map((m) => {
            const on = chosen.includes(m.id)
            return <Chip key={m.id} pressed={on} onClick={() => f.set('modelo', on ? chosen.filter((x) => x !== m.id) : [...chosen, m.id])}>{m.model}</Chip>
          })}
          {f.active && <Button variant="ghost" onClick={f.clear}>Limpiar filtros</Button>}
        </div>
      </section>

      <div className="card overflow-hidden">
        <QueryView query={query}>
          {(data) => data.items.length === 0 ? (
            f.active ? <EmptyState title="Nada coincide con estos filtros" action={<Button variant="secondary" onClick={f.clear}>Limpiar filtros</Button>} />
              : <EmptyState title="Todavía no hay referencias">{can('CATALOG_WRITE') ? 'Crea el primer consumible para poder registrar entradas.' : 'Un administrador debe crear los consumibles.'}</EmptyState>
          ) : (
            <>
              <table className="hidden w-full md:table">
                <thead><tr><th className="th">Consumible</th><th className="th">Compatible con</th><th className="th text-right">Disponibles</th><th className="th text-right">Mínimo</th><th className="th">Stock</th></tr></thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr key={c.id} className="hover:bg-canvas">
                      <td className="td">
                        <div className="flex items-center gap-3">
                          <ProductImage url={c.image_url} name={c.name} />
                          <div className="min-w-0">
                            <Link to={`/inventario/${c.id}`} className="link">{c.name}</Link>
                            <p className="text-sm text-muted"><span className="code font-semibold text-ink">{c.part_number}</span> · {c.type.display_name}{!c.is_active && ' · Inactiva'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="td">{c.printer_models.map((m) => m.model).join(', ') || '—'}</td>
                      <td className="td text-right text-lg font-bold tabular-nums">{number(c.available)}</td>
                      <td className="td text-right tabular-nums text-muted">{c.minimum_stock}</td>
                      <td className="td"><StockBadge value={c.availability} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-line md:hidden">
                {data.items.map((c) => (
                  <li key={c.id}>
                    <Link to={`/inventario/${c.id}`} className="flex gap-3 p-4">
                      <ProductImage url={c.image_url} name={c.name} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-sm text-muted"><span className="code font-semibold text-ink">{c.part_number}</span> · {c.type.display_name}</p>
                        <p className="text-sm text-muted">{c.printer_models.map((m) => m.model).join(', ')}</p>
                        <p className="mt-2 flex items-center justify-between gap-2"><StockBadge value={c.availability} /><span><strong className="text-lg tabular-nums">{number(c.available)}</strong> disponibles</span></p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => f.set('pagina', String(p))} />
            </>
          )}
        </QueryView>
      </div>
      <Dialog open={creating} onClose={() => setCreating(false)} title="Nuevo consumible" wide>
        <ConsumableForm onSaved={() => setCreating(false)} />
      </Dialog>
    </>
  )
}

function ImageManager({ consumable }: { consumable: Consumable }) {
  const client = useQueryClient()
  const me = useMe()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [tooBig, setTooBig] = useState(false)
  const [removing, setRemoving] = useState(false)
  const change = useMutation({
    mutationFn: (next: File | null) => {
      if (!next) return api.delete<Consumable>(`/consumables/${consumable.id}/image`)
      const body = new FormData()
      body.append('file', next)
      return api.post<Consumable>(`/consumables/${consumable.id}/image`, body)
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['consumables'] })
      setFile(null)
      setRemoving(false)
      toast({ text: 'Imagen actualizada.' })
    },
  })
  const limit = me.app.max_image_bytes / 1024 / 1024
  return (
    <div className="mt-3 space-y-2">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Imagen de referencia"
        tabIndex={-1}
        onChange={(e) => {
          const chosen = e.target.files?.[0] ?? null
          e.target.value = ''
          change.reset()
          setTooBig(!!chosen && chosen.size > me.app.max_image_bytes)
          setFile(chosen && chosen.size <= me.app.max_image_bytes ? chosen : null)
        }}
      />
      <Button variant="secondary" icon={Upload} onClick={() => input.current?.click()} className="w-full">{consumable.image_url ? 'Cambiar imagen' : 'Subir imagen'}</Button>
      {consumable.image_url && <Button variant="ghost" className="w-full" onClick={() => { change.reset(); setRemoving(true) }}>Quitar imagen</Button>}
      {tooBig && <p role="alert" className="text-sm font-medium text-bad">La imagen supera {limit} MB.</p>}
      <Confirm open={!!file || removing} onClose={() => { setFile(null); setRemoving(false) }} title={file ? '¿Usar esta imagen para la referencia?' : '¿Quitar la imagen de la referencia?'} confirmLabel={file ? 'Subir imagen' : 'Quitar imagen'} danger={removing} busy={change.isPending} busyText="Guardando…" error={change.error} onConfirm={() => change.mutate(file)}>
        <p>{file ? `${file.name}. Verifica que no muestre personas ni documentos.` : 'Se mostrará el marcador genérico.'}</p>
      </Confirm>
    </div>
  )
}

export function ConsumablePage() {
  const { id = '' } = useParams()
  const f = useFilters()
  const client = useQueryClient()
  const toast = useToast()
  const { can } = useSession()
  const [editing, setEditing] = useState(false)
  const [toggling, setToggling] = useState(false)
  const query = useQuery({ queryKey: ['consumables', id], queryFn: () => api.get<Consumable>(`/consumables/${id}`) })
  const params = { consumable_id: id, state: f.get('estado'), q: f.get('q'), page: f.page }
  const unitsQuery = useQuery({ queryKey: ['units', params], queryFn: () => api.get<Page<Unit>>('/inventory/units', params), placeholderData: keepPreviousData })
  const recent = useQuery({ queryKey: ['movements', { consumable_id: id, page_size: 5 }], queryFn: () => api.get<Page<MovementSummary>>('/movements', { consumable_id: id, page_size: 5 }) })
  const toggle = useMutation({
    mutationFn: (active: boolean) => api.patch<Consumable>(`/consumables/${id}`, { is_active: active }),
    onSuccess: async (c) => {
      await client.invalidateQueries({ queryKey: ['consumables'] })
      setToggling(false)
      toast({ text: c.is_active ? 'Referencia activada.' : 'Referencia desactivada.' })
    },
  })
  return (
    <QueryView query={query}>
      {(c) => (
        <>
          <PageHeader
            title={c.name}
            description={<><span className="code font-semibold text-ink">{c.part_number}</span> · {c.type.display_name}</>}
            actions={can('CATALOG_WRITE') && (
              <>
                <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>Editar</Button>
                <Button variant="ghost" onClick={() => { toggle.reset(); setToggling(true) }}>{c.is_active ? 'Desactivar' : 'Activar'}</Button>
              </>
            )}
          />
          <div className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
            <div className="card p-4">
              <ProductImage url={c.image_url} name={c.name} className="aspect-square w-full" />
              {can('CATALOG_WRITE') && <ImageManager consumable={c} />}
            </div>
            <div className="space-y-5">
              <section className="card p-5">
                <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
                  <p><span className="block text-5xl font-bold tabular-nums">{number(c.available)}</span><span className="text-muted">disponibles en almacén, mínimo {c.minimum_stock}</span></p>
                  <div className="flex gap-2"><StockBadge value={c.availability} />{!c.is_active && <Badge tone="neutral">Inactiva</Badge>}</div>
                </div>
                <Facts
                  items={[
                    ['Entregadas', number(c.issued)],
                    ['En cuarentena', number(c.quarantined)],
                    ['Bajas', number(c.written_off)],
                    ['Compatible con', c.printer_models.map((m) => `${m.brand} ${m.model}`).join(', ') || 'Sin registrar'],
                    ['Marca', c.brand],
                    ['Rendimiento', c.rated_yield_pages ? `${number(c.rated_yield_pages)} páginas` : 'Sin registrar'],
                    ['Color', c.color ?? 'Sin registrar'],
                    ['Programa de retorno', c.is_return_program == null ? 'No se sabe' : c.is_return_program ? 'Sí' : 'No'],
                    ['Descripción', c.description ?? '—'],
                  ]}
                />
              </section>
              <section className="card overflow-hidden" aria-labelledby="unidades">
                <div className="flex flex-wrap items-end justify-between gap-4 p-5">
                  <h2 id="unidades" className="text-lg font-bold">Unidades</h2>
                  <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
                    <SearchInput label="Buscar serie" value={f.get('q')} onChange={(v) => f.set('q', v)} />
                    <select aria-label="Estado" className="field" value={f.get('estado')} onChange={(e) => f.set('estado', e.target.value)}>
                      <option value="">Todos los estados</option>
                      {(Object.keys(STATE) as UnitState[]).map((s) => <option key={s} value={s}>{STATE[s]}</option>)}
                    </select>
                  </div>
                </div>
                <QueryView query={unitsQuery}>
                  {(data) => data.items.length === 0 ? <EmptyState title={f.active ? 'Ninguna unidad coincide' : 'Aún no hay unidades registradas'} /> : (
                    <>
                      <ul className="divide-y divide-line border-t border-line">
                        {data.items.map((u) => (
                          <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                            <Link to={`/unidades/${u.id}`} className="link code min-w-40 flex-1">{u.serial_number}</Link>
                            <span className="text-muted">{u.location?.path}</span>
                            <StateBadge state={u.state} />
                          </li>
                        ))}
                      </ul>
                      <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => f.set('pagina', String(p))} />
                    </>
                  )}
                </QueryView>
              </section>
              <section className="card overflow-hidden" aria-labelledby="recientes">
                <h2 id="recientes" className="p-5 text-lg font-bold">Últimos movimientos</h2>
                <QueryView query={recent}>{(d) => <MovementList items={d.items} />}</QueryView>
              </section>
            </div>
          </div>
          <Dialog open={editing} onClose={() => setEditing(false)} title={`Editar ${c.part_number}`} wide>
            <ConsumableForm consumable={c} onSaved={() => setEditing(false)} />
          </Dialog>
          <Confirm open={toggling} onClose={() => setToggling(false)} title={`¿${c.is_active ? 'Desactivar' : 'Activar'} la referencia ${c.part_number}?`} confirmLabel={c.is_active ? 'Desactivar' : 'Activar'} danger={c.is_active} busy={toggle.isPending} busyText="Guardando…" error={toggle.error} onConfirm={() => toggle.mutate(!c.is_active)}>
            <p>{c.is_active ? `No admitirá entradas nuevas. Las ${c.available} unidades disponibles se podrán seguir entregando y el historial se conserva.` : 'Volverá a admitir entradas.'}</p>
          </Confirm>
        </>
      )}
    </QueryView>
  )
}

export function UnitPage() {
  const { id = '' } = useParams()
  const query = useQuery({ queryKey: ['units', id], queryFn: () => api.get<UnitDetail>(`/inventory/units/${id}`) })
  return (
    <QueryView query={query}>
      {(u) => (
        <>
          <PageHeader title={`Serie ${u.serial_number}`} description={<Link className="link" to={`/inventario/${u.consumable.id}`}>{u.consumable.name}</Link>} actions={<StateBadge state={u.state} />} />
          <div className="card mb-5 flex flex-col gap-5 p-5 sm:flex-row">
            <ProductImage url={u.consumable.image_url} name={u.consumable.name} className="size-28" />
            <Facts
              items={[
                ['Número de parte', <span key="p" className="code">{u.consumable.part_number}</span>],
                ['Número de serie', <span key="s" className="code">{u.serial_number}</span>],
                ['Categoría', u.consumable.type.display_name],
                [u.state === 'ISSUED' ? 'Entregada a' : 'Ubicación', u.location?.path ?? '—'],
                ['Fecha de alta', <span key="f" className="tabular-nums">{dateTime(u.received_at)}</span>],
                ['Dada de alta por', u.created_by_name],
              ]}
            />
          </div>
          <section className="card p-5" aria-labelledby="historial">
            <h2 id="historial" className="mb-5 text-lg font-bold">Historial de la unidad</h2>
            <ol className="ml-2 space-y-6 border-l-2 border-line">
              {u.events.map((e) => (
                <li key={e.movement_id} className="relative pl-6">
                  <span aria-hidden className="absolute -left-[9px] top-2 size-4 rounded-full border-4 border-surface bg-primary" />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <MovementBadge type={e.movement_type} />
                    <Link to={`/movimientos/${e.movement_id}`} className="link code">{e.folio}</Link>
                    <span className="tabular-nums text-muted">{dateTime(e.occurred_at)}</span>
                  </div>
                  <p className="mt-1.5">{e.from_location && e.from_location.id !== e.to_location?.id ? `${e.from_location.path} → ` : ''}{e.to_location?.path}. Quedó {STATE[e.to_state].toLowerCase()}.</p>
                  <p className="text-muted">Responsable: {e.actor_name}{e.reason && ` · Motivo: ${e.reason}`}</p>
                </li>
              ))}
            </ol>
          </section>
          <p className="mt-4"><Link to="/escanear" className={buttonClass('secondary')}>Consultar otro código</Link></p>
        </>
      )}
    </QueryView>
  )
}

