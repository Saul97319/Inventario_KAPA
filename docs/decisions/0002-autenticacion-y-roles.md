# ADR 0002 — Autenticación con Supabase Auth, autorización en FastAPI

**Estado:** aceptada

- `AUTH_VERIFY_MODE=remote` (por defecto): cada token se valida contra `/auth/v1/user`. Detecta sesiones revocadas. `jwks` valida firma asimétrica, `iss`, `aud` y `exp` localmente: menos latencia, pero un token de sesión cerrada sigue vigente hasta expirar.
- Rol y estado provienen siempre de `inventory_app.profiles`; nunca de `user_metadata`. El perfil se lee en cada petición y se vuelve a bloquear dentro de cada transacción de inventario.
- `profiles.id` = UUID de Auth, **sin FK** hacia `auth.users`: evita dar permisos sobre el esquema `auth` al rol de la API y evita que borrar una cuenta Auth afecte el historial.
- Inicio de sesión: se audita al primer `/me` de cada `session_id` verificado (con clave de deduplicación). Los intentos **fallidos** solo los observa Supabase Auth; se consultan en sus logs y la app no finge registrarlos.
- El primer administrador se crea con `python -m app.cli bootstrap-admin`, que exige una cuenta Auth existente y se niega si ya hay un ADMIN activo.
