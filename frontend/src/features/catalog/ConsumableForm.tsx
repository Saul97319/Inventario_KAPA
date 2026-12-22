import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Confirm } from '@/components/dialog'
import { useToast } from '@/components/toast'
import { Button, Chip, Field } from '@/components/ui'
import { api, ApiError } from '@/lib/api'
import { normalizeCode, parseRaw } from '@/lib/barcode'
import { usePrinterModels, useTypes } from '@/lib/queries'
import type { Consumable } from '@/lib/types'
import { BarcodeScanner } from '../scanner/BarcodeScanner'

const whole = (max: number, min = 0) =>
  z.string().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), `Escribe un número entero entre ${min} y ${max}.`)

const schema = z.object({
  type_code: z.enum(['TONER', 'IMAGING_UNIT'], 'Elige una categoría.'),
  part_number: z.string().superRefine((v, ctx) => {
    const r = normalizeCode(v)
    if (!r.ok) ctx.addIssue({ code: 'custom', message: r.message })
  }),
  name: z.string().trim().min(1, 'Escribe un nombre.').max(120),
  brand: z.string().trim().min(1, 'Escribe la marca.').max(60),
  description: z.string().max(500),
  color: z.string().max(40),
  rated_yield_pages: whole(10_000_000, 1),
  minimum_stock: whole(100_000),
  is_return_program: z.enum(['', 'si', 'no']),
  printer_model_ids: z.array(z.string()),
})
type Values = z.infer<typeof schema>

interface Props { consumable?: Consumable; initialPart?: string; onSaved: (c: Consumable) => void }

