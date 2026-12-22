import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Confirm, Dialog } from '@/components/dialog'
import { SearchInput } from '@/components/inputs'
import { useToast } from '@/components/toast'
import { Badge, Button, EmptyState, ErrorNotice, Facts, Field, PageHeader, Pagination, QueryView } from '@/components/ui'
import { PasswordForm } from '@/features/auth/pages'
import { useMe } from '@/features/auth/session'
import { api } from '@/lib/api'
import { ROLE } from '@/lib/format'
import type { Me, Page, Role, User } from '@/lib/types'
import { useFilters } from '@/lib/useFilters'

const CAN: Record<Role, string> = {
  ADMIN: 'Todo: movimientos, ajustes, catálogos, usuarios y bitácora.',
  TECHNICIAN: 'Registra entradas, salidas y devoluciones; consulta y exporta reportes.',
  VIEWER: 'Solo consulta existencias, catálogo e historial.',
}
const ROLES = Object.keys(ROLE) as Role[]

function RoleSelect({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  return <Field label="Rol" hint={CAN[value]}>{(p) => <select {...p} className="field" value={value} onChange={(e) => onChange(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>}</Field>
}

export function UsersPage() {
  const f = useFilters()
  const me = useMe()
  const client = useQueryClient()
  const toast = useToast()
  const [inviting, setInviting] = useState(false)
  const [role, setRole] = useState<Role>('TECHNICIAN')
  const [changing, setChanging] = useState<User | null>(null)
  const [toggling, setToggling] = useState<User | null>(null)
  const params = { q: f.get('q'), page: f.page }
  const query = useQuery({ queryKey: ['users', params], queryFn: () => api.get<Page<User>>('/users', params), placeholderData: keepPreviousData })
  const save = useMutation({
    mutationFn: ({ path, body, method }: { path: string; body: unknown; method: 'post' | 'patch'; text: string }) => api[method]<User>(path, body),
    onSuccess: async (_, { text }) => {
      await Promise.all([client.invalidateQueries({ queryKey: ['users'] }), client.invalidateQueries({ queryKey: ['actors'] }), client.invalidateQueries({ queryKey: ['me'] })])
      setInviting(false)
      setChanging(null)
      setToggling(null)
      toast({ text })
    },
  })
  return (
    <>
      <PageHeader title="Usuarios" description="Solo las personas invitadas pueden ingresar." actions={<Button icon={UserPlus} onClick={() => { save.reset(); setRole('TECHNICIAN'); setInviting(true) }}>Invitar usuario</Button>} />
      <div className="mb-5 max-w-md"><SearchInput label="Buscar por nombre o correo" value={f.get('q')} onChange={(v) => f.set('q', v)} /></div>
      <div className="card overflow-hidden">
        <QueryView query={query}>
          {(d) => d.items.length === 0 ? <EmptyState title="Nadie coincide con la búsqueda" /> : (
            <>
              <ul className="divide-y divide-line">
                {d.items.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
                    <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft font-bold text-primary-dark">{u.display_name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
                    <div className="min-w-0 flex-1 basis-52"><p className="font-semibold">{u.display_name}{u.id === me.id && ' (tú)'}</p><p className="break-all text-muted">{u.email}</p></div>
                    <Badge tone="info">{ROLE[u.role]}</Badge>
                    {!u.is_active && <Badge tone="neutral">Desactivado</Badge>}
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => { save.reset(); setRole(u.role); setChanging(u) }}>Cambiar rol</Button>
                      <Button variant="ghost" onClick={() => { save.reset(); setToggling(u) }}>{u.is_active ? 'Desactivar' : 'Activar'}</Button>
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination page={d.page} pageSize={d.page_size} total={d.total} onPage={(p) => f.set('pagina', String(p))} />
            </>
          )}
        </QueryView>
      </div>
      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invitar usuario" description="Recibirá un correo para crear su contraseña.">
        <form className="space-y-5" onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const email = (data.get('email') as string).trim()
          save.mutate({ method: 'post', path: '/users/invite', body: { email, display_name: (data.get('name') as string).trim(), role }, text: `Invitación enviada a ${email}.` })
        }}>
          <Field label="Nombre visible">{(p) => <input {...p} name="name" required maxLength={120} className="field" autoComplete="off" />}</Field>
          <Field label="Correo autorizado">{(p) => <input {...p} name="email" type="email" required maxLength={254} className="field" autoComplete="off" />}</Field>
          <RoleSelect value={role} onChange={setRole} />
          {save.error && <ErrorNotice error={save.error} />}
          <Button type="submit" busy={save.isPending} busyText="Enviando…">Enviar invitación</Button>
        </form>
      </Dialog>
      <Confirm open={!!changing} onClose={() => setChanging(null)} title={`Cambiar el rol de ${changing?.display_name}`} confirmLabel="Cambiar rol" busy={save.isPending} busyText="Guardando…" error={save.error} disabled={role === changing?.role}
        onConfirm={() => changing && save.mutate({ method: 'patch', path: `/users/${changing.id}/role`, body: { role }, text: `${changing.display_name} ahora es ${ROLE[role]}.` })}>
        <RoleSelect value={role} onChange={setRole} />
        <p className="text-muted">El cambio se aplica de inmediato.</p>
      </Confirm>
      <Confirm open={!!toggling} onClose={() => setToggling(null)} title={`¿${toggling?.is_active ? 'Desactivar' : 'Activar'} la cuenta de ${toggling?.display_name}?`} confirmLabel={toggling?.is_active ? 'Desactivar cuenta' : 'Activar cuenta'} danger={toggling?.is_active} busy={save.isPending} busyText="Guardando…" error={save.error}
        onConfirm={() => toggling && save.mutate({ method: 'patch', path: `/users/${toggling.id}/status`, body: { is_active: !toggling.is_active }, text: toggling.is_active ? 'Cuenta desactivada.' : 'Cuenta activada.' })}>
        <p>{toggling?.is_active ? 'No podrá ingresar, aunque tenga una sesión abierta. Su historial se conserva.' : `Podrá ingresar de nuevo como ${toggling && ROLE[toggling.role]}.`}</p>
      </Confirm>
    </>
  )
}

export function ProfilePage() {
  const me = useMe()
  const client = useQueryClient()
  const toast = useToast()
  const [passwordKey, setPasswordKey] = useState(0)
  const save = useMutation({
    mutationFn: (body: Partial<Me['preferences']>) => api.patch<Me>('/me/preferences', body),
    onSuccess: (next) => client.setQueryData(['me', me.id], next),
  })
  return (
    <>
      <PageHeader title="Mi perfil" />
      <div className="max-w-2xl space-y-5">
        <section className="card p-5"><Facts items={[['Nombre', me.display_name], ['Correo', me.email], ['Rol', ROLE[me.role]]]} /><p className="mt-4 text-muted">{CAN[me.role]}</p></section>
        <section className="card p-5" aria-labelledby="pref">
          <h2 id="pref" className="text-lg font-bold">Avisos al escanear</h2>
          {([['scan_vibration', 'Vibrar al leer un código'], ['scan_sound', 'Emitir un sonido al leer un código']] as const).map(([key, label]) => (
            <label key={key} className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-primary" checked={me.preferences[key]} disabled={save.isPending} onChange={(e) => save.mutate({ [key]: e.target.checked })} />{label}</label>
          ))}
          {save.error && <ErrorNotice error={save.error} />}
        </section>
        <section className="card p-5" aria-labelledby="clave"><h2 id="clave" className="mb-4 text-lg font-bold">Cambiar contraseña</h2><PasswordForm key={passwordKey} onDone={() => { setPasswordKey((k) => k + 1); toast({ text: 'Contraseña actualizada.' }) }} /></section>
      </div>
    </>
  )
}
