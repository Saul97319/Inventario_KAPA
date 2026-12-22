import { Check, CheckCircle2, Trash2 } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link, useBlocker } from 'react-router'
import { Confirm } from '@/components/dialog'
import { Button, ButtonLink, cx, IconButton, Notice, ProductImage } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { dateTime, MOVEMENT, units } from '@/lib/format'
import type { CaptureMethod, Consumable, MovementDetail } from '@/lib/types'
import type { SubmitState, useSubmit } from './useSubmit'

export interface QueueItem {
  serial: string
  product: Consumable
  method: CaptureMethod
  rawSerial: string | null
  rawPart?: string | null
  unitId?: string
  place?: string
}

export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="mb-6 flex gap-2" aria-label="Progreso">
      {steps.map((label, i) => (
        <li key={label} aria-current={i === current ? 'step' : undefined} className="min-w-0 flex-1">
          <span className={cx('mb-2 block h-1.5 rounded-full', i <= current ? 'bg-primary' : 'bg-line')} />
          <span className={cx('flex items-center gap-1.5 text-sm font-semibold', i === current ? 'text-ink' : 'text-muted')}>
            {i < current && <Check className="size-4 text-ok" aria-hidden />}
            <span className="truncate">{label}</span>
            {i < current && <span className="sr-only">(completado)</span>}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function ProductCard({ product, serial, children }: { product: Consumable; serial?: string; children?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex gap-4">
        <ProductImage url={product.image_url} name={product.name} className="size-20" />
        <div className="min-w-0">
          <p className="font-semibold">{product.name}</p>
          <p className="text-sm text-muted">{product.type.display_name}</p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 text-[15px]">
            <dt className="text-muted">Parte</dt><dd className="code font-semibold">{product.part_number}</dd>
            {serial && <><dt className="text-muted">Serie</dt><dd className="code font-semibold">{serial}</dd></>}
            <dt className="text-muted">Para</dt>
            <dd>{product.printer_models.map((m) => m.model).join(', ') || 'Sin modelos registrados'}</dd>
          </dl>
        </div>
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  )
}

export function QueueList({ items, onRemove, conflicts = [] }: { items: QueueItem[]; onRemove?: (serial: string) => void; conflicts?: string[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => {
        const bad = conflicts.includes(i.serial)
        return (
          <li key={i.serial} className={cx('flex items-center gap-3 py-2.5', bad && 'rounded-control bg-bad-soft px-3')}>
            <ProductImage url={i.product.image_url} name={i.product.name} className="size-11" />
            <div className="min-w-0 flex-1">
              <p className="code font-semibold">{i.serial}</p>
              <p className="truncate text-sm text-muted">{i.product.part_number} · {i.product.type.display_name}{i.place ? ` · ${i.place}` : ''}</p>
              {bad && <p className="text-sm font-semibold text-bad">Tiene un conflicto: quítala y revisa su ficha.</p>}
            </div>
            {onRemove && <IconButton icon={Trash2} label={`Quitar ${i.serial}`} onClick={() => onRemove(i.serial)} />}
          </li>
        )
      })}
    </ul>
  )
}

export function groupByProduct(items: QueueItem[]) {
  const groups = new Map<string, { product: Consumable; n: number }>()
  for (const i of items) {
    const g = groups.get(i.product.id) ?? { product: i.product, n: 0 }
    g.n++
    groups.set(i.product.id, g)
  }
  return [...groups.values()]
}

export function conflictSerials(state: SubmitState) {
  return state.step === 'failed' && state.error instanceof ApiError ? (state.error.details.serials ?? []) : []
}

interface ConfirmMovementProps {
  open: boolean
  onClose: () => void
  title: string
  confirmLabel: string
  submit: ReturnType<typeof useSubmit>
  onSend: () => void
  danger?: boolean
  disabled?: boolean
  children: ReactNode
}

/** Diálogo de confirmación con los estados de un envío que puede quedar incierto. */
export function ConfirmMovement({ open, onClose, title, confirmLabel, submit, onSend, danger, disabled, children }: ConfirmMovementProps) {
  const { state } = submit
  const unknown = state.step === 'unknown'
  return (
    <Confirm
      open={open}
      onClose={onClose}
      onConfirm={() => (unknown ? void submit.check() : onSend())}
      title={title}
      confirmLabel={unknown ? 'Comprobar de nuevo' : state.step === 'not-saved' ? 'Reintentar' : confirmLabel}
      busy={submit.busy}
      busyText={state.step === 'checking' ? 'Comprobando…' : 'Registrando…'}
      danger={danger}
      disabled={disabled}
      error={state.step === 'failed' ? state.error : undefined}
    >
      {children}
      {state.step === 'checking' && <Notice tone="info" title="Comprobando si la operación se registró" />}
      {unknown && (
        <Notice tone="warn" title="Aún no sabemos si se registró">
          Se perdió la conexión durante el envío. No captures las unidades de nuevo: comprueba cuando recuperes la red.
        </Notice>
      )}
      {state.step === 'not-saved' && (
        <Notice tone="warn" title="La operación no aparece registrada">
          Puedes reintentar con seguridad: aunque el primer envío llegue tarde, no se duplicará.
        </Notice>
      )}
    </Confirm>
  )
}

export function Success({ movement, onAgain, againLabel }: { movement: MovementDetail; onAgain: () => void; againLabel: string }) {
  return (
    <div className="card mx-auto max-w-xl p-6 text-center sm:p-10" role="status">
      <CheckCircle2 className="mx-auto size-14 text-ok" aria-hidden />
      <h1 className="mt-4 text-2xl font-bold">Guardado en inventario</h1>
      <p className="mt-1 text-muted">{MOVEMENT[movement.movement_type]} de {units(movement.quantity)}</p>
      <p className="code mt-5 text-3xl font-bold">{movement.folio}</p>
      <p className="mt-1 text-muted tabular-nums">{dateTime(movement.occurred_at)}</p>
      <ul className="mx-auto mt-5 max-w-sm space-y-1 text-left">
        {movement.by_part.map((p) => (
          <li key={p.part_number} className="flex justify-between gap-4">
            <span><span className="code font-semibold">{p.part_number}</span> {p.name}</span>
            <span className="font-semibold tabular-nums">{p.quantity}</span>
          </li>
        ))}
      </ul>
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <Button onClick={onAgain}>{againLabel}</Button>
        <ButtonLink variant="secondary" to={`/movimientos/${movement.id}`}>Ver movimiento</ButtonLink>
      </div>
      <Link to="/inventario" className="link mt-3 inline-flex min-h-11 items-center">Ir al inventario</Link>
    </div>
  )
}

/** Avisa antes de perder una captura sin confirmar. El borrador vive solo en memoria. */
export function DraftGuard({ dirty }: { dirty: boolean }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname && nextLocation.pathname !== '/ingresar')
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return (
    <Confirm
      open={blocker.state === 'blocked'}
      title="¿Descartar la captura?"
      confirmLabel="Descartar captura"
      cancelLabel="Seguir capturando"
      danger
      onClose={() => blocker.reset?.()}
      onConfirm={() => blocker.proceed?.()}
    >
      <p>Las unidades de la lista aún no están registradas. El inventario no cambiará.</p>
    </Confirm>
  )
}
