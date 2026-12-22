import { execFileSync } from 'node:child_process'
import { ADMIN, API_ENV, BACKEND, DB, MAIL, MIGRATION_URL, PYTHON, ROOT_URL, SECRET, SUPABASE, TECH } from './env'

const run = (args: string[], env: Record<string, string> = {}) =>
  execFileSync(PYTHON, args, { cwd: BACKEND, env: { ...process.env, ...API_ENV, ...env }, stdio: 'pipe' }).toString()

export default async function setup() {
  // E2E_REUSE=1 conserva la base anterior para repetir solo: npx playwright test --project=pantallas --no-deps
  if (process.env.E2E_REUSE) return
  run(['-c', `import psycopg,sys
c=psycopg.connect(sys.argv[1],autocommit=True)
c.execute("DROP DATABASE IF EXISTS ${DB} WITH (FORCE)"); c.execute("CREATE DATABASE ${DB}")`, ROOT_URL])
  run(['-m', 'alembic', 'upgrade', 'head'], { MIGRATION_DATABASE_URL: MIGRATION_URL })
  run(['-m', 'app.cli', 'seed', '--with-buildings'])

  const headers = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }
  const admin = `${SUPABASE}/auth/v1/admin/users`
  const { users } = (await (await fetch(`${admin}?per_page=500`, { headers })).json()) as { users: { id: string; email: string }[] }
  for (const u of users.filter((x) => [ADMIN.email, TECH.email].includes(x.email))) await fetch(`${admin}/${u.id}`, { method: 'DELETE', headers })
  await fetch(`${MAIL}/api/v1/messages`, { method: 'DELETE' })

  const created = await fetch(admin, { method: 'POST', headers, body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password, email_confirm: true }) })
  const { id } = (await created.json()) as { id: string }
  run(['-m', 'app.cli', 'bootstrap-admin', '--user-id', id, '--name', ADMIN.name])
}
