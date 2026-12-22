import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { Button, Field, IconButton, Notice } from '@/components/ui'
import { APP_NAME, supabase } from '@/lib/supabase'
import { useSession } from './session'

/** Solo rutas internas: evita redirecciones abiertas como //sitio o /\sitio. */
export function safePath(value: string | null) {
  return value && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : '/'
}

export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <section className="flex flex-col justify-center px-5 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <p className="mb-10 flex items-center gap-3 text-lg font-bold">
            <img src="/icon.svg" alt="" className="size-9" /> {APP_NAME}
          </p>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {description && <p className="mt-2 text-muted">{description}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </section>
      <aside aria-hidden className="relative hidden overflow-hidden bg-ink lg:block">
        <svg viewBox="0 0 600 700" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice">
          {[0, 1, 2].map((row) =>
            [0, 1, 2].map((col) => (
              <g key={`${row}${col}`} transform={`translate(${70 + col * 160} ${130 + row * 160})`}>
                <rect width="140" height="128" rx="10" fill={row === 1 && col === 1 ? '#1d4ed8' : '#1d2f4d'} />
                <path d="M0 34h140" stroke="#142238" strokeWidth="3" />
                {[0, 7, 11, 18, 26, 30, 38, 45, 49, 57, 64, 71].map((x, i) => (
                  <rect key={x} x={32 + x} y="60" width={i % 3 ? 2.5 : 5} height="38" fill={row === 1 && col === 1 ? '#fff' : '#51678c'} />
                ))}
              </g>
            )),
          )}
        </svg>
        <p className="absolute bottom-12 left-12 max-w-sm text-xl font-semibold leading-snug text-white">
          Cada caja identificada, desde que llega al almacén hasta que se entrega.
        </p>
      </aside>
    </main>
  )
}

export function PasswordInput(props: ComponentProps<'input'>) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={visible ? 'text' : 'password'} className="field pr-12" />
      <IconButton
        icon={visible ? EyeOff : Eye}
        label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        onClick={() => setVisible(!visible)}
        className="absolute right-0 top-0"
      />
    </div>
  )
}

const loginSchema = z.object({
  email: z.email('Escribe un correo válido.'),
  password: z.string().min(1, 'Escribe tu contraseña.'),
})

export function LoginPage() {
  const { session, me } = useSession()
  const [params] = useSearchParams()
  const [failure, setFailure] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })
  if (session && me) return <Navigate to={safePath(params.get('volver'))} replace />

  const submit = handleSubmit(async (values) => {
    setFailure(null)
    const { error } = await supabase.auth.signInWithPassword(values)
    if (error) {
      setFailure(
        error.status === 400
          ? 'El correo o la contraseña no son correctos.'
          : error.status === 429
            ? 'Demasiados intentos. Espera unos minutos.'
            : 'No fue posible iniciar sesión en este momento. Intenta de nuevo.',
      )
    }
  })
  return (
    <AuthLayout title="Iniciar sesión" description="Usa la cuenta que te asignó la administración.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {failure && <Notice tone="bad" title={failure} />}
        <Field label="Correo" error={formState.errors.email?.message}>
          {(p) => <input {...p} {...register('email')} type="email" autoComplete="username" inputMode="email" className="field" />}
        </Field>
        <Field label="Contraseña" error={formState.errors.password?.message}>
          {(p) => <PasswordInput {...p} {...register('password')} autoComplete="current-password" />}
        </Field>
        <Button type="submit" className="w-full" busy={formState.isSubmitting || (!!session && !me)} busyText="Iniciando sesión…">
          Iniciar sesión
        </Button>
        <Link to="/recuperar" className="link inline-flex min-h-11 items-center">Olvidé mi contraseña</Link>
      </form>
    </AuthLayout>
  )
}

