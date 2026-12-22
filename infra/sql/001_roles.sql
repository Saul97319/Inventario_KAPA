-- Rol de ejecución de la API. Ejecutar UNA vez con un rol administrador, antes de las migraciones.
-- La contraseña se asigna aparte y nunca se guarda en el repositorio:
--   psql "$ADMIN_URL" -f infra/sql/001_roles.sql
--   psql "$ADMIN_URL" -c '\password inventory_runtime'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inventory_runtime') THEN
    CREATE ROLE inventory_runtime LOGIN NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;
ALTER ROLE inventory_runtime CONNECTION LIMIT 20;
