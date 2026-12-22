import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Confirm, Dialog } from '@/components/dialog'
import { useToast } from '@/components/toast'
import { Badge, Button, EmptyState, ErrorNotice, Field, PageHeader, QueryView } from '@/components/ui'
import { api } from '@/lib/api'
import { usePrinterModels } from '@/lib/queries'
import type { PrinterModel } from '@/lib/types'

export function ModelsPage() {
  const query = usePrinterModels()
  const client = useQueryClient()
  const toast = useToast()
  const [editing, setEditing] = useState<PrinterModel | 'new' | null>(null)
  const [toggling, setToggling] = useState<PrinterModel | null>(null)

  const save = useMutation({
    mutationFn: (b: { id?: string; model?: string; brand?: string; description?: string | null; is_active?: boolean }) => {
      const { id, ...body } = b
      return id ? api.patch<PrinterModel>(`/printer-models/${id}`, body) : api.post<PrinterModel>('/printer-models', body)
    },
    onSuccess: async (m) => {
      await client.invalidateQueries({ queryKey: ['printer-models'] })
      setEditing(null)
      setToggling(null)
      toast({ text: `Modelo ${m.model} guardado.` })
    },
  })

  return (
    <>
      <PageHeader
        title="Modelos de impresora"
        description="Catálogo para definir qué consumible sirve en qué modelo. No registra equipos individuales."
        actions={<Button icon={Plus} onClick={() => { save.reset(); setEditing('new') }}>Nuevo modelo</Button>}
      />
      <div className="card">
        <QueryView query={query}>
          {(rows) => rows.length === 0 ? <EmptyState title="Aún no hay modelos" /> : (
            <ul className="divide-y divide-line">
              {rows.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{m.brand} {m.model}</p>
                    {m.description && <p className="text-muted">{m.description}</p>}
                  </div>
                  {!m.is_active && <Badge tone="neutral">Inactivo</Badge>}
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => { save.reset(); setEditing(m) }}>Editar</Button>
                    <Button variant="ghost" onClick={() => { save.reset(); setToggling(m) }}>{m.is_active ? 'Desactivar' : 'Activar'}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </div>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nuevo modelo' : 'Editar modelo'}>
        {editing && (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const text = (k: string) => (f.get(k) as string).trim()
              const body = { model: text('model'), description: text('description') || null }
              save.mutate(editing === 'new' ? { ...body, brand: text('brand') } : { ...body, id: editing.id })
            }}
          >
            {editing === 'new' && <Field label="Marca">{(p) => <input {...p} name="brand" defaultValue="Lexmark" required maxLength={60} className="field" />}</Field>}
            <Field label="Modelo">{(p) => <input {...p} name="model" defaultValue={editing === 'new' ? '' : editing.model} required maxLength={60} className="field" />}</Field>
            <Field label="Descripción" optional>{(p) => <input {...p} name="description" defaultValue={editing === 'new' ? '' : (editing.description ?? '')} maxLength={500} className="field" />}</Field>
            {save.error && <ErrorNotice error={save.error} />}
            <Button type="submit" busy={save.isPending} busyText="Guardando…">{editing === 'new' ? 'Crear modelo' : 'Guardar cambios'}</Button>
          </form>
        )}
      </Dialog>
      <Confirm
        open={!!toggling}
        onClose={() => setToggling(null)}
        title={`¿${toggling?.is_active ? 'Desactivar' : 'Activar'} ${toggling?.model}?`}
        confirmLabel={toggling?.is_active ? 'Desactivar' : 'Activar'}
        danger={toggling?.is_active}
        busy={save.isPending}
        busyText="Guardando…"
        error={save.error}
        onConfirm={() => toggling && save.mutate({ id: toggling.id, is_active: !toggling.is_active })}
      >
        <p>{toggling?.is_active ? 'No podrá elegirse en nuevas salidas ni compatibilidades. El historial se conserva.' : 'Volverá a estar disponible para seleccionar.'}</p>
      </Confirm>
    </>
  )
}
