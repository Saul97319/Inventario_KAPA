import {
  AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Ban, CheckCircle2, CircleSlash, ClipboardList, ImageOff,
  Inbox, LoaderCircle, PackageCheck, RotateCcw, ShieldAlert, Undo2, type LucideIcon,
} from 'lucide-react'
import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError, errorMessage } from '@/lib/api'
import { AVAILABILITY, MOVEMENT, STATE } from '@/lib/format'
import type { Availability, MovementType, UnitState } from '@/lib/types'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

const BUTTON = {
  primary: 'bg-primary text-white hover:bg-primary-dark',
  secondary: 'bg-surface text-ink border border-control hover:bg-canvas',
  ghost: 'text-ink hover:bg-canvas',
  danger: 'bg-bad text-white hover:brightness-90',
}
export const buttonClass = (variant: keyof typeof BUTTON = 'primary', extra?: string) =>
  cx(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 font-semibold transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-55',
    BUTTON[variant],
    extra,
  )

interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof BUTTON
  icon?: LucideIcon
  busy?: boolean
  busyText?: string
}

export function Button({ variant, icon: Icon, busy, busyText, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" className={buttonClass(variant, className)} disabled={disabled || busy} {...rest}>
      {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : Icon && <Icon className="size-5" aria-hidden />}
      {busy && busyText ? busyText : children}
    </button>
  )
}

export function IconButton({ icon: Icon, label, className, ...rest }: ComponentProps<'button'> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('inline-grid size-11 shrink-0 place-items-center rounded-control text-muted hover:bg-canvas hover:text-ink disabled:opacity-50', className)}
      {...rest}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  )
}

interface FieldProps {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode
}

export function Field({ label, hint, error, optional, children }: FieldProps) {
  const id = useId()
  const note = error ?? hint
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label} {optional && <span className="font-normal text-muted">(opcional)</span>}
      </label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && (
        <p id={`${id}-note`} className={cx('mt-1.5 text-sm', error ? 'font-medium text-bad' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  )
}

export function Chip({ pressed, children, ...rest }: ComponentProps<'button'> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cx(
        'min-h-11 rounded-full border px-4 text-sm font-medium transition-colors',
        pressed ? 'border-primary bg-primary-soft text-primary-dark' : 'border-control bg-surface hover:bg-canvas',
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight md:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral'
const TONE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-primary-soft text-primary-dark',
  neutral: 'bg-canvas text-muted ring-1 ring-inset ring-line',
}

export function Badge({ tone, icon: Icon, children }: { tone: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold', TONE[tone])}>
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  )
}

const STATE_UI: Record<UnitState, [Tone, LucideIcon]> = {
  AVAILABLE: ['ok', CheckCircle2],
  ISSUED: ['info', ArrowUpFromLine],
  QUARANTINED: ['warn', ShieldAlert],
  WRITTEN_OFF: ['neutral', Ban],
}
export const StateBadge = ({ state }: { state: UnitState }) => (
  <Badge tone={STATE_UI[state][0]} icon={STATE_UI[state][1]}>{STATE[state]}</Badge>
)

const STOCK_UI: Record<Availability, [Tone, LucideIcon]> = {
  IN_STOCK: ['ok', CheckCircle2],
  LOW: ['warn', AlertTriangle],
  OUT: ['bad', CircleSlash],
}
export const StockBadge = ({ value }: { value: Availability }) => (
  <Badge tone={STOCK_UI[value][0]} icon={STOCK_UI[value][1]}>{AVAILABILITY[value]}</Badge>
)

const MOVE_UI: Record<MovementType, [Tone, LucideIcon]> = {
  OPENING: ['ok', ClipboardList],
  RECEIPT: ['ok', ArrowDownToLine],
  ISSUE: ['info', ArrowUpFromLine],
  RETURN: ['ok', Undo2],
  QUARANTINE: ['warn', ShieldAlert],
  RELEASE: ['ok', PackageCheck],
  WRITE_OFF: ['neutral', Ban],
  REVERSAL: ['warn', RotateCcw],
}
export const MovementBadge = ({ type }: { type: MovementType }) => (
  <Badge tone={MOVE_UI[type][0]} icon={MOVE_UI[type][1]}>{MOVEMENT[type]}</Badge>
)

export function Notice({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-control p-4', TONE[tone])}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cx('text-ink', title && 'mt-1')}>{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const requestId = error instanceof ApiError ? error.requestId : undefined
  return (
    <Notice tone="bad" title="No se pudo completar" action={onRetry && <Button variant="secondary" onClick={onRetry}>Reintentar</Button>}>
      <p>{errorMessage(error)}</p>
      {requestId && <p className="mt-1 text-[13px] text-muted">Código de solicitud: <span className="code">{requestId}</span></p>}
    </Notice>
  )
}

export function EmptyState({ title, children, action, icon: Icon = Inbox }: { title: string; children?: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="grid justify-items-center px-6 py-12 text-center">
      <Icon className="mb-3 size-9 text-control" aria-hidden />
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-md text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Cargando" className="space-y-3 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-11 animate-pulse rounded-control bg-line/60" />
      ))}
    </div>
  )
}

interface QueryLike<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }

/** Un error nunca se presenta como "cero resultados". */
export function QueryView<T>({ query, rows, children }: { query: QueryLike<T>; rows?: number; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isPending) return <Skeleton rows={rows} />
  return <div className="p-4"><ErrorNotice error={query.error} onRetry={() => void query.refetch()} /></div>
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null
  return (
    <nav aria-label="Paginación" className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
      <p className="text-sm text-muted">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Siguiente</Button>
      </div>
    </nav>
  )
}

export function ProductImage({ url, name, className = 'size-14' }: { url: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (url && failed !== url) {
    return (
      <img
        src={url}
        alt={`Empaque de ${name}`}
        loading="lazy"
        onError={() => setFailed(url)}
        className={cx('shrink-0 rounded-control border border-line bg-white object-contain', className)}
      />
    )
  }
  return (
    <span className={cx('grid shrink-0 place-items-center rounded-control bg-canvas text-control ring-1 ring-inset ring-line', className)}>
      <ImageOff className="size-1/3" aria-hidden />
      <span className="sr-only">Sin imagen</span>
    </span>
  )
}

export const ButtonLink = ({ to, variant, icon: Icon, children }: { to: string; variant?: keyof typeof BUTTON; icon?: LucideIcon; children: ReactNode }) => (
  <Link to={to} className={buttonClass(variant)}>
    {Icon && <Icon className="size-5" aria-hidden />}
    {children}
  </Link>
)

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-sm text-muted">{k}</dt>
          <dd className="mt-0.5 break-words font-medium">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
