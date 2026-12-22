import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LocationSelect } from '@/components/inputs'
import { Button, Chip, Field, Notice, PageHeader, StateBadge } from '@/components/ui'
import { useMe } from '@/features/auth/session'
import { CodeCapture, type Capture } from '@/features/scanner/CodeCapture'
import { api, ApiError, errorMessage } from '@/lib/api'
import { dateTimeShort, MOVEMENT, STATE, units } from '@/lib/format'
import { useLocations, usePrinterModels } from '@/lib/queries'
import type { LocationType, MovementDetail, UnitDetail, UnitState } from '@/lib/types'
import {
  ConfirmMovement, conflictSerials, DraftGuard, groupByProduct, ProductCard, QueueList, Steps, Success, type QueueItem,
} from './parts'
import { useSubmit } from './useSubmit'

type Mode = 'issue' | 'return' | 'QUARANTINE' | 'RELEASE' | 'WRITE_OFF'

const PLACES: LocationType[] = ['BUILDING', 'FLOOR', 'AREA']
const RULES: Record<Mode, { path: string; from: UnitState[]; verb: string; danger?: boolean; effect: 1 | -1 | 0 }> = {
  issue: { path: '/movements/issues', from: ['AVAILABLE'], verb: 'Entregar', effect: -1 },
  return: { path: '/movements/returns', from: ['ISSUED'], verb: 'Registrar devolución de', effect: 0 },
  QUARANTINE: { path: '/movements/quarantine', from: ['AVAILABLE'], verb: 'Poner en cuarentena', effect: -1 },
  RELEASE: { path: '/movements/release', from: ['QUARANTINED'], verb: 'Liberar', effect: 1 },
  WRITE_OFF: { path: '/movements/write-off', from: ['AVAILABLE', 'QUARANTINED'], verb: 'Dar de baja', danger: true, effect: 0 },
}
const HEAD = {
  issue: ['Registrar salida', 'Entrega consumibles del almacén a un edificio, piso o área.', 'Registrar otra salida'],
  return: ['Registrar devolución', 'Reingresa unidades que se habían entregado.', 'Registrar otra devolución'],
  adjust: ['Cuarentena y bajas', 'Corrige el estado de unidades específicas, siempre con un motivo.', 'Registrar otro ajuste'],
} as const

