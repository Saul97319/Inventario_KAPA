import { Link } from 'react-router'
import { Badge, EmptyState, MovementBadge } from '@/components/ui'
import { dateTimeShort, units } from '@/lib/format'
import type { MovementSummary } from '@/lib/types'

export function MovementList({ items, empty = 'Aún no hay movimientos' }: { items: MovementSummary[]; empty?: string }) {
  if (items.length === 0) return <EmptyState title={empty} />
  return (
    <ul className="divide-y divide-line border-t border-line">
      {items.map((m) => (
        <li key={m.id}>
          <Link to={`/movimientos/${m.id}`} className="grid gap-x-5 gap-y-1.5 px-5 py-3.5 hover:bg-canvas sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-center">
            <span className="flex flex-wrap gap-2"><MovementBadge type={m.movement_type} />{m.is_reversed && <Badge tone="neutral">Revertido</Badge>}</span>
            <span className="min-w-0">
              <span className="block"><span className="code font-semibold text-primary">{m.folio}</span> · {units(m.quantity)}</span>
              <span className="block truncate text-muted">
                {m.source && m.source.id !== m.destination?.id ? `${m.source.path} → ` : ''}{m.destination?.path}
              </span>
            </span>
            <span className="text-sm text-muted sm:text-right">
              <span className="block tabular-nums">{dateTimeShort(m.occurred_at)}</span>
              <span className="block">{m.actor_name}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
