import { supabase } from './supabase'

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
const TIMEOUT_MS = 20_000

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: Record<string, string>
  readonly details: { serials?: string[] } & Record<string, unknown>
  readonly requestId: string | undefined

  constructor(status: number, body: Partial<ErrorBody>) {
    super(body.message ?? 'Ocurrió un error inesperado.')
    this.status = status
    this.code = body.code ?? 'UNKNOWN'
    this.fieldErrors = body.field_errors ?? {}
    this.details = body.details ?? {}
    this.requestId = body.request_id
  }

  /** La petición pudo llegar al servidor: no se sabe si se confirmó. */
  get uncertain() {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504 || this.status === 500
  }
}

interface ErrorBody {
  code: string; message: string; request_id: string
  field_errors: Record<string, string>; details: Record<string, unknown>
}

export type Query = Record<string, string | number | boolean | string[] | null | undefined>

function url(path: string, query?: Query) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) {
    if (Array.isArray(v)) v.forEach((x) => params.append(k, x))
    else if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  }
  const text = params.toString()
  return `${BASE}${path}${text ? `?${text}` : ''}`
}

async function send(method: string, target: string, body: unknown, headers: Record<string, string>) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const isForm = body instanceof FormData
  try {
    return await fetch(target, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK',
      message: navigator.onLine
        ? 'No hubo respuesta del servidor. Revisa tu conexión e intenta de nuevo.'
        : 'Sin conexión a la red. Nada se ha guardado.',
    })
  }
}

async function request(method: string, path: string, options: { query?: Query; body?: unknown; key?: string } = {}) {
  const target = url(path, options.query)
  const headers: Record<string, string> = options.key ? { 'Idempotency-Key': options.key } : {}
  let response = await send(method, target, options.body, headers)
  if (response.status === 401) {
    // Un único intento de renovación. Repetir es seguro: un 401 nunca ejecutó la operación.
    const { data } = await supabase.auth.refreshSession()
    if (data.session) response = await send(method, target, options.body, headers)
    if (response.status === 401) await supabase.auth.signOut({ scope: 'local' })
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as Partial<ErrorBody>
    throw new ApiError(response.status, body)
  }
  return response
}

const json = async <T>(r: Promise<Response>) => (await (await r).json()) as T

export const api = {
  get: <T>(path: string, query?: Query) => json<T>(request('GET', path, { query })),
  post: <T>(path: string, body: unknown, key?: string) => json<T>(request('POST', path, { body, key })),
  patch: <T>(path: string, body: unknown) => json<T>(request('PATCH', path, { body })),
  delete: <T>(path: string) => json<T>(request('DELETE', path)),
  logout: () => request('POST', '/me/logout'),
  async download(path: string, filename: string, query?: Query) {
    const blob = await (await request('GET', path, { query })).blob()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  },
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Ocurrió un error inesperado.')