export function RecoverPage() {
  const [sent, setSent] = useState(false)
  const [failure, setFailure] = useState(false)
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(loginSchema.pick({ email: true })),
    defaultValues: { email: '' },
  })
  const submit = handleSubmit(async ({ email }) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/establecer-contrasena`,
    })
    // Misma respuesta exista o no la cuenta; solo se avisa de fallas del servicio.
    setFailure(!!error && (error.status === 429 || (error.status ?? 500) >= 500))
    setSent(true)
  })
  return (
    <AuthLayout title="Recuperar contraseña" description="Te enviaremos un enlace para crear una nueva.">
      {sent && !failure ? (
        <Notice tone="ok" title="Revisa tu correo">
          Si la cuenta existe, recibirás un enlace en unos minutos.
        </Notice>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          {failure && <Notice tone="bad" title="No fue posible enviar el enlace. Espera unos minutos e intenta de nuevo." />}
          <Field label="Correo" error={formState.errors.email?.message}>
            {(p) => <input {...p} {...register('email')} type="email" autoComplete="username" className="field" />}
          </Field>
          <Button type="submit" className="w-full" busy={formState.isSubmitting} busyText="Enviando…">Enviar enlace</Button>
        </form>
      )}
      <Link to="/ingresar" className="link mt-4 inline-flex min-h-11 items-center">Volver a iniciar sesión</Link>
    </AuthLayout>
  )
}

const passwordSchema = z
  .object({ password: z.string().min(10, 'Usa al menos 10 caracteres.'), repeat: z.string() })
  .refine((v) => v.password === v.repeat, { path: ['repeat'], message: 'Las contraseñas no coinciden.' })

export function PasswordForm({ onDone }: { onDone: () => void }) {
  const [failure, setFailure] = useState<string | null>(null)
  const { register, handleSubmit, formState, reset } = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { password: '', repeat: '' },
  })
  const submit = handleSubmit(async ({ password }) => {
    setFailure(null)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setFailure(
        error.code === 'same_password'
          ? 'La nueva contraseña debe ser distinta de la anterior.'
          : error.code === 'weak_password'
            ? 'La contraseña es demasiado débil. Usa una más larga.'
            : 'No fue posible guardar la contraseña. Solicita un enlace nuevo si el problema continúa.',
      )
      return
    }
    reset()
    onDone()
  })
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {failure && <Notice tone="bad" title={failure} />}
      <Field label="Nueva contraseña" hint="Al menos 10 caracteres." error={formState.errors.password?.message}>
        {(p) => <PasswordInput {...p} {...register('password')} autoComplete="new-password" />}
      </Field>
      <Field label="Repite la contraseña" error={formState.errors.repeat?.message}>
        {(p) => <PasswordInput {...p} {...register('repeat')} autoComplete="new-password" />}
      </Field>
      <Button type="submit" busy={formState.isSubmitting} busyText="Guardando…">Guardar contraseña</Button>
    </form>
  )
}

export function SetPasswordPage() {
  const { session } = useSession()
  const navigate = useNavigate()
  return (
    <AuthLayout title="Establecer contraseña" description="Elige la contraseña con la que ingresarás.">
      {session === undefined ? (
        <p role="status">Verificando el enlace…</p>
      ) : session ? (
        <PasswordForm onDone={() => void navigate('/', { replace: true })} />
      ) : (
        <Notice tone="bad" title="El enlace no es válido o ya expiró" action={<Link className="link" to="/recuperar">Solicitar un enlace nuevo</Link>}>
          Si te invitaron, pide a la administración que repita la invitación.
        </Notice>
      )}
    </AuthLayout>
  )
}

export function DeniedPage() {
  const { error, signOut, retry } = useSession()
  return (
    <AuthLayout title="Sin acceso">
      <div className="space-y-5">
        <Notice tone="bad" title={error instanceof Error ? error.message : 'No fue posible verificar tu acceso.'} />
        <div className="flex gap-2">
          <Button onClick={retry}>Reintentar</Button>
          <Button variant="secondary" onClick={() => void signOut()}>Cerrar sesión</Button>
        </div>
      </div>
    </AuthLayout>
  )
}
