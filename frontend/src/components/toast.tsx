import { CheckCircle2, X } from 'lucide-react'
import { Toast } from 'radix-ui'
import { createContext, use, useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { IconButton } from './ui'

interface Message { id: number; text: string; to?: string; linkText?: string }
const Context = createContext<(m: Omit<Message, 'id'>) => void>(() => undefined)

/** Solo para éxitos confirmados por el servidor; los errores se muestran junto a su causa. */
export const useToast = () => use(Context)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Message[]>([])
  const push = useCallback((m: Omit<Message, 'id'>) => setItems((all) => [...all.slice(-2), { ...m, id: Date.now() + Math.random() }]), [])
  return (
    <Context value={push}>
      <Toast.Provider label="Notificación" duration={7000}>
        {children}
        {items.map((m) => (
          <Toast.Root
            key={m.id}
            onOpenChange={(open) => !open && setItems((all) => all.filter((x) => x.id !== m.id))}
            className="flex animate-pop items-center gap-3 rounded-card bg-ink py-2 pl-4 pr-2 text-white shadow-pop"
          >
            <CheckCircle2 className="size-5 shrink-0" aria-hidden />
            <Toast.Description className="min-w-0 flex-1 py-1">
              {m.text}{' '}
              {m.to && <Link to={m.to} className="font-semibold underline underline-offset-4">{m.linkText ?? 'Ver detalle'}</Link>}
            </Toast.Description>
            <Toast.Close asChild><IconButton icon={X} label="Cerrar aviso" className="text-white hover:bg-white/15 hover:text-white" /></Toast.Close>
          </Toast.Root>
        ))}
        <Toast.Viewport className="fixed bottom-20 left-3 right-3 z-60 flex flex-col gap-2 outline-none md:bottom-5 md:left-auto md:right-5 md:w-96" />
      </Toast.Provider>
    </Context>
  )
}