export function UnitsPage({ kind }: { kind: 'issue' | 'return' | 'adjust' }) {
  const me = useMe()
  const locations = useLocations()
  const models = usePrinterModels()

  const [adjust, setAdjust] = useState<'QUARANTINE' | 'RELEASE' | 'WRITE_OFF'>('QUARANTINE')
  const mode: Mode = kind === 'adjust' ? adjust : kind
  const rule = RULES[mode]
  const [step, setStep] = useState(0)
  const [chosen, setChosen] = useState('')
  const [reason, setReason] = useState('')
  const [ticket, setTicket] = useState('')
  const [notes, setNotes] = useState('')
  const [modelId, setModelId] = useState('')
  const [condition, setCondition] = useState<'GOOD' | 'DAMAGED' | ''>('')
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [found, setFound] = useState<{ unit: UnitDetail; capture: Capture } | null>(null)
  const [resolving, setResolving] = useState(false)
  const [problem, setProblem] = useState<{ text: string; unit?: UnitDetail } | null>(null)
  const [reads, setReads] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState<MovementDetail | null>(null)

  const submit = useSubmit((m) => {
    setConfirming(false)
    setQueue([])
    setDone(m)
  })

  const warehouses = (locations.data ?? []).filter((l) => l.type === 'WAREHOUSE' && l.is_active)
  const placeId = chosen || (kind === 'return' && warehouses.length === 1 ? (warehouses[0]?.id ?? '') : '')
  const place = locations.data?.find((l) => l.id === placeId)
  const model = models.data?.find((m) => m.id === modelId)
  const reasonOptional = kind === 'issue' && !me.app.issue_reason_required
  const ready =
    (kind === 'adjust' || !!placeId) && (reasonOptional || reason.trim().length >= 3) && (kind !== 'return' || !!condition)
  const full = queue.length >= me.app.max_batch_size
  const [title, description, again] = HEAD[kind]

  const reject = (text: string, unit?: UnitDetail) => {
    setProblem({ text, unit })
    setReads((n) => n + 1)
  }

  const incompatible = (u: UnitDetail) => !!modelId && !u.consumable.printer_models.some((m) => m.id === modelId)

  const onCapture = async (c: Capture) => {
    setProblem(null)
    if (queue.some((q) => q.serial === c.value)) return reject(`La serie ${c.value} ya está en tu lista.`)
    setResolving(true)
    try {
      const unit = await api.get<UnitDetail>(`/inventory/units/by-serial/${encodeURIComponent(c.value)}`)
      if (!rule.from.includes(unit.state)) {
        const last = unit.events[0]
        return reject(
          `La serie ${c.value} está ${STATE[unit.state].toLowerCase()}.` +
            (last ? ` Último movimiento: ${MOVEMENT[last.movement_type]} ${last.folio}, ${dateTimeShort(last.occurred_at)}.` : ''),
          unit,
        )
      }
      if (incompatible(unit)) return reject(`La serie ${c.value} no es compatible con ${model?.model}.`, unit)
      const first = queue[0]
      if (first && first.place !== unit.location?.path) {
        return reject(`Esta unidad está en ${unit.location?.path} y tu lista es de ${first.place}. Registra un movimiento por ubicación.`)
      }
      setFound({ unit, capture: c })
    } catch (e) {
      reject(e instanceof ApiError && e.status === 404 ? `La serie ${c.value} no está registrada. No se puede mover una unidad que nunca ingresó.` : errorMessage(e))
    } finally {
      setResolving(false)
    }
  }

  const add = () => {
    if (!found) return
    const { unit, capture } = found
    setQueue([
      { serial: unit.serial_number, unitId: unit.id, product: unit.consumable, method: capture.method, rawSerial: capture.raw, place: unit.location?.path },
      ...queue,
    ])
    setFound(null)
    setReads((n) => n + 1)
  }

  const send = () =>
    void submit.send(rule.path, {
      items: queue.map((q) => ({ unit_id: q.unitId, serial_number: q.serial, capture_method: q.method, raw_serial: q.rawSerial })),
      reason: reason.trim() || null,
      notes: notes || null,
      ...(kind === 'issue' && { destination_location_id: placeId, ticket_reference: ticket || null, target_printer_model_id: modelId || null }),
      ...(kind === 'return' && { destination_location_id: placeId, ticket_reference: ticket || null, condition }),
    })

  if (done) {
    return (
      <Success
        movement={done}
        againLabel={again}
        onAgain={() => {
          setDone(null)
          setStep(0)
          setReason('')
          setTicket('')
          setNotes('')
          setCondition('')
        }}
      />
    )
  }

  const effect = mode === 'return' ? (condition === 'GOOD' ? 1 : 0) : rule.effect
  const target = kind === 'issue' ? ` a ${place?.path}` : ''
  return (
    <>
      <DraftGuard dirty={queue.length > 0} />
      <PageHeader title={title} description={description} />
      <Steps steps={['Datos', 'Captura', 'Revisión']} current={step} />

      {step === 0 && (
        <div className="card max-w-2xl space-y-5 p-5">
          {kind === 'adjust' && (
            <fieldset>
              <legend className="mb-2 font-medium">¿Qué necesitas hacer?</legend>
              <div className="flex flex-wrap gap-2">
                {([['QUARANTINE', 'Poner en cuarentena'], ['RELEASE', 'Liberar de cuarentena'], ['WRITE_OFF', 'Dar de baja']] as const).map(([v, label]) => (
                  <Chip key={v} pressed={adjust === v} onClick={() => { setAdjust(v); setQueue([]) }}>{label}</Chip>
                ))}
              </div>
            </fieldset>
          )}
          {kind === 'issue' && <LocationSelect label="Destino" types={PLACES} value={placeId} onChange={setChosen} />}
          {kind === 'return' && (
            <>
              <LocationSelect label="Almacén que recibe" types={['WAREHOUSE']} value={placeId} onChange={setChosen} />
              <fieldset>
                <legend className="mb-2 font-medium">Condición de las unidades</legend>
                <div className="flex flex-wrap gap-2">
                  <Chip pressed={condition === 'GOOD'} onClick={() => setCondition('GOOD')}>Aptas: vuelven a estar disponibles</Chip>
                  <Chip pressed={condition === 'DAMAGED'} onClick={() => setCondition('DAMAGED')}>Con duda o daño: a cuarentena</Chip>
                </div>
              </fieldset>
            </>
          )}
          <Field label="Motivo" optional={reasonOptional} hint="Al menos 3 caracteres. No incluyas datos personales.">
            {(p) => <input {...p} className="field" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {kind !== 'adjust' && (
            <Field label="Ticket de referencia" optional>
              {(p) => <input {...p} className="field" value={ticket} maxLength={80} onChange={(e) => setTicket(e.target.value)} />}
            </Field>
          )}
          {kind === 'issue' && (
            <Field label="Modelo de la impresora" optional hint={modelId ? 'Solo se aceptarán consumibles compatibles.' : 'Si no lo indicas, no se verificará la compatibilidad.'}>
              {(p) => (
                <select {...p} className="field" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                  <option value="">Sin especificar</option>
                  {models.data?.filter((m) => m.is_active).map((m) => <option key={m.id} value={m.id}>{m.brand} {m.model}</option>)}
                </select>
              )}
            </Field>
          )}
          <Field label="Observaciones" optional>
            {(p) => <textarea {...p} className="field" rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <Button disabled={!ready} onClick={() => setStep(queue.length ? 2 : 1)}>{queue.length ? 'Volver a la revisión' : 'Comenzar captura'}</Button>
        </div>
      )}

      {step === 1 && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="card space-y-4 p-4 sm:p-5">
            <CodeCapture
              expected="SERIAL"
              issuing
              hold={!!found || resolving || full}
              holdText={full ? 'Límite de unidades alcanzado' : resolving ? 'Validando…' : 'Lectura en pausa: confirma la unidad'}
              rearmKey={String(reads)}
              onCapture={(c) => void onCapture(c)}
            />
            <div aria-live="polite" className="space-y-4">
              {problem && (
                <Notice tone="warn" title={problem.text}>
                  {problem.unit && <Link className="link" target="_blank" to={`/unidades/${problem.unit.id}`}>Ver la ficha de la unidad (se abre aparte)</Link>}
                </Notice>
              )}
              {full && <Notice tone="warn" title={`Llegaste al máximo de ${me.app.max_batch_size} unidades por movimiento.`} />}
              {found && (
                <ProductCard product={found.unit.consumable} serial={found.unit.serial_number}>
                  <p className="mb-3 flex flex-wrap items-center gap-2"><StateBadge state={found.unit.state} /> {found.unit.location?.path}</p>
                  {!found.unit.consumable.is_active && <p className="mb-3 font-medium text-warn">Referencia desactivada: se puede entregar para agotar existencias.</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button icon={Plus} onClick={add}>Agregar a la lista</Button>
                    <Button variant="secondary" onClick={() => { setFound(null); setReads((n) => n + 1) }}>Descartar</Button>
                  </div>
                </ProductCard>
              )}
            </div>
          </div>
          <section className="card p-4 sm:p-5" aria-labelledby="lista">
            <div className="flex items-baseline justify-between">
              <h2 id="lista" className="text-lg font-bold">Lista por confirmar</h2>
              <p className="font-semibold tabular-nums" aria-live="polite">{units(queue.length)}</p>
            </div>
            {queue.length ? (
              <QueueList items={queue} onRemove={(s) => setQueue(queue.filter((q) => q.serial !== s))} />
            ) : (
              <p className="py-8 text-center text-muted">Las unidades que agregues aparecerán aquí. Nada cambia hasta confirmar.</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={!queue.length} onClick={() => setStep(2)}>Revisar</Button>
              <Button variant="secondary" onClick={() => setStep(0)}>Volver a datos</Button>
            </div>
          </section>
        </div>
      )}

      {step === 2 && (
        <div className="card max-w-3xl p-5">
          <h2 className="text-lg font-bold">Revisa antes de registrar</h2>
          <p className="mt-1 text-muted">
            {place && <>Destino: <span className="font-semibold text-ink">{place.path}</span> · </>}Motivo: {reason || '—'}{ticket && <> · Ticket: {ticket}</>}
          </p>
          {kind === 'issue' && !modelId && <p className="mt-2 text-muted">No se verificó la compatibilidad con una impresora.</p>}
          <div className="my-4 overflow-x-auto rounded-control bg-canvas">
            <table className="w-full">
              <caption className="sr-only">Unidades por referencia</caption>
              <thead><tr><th className="th">Referencia</th><th className="th">Unidades</th>{effect !== 0 && <th className="th">Disponibles (estimado)</th>}</tr></thead>
              <tbody>
                {groupByProduct(queue).map(({ product: p, n }) => (
                  <tr key={p.id}>
                    <td className="td"><span className="code font-semibold">{p.part_number}</span> {p.name}</td>
                    <td className="td tabular-nums">{n}</td>
                    {effect !== 0 && <td className="td tabular-nums">{p.available} → {p.available + effect * n}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <QueueList items={queue} conflicts={conflictSerials(submit.state)} onRemove={(s) => { setQueue(queue.filter((q) => q.serial !== s)); submit.reset() }} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant={rule.danger ? 'danger' : 'primary'} disabled={!queue.length || !ready} onClick={() => setConfirming(true)}>{rule.verb} {units(queue.length)}</Button>
            <Button variant="secondary" onClick={() => setStep(1)}>Seguir capturando</Button>
            <Button variant="ghost" onClick={() => setStep(0)}>Editar datos</Button>
          </div>
        </div>
      )}

      <ConfirmMovement
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`¿${rule.verb} ${units(queue.length)}${target}?`}
        confirmLabel={kind === 'issue' ? 'Confirmar entrega' : kind === 'return' ? 'Registrar devolución' : rule.verb}
        danger={rule.danger}
        submit={submit}
        onSend={send}
      >
        <p>
          {mode === 'WRITE_OFF' && 'Las unidades dejarán de contar como existencia de forma definitiva. '}
          {mode === 'return' && (condition === 'GOOD' ? 'Volverán a estar disponibles. ' : 'Quedarán en cuarentena, sin contar como disponibles. ')}
          {kind === 'issue' && 'Se descontarán del almacén. '}
          Responsable: <strong>{me.display_name}</strong>.
        </p>
      </ConfirmMovement>
    </>
  )
}
