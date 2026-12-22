import { X } from 'lucide-react'
import { AlertDialog as Alert, Dialog as Base } from 'radix-ui'
import type { ReactNode } from 'react'
import { Button, cx, ErrorNotice, IconButton } from './ui'

const overlay = 'fixed inset-0 z-40 bg-ink/50 animate-fade'
const panel =
  'fixed z-50 bg-surface shadow-pop animate-pop flex flex-col max-h-[92dvh] inset-x-0 bottom-0 rounded-t-card ' +
  'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-card sm:w-[calc(100vw-2rem)]'

interface DialogProps { open: boolean; onClose: () => void; title: string; description?: string; wide?: boolean; children: ReactNode }

export function Dialog({ open, onClose, title, description, wide, children }: DialogProps) {
  return (
    <Base.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Base.Portal>
        <Base.Overlay className={overlay} />
        <Base.Content
          className={cx(panel, wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line py-3 pl-5 pr-3">
            <div className="py-1.5">
              <Base.Title className="text-lg font-bold">{title}</Base.Title>
              {description && <Base.Description className="text-muted">{description}</Base.Description>}
            </div>
            <Base.Close asChild><IconButton icon={X} label="Cerrar" /></Base.Close>
          </div>
          <div className="overflow-y-auto p-5">{children}</div>
        </Base.Content>
      </Base.Portal>
    </Base.Root>
  )
}

interface ConfirmProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  confirmLabel: string
  busyText?: string
  busy?: boolean
  danger?: boolean
  error?: unknown
  disabled?: boolean
  cancelLabel?: string
  children?: ReactNode
}

/** Mientras la operación está en curso no se puede cerrar: evita perder de vista el resultado. */
export function Confirm(p: ConfirmProps) {
  return (
    <Alert.Root open={p.open} onOpenChange={(o) => !o && !p.busy && p.onClose()}>
      <Alert.Portal>
        <Alert.Overlay className={overlay} />
        <Alert.Content className={cx(panel, 'sm:max-w-lg')} aria-describedby={undefined} onEscapeKeyDown={(e) => p.busy && e.preventDefault()}>
          <div className="overflow-y-auto p-5">
            <Alert.Title className="text-lg font-bold">{p.title}</Alert.Title>
            <div className="mt-3 space-y-4">
              {p.children}
              {p.error ? <ErrorNotice error={p.error} /> : null}
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-line p-4 sm:flex-row sm:justify-end">
            <Alert.Cancel asChild><Button variant="secondary" disabled={p.busy}>{p.cancelLabel ?? 'Cancelar'}</Button></Alert.Cancel>
            <Button variant={p.danger ? 'danger' : 'primary'} busy={p.busy} busyText={p.busyText} disabled={p.disabled} onClick={p.onConfirm}>
              {p.confirmLabel}
            </Button>
          </div>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  )
}
