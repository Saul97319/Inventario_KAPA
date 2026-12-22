# Despliegue

> No uses datos institucionales reales hasta tener la autorización del responsable de infraestructura y seguridad.

## 1. Proyecto Supabase

1. Crea un proyecto **distinto** para pruebas y otro para producción.
2. Authentication → Sign In / Providers:
   - **Email: activado.** Si se desactiva, nadie puede iniciar sesión.
   - **Allow new users to sign up: desactivado.** Las invitaciones siguen funcionando.
   - Longitud mínima de contraseña: 10 o más.
3. Authentication → URL Configuration: *Site URL* `https://TU-DOMINIO` y, en *Redirect URLs*, `https://TU-DOMINIO/establecer-contrasena`.
4. Authentication → SMTP: configura un servidor propio. El correo integrado de Supabase es solo para pruebas y tiene límites muy bajos.
5. Data API → *Exposed schemas*: comprueba que `inventory_app` **no** aparezca.
6. Descarga el certificado de la base (Database → SSL) para usar `sslmode=verify-full`.

## 2. Base de datos

Revisa los scripts antes de ejecutarlos y haz un respaldo si el proyecto ya tiene datos.

```bash
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -f infra/sql/001_roles.sql
psql "$ADMIN_URL" -c '\password inventory_runtime'
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -f infra/sql/002_storage.sql

cd backend
MIGRATION_DATABASE_URL="$ADMIN_URL" alembic upgrade head
python -m app.cli seed                     # modelos y almacén; añade --with-buildings tras validarlos
python -m app.cli bootstrap-admin --user-id UUID --name "Nombre"
```

- `MIGRATION_DATABASE_URL` no debe existir en el servidor de la aplicación.
- **Conexión:** la conexión directa de Supabase usa IPv6 salvo que contrates IPv4. Si el servidor solo tiene IPv4, usa el *Session pooler* (puerto 5432, usuario `inventory_runtime.REFERENCIA`). No uses el *Transaction pooler* (6543): la API fija tiempos límite por sesión.
- **Revertir una migración:** en desarrollo, `alembic downgrade -1`. En producción, respaldo y migración compensatoria; el `downgrade` de la inicial borra todo.

## 3. Aplicación

En `backend/.env.production` (permisos restringidos o gestor de secretos) usa `APP_ENV=production`. La API no arranca si falta TLS verificado hacia la base o `https` en las URLs. Monta el certificado de la base en el contenedor e indícalo en `sslrootcert`.

```bash
cp deploy.env.example .env.deploy      # dominio y valores públicos
docker compose --env-file .env.deploy up -d --build
curl https://TU-DOMINIO/healthz
```

Las migraciones nunca se ejecutan al arrancar. `/readyz` comprueba la base y solo es accesible dentro de la red de contenedores.

## 4. HTTPS y teléfonos

La cámara exige un contexto seguro: `http://192.168.x.x` **no** funciona, aunque `localhost` sí lo haga en la propia computadora.

- **Dominio público o DNS institucional con certificado de la institución:** lo recomendable.
- **Red local de prueba:** con un nombre interno (`inventario.home.arpa`, `inventario.internal`) o una IP, Caddy emite un certificado con su propia autoridad. Exporta la raíz e instálala en cada teléfono autorizado:

  ```bash
  docker compose --env-file .env.deploy cp web:/data/caddy/pki/authorities/local/root.crt .
  ```

  En iOS, además, actívala en Ajustes → General → Información → Configuración de confianza de certificados.
- El teléfono también debe alcanzar la URL de Supabase, porque inicia sesión directamente contra ella.

Activa `HSTS` cuando el certificado definitivo funcione. No publiques el puerto de PostgreSQL.

## 5. Respaldo y recuperación

RPO y RTO **sin definir**: los debe fijar el responsable. Propuesta inicial: RPO 24 h, RTO 8 h. Comprueba qué respaldos incluye tu plan de Supabase; no se asume ninguno.

```bash
pg_dump "$ADMIN_URL" --schema=inventory_app --format=custom --file=inventario.dump
# Restaurar SIEMPRE primero en un proyecto aislado:
psql "$PRUEBA_URL" -f infra/sql/001_roles.sql
pg_restore --dbname="$PRUEBA_URL" --no-owner inventario.dump
```

- Las cuentas de Auth y las imágenes de Storage no están en ese archivo. Si se pierde Auth, los perfiles deben vincularse con UUID nuevos.
- Cifra los respaldos: contienen nombres y correos.

Objetos de imagen huérfanos (si falló un borrado): compara `storage.objects` del bucket `catalog-images` con `inventory_app.consumables.image_object_key` y elimínalos desde el panel de Storage, no con SQL.

## 6. Lista para el piloto

- [ ] Autorización para alojar datos en Supabase
- [ ] Proyecto remoto configurado y pruebas de inicio de sesión, invitación y recuperación con correo real
- [ ] Android Chrome y Safari de iOS leen P y S de cajas reales de **ambos** tipos, con la luz del almacén
- [ ] Edificios, pisos y almacén confirmados
- [ ] Números de parte y compatibilidades verificados contra las cajas
- [ ] Roles asignados; al menos dos administradores
- [ ] Conteo inicial registrado y conciliado con el CSV
- [ ] Dos personas intentan entregar la misma caja: solo una lo logra
- [ ] Respaldo restaurado en un entorno aislado
- [ ] Retención de la bitácora y responsable técnico definidos
- [ ] Cuentas y credenciales a nombre de la institución, no de una persona
