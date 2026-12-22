import {
  ArrowDownToLine, ArrowUpFromLine, ClipboardList, FileDown, History, Home, LogOut, MapPin, Menu, Package, Printer,
  ScanBarcode, ScrollText, Undo2, UserRound, Users, Wrench, type LucideIcon,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { Suspense, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { Confirm } from '@/components/dialog'
import { buttonClass, cx, IconButton, Skeleton } from '@/components/ui'
import { DeniedPage } from '@/features/auth/pages'
import { useSession } from '@/features/auth/session'
import { ROLE } from '@/lib/format'
import type { Permission } from '@/lib/types'

interface Item { to: string; label: string; icon: LucideIcon; need?: Permission; end?: boolean }
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Consulta',
    items: [
      { to: '/', label: 'Inicio', icon: Home, end: true },
      { to: '/inventario', label: 'Inventario', icon: Package },
      { to: '/escanear', label: 'Escanear', icon: ScanBarcode },
      { to: '/movimientos', label: 'Movimientos', icon: History, end: true },
      { to: '/reportes', label: 'Reportes', icon: FileDown, need: 'EXPORT' },
    ],
  },
  {
    title: 'Operación',
    items: [
      { to: '/movimientos/entrada', label: 'Registrar entrada', icon: ArrowDownToLine, need: 'MOVE' },
      { to: '/movimientos/salida', label: 'Registrar salida', icon: ArrowUpFromLine, need: 'MOVE' },
      { to: '/movimientos/devolucion', label: 'Registrar devolución', icon: Undo2, need: 'MOVE' },
      { to: '/movimientos/ajuste', label: 'Cuarentena y bajas', icon: Wrench, need: 'ADJUST' },
      { to: '/movimientos/conteo-inicial', label: 'Conteo inicial', icon: ClipboardList, need: 'ADJUST' },
    ],
  },
  {
    title: 'Administración',
    items: [
      { to: '/modelos', label: 'Modelos de impresora', icon: Printer, need: 'CATALOG_WRITE' },
      { to: '/ubicaciones', label: 'Ubicaciones', icon: MapPin, need: 'LOCATION_WRITE' },
      { to: '/usuarios', label: 'Usuarios', icon: Users, need: 'USERS_MANAGE' },
      { to: '/bitacora', label: 'Bitácora', icon: ScrollText, need: 'AUDIT_READ' },
    ],
  },
]

export function RequireAuth() {
  const { session, me, error } = useSession()
  const { pathname, search } = useLocation()
  if (session === null) {
    const target = pathname === '/' ? '' : `?volver=${encodeURIComponent(pathname + search)}`
    return <Navigate to={`/ingresar${target}`} replace />
  }
  if (session && error && !me) return <DeniedPage />
  if (!me) return <main className="mx-auto max-w-xl p-8"><Skeleton /></main>
  return <Shell />
}

export function RequirePermission({ need }: { need: Permission }) {
  const { can } = useSession()
  return can(need) ? <Outlet /> : (
    <div className="card p-8">
      <h1 className="text-xl font-bold">No tienes permiso para ver esta sección</h1>
      <p className="mt-2 text-muted">Si necesitas acceso, solicítalo a la administración del sistema.</p>
    </div>
  )
}

function Navigation({ onNavigate, onSignOut }: { onNavigate?: () => void; onSignOut: () => void }) {
  const { me, can } = useSession()
  return (
    <div className="flex h-full flex-col">
      <p className="flex items-center gap-3 px-5 py-5 text-lg font-bold">
        <img src="/icon.svg" alt="" className="size-8" /> {me?.app.name}
      </p>
      <nav aria-label="Principal" className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {GROUPS.map((group) => {
          const items = group.items.filter((i) => !i.need || can(i.need))
          return items.length === 0 ? null : (
            <div key={group.title}>
              <p className="px-3 pb-1 text-[13px] font-medium text-muted">{group.title}</p>
              <ul>
                {items.map(({ to, label, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink
                      to={to}
                      end={end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cx('flex min-h-11 items-center gap-3 rounded-control px-3 font-medium lg:min-h-10', isActive ? 'bg-primary-soft text-primary-dark' : 'hover:bg-canvas')
                      }
                    >
                      <Icon className="size-5" aria-hidden /> {label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>
      <div className="border-t border-line p-3">
        <NavLink to="/perfil" onClick={onNavigate} className="flex min-h-11 items-center gap-3 rounded-control px-3 py-2 hover:bg-canvas">
          <UserRound className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{me?.display_name}</span>
            <span className="text-sm text-muted">{me && ROLE[me.role]}</span>
          </span>
        </NavLink>
        <button type="button" onClick={onSignOut} className={buttonClass('ghost', 'w-full !justify-start !px-3')}>
          <LogOut className="size-5" aria-hidden /> Cerrar sesión
        </button>
      </div>
    </div>
  )
}

const TABS: Item[] = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/inventario', label: 'Inventario', icon: Package },
  { to: '/escanear', label: 'Escanear', icon: ScanBarcode },
  { to: '/movimientos', label: 'Movimientos', icon: History, end: true },
]

function Shell() {
  const { me, signOut } = useSession()
  const [menu, setMenu] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const askLeave = () => {
    setMenu(false)
    setLeaving(true)
  }
  return (
    <div className="lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <a href="#contenido" className="sr-only z-60 rounded-control bg-surface p-3 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Saltar al contenido
      </a>
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-surface lg:block">
        <Navigation onSignOut={askLeave} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-2 lg:hidden">
          <Dialog.Root open={menu} onOpenChange={setMenu}>
            <Dialog.Trigger asChild><IconButton icon={Menu} label="Abrir menú" /></Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 animate-fade bg-ink/50" />
              <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-[min(300px,86vw)] animate-fade bg-surface shadow-pop">
                <Dialog.Title className="sr-only">Menú</Dialog.Title>
                <Navigation onNavigate={() => setMenu(false)} onSignOut={askLeave} />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <span className="font-bold">{me?.app.name}</span>
        </header>

        <main id="contenido" className="mx-auto max-w-[1280px] px-4 pb-28 pt-6 md:px-7 lg:pb-12 lg:pt-8">
          <Suspense fallback={<Skeleton />}><Outlet /></Suspense>
        </main>

        <nav aria-label="Accesos rápidos" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('grid min-h-14 place-items-center content-center text-[13px] font-medium', isActive ? 'text-primary-dark' : 'text-muted')}>
              <Icon className="size-5" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
      </div>

      <Confirm
        open={leaving}
        title="¿Cerrar sesión?"
        confirmLabel="Cerrar sesión"
        busy={busy}
        busyText="Cerrando…"
        onClose={() => setLeaving(false)}
        onConfirm={() => {
          setBusy(true)
          void signOut().finally(() => setBusy(false))
        }}
      >
        <p>Si tienes una captura sin confirmar, se perderá.</p>
      </Confirm>
    </div>
  )
}
