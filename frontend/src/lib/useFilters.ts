import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/** Filtros en la URL: se pueden compartir y sobreviven a volver atrás. Cambiar un filtro reinicia la página. */
export function useFilters() {
  const [params, setParams] = useSearchParams()
  const set = useCallback(
    (key: string, value: string | string[]) =>
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous)
          next.delete(key)
          if (key !== 'pagina') next.delete('pagina')
          for (const v of Array.isArray(value) ? value : [value]) if (v) next.append(key, v)
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  return {
    get: (key: string) => params.get(key) ?? '',
    all: (key: string) => params.getAll(key),
    page: Math.max(1, Number(params.get('pagina')) || 1),
    set,
    clear: () => setParams({}, { replace: true }),
    active: [...params.keys()].some((k) => k !== 'pagina'),
  }
}