export function ConsumableForm({ consumable: c, initialPart = '', onSaved }: Props) {
  const client = useQueryClient()
  const toast = useToast()
  const types = useTypes()
  const models = usePrinterModels()
  const [scan, setScan] = useState(false)
  const [pending, setPending] = useState<Values | null>(null)
  const hasUnits = !!c && c.available + c.issued + c.quarantined + c.written_off > 0

  const { register, control, handleSubmit, formState, setValue, setError } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      type_code: c?.type.code,
      part_number: c?.part_number ?? initialPart,
      name: c?.name ?? '',
      brand: c?.brand ?? 'Lexmark',
      description: c?.description ?? '',
      color: c?.color ?? '',
      rated_yield_pages: c?.rated_yield_pages?.toString() ?? '',
      minimum_stock: c?.minimum_stock.toString() ?? '0',
      is_return_program: c?.is_return_program == null ? '' : c.is_return_program ? 'si' : 'no',
      printer_model_ids: c?.printer_models.map((m) => m.id) ?? [],
    },
  })
  const { errors } = formState

  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = {
        part_number: v.part_number,
        name: v.name,
        description: v.description || null,
        color: v.color || null,
        rated_yield_pages: v.rated_yield_pages ? Number(v.rated_yield_pages) : null,
        is_return_program: v.is_return_program === '' ? null : v.is_return_program === 'si',
        minimum_stock: Number(v.minimum_stock || 0),
        printer_model_ids: v.printer_model_ids,
      }
      return c
        ? api.patch<Consumable>(`/consumables/${c.id}`, body)
        : api.post<Consumable>('/consumables', { ...body, brand: v.brand, type_code: v.type_code })
    },
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: ['consumables'] })
      void client.invalidateQueries({ queryKey: ['dashboard'] })
      setPending(null)
      toast({ text: c ? 'Cambios guardados.' : `Referencia ${saved.part_number} creada.`, to: `/inventario/${saved.id}`, linkText: 'Ver ficha' })
      onSaved(saved)
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return
      for (const [name, message] of Object.entries(e.fieldErrors)) if (name in schema.shape) setError(name as keyof Values, { message })
      if (e.code === 'PART_NUMBER_EXISTS') setError('part_number', { message: e.message })
    },
  })

  const submit = handleSubmit((v) => { save.reset(); setPending(v) })
  return (
    <form
      onSubmit={(e) => { e.stopPropagation(); void submit(e) }}
      className="space-y-5"
      noValidate
    >
      <Controller
        control={control}
        name="type_code"
        render={({ field }) => (
          <fieldset disabled={!!c}>
            <legend className="mb-2 font-medium">Categoría</legend>
            <div className="flex flex-wrap gap-2">
              {types.data?.map((t) => <Chip key={t.id} pressed={field.value === t.code} onClick={() => field.onChange(t.code)}>{t.display_name}</Chip>)}
            </div>
            {errors.type_code && <p className="mt-1.5 text-sm font-medium text-bad">{errors.type_code.message}</p>}
          </fieldset>
        )}
      />
      <Field
        label="Número de parte"
        error={errors.part_number?.message}
        hint={hasUnits ? 'No puede cambiar porque ya tiene unidades. Si es otro producto, crea una referencia nueva.' : 'Como aparece después de (P), sin esa letra.'}
      >
        {(p) => <input {...p} {...register('part_number')} className="field code uppercase" readOnly={hasUnits} autoComplete="off" spellCheck={false} />}
      </Field>
      {!hasUnits && (scan ? (
        <BarcodeScanner
          expected="PART"
          hold={false}
          holdText=""
          rearmKey="alta"
          onDetect={(d) => {
            const r = parseRaw(d.raw)
            if (r.ok) setValue('part_number', r.value, { shouldValidate: true })
            setScan(false)
          }}
        />
      ) : <Button variant="secondary" onClick={() => setScan(true)}>Escanear número de parte</Button>)}
      <Field label="Nombre" error={errors.name?.message}>{(p) => <input {...p} {...register('name')} className="field" />}</Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Marca" error={errors.brand?.message}>{(p) => <input {...p} {...register('brand')} className="field" readOnly={!!c} />}</Field>
        <Field label="Stock mínimo" error={errors.minimum_stock?.message} hint="Con 0, avisa solo al agotarse.">
          {(p) => <input {...p} {...register('minimum_stock')} inputMode="numeric" className="field" />}
        </Field>
        <Field label="Rendimiento (páginas)" optional error={errors.rated_yield_pages?.message}>
          {(p) => <input {...p} {...register('rated_yield_pages')} inputMode="numeric" className="field" />}
        </Field>
        <Field label="Color" optional error={errors.color?.message}>{(p) => <input {...p} {...register('color')} className="field" />}</Field>
        <Field label="Programa de retorno">
          {(p) => (
            <select {...p} {...register('is_return_program')} className="field">
              <option value="">No se sabe</option><option value="si">Sí</option><option value="no">No</option>
            </select>
          )}
        </Field>
      </div>
      <Controller
        control={control}
        name="printer_model_ids"
        render={({ field }) => (
          <fieldset>
            <legend className="mb-2 font-medium">Modelos compatibles</legend>
            <div className="flex flex-wrap gap-2">
              {models.data?.filter((m) => m.is_active || field.value.includes(m.id)).map((m) => {
                const on = field.value.includes(m.id)
                return <Chip key={m.id} pressed={on} onClick={() => field.onChange(on ? field.value.filter((x) => x !== m.id) : [...field.value, m.id])}>{m.model}</Chip>
              })}
            </div>
            <p className="mt-1.5 text-sm text-muted">Verifícalos en la caja o en la documentación del fabricante.</p>
          </fieldset>
        )}
      />
      <Field label="Descripción" optional error={errors.description?.message}>
        {(p) => <textarea {...p} {...register('description')} rows={2} className="field" />}
      </Field>
      <Button type="submit">{c ? 'Guardar cambios' : 'Crear referencia'}</Button>

      <Confirm
        open={!!pending}
        onClose={() => setPending(null)}
        onConfirm={() => pending && save.mutate(pending)}
        title={c ? `¿Guardar los cambios de ${c.part_number}?` : `¿Crear la referencia ${pending?.part_number.trim().toUpperCase()}?`}
        confirmLabel={c ? 'Guardar cambios' : 'Crear referencia'}
        busy={save.isPending}
        busyText="Guardando…"
        error={save.error}
      >
        <p><strong>{pending?.name}</strong>, compatible con {models.data?.filter((m) => pending?.printer_model_ids.includes(m.id)).map((m) => m.model).join(', ') || 'ningún modelo por ahora'}.</p>
        <p>{c && hasUnits ? 'La referencia ya tiene unidades: el cambio se verá en todas ellas. Los movimientos anteriores no se modifican.' : 'Crear la referencia no agrega existencias.'}</p>
      </Confirm>
    </form>
  )
}
