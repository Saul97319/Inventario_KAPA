import { Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { LocationSelect } from '@/components/inputs'
import { Dialog } from '@/components/dialog'
import { Button, Field, Notice, PageHeader } from '@/components/ui'
import { useMe, useSession } from '@/features/auth/session'
import { ConsumableForm } from '@/features/catalog/ConsumableForm'
import { CodeCapture, type Capture } from '@/features/scanner/CodeCapture'
import { api, errorMessage } from '@/lib/api'
import { units } from '@/lib/format'
import { useLocations } from '@/lib/queries'
import type { Consumable, MovementDetail, Resolved } from '@/lib/types'
import {
  ConfirmMovement, conflictSerials, DraftGuard, groupByProduct, ProductCard, QueueList, Steps, Success, type QueueItem,
} from './parts'
import { useSubmit } from './useSubmit'

export function ReceiptPage({ opening = false }: { opening?: boolean }) {
  const me = useMe()
  const { can } = useSession()
  const locations = useLocations()
  const warehouses = (locations.data ?? []).filter((l) => l.type === 'WAREHOUSE' && l.is_active)

  const [step, setStep] = useState(0)
  const [chosen, setChosen] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [product, setProduct] = useState<{ item: Consumable; raw: string | null } | null>(null)
  const [serial, setSerial] = useState<Capture | null>(null)
  const [keep, setKeep] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [unknownPart, setUnknownPart] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [reads, setReads] = useState(0)
  const [done, setDone] = useState<MovementDetail | null>(null)

  const submit = useSubmit((m) => {
    setConfirming(false)
    setQueue([])
    setDone(m)
  })

  // Con un solo almacén no hace falta preguntar.
  const warehouseId = chosen || (warehouses.length === 1 ? (warehouses[0]?.id ?? '') : '')
  const warehouse = warehouses.find((l) => l.id === warehouseId)
  const full = queue.length >= me.app.max_batch_size
  const conflicts = conflictSerials(submit.state)
  const noun = opening ? 'conteo inicial' : 'entrada'

  const reject = (text: string) => {
    setProblem(text)
    setReads((n) => n + 1) // rearma el lector
  }

  const onCapture = async (c: Capture) => {
    setProblem(null)
    setUnknownPart(null)
    setResolving(true)
    try {
      const found = await api.post<Resolved>('/barcodes/resolve', { code: c.value, mode: c.kind })
      if (c.kind === 'PART') {
        if (!found.consumable) {
          setUnknownPart(c.value)
          return reject(`El número de parte ${c.value} no está en el catálogo.`)
        }
        if (!found.consumable.is_active) return reject(`La referencia ${c.value} está desactivada y no admite entradas.`)
        setProduct({ item: found.consumable, raw: c.raw })
        setReads((n) => n + 1)
        return
      }
      if (queue.some((q) => q.serial === c.value)) return reject(`La serie ${c.value} ya está en tu lista.`)
      if (found.unit) {
        return reject(
          found.unit.state === 'ISSUED'
            ? `La serie ${c.value} ya fue entregada. Usa «Registrar devolución» para reingresarla.`
            : `La serie ${c.value} ya está registrada en el inventario.`,
        )
      }
      setSerial(c)
    } catch (e) {
      reject(errorMessage(e))
    } finally {
      setResolving(false)
    }
  }

  const add = () => {
    if (!product || !serial) return
    setQueue([{ serial: serial.value, product: product.item, method: serial.method, rawSerial: serial.raw, rawPart: product.raw }, ...queue])
    setSerial(null)
    if (!keep) setProduct(null)
    setReads((n) => n + 1)
  }

  const discard = () => {
    setSerial(null)
    setReads((n) => n + 1)
  }

  const send = () =>
    void submit.send(opening ? '/movements/opening' : '/movements/receipts', {
      destination_location_id: warehouseId,
      delivery_reference: reference || null,
      notes: notes || null,
      items: queue.map((q) => ({
        consumable_id: q.product.id,
        serial_number: q.serial,
        capture_method: q.method,
        raw_part: q.rawPart ?? null,
        raw_serial: q.rawSerial,
      })),
    })

  if (done) {
    return (
      <Success
        movement={done}
        againLabel={opening ? 'Continuar el conteo' : 'Registrar otra entrada'}
        onAgain={() => {
          setDone(null)
          setStep(0)
          setProduct(null)
          setReference('')
          setNotes('')
        }}
      />
    )
  }

  return (
    <>
      <DraftGuard dirty={queue.length > 0} />
      <PageHeader
        title={opening ? 'Conteo inicial' : 'Registrar entrada'}
        description={opening ? 'Da de alta las unidades que ya están en el almacén.' : 'Recibe cajas nuevas en el almacén, una por una.'}
      />
      <Steps steps={['Datos', 'Captura', 'Revisión']} current={step} />

      {step === 0 && (
        <div className="card max-w-2xl space-y-5 p-5">
          {locations.isSuccess && warehouses.length === 0 && (
            <Notice tone="warn" title="No hay un almacén activo">Un administrador debe registrarlo en Ubicaciones.</Notice>
          )}
          <LocationSelect label="Almacén que recibe" types={['WAREHOUSE']} value={warehouseId} onChange={setChosen} />
          <Field label="Referencia de entrega" optional hint="Folio de remisión o pedido. No incluyas datos personales.">
            {(p) => <input {...p} className="field" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />}
          </Field>
          <Field label="Observaciones" optional>
            {(p) => <textarea {...p} className="field" rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <Button disabled={!warehouseId} onClick={() => setStep(1)}>Comenzar captura</Button>
        </div>
      )}

      {step === 1 && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="card space-y-4 p-4 sm:p-5">
            <CodeCapture
              expected={product ? 'SERIAL' : 'PART'}
              hold={!!serial || resolving || full}
              holdText={full ? 'Límite de unidades alcanzado' : resolving ? 'Validando…' : 'Lectura en pausa: confirma la unidad'}
              rearmKey={String(reads)}
              onCapture={(c) => void onCapture(c)}
            />
            <div aria-live="polite" className="space-y-4">
              {problem && (
                <Notice
                  tone="warn"
                  title={problem}
                  action={unknownPart && can('CATALOG_WRITE') && <Button variant="secondary" icon={Plus} onClick={() => setCreating(true)}>Crear referencia {unknownPart}</Button>}
                >
                  {unknownPart && !can('CATALOG_WRITE') && 'Solicita su alta a un administrador. Tu lista se conserva mientras no salgas de esta página.'}
                </Notice>
              )}
              {full && <Notice tone="warn" title={`Llegaste al máximo de ${me.app.max_batch_size} unidades por movimiento.`}>Confirma esta lista y continúa en otra.</Notice>}
              {product && (
                <ProductCard product={product.item} serial={serial?.value}>
                  {serial ? (
                    <div className="space-y-3">
                      <p className="font-medium text-ok">Validado. ¿La parte y la serie son de la misma caja?</p>
                      <div className="flex flex-wrap gap-2">
                        <Button icon={Plus} onClick={add}>Agregar a la lista</Button>
                        <Button variant="secondary" onClick={discard}>Descartar serie</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-primary-dark">Ahora captura la serie de esta caja.</p>
                      <Button variant="secondary" icon={RotateCcw} onClick={() => { setProduct(null); setKeep(false); setReads((n) => n + 1) }}>Cambiar producto</Button>
                    </div>
                  )}
                  <label className="mt-3 flex min-h-11 items-center gap-3 border-t border-line pt-3">
                    <input type="checkbox" className="size-5 accent-primary" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                    <span>Mantener este producto para las siguientes cajas</span>
                  </label>
                  {keep && <p className="text-sm font-medium text-warn">Producto fijo: verifica que cada caja sea {product.item.part_number}.</p>}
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
              <p className="py-8 text-center text-muted">Las unidades que agregues aparecerán aquí. Nada se guarda hasta confirmar.</p>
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
          <p className="mt-1 text-muted">Destino: <span className="font-semibold text-ink">{warehouse?.path}</span>{reference && <> · Referencia: {reference}</>}</p>
          <ul className="my-4 divide-y divide-line rounded-control bg-canvas px-4">
            {groupByProduct(queue).map(({ product: p, n }) => (
              <li key={p.id} className="flex justify-between gap-4 py-2.5">
                <span><span className="code font-semibold">{p.part_number}</span> {p.name}</span>
                <span className="font-semibold tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
          <QueueList items={queue} conflicts={conflicts} onRemove={(s) => { setQueue(queue.filter((q) => q.serial !== s)); submit.reset() }} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Button disabled={!queue.length} onClick={() => setConfirming(true)}>Registrar {units(queue.length)}</Button>
            <Button variant="secondary" onClick={() => setStep(1)}>Seguir capturando</Button>
          </div>
        </div>
      )}

      <ConfirmMovement
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`¿Registrar ${noun} de ${units(queue.length)}?`}
        confirmLabel={`Registrar ${noun}`}
        submit={submit}
        onSend={send}
      >
        <p>Se sumarán a <strong>{warehouse?.path}</strong>. Responsable: <strong>{me.display_name}</strong>.</p>
      </ConfirmMovement>

      <Dialog open={creating} onClose={() => setCreating(false)} title="Nuevo consumible" description="Tu lista de entrada se conserva." wide>
        <ConsumableForm
          initialPart={unknownPart ?? ''}
          onSaved={(c) => {
            setCreating(false)
            setUnknownPart(null)
            setProblem(null)
            setProduct({ item: c, raw: null })
            setReads((n) => n + 1)
          }}
        />
      </Dialog>
    </>
  )
}
