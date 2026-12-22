import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy } from 'react'
import { createBrowserRouter, Outlet, RouterProvider, useRouteError } from 'react-router'
import { ToastProvider } from '@/components/toast'
import { Button, ButtonLink, EmptyState, ErrorNotice } from '@/components/ui'
import { LoginPage, RecoverPage, SetPasswordPage } from '@/features/auth/pages'
import { SessionProvider } from '@/features/auth/session'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { ConsumablePage, InventoryPage, UnitPage } from '@/features/inventory/pages'
import { MovementPage, MovementsPage } from '@/features/movements/pages'
import { ApiError } from '@/lib/api'
import { RequireAuth, RequirePermission } from './Shell'

// El lector de códigos (ZXing) y la administración se descargan solo al usarse.
const ReceiptPage = lazy(() => import('@/features/movements/ReceiptPage').then((m) => ({ default: m.ReceiptPage })))
const UnitsPage = lazy(() => import('@/features/movements/UnitsPage').then((m) => ({ default: m.UnitsPage })))
const ScanPage = lazy(() => import('@/features/scanner/ScanPage').then((m) => ({ default: m.ScanPage })))
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const AuditPage = lazy(() => import('@/features/audit/AuditPage').then((m) => ({ default: m.AuditPage })))
const UsersPage = lazy(() => import('@/features/users/pages').then((m) => ({ default: m.UsersPage })))
const ProfilePage = lazy(() => import('@/features/users/pages').then((m) => ({ default: m.ProfilePage })))
const ModelsPage = lazy(() => import('@/features/catalog/ModelsPage').then((m) => ({ default: m.ModelsPage })))
const LocationsPage = lazy(() => import('@/features/locations/LocationsPage').then((m) => ({ default: m.LocationsPage })))

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => count < 2 && error instanceof ApiError && (error.status === 0 || error.status === 503),
    },
  },
})

const Root = () => (
  <SessionProvider>
    <ToastProvider><Outlet /></ToastProvider>
  </SessionProvider>
)

function RouteError() {
  const error = useRouteError()
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <ErrorNotice error={error instanceof ApiError ? error : new Error('La pantalla no pudo cargarse. Vuelve a cargar la página.')} />
      <Button onClick={() => window.location.reload()}>Volver a cargar</Button>
    </main>
  )
}

const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      { path: '/ingresar', element: <LoginPage /> },
      { path: '/recuperar', element: <RecoverPage /> },
      { path: '/establecer-contrasena', element: <SetPasswordPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/', element: <DashboardPage /> },
          { path: '/inventario', element: <InventoryPage /> },
          { path: '/inventario/:id', element: <ConsumablePage /> },
          { path: '/unidades/:id', element: <UnitPage /> },
          { path: '/escanear', element: <ScanPage /> },
          { path: '/movimientos', element: <MovementsPage /> },
          { path: '/movimientos/:id', element: <MovementPage /> },
          { path: '/perfil', element: <ProfilePage /> },
          {
            element: <RequirePermission need="MOVE" />,
            children: [
              { path: '/movimientos/entrada', element: <ReceiptPage key="r" /> },
              { path: '/movimientos/salida', element: <UnitsPage key="i" kind="issue" /> },
              { path: '/movimientos/devolucion', element: <UnitsPage key="d" kind="return" /> },
            ],
          },
          {
            element: <RequirePermission need="ADJUST" />,
            children: [
              { path: '/movimientos/ajuste', element: <UnitsPage key="a" kind="adjust" /> },
              { path: '/movimientos/conteo-inicial', element: <ReceiptPage key="o" opening /> },
            ],
          },
          { element: <RequirePermission need="EXPORT" />, children: [{ path: '/reportes', element: <ReportsPage /> }] },
          { element: <RequirePermission need="CATALOG_WRITE" />, children: [{ path: '/modelos', element: <ModelsPage /> }] },
          { element: <RequirePermission need="LOCATION_WRITE" />, children: [{ path: '/ubicaciones', element: <LocationsPage /> }] },
          { element: <RequirePermission need="USERS_MANAGE" />, children: [{ path: '/usuarios', element: <UsersPage /> }] },
          { element: <RequirePermission need="AUDIT_READ" />, children: [{ path: '/bitacora', element: <AuditPage /> }] },
          { path: '*', element: <div className="card"><EmptyState title="Esta página no existe" action={<ButtonLink to="/">Ir al inicio</ButtonLink>} /></div> },
        ],
      },
    ],
  },
])

export const App = () => (
  <QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>
)
