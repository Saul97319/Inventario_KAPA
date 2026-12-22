import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Button, ErrorNotice, Field, PageHeader } from '@/components/ui'
import { MovementFilters, movementParams } from '@/features/movements/pages'
import { api } from '@/lib/api'
import { STATE, today } from '@/lib/format'
import { useTypes } from '@/lib/queries'
import type { UnitState } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'

export function ReportsPage() {
  const f = useFilters()
  const types = useTypes()
  const [state, setState] = useState('')
  const [type, setType] = useState('')
  const inventory = useMutation({ mutationFn: () => api.download('/reports/inventory.csv', `inventario-${today()}.csv`, { state, type_code: type }) })
  const movements = useMutation({ mutationFn: () => api.download('/reports/movements.csv', `movimientos-${today()}.csv`, movementParams(f)) })
  return (
    <>
      <PageHeader title="Reportes" description="Archivos CSV para Excel. Cada exportación queda en la bitácora." />
      <section className="card mb-8 p-5" aria-labelledby="r1">
        <h2 id="r1" className="text-lg font-bold">Inventario por unidad</h2>
        <p className="mt-1 text-muted">Una fila por caja, con parte, serie, estado y ubicación. Útil para conciliar un conteo físico.</p>
        <div className="my-4 grid gap-4 sm:grid-cols-2">
          <Field label="Categoría">
            {(p) => <select {...p} className="field" value={type} onChange={(e) => setType(e.target.value)}><option value="">Todas</option>{types.data?.map((t) => <option key={t.id} value={t.code}>{t.display_name}</option>)}</select>}
          </Field>
          <Field label="Estado">
            {(p) => <select {...p} className="field" value={state} onChange={(e) => setState(e.target.value)}><option value="">Todos</option>{(Object.keys(STATE) as UnitState[]).map((s) => <option key={s} value={s}>{STATE[s]}</option>)}</select>}
          </Field>
        </div>
        {inventory.error && <div className="mb-4"><ErrorNotice error={inventory.error} /></div>}
        <Button icon={Download} busy={inventory.isPending} busyText="Generando…" onClick={() => inventory.mutate()}>Descargar inventario</Button>
      </section>
      <section aria-labelledby="r2">
        <h2 id="r2" className="text-lg font-bold">Movimientos</h2>
        <p className="mb-4 mt-1 text-muted">Una fila por unidad movida, con los filtros que elijas.</p>
        <MovementFilters f={f} />
        {movements.error && <div className="mb-4"><ErrorNotice error={movements.error} /></div>}
        <Button icon={Download} busy={movements.isPending} busyText="Generando…" onClick={() => movements.mutate()}>Descargar movimientos</Button>
      </section>
    </>
  )
}
