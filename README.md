# Inventario TI

Inventario y trazabilidad, caja por caja, de tóner y unidades de imagen Lexmark. Entradas y salidas con lectura de códigos Code 128 desde la cámara del teléfono, historial por número de serie y bitácora de auditoría.

**Estado:** MVP funcional verificado en un entorno local de Supabase. **No está listo para producción**: faltan el proyecto Supabase remoto, la prueba con teléfonos y cajas reales y las autorizaciones institucionales. Detalle en [docs/progress.md](docs/progress.md).

| Documento | Contenido |
|---|---|
| [docs/specification.md](docs/specification.md) | Especificación original |
| [docs/architecture.md](docs/architecture.md) · [docs/data-model.md](docs/data-model.md) | Arquitectura, ER, estados |
| [docs/decisions/](docs/decisions/) | Decisiones (ADR) |
| [docs/api.md](docs/api.md) · [docs/openapi.json](docs/openapi.json) | Contrato de la API |
| [docs/security.md](docs/security.md) | Controles y límites conocidos |
| [docs/deployment.md](docs/deployment.md) | Supabase, HTTPS, respaldos, lista de piloto |
| [docs/test-plan.md](docs/test-plan.md) | Criterios CA-001 a CA-050 y resultados |
| [docs/user-guide.md](docs/user-guide.md) | Guía para técnicos y administradores |

## Desarrollo local

Requisitos: Python 3.12, Node 24, Docker. Los comandos son de PowerShell.

```powershell
# 1. Supabase local (Postgres, Auth, Storage y correo de prueba en http://127.0.0.1:54324)
npx supabase@latest start

# 2. Rol de la API y bucket privado (una vez)
$db = "supabase_db_inventario-ti-local"
Get-Content infra/sql/001_roles.sql | docker exec -i $db psql -U postgres
docker exec $db psql -U postgres -c "ALTER ROLE inventory_runtime PASSWORD 'solo-local'"
Get-Content infra/sql/002_storage.sql | docker exec -i $db psql -U postgres

# 3. Backend
cd backend
py -3.12 -m venv .venv
.venv\Scripts\pip install -r requirements-dev.lock
.venv\Scripts\pip install --no-deps -e .
Copy-Item .env.example .env      # completa con las claves que mostró "supabase start"
$env:MIGRATION_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
.venv\Scripts\alembic upgrade head
.venv\Scripts\python -m app.cli seed --with-buildings --with-reference
.venv\Scripts\uvicorn --factory app.main:create_app --port 8010 --reload

# 4. Frontend, en otra terminal
cd frontend
npm ci
Copy-Item .env.example .env.local   # URL y clave publicable
npm run dev                          # http://localhost:5173
```

Para el `.env` local: `DATABASE_URL=postgresql://inventory_runtime:solo-local@127.0.0.1:54322/postgres`, y añade `MIGRATION_DATABASE_URL` como arriba (la usan las pruebas E2E).

### Primer administrador

No hay contraseña ni cuenta por defecto. Crea la cuenta en Supabase Auth, copia su UUID y ejecuta:

```powershell
cd backend
.venv\Scripts\python -m app.cli bootstrap-admin --user-id UUID --name "Nombre visible"
```

El comando se niega si la cuenta no existe o si ya hay un administrador activo.

## Pruebas

```powershell
cd backend
.venv\Scripts\ruff check .; .venv\Scripts\mypy
.venv\Scripts\python -m pytest -n 4         # PostgreSQL real, base desechable por proceso
.venv\Scripts\python scripts\perf.py        # rendimiento con volumen ficticio

cd ..\frontend
npm run typecheck; npm run lint; npm test; npm run build
npm run e2e                                  # requiere el build, Chrome y Supabase local
```

Las pruebas se niegan a ejecutarse contra una base que no sea local.
