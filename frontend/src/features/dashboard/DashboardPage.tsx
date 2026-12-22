import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ScanBarcode } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { Link } from 'react-router'
import { DateRange } from '@/components/inputs'
import { ButtonLink, Chip, EmptyState, PageHeader, QueryView, Skeleton, StockBadge } from '@/components/ui'
import { useMe, useSession } from '@/features/auth/session'
import { MovementList } from '@/features/movements/MovementList'
import { api } from '@/lib/api'
import { daysAgo, number, today, units } from '@/lib/format'
import type { Dashboard } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'

const FlowChart = lazy(() => import('./FlowChart').then((m) => ({ default: m.FlowChart })))

function Metric({ label, value, note, to }: { label: string; value: number; note: ReactNode; to: string }) {
  return (
    <Link to={to} className="card block p-5 hover:border-control">
      <span className="block text-muted">{label}</span>
      <span className="mt-1 block text-4xl font-bold tabular-nums tracking-tight">{number(value)}</span>
      <span className="mt-1 block text-sm text-muted">{note}</span>
    </Link>
  )
}

export function DashboardPage() {
  const me = useMe()
  const { can } = useSession()
  const f = useFilters()
  const from = f.get('desde') || daysAgo(29)
  const to = f.get('hasta') || today()
  const params = { date_from: from, date_to: to }
  const query = useQuery({ queryKey: ['dashboard', params], queryFn: () => api.get<Dashboard>('/reports/dashboard', params), placeholderData: keepPreviousData })
  return (
    <>
      <PageHeader
        title={`Hola, ${me.display_name.split(' ')[0]}`}
        description="Estado actual del almacén de consumibles."
        actions={
          <>
            {can('MOVE') && <ButtonLink to="/movimientos/entrada" icon={ArrowDownToLine}>Registrar entrada</ButtonLink>}
            {can('MOVE') && <ButtonLink to="/movimientos/salida" icon={ArrowUpFromLine} variant="secondary">Registrar salida</ButtonLink>}
            <ButtonLink to="/escanear" icon={ScanBarcode} variant="secondary">Escanear</ButtonLink>
          </>
        }
      />
      <QueryView query={query} rows={6}>
        {(d) => {
          const isNew = d.recent.length === 0
          const range = `desde=${d.date_from}&hasta=${d.date_to}`
          return (
            <div className="space-y-5">
              {isNew && (
                <div className="card">
                  <EmptyState title="El inventario está vacío" action={can('MOVE') && <ButtonLink to="/movimientos/entrada">Registrar la primera entrada</ButtonLink>}>
                    {can('CATALOG_WRITE') ? 'Primero crea los consumibles en Inventario; después registra las cajas que hay en el almacén.' : 'Cuando se registren cajas, aquí verás existencias y movimientos.'}
                  </EmptyState>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {d.inventory.by_type.map((t) => (
                  <Metric key={t.type_code} label={t.type_code === 'TONER' ? 'Tóner disponible' : 'Unidades de imagen disponibles'} value={t.available} note="Unidades en almacén ahora" to={`/inventario?categoria=${t.type_code}`} />
                ))}
                <Metric label="Entradas del periodo" value={d.received.units} note={`Unidades, en ${d.received.movements} movimientos`} to={`/movimientos?${range}&tipo=RECEIPT`} />
                <Metric label="Salidas del periodo" value={d.issued.units} note={`Unidades, en ${d.issued.movements} movimientos`} to={`/movimientos?${range}&tipo=ISSUE`} />
              </div>

              <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <section className="card p-5" aria-labelledby="flujo">
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
                    <h2 id="flujo" className="text-lg font-bold">Entradas y salidas por {d.granularity === 'week' ? 'semana' : 'día'}</h2>
                    <div className="flex gap-2" role="group" aria-label="Periodo">
                      {[7, 30, 90].map((n) => (
                        <Chip key={n} pressed={from === daysAgo(n - 1) && to === today()} onClick={() => { f.set('desde', daysAgo(n - 1)); f.set('hasta', '') }}>{n} días</Chip>
                      ))}
                    </div>
                  </div>
                  <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
                    <DateRange from={from} to={to} onFrom={(v) => f.set('desde', v)} onTo={(v) => f.set('hasta', v)} />
                  </div>
                  {d.received.units + d.issued.units === 0 ? <EmptyState title="Sin entradas ni salidas en este periodo" /> : (
                    <Suspense fallback={<Skeleton />}><FlowChart data={d} /></Suspense>
                  )}
                </section>

                <section className="card overflow-hidden" aria-labelledby="alertas">
                  <div className="flex items-baseline justify-between p-5">
                    <h2 id="alertas" className="text-lg font-bold">Por reponer</h2>
                    <span className="text-muted">{d.inventory.out_references} agotadas, {d.inventory.low_references} bajas</span>
                  </div>
                  {d.low_stock.length === 0 ? <EmptyState icon={CheckCircle2} title="Todo por encima del mínimo" /> : (
                    <ul className="divide-y divide-line border-t border-line">
                      {d.low_stock.map((c) => (
                        <li key={c.id}>
                          <Link to={`/inventario/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-canvas">
                            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="text-sm text-muted"><span className="code">{c.part_number}</span> · {c.available} de mínimo {c.minimum_stock}</span></span>
                            <StockBadge value={c.availability} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <section className="card overflow-hidden" aria-labelledby="ultimos">
                  <div className="flex items-baseline justify-between p-5"><h2 id="ultimos" className="text-lg font-bold">Movimientos recientes</h2><Link className="link" to="/movimientos">Ver todos</Link></div>
                  <MovementList items={d.recent} />
                </section>
                <section className="card p-5" aria-labelledby="mayor">
                  <h2 id="mayor" className="mb-4 text-lg font-bold">Existencias por referencia</h2>
                  {d.top_stock.length === 0 ? <p className="py-6 text-center text-muted">No hay unidades disponibles.</p> : (
                    <ul className="space-y-3.5">
                      {d.top_stock.map((c) => (
                        <li key={c.id}>
                          <Link to={`/inventario/${c.id}`} title={`${c.name}: ${units(c.available)}`} className="block">
                            <span className="mb-1 flex justify-between gap-3"><span className="code truncate">{c.part_number}</span><span className="font-semibold tabular-nums">{number(c.available)}</span></span>
                            <span className="block h-2.5 rounded-r-[4px] bg-primary" style={{ width: `${Math.max(2, (c.available / (d.top_stock[0]?.available ?? 1)) * 100)}%` }} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
