import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BACKEND = fileURLToPath(new URL('../../backend/', import.meta.url))
export const PYTHON = join(BACKEND, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')

const file = Object.fromEntries(
  readFileSync(join(BACKEND, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
) as Record<string, string>

export const DB = 'inventario_e2e'
const local = (value: string) => {
  if (!/@(127\.0\.0\.1|localhost):/.test(value)) throw new Error('E2E solo se ejecuta contra la base local de Supabase.')
  return value
}
export const ROOT_URL = local(file.MIGRATION_DATABASE_URL!)
export const MIGRATION_URL = ROOT_URL.replace(/\/[^/]+$/, `/${DB}`)
export const SUPABASE = file.SUPABASE_URL!
export const SECRET = file.SUPABASE_SECRET_KEY!
export const MAIL = 'http://127.0.0.1:54324'

export const API_ENV = {
  ...file,
  DATABASE_URL: local(file.DATABASE_URL!).replace(/\/[^/]+$/, `/${DB}`),
  ALLOWED_ORIGINS: 'http://localhost:4173',
  APP_BASE_URL: 'http://localhost:4173',
  MUTATIONS_PER_MINUTE: '1000',
  APP_ENV: 'test',
}

export const ADMIN = { email: 'e2e-admin@example.test', password: 'clave-e2e-solo-local', name: 'Alma Admin' }
export const TECH = { email: 'e2e-tecnico@example.test', password: 'otra-clave-e2e-local', name: 'Teo Técnico' }
export const VIDEO = join(tmpdir(), 'inventario-e2e.y4m')
