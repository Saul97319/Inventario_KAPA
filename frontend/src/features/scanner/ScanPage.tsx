import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, ButtonLink, ErrorNotice, Notice, PageHeader, StateBadge, StockBadge } from '@/components/ui'
import { useSession } from '@/features/auth/session'
import { ProductCard } from '@/features/movements/parts'
import { api } from '@/lib/api'
import { units } from '@/lib/format'
import type { Resolved } from '@/lib/types'
import { CodeCapture, type Capture } from './CodeCapture'

export function ScanPage() {
  const { can } = useSession()
  const [reads, setReads] = useState(0)
  const resolve = useMutation({ mutationFn: (c: Capture) => api.post<Resolved>('/barcodes/resolve', { code: c.value, mode: c.kind }) })
  const next = () => {
    resolve.reset()
    setReads((n) => n + 1)
  }
  const r = resolve.data
  return (
    <>
      <PageHeader title="Escanear" description="Consulta una referencia o una unidad. Esto no modifica el inventario." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="card p-4 sm:p-5">
          <CodeCapture
            expected="ANY"
            hold={!resolve.isIdle}
            holdText={resolve.isPending ? 'Consultando…' : 'Lectura en pausa'}
            rearmKey={String(reads)}
            onCapture={(c) => resolve.mutate(c)}
          />
        </div>
        <div aria-live="polite" className="space-y-4">
          {resolve.isIdle && <p className="card p-8 text-center text-muted">El resultado aparecerá aquí.</p>}
          {resolve.error && <ErrorNotice error={resolve.error} />}
          {r?.consumable && (
            <ProductCard product={r.consumable}>
              <div className="flex flex-wrap items-center gap-3"><StockBadge value={r.consumable.availability} /><strong>{units(r.consumable.available)} en almacén</strong></div>
              <p className="mt-4"><ButtonLink to={`/inventario/${r.consumable.id}`}>Ver referencia</ButtonLink></p>
            </ProductCard>
          )}
          {r?.unit && (
            <ProductCard product={r.unit.consumable} serial={r.unit.serial_number}>
              <p className="flex flex-wrap items-center gap-3"><StateBadge state={r.unit.state} /> {r.unit.location?.path}</p>
              <p className="mt-4"><ButtonLink to={`/unidades/${r.unit.id}`}>Ver historial de la unidad</ButtonLink></p>
            </ProductCard>
          )}
          {r && !r.consumable && !r.unit && (
            <Notice tone="warn" title="No registrado" action={can('MOVE') && r.kind === 'SERIAL' && <ButtonLink variant="secondary" to="/movimientos/entrada">Registrar una entrada</ButtonLink>}>
              {r.kind === 'PART' ? 'El número de parte' : 'La serie'} <span className="code font-semibold">{r.value}</span> no existe en el sistema.
            </Notice>
          )}
          {!resolve.isIdle && !resolve.isPending && <Button variant="secondary" onClick={next}>Siguiente código</Button>}
        </div>
      </div>
    </>
  )
}
