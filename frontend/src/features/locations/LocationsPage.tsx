import type { ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, DoorOpen, Layers, Plus, Warehouse } from 'lucide-react'
import { useState } from 'react'
import { Confirm, Dialog } from '@/components/dialog'
import { LocationSelect } from '@/components/inputs'
import { useToast } from '@/components/toast'
import { Badge, Button, EmptyState, ErrorNotice, Field, PageHeader, QueryView } from '@/components/ui'
import { api } from '@/lib/api'
import { LOCATION } from '@/lib/format'
import { useLocations } from '@/lib/queries'
import type { Location, LocationType } from '@/lib/types'

const ICON = { WAREHOUSE: Warehouse, BUILDING: Building2, FLOOR: Layers, AREA: DoorOpen }

export function LocationsPage() {
  const query = useLocations()
  const client = useQueryClient()
  const toast = useToast()
  const [editing, setEditing] = useState<Location | 'new' | null>(null)
  const [toggling, setToggling] = useState<Location | null>(null)
  const [type, setType] = useState<LocationType>('BUILDING')
  const [parent, setParent] = useState('')
  const save = useMutation({
    mutationFn: ({ id, ...body }: Partial<Location>) => (id ? api.patch<Location>(`/locations/${id}`, body) : api.post<Location>('/locations', body)),
    onSuccess: async (l) => {
      await client.invalidateQueries({ queryKey: ['locations'] })
      setEditing(null)
      setToggling(null)
      toast({ text: `${l.name} guardado.` })
    },
  })
  const nested = type === 'FLOOR' || type === 'AREA'
  const create = (t: LocationType, parentId = '') => { save.reset(); setType(t); setParent(parentId); setEditing('new') }
  return (
    <>
      <PageHeader title="Ubicaciones" description="Almacén y lugares a los que se entregan consumibles." actions={<Button icon={Plus} onClick={() => create('BUILDING')}>Nueva ubicación</Button>} />
      <div className="card overflow-hidden">
        <QueryView query={query}>
          {(all) => {
            const branch = (parentId: string | null, depth: number): ReactNode => {
              const rows = all.filter((l) => l.parent_id === parentId)
              return rows.length === 0 ? null : (
                <ul className={depth ? 'border-t border-line' : ''}>
                  {rows.map((l) => {
                    const Icon = ICON[l.type]
                    return (
                      <li key={l.id} className="border-b border-line last:border-b-0">
                        <div className="flex flex-wrap items-center gap-3 p-4" style={{ paddingLeft: 16 + depth * 24 }}>
                          <Icon className="size-5 shrink-0 text-muted" aria-hidden />
                          <div className="min-w-0 flex-1 basis-44"><p className="font-semibold">{l.name}</p><p className="text-sm text-muted">{LOCATION[l.type]} · <span className="code">{l.code}</span></p></div>
                          {!l.is_active && <Badge tone="neutral">Inactiva</Badge>}
                          <div className="flex flex-wrap gap-2">
                            {l.is_active && (l.type === 'BUILDING' || l.type === 'FLOOR') && <Button variant="ghost" icon={Plus} aria-label={`Agregar dentro de ${l.name}`} onClick={() => create(l.type === 'BUILDING' ? 'FLOOR' : 'AREA', l.id)}>{l.type === 'BUILDING' ? 'Piso' : 'Área'}</Button>}
                            <Button variant="secondary" onClick={() => { save.reset(); setEditing(l) }}>Editar</Button>
                            <Button variant="ghost" onClick={() => { save.reset(); setToggling(l) }}>{l.is_active ? 'Desactivar' : 'Activar'}</Button>
                          </div>
                        </div>
                        {branch(l.id, depth + 1)}
                      </li>
                    )
                  })}
                </ul>
              )
            }
            return all.length ? branch(null, 0) : <EmptyState title="Aún no hay ubicaciones">Empieza por el almacén principal.</EmptyState>
          }}
        </QueryView>
      </div>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nueva ubicación' : 'Editar ubicación'}>
        {editing && (
          <form className="space-y-5" onSubmit={(e) => {
            e.preventDefault()
            const d = new FormData(e.currentTarget)
            const body = { code: (d.get('code') as string).trim(), name: (d.get('name') as string).trim() }
            save.mutate(editing === 'new' ? { ...body, type, parent_id: nested ? parent || null : null } : { ...body, id: editing.id })
          }}>
            {editing === 'new' && (
              <>
                <Field label="Tipo">{(p) => <select {...p} className="field" value={type} onChange={(e) => { setType(e.target.value as LocationType); setParent('') }}>{(Object.keys(LOCATION) as LocationType[]).map((t) => <option key={t} value={t}>{LOCATION[t]}</option>)}</select>}</Field>
                {nested && <LocationSelect label="Se encuentra en" types={type === 'FLOOR' ? ['BUILDING'] : ['BUILDING', 'FLOOR']} value={parent} onChange={setParent} />}
              </>
            )}
            <Field label="Código" hint="Único. Letras, números, punto y guion.">{(p) => <input {...p} name="code" required maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9_.\-]*" defaultValue={editing === 'new' ? '' : editing.code} className="field code uppercase" />}</Field>
            <Field label="Nombre">{(p) => <input {...p} name="name" required maxLength={120} defaultValue={editing === 'new' ? '' : editing.name} className="field" />}</Field>
            {save.error && <ErrorNotice error={save.error} />}
            <Button type="submit" busy={save.isPending} busyText="Guardando…" disabled={editing === 'new' && nested && !parent}>{editing === 'new' ? 'Crear ubicación' : 'Guardar cambios'}</Button>
          </form>
        )}
      </Dialog>
      <Confirm open={!!toggling} onClose={() => setToggling(null)} title={`¿${toggling?.is_active ? 'Desactivar' : 'Activar'} ${toggling?.name}?`} confirmLabel={toggling?.is_active ? 'Desactivar' : 'Activar'} danger={toggling?.is_active} busy={save.isPending} busyText="Guardando…" error={save.error} onConfirm={() => toggling && save.mutate({ id: toggling.id, is_active: !toggling.is_active })}>
        <p>{toggling?.is_active ? 'No podrá elegirse en movimientos nuevos. El historial se conserva.' : 'Volverá a estar disponible para seleccionar.'}</p>
      </Confirm>
    </>
  )
}
