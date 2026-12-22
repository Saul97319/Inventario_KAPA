# PROMPT MAESTRO — Sistema web de inventario y trazabilidad de consumibles de impresión

## 0. Instrucción para la IA desarrolladora

Actúa como un equipo sénior de ingeniería de software compuesto por arquitecto de soluciones, desarrollador full stack, diseñador UX/UI, especialista PostgreSQL/Supabase, especialista en seguridad, QA y DevOps. Tu misión es diseñar y construir un producto real, mantenible y desplegable, no una demostración estática ni un conjunto de pantallas simuladas.

Lee íntegramente esta especificación antes de realizar cambios. Inspecciona el repositorio existente y sus instrucciones, conserva lo que funcione y no sobrescribas archivos ajenos. Si el repositorio está vacío, inicialízalo. Crea primero un plan verificable de implementación con fases, dependencias, decisiones, riesgos y criterios de aceptación; después ejecuta cada fase, valida los resultados y continúa. No te limites a explicar cómo hacerlo: genera el código, migraciones, documentación, pruebas y configuración correspondientes. Cuando una acción requiera credenciales, acceso a infraestructura o una decisión que no pueda inferirse, detente únicamente en ese punto, explica qué falta y continúa con componentes independientes. Nunca inventes secretos ni declares una integración verificada si no lo está.

Esta especificación es la fuente de verdad inicial del proyecto. Registra decisiones técnicas adicionales en documentos ADR, no añadas módulos de negocio fuera del alcance y no sustituyas tecnologías acordadas sin explicar la razón. Mantén un archivo de estado del proyecto y una lista de tareas con criterios de terminación, para poder continuar en nuevas sesiones de IA sin perder contexto.

## 1. Contexto, finalidad y alcance

El software será utilizado por técnicos de servicios informáticos que reciben, almacenan y entregan consumibles Lexmark para impresoras de un entorno institucional con varios edificios. El proceso actual necesita identificar cada caja individualmente, conocer cuántas unidades ingresan y salen, consultar las existencias reales y determinar quién realizó cada operación, cuándo y cuál fue su destino.

Nombre provisional: **Inventario TI**. Configúralo de modo que pueda cambiarse sin reescribir la aplicación. La marca visual debe ser original, profesional y neutral; no uses logotipos institucionales ni de terceros sin autorización.

### 1.1 Alcance obligatorio del MVP

- Inicio de sesión individual, cierre de sesión, recuperación de contraseña, perfil de usuario, administración de cuentas y roles.
- Catálogo de consumibles con dos categorías: TÓNER y UNIDAD DE IMAGEN. Ambas son parte de esta primera versión.
- Catálogo de modelos de impresora y compatibilidad de consumibles con uno o varios modelos.
- Catálogo de edificios, pisos/áreas configurables y almacén principal.
- Registro físico individual de cada cartucho de tóner y cada unidad de imagen, usando número de parte y número de serie.
- Lector de códigos de barras Code 128 en vivo desde la cámara de un teléfono, sin tomar fotografías. Como alternativa: captura manual y lectores físicos que emulan teclado.
- Entradas de inventario individuales y por lote, salidas individuales y por lote, devoluciones, correcciones controladas y conteo inicial.
- Consulta de existencias por producto, categoría, compatibilidad, ubicación y estado, con búsqueda por número de parte o serie.
- Historial de movimientos y ficha de trazabilidad por unidad.
- Bitácora de auditoría confiable, consultable por administrador y asociada con las cuentas individuales.
- Indicadores, alertas de bajo stock, reportes básicos y exportación CSV.
- Fotografías de referencia de los empaques, interfaz responsiva y accesible, mensajes de confirmación, estados de carga, errores claros y diálogos para operaciones importantes.
- Persistencia real en PostgreSQL de Supabase; autenticación real mediante Supabase Auth; contenedores opcionales para la aplicación, no para reemplazar la base remota en producción.

### 1.2 Explícitamente fuera de alcance

No implementes inventario de impresoras físicas, alta de activos patrimoniales, tickets completos de soporte, mantenimiento, telemetría SNMP, conteo de páginas de impresoras, gestión de proveedores o compras, facturación, predicciones avanzadas, aplicación móvil nativa, modo offline con sincronización, ni microservicios. No construyas pantallas ficticias de esas funciones.

Sí debes preparar el diseño para que posteriormente sea posible añadir una entidad de impresora física relacionada con su modelo, ubicación y eventos de instalación/consumo de estas unidades, reutilizando usuarios, catálogos y auditoría. En el MVP únicamente administramos el catálogo de **modelos**, no impresoras individuales. Registrar una salida significa una entrega desde el almacén, no una instalación verificada en un equipo.

## 2. Hechos del dominio y formato de escaneo

Modelos Lexmark inicialmente manejados: MX632, MS632 y MX822. Configúralos como catálogo editable (no valores hardcodeados en componentes). Puede coexistir más de un número de parte para el mismo modelo y una referencia puede ser compatible con varios modelos. No dupliques stock por compatibilidad.

Las cajas de los tóner y unidades de imagen tienen etiquetas de estructura idéntica reportada por el usuario. En una fotografía real se decodificaron exitosamente ambos códigos de barras con ZBar y se verificó que ambos son **Code 128**:

| Ubicación en etiqueta | Valor bruto decodificado | Interpretación | Valor de negocio |
|---|---|---|---|
| Superior | P66S4X00 | Prefijo P: part number | 66S4X00 |
| Inferior | SCAB261634C83 | Prefijo S: serial number | CAB261634C83 |

Los paréntesis de (P) y (S) son texto impreso, no caracteres incluidos en el resultado de ese escaneo. El número de parte identifica el producto; el número de serie identifica la unidad física. El número de parte puede repetirse entre cajas, pero el mismo número de serie no debe representar dos unidades diferentes. Los números de serie y parte son cadenas, jamás enteros: conserva ceros iniciales. El prefijo de tipo no debe formar parte del valor normalizado. Conserva el dato bruto en el registro de captura de la unidad o movimiento para trazabilidad cuando provenga de un escaneo. Evita guardar imágenes de la etiqueta o video de la cámara.

El P/N 66S4X00 es una referencia real de tóner retornable Lexmark con rendimiento nominal 31.000 páginas, compatible con MS632 y MX632 (también MS631, fuera de los modelos de trabajo actuales). Se puede usar como ejemplo del catálogo, no como evidencia de existencias disponibles. No asumas cuáles son los números de parte de los demás productos: el administrador los registrará verificando las cajas y la documentación. No inventes números de serie reales, stock, etiquetas o compatibilidades. Los datos de demostración deben ser claramente ficticios y solo existir en entornos de desarrollo.

Reglas del parser:
1. Recortar espacios exteriores y finales de línea. Mantener tanto el valor bruto como la representación normalizada.
2. En modo escaneo, verificar que el formato detectado sea Code 128 (si la biblioteca lo informa) y que el valor tenga el prefijo P o S seguido de un contenido alfanumérico no vacío. Usar normalización a mayúsculas para estas etiquetas Lexmark; no eliminar ceros, ni espacios interiores o caracteres inesperados silenciosamente. Definir límites razonables y configurables (ej. contenido 1–64 caracteres alfanuméricos), no fijar una longitud exacta a partir de una sola muestra.
3. P identifica un número de parte; S un número de serie. Rechazar códigos desconocidos, vacíos, inválidos o inesperados en el paso actual con instrucción clara, sin modificar stock.
4. En captura manual, tener campos separados para P/N y S/N, admitir el valor ya normalizado; no retirar la P o S inicial de un valor normalizado automáticamente. Si se admite pegar un código bruto, que sea mediante modo explícito. Validar exactamente lo mismo en frontend y backend; el backend es autoridad.
5. Un código P nunca es suficiente para entregar una unidad física. Un código S nunca determina por sí solo qué producto es una unidad nueva; debe estar asociado a un producto seleccionado y verificado.
6. Reconocer el prefijo no demuestra autenticidad física ni compatibilidad: mostrar información de catálogo y pedir confirmación humana.
7. Verificar con varias cajas reales de ambos tipos en pruebas de aceptación, pues el comportamiento observado en una etiqueta no garantiza todos los casos.

## 3. Arquitectura y stack técnico

Implementa un monolito modular, con frontend web SPA y backend API REST. Nada de microservicios ni complejidad innecesaria.

- Frontend: React, TypeScript estricto, Vite, HTML semántico, Tailwind CSS; React Router; TanStack Query para estado remoto, caché e invalidación; React Hook Form y Zod para formularios; librería de componentes accesibles (por ejemplo Radix UI/shadcn o equivalente), iconos Lucide; gráficas responsivas con Recharts o equivalente. No dependas de fuentes o recursos externos para elementos críticos.
- Backend: Python 3 en versión estable compatible con dependencias, FastAPI, Pydantic, SQLAlchemy 2, driver psycopg3 y Alembic. Define una única estrategia síncrona o asíncrona coherente; para el MVP puede usarse SQLAlchemy síncrono y endpoints síncronos, sin bloquear un event loop desde funciones async. Usa interfaces de servicios, repositorios cuando aporten valor, dependencias de autenticación y autorización, y separación entre esquemas API, dominio y ORM.
- Base de datos: PostgreSQL administrado en Supabase. No SQLite en producción ni para pruebas de integridad que requieran comportamiento PostgreSQL.
- Auth: Supabase Auth, correo y contraseña, registro público deshabilitado, cuentas creadas o invitadas por administrador. Cliente Supabase JS únicamente para autenticación; las operaciones de negocio pasan por FastAPI.
- Almacenamiento de imágenes: Supabase Storage en bucket privado, administrado mediante API, acceso por URL firmada de duración limitada o proxy autorizado; usar una imagen placeholder original si falta foto. No guardar binarios en tablas PostgreSQL.
- Escaneo: @zxing/browser y @zxing/library en versiones compatibles; lector multiformato limitado a Code 128 cuando sea posible. Acceso por MediaDevices/getUserMedia. No OCR, IA generativa o servicios de terceros para leer etiquetas. Evitar depender exclusivamente de BarcodeDetector nativo porque su compatibilidad no es universal.
- Infraestructura: Dockerfile multi-stage para frontend compilado, contenedor de API, Docker Compose para orquestación local/despliegue, reverse proxy con HTTPS y mismo origen para /api si es viable. La base de producción queda en Supabase. No incluyas un postgres productivo en Compose; solo se admite un PostgreSQL aislado para pruebas locales.
- Pruebas: pytest para backend, PostgreSQL desechable o proyecto Supabase de pruebas, Vitest/Testing Library para frontend, Playwright para E2E y comprobaciones móviles. CI para lint, tipos, build, pruebas y migraciones en un entorno aislado.
- Git, .gitignore, .env.example sin secretos, lockfiles y dependencias fijadas. No introducir SDK o librerías que no se usen.

### 3.1 Flujo de comunicación

Navegador móvil o escritorio → Frontend React → API FastAPI → PostgreSQL Supabase. En paralelo, Supabase Auth autentica la cuenta y devuelve una sesión; React entrega a FastAPI el access token en Authorization: Bearer. El backend verifica la identidad y los permisos antes de acceder a los datos. La cámara se procesa localmente en el teléfono y solo se envían cadenas decodificadas y datos del formulario. Las imágenes de catálogo se cargan con autorización, no la transmisión de la cámara.

### 3.2 Estructura orientativa del repositorio

    /
      README.md
      .env.example
      .gitignore
      compose.yaml
      docs/
        specification.md
        architecture.md
        data-model.md
        api.md
        security.md
        deployment.md
        test-plan.md
        decisions/
        progress.md
      backend/
        pyproject.toml
        Dockerfile
        alembic.ini
        migrations/
        app/
          main.py
          core/           # configuración, errores, seguridad y logging
          db/
          modules/
            auth/
            users/
            catalog/
            locations/
            inventory/
            movements/
            audit/
            reporting/
          shared/
        tests/
      frontend/
        package.json
        Dockerfile
        src/
          app/            # rutas, proveedores, configuración
          components/     # diseño reutilizable y accesible
          features/
            auth/
            dashboard/
            catalog/
            inventory/
            movements/
            scanner/
            audit/
            users/
            locations/
            reports/
          lib/
          hooks/
          styles/
          types/
        tests/
      infra/

No crees un módulo vacío para cada posibilidad futura. Documenta el punto de extensión para printers, mantiene las interfaces de locations/compatibility/movements genéricas y añade impresoras únicamente cuando se solicite.

## 4. Seguridad, autenticación y perfiles

### 4.1 Flujo funcional

La pantalla de acceso solicita correo, contraseña, botón mostrar/ocultar contraseña, opción recuperar contraseña y botón iniciar sesión. No existe registro público. El administrador invita al compañero por su correo autorizado, registra nombre visible y rol; la invitación o alta se completa mediante flujo seguro de Supabase Auth. Si falla la creación de perfil tras una invitación, la cuenta no tendrá acceso hasta reconciliarse. No almacenes contraseñas ni implementes hashing propio en la base de negocio. No envíes contraseñas en texto plano por correo.

En inicio correcto, consulta /me para conocer el perfil activo y permisos reales. Si no hay perfil autorizado, si está inactivo o el rol no permite acceder, deniega acceso y muestra mensaje. Redirecciona al dashboard; preserva ruta solicitada solo si es una ruta interna segura. En sesión expirada, intenta renovación mediante el SDK; reintenta como máximo una vez y de forma segura; vuelve al login si no es posible. Al cerrar sesión, limpia datos personales de caché y libera cámara; confirma el cierre. Evita bucles de redirección, y no renderices información protegida mientras se resuelve la sesión. Recuperación mediante enlace y redirect URL permitido; no reveles públicamente si existe determinado correo.

### 4.2 Roles y permisos

| Operación | ADMIN | TECHNICIAN | VIEWER |
|---|---|---|---|
| Inicio, existencias, catálogo e historial | Sí | Sí | Sí |
| Escanear y consultar serie | Sí | Sí | Sí, solo lectura |
| Entrada, salida y devolución | Sí | Sí | No |
| Conteo inicial masivo, ajustes, bajas, reversión | Sí | No | No |
| Crear/editar/desactivar catálogos y ubicaciones | Sí | No | No |
| Consultar historial por unidad y responsable | Sí | Sí | Sí |
| Bitácora administrativa completa de auditoría | Sí | No | No |
| Exportar reportes operativos | Sí | Sí | No por defecto |
| Administrar usuarios/roles/estado | Sí | No | No |
| Ver/editar preferencias propias permitidas | Sí | Sí | Sí |

ADMIN = administrador; TECHNICIAN = técnico; VIEWER = consulta. Autoriza cada endpoint y acción sobre el recurso. Mostrar u ocultar un botón no es una protección. No permitas que un usuario cambie su propio rol/estado mediante metadatos, ni que el último administrador activo se desactive o pierda su rol. Conserva perfiles desactivados para trazabilidad y no borres usuarios asociados con movimientos.

El primer ADMIN se aprovisiona por procedimiento documentado de bootstrap seguro con cuenta Auth existente y UUID confirmado. No uses contraseña por defecto, email hardcodeado ni elevación automática para el primer visitante. No crees un endpoint público de bootstrap.

### 4.3 Seguridad técnica

- Verifica JWT de usuario en FastAPI con una biblioteca confiable o Auth server oficial. Opción inicial: validar el access token mediante Supabase Auth /auth/v1/user con apikey pública y Authorization Bearer; con claves asimétricas se puede validar mediante JWKS, firma, issuer, audiencia, exp y claims pertinentes. No interpretes un JWT sin verificarlo. No uses el identificador de usuario que venga en el body. Obtén sub y perfil activo del servidor. Si Auth no está disponible, falla de forma segura.
- Usa esquema privado de PostgreSQL para negocio (por ejemplo inventory_app), sin exposición en Data API y con permisos revocados a anon/authenticated. El backend es única puerta de escritura/lectura a negocio; no uses supabase.from desde React para tablas operativas. Usa roles DB mínimos para runtime y migraciones separados; el rol runtime no debe ser dueño del esquema ni disponer de DDL o acceso a auth.users innecesario. Si una tabla se expone excepcionalmente a Data API, habilita RLS y políticas mínimas; documenta cómo se preserva autorización. RLS no sustituye las reglas del backend; una conexión privilegiada puede eludirla.
- La clave publishable/anon autorizada puede estar en frontend; URL PostgreSQL, contraseñas DB, service-role/secret keys, credenciales administrativas y secrets nunca. La clave privilegiada de Auth/Storage se usa solo donde se necesite en servidor. No la uses para todas las consultas de inventario.
- Configura TLS verificado hacia Supabase, pool de conexiones acotado y timeouts. Elige direct connection o session pooler según red y documenta compatibilidad del driver/migraciones; no supongas que un transaction pooler soporta cualquier uso de sesiones/prepared statements.
- HTTPS confiable para acceso de PC y móvil, headers de seguridad, CORS de orígenes exactos sin comodines inseguros, CSP compatible con el SDK y el video, protección contra XSS e inyección SQL mediante ORM/consultas parametrizadas. Permite cámara solo al origen de la aplicación. Si se usan cookies, aplica HttpOnly/SameSite/Secure y CSRF según el diseño. No crees mecanismos inseguros de persistencia de tokens; si se usa almacenamiento del SDK SPA, minimiza XSS y evita guardar tokens adicionales.
- Rate limit en autenticación y endpoints sensibles, límites de payload/paginación y operaciones masivas, validación en backend, logs sanitizados. No mostrar trazas internas al cliente. No registrar headers Authorization, contraseñas, JWT, URLs firmadas, claves, cuerpos arbitrarios ni video.
- La app se desarrolla y prueba con datos ficticios; antes de utilizar datos institucionales reales en Supabase se requiere autorización del responsable de infraestructura y seguridad. No subir datos operativos reales a un proyecto personal sin autorización.

## 5. Modelo de datos y persistencia

Utiliza UUID como PK en entidades de negocio, claves foráneas, UNIQUE, NOT NULL, CHECK, índices y timestamptz. Genera UUID y timestamps en backend/DB, no a partir de valores manipulables por cliente. Almacena tiempo en UTC y presenta America/Mexico_City con formato es-MX y segundos visibles en auditoría. Nombres del código y BD coherentes en inglés; mensajes y UI en español. Los siguientes nombres son contrato lógico; adapta el DDL con justificación y documentación.

### 5.1 profiles

- id UUID PK, igual al UUID expedido por Supabase Auth; relación con Auth administrada de forma segura (si se usa FK, sin eliminación en cascada del historial).
- display_name (obligatorio), email (solo datos necesarios, no mostrar en pantallas que no lo requieran), role ADMIN/TECHNICIAN/VIEWER, is_active, created_at, updated_at, deactivated_at nullable.
- La fuente de identidad es Auth; la fuente de rol e inhabilitación operacional es este perfil, no user_metadata modificable.

### 5.2 printer_models

- id, brand (Lexmark inicialmente), model (MX632, MS632, MX822), description opcional, is_active, created_at, updated_at.
- UNIQUE(brand, model), comparación normalizada.
- Catálogo de modelos, sin número de serie de impresoras físicas.

### 5.3 consumable_types

- id, code: TONER o IMAGING_UNIT, display_name: Tóner o Unidad de imagen, is_active.
- Usar tabla o enum extensible mediante migración. En interfaz ofrecer solo estas categorías en el MVP.

### 5.4 consumables (catálogo de referencias)

- id, type_id FK, brand, part_number normalizado, name, description opcional, color opcional (negro si confirmado), rated_yield_pages nullable (>0), is_return_program nullable si se desconoce, minimum_stock >=0, image_object_key nullable, is_active, created_by FK, created_at, updated_at.
- UNIQUE(brand, part_number), considerando normalización. Como solo se maneja Lexmark inicialmente, búsqueda P puede ser inequívoca. No introducir campo de cantidad editable.
- Un nombre de referencia no reemplaza su P/N. Desactivar no elimina registros ni historial. No cambiar P/N de referencia con unidades vinculadas sin flujo de corrección explícito y auditable; preferir nueva referencia si se trata de otro producto.
- Imagen representativa de tipo de consumible, no fotografía obligatoria por caja. Validar extensión y contenido real JPEG/PNG/WebP, dimensiones y máximo 5 MB como valor configurable; generar nombre opaco; no aceptar SVG activos. Administrador puede reemplazarla y se audita; limpiar objetos obsoletos con procedimiento seguro.

### 5.5 consumable_compatibilities

- consumable_id FK, printer_model_id FK; clave primaria compuesta.
- Relación muchos a muchos. Un consumible puede ser compatible con MX632 y MS632 a la vez; al filtrar por los dos modelos nunca contar dos veces la misma unidad. Al elegir modelo opcional de destino en salida, verificar compatibilidad en backend.

### 5.6 locations

- id, code único y normalizado, name, type WAREHOUSE/BUILDING/FLOOR/AREA, parent_id nullable FK, is_active, created_at, updated_at.
- Un almacén principal configurable. Edificios, pisos y áreas jerárquicos; impedir ciclos y combinaciones inválidas. Semillas sugeridas, sujetas a revisión: XA, XB, XC, XD, X1, X2, X3, X4, X6. No son stock ni evidencia de cobertura actual.
- Las unidades disponibles están en el almacén; los destinos de salida se guardan como ubicación final conocida/entrega. Una salida hacia un edificio no implica almacenamiento administrado en otro almacén ni instalación en impresora. No desactivar ubicaciones con existencias activas sin resolverlas.

### 5.7 consumable_units (unidades físicas)

- id, consumable_id FK, serial_number normalizado, serial_raw nullable, part_raw nullable, capture_method CAMERA/MANUAL/KEYBOARD/IMPORT, state AVAILABLE/ISSUED/QUARANTINED/WRITTEN_OFF, current_location_id nullable FK, received_at, created_by FK, created_at, updated_at.
- UNIQUE(serial_number) en la marca única del MVP. Si se amplía a varias marcas, revisar regla explícitamente conservando identificador interno único; no asumir que un mismo S/N será reutilizable.
- Inventario inicial y recepción crean unidades; devoluciones reutilizan el mismo UUID. No volver a registrar un S/N que exista, aunque ya haya salido.
- AVAILABLE exige ubicación de almacén; ISSUED exige destino conocido; QUARANTINED no disponible aunque esté físicamente en almacén; WRITTEN_OFF no disponible. Las bajas no borran filas.
- Cada transición de estado se efectúa exclusivamente mediante el servicio de movimientos transaccional. NO implementar PATCH general de estado/cantidad/serie en unidades. Corrección excepcional de identidad: administrador, motivo, validación de unicidad, conservación del valor previo en auditoría y política explícita; para el piloto puede bloquearse toda edición de serie y resolverse mediante procedimiento administrativo documentado.

### 5.8 movements (cabecera)

- id, folio único legible generado de forma segura por DB (por ejemplo MOV-000001), movement_type OPENING/RECEIPT/ISSUE/RETURN/QUARANTINE/RELEASE/WRITE_OFF/REVERSAL, actor_id FK, actor_name_snapshot, source_location_id nullable, destination_location_id nullable, ticket_reference nullable, delivery_reference nullable, notes nullable, reason nullable o exigido según tipo, occurred_at timestamp servidor, created_at, reversal_of_id nullable FK, idempotency_key UUID, payload_hash.
- UNIQUE(actor_id, idempotency_key); si se reusa la clave con payload distinto responder 409. No asignar fecha arbitraria por frontend; si se requiere fecha de recepción documental, campo separado y permitido con validación.
- ENTRY/ISSUE no se editan ni eliminan; el movimiento inverso es otro registro. Tipo OPENING únicamente admin.
- Datos de referencia (ticket, folio de entrega) no son un sistema de tickets. No incluir información sensible sobre expedientes/personas.
- Origen y destino homogéneos por cabecera; si se reciben/entregan unidades a destinos diferentes, separar movimientos. Los tipos determinan qué ubicaciones son obligatorias. Cantidades derivadas de detalles.

### 5.9 movement_items

- id, movement_id FK, unit_id FK, from_state nullable (solo entrada inicial), to_state, from_location_id nullable, to_location_id nullable, part_number_snapshot, serial_number_snapshot, capture_method, raw_code nullable.
- UNIQUE(movement_id, unit_id). Índice unit_id, movimiento y fecha en cabecera.
- Registra estado y ubicación anterior/posterior de cada pieza. Snapshots ayudan a interpretar historial si un nombre o catálogo cambia. Movimiento confirmado necesita al menos un detalle, garantizado por servicio transaccional; no guardar cabeceras sin detalles.
- Para reversión única, índice único parcial sobre reversal_of_id para movimiento REVERSAL o mecanismo equivalente; todas las piezas deben seguir en el estado/ubicación resultante y dicho movimiento debe ser su último evento. Si no se cumple, rechazar reversión y explicar cómo corregir mediante una operación posterior válida. No revertir entrada eliminando unidad: ponerla en estado no disponible con motivo y preservar la serie.

### 5.10 audit_events (bitácora de auditoría)

- id UUID o bigint, occurred_at UTC servidor, actor_id nullable solo para eventos genuinamente anónimos/sistema, actor_name_snapshot nullable, actor_role_snapshot, action, entity_type, entity_id nullable, movement_id nullable, outcome SUCCESS/DENIED/FAILED, request_id/correlation_id, source WEB/API/SYSTEM, before_data JSONB sanitizado, after_data JSONB sanitizado, metadata JSONB limitada, message opcional generado por servidor.
- Índices por fecha+id, actor, action, entity y movement_id. Identificadores de unidad/serie en detalle cuando haga falta, sin volcar cuerpos arbitrarios.
- Append-only: permisos runtime sin UPDATE, DELETE ni TRUNCATE en esta tabla; no exponer esos métodos; lectura restringida a ADMIN por API. Si se implementa mecanismo de protección adicional (trigger), contemplar retención/backup a cargo de un rol separado y autorizado. No prometer inmutabilidad absoluta contra dueño de BD.
- Auditar operaciones de negocio y administración exitosas dentro de la misma transacción que cambia estado. Si falla la inserción de auditoría, rollback de la operación, no éxito silencioso. Intentos rechazados/fallidos: registro separado después del rollback, sin afirmar que modifica stock. Logs técnicos estructurados separados de auditoría de negocio.
- No almacenar contraseñas, tokens, secretos, video/imágenes de cámara, ni información personal innecesaria. IP/UA solo si existe justificación y autorización; por defecto no guardarlos en bitácora funcional. Definir retención y acceso con responsables antes de producción.

### 5.11 Cálculo de stock y consistencia

Fuente de existencias: contar unidades en estado AVAILABLE ubicadas en el almacén. Stock por producto = COUNT de unidades que cumplen la regla. Stock total por categoría agrupa por type_id. Nunca incrementar/decrementar un contador arbitrario proporcionado por cliente; no usar cantidad editable. El historial de movimientos mantiene trazabilidad y permite reconciliar el estado actual. Los cambios de estado y los eventos se confirman juntos.

Índices sugeridos: units(consumable_id,state,current_location_id), units(serial_number), consumables(part_number), movements(occurred_at,id), movements(actor_id,occurred_at), movement_items(unit_id), audit_events(occurred_at,id). Verificar con EXPLAIN según volumen real. Evitar N+1 y paginar. Usa una consulta agregada o vista segura; no materializar stock prematuramente. Para referencias activas sin unidades devolver cero. Bajo stock si available <= minimum_stock (mínimo configurable, cero significa alerta al agotarse). No inferir demanda desde datos ficticios.

## 6. Reglas de negocio y concurrencia

Todas las mutaciones se ejecutan en transacciones PostgreSQL atómicas. Validar permisos, perfil vigente, producto activo, ubicación activa, compatibilidad, estado actual y duplicados. Bloquear unidades afectadas mediante SELECT FOR UPDATE en orden estable de UUID para reducir deadlocks; usar restricciones únicas para resolver carreras de entradas simultáneas. Si una unidad no cumple, revertir todo el lote, devolver error contextual y no registrar cabecera ni cambios parciales. Si hay deadlock o error transitorio, reintentar de forma acotada solo cuando sea seguro; la idempotencia debe proteger contra la doble ejecución. Los lotes tienen límite configurable inicial de 100 unidades. No confiar en que deshabilitar el botón impida concurrencia.

| Operación | Estado antes | Estado después | Efecto en disponibles |
|---|---|---|---|
| OPENING / RECEIPT | No existe serie | AVAILABLE | +1 |
| ISSUE | AVAILABLE | ISSUED | -1 |
| RETURN buen estado | ISSUED | AVAILABLE | +1 |
| RETURN con duda/daño | ISSUED | QUARANTINED | 0 |
| QUARANTINE | AVAILABLE | QUARANTINED | -1 |
| RELEASE | QUARANTINED | AVAILABLE | +1 |
| WRITE_OFF | AVAILABLE o QUARANTINED | WRITTEN_OFF | -1 si antes disponible |
| REVERSAL | Depende de último movimiento | Estado válido compensatorio | Calculado por transición |

Requiere observación/motivo para devolución no disponible, cuarentena, liberación, baja, reversión y corrección. El administrador corrige diferencias mediante unidades específicas: faltantes identificados (baja), encontrados no registrados (entrada de ajuste con referencia/motivo), retornos o cuarentena. No permitir un ajuste de cantidad sin enumerar unidades. Si se detecta un sobrante sin serie legible, mantenerlo fuera de stock digital hasta identificarlo o definir un protocolo aprobado; no inventar series. No aceptar una salida de unidad ya entregada/baja. No registrar nuevas entradas para una unidad devuelta: utilizar RETURN. La reversión no borra ni sobrescribe historial. Para una entrada revertida, conserva unidad no disponible y requiere corrección administrativa explícita antes de rehabilitarla. Documenta comportamientos de edge cases y pruebas.

Cada petición de mutación tiene idempotency key generada al abrir la confirmación y reutilizada ante retry por timeout; el backend devuelve el resultado original para mismo actor/clave/payload, no duplica movimientos, y 409 si el payload cambió. Una solicitud fallida no queda marcada como éxito. Si no se conoce el resultado tras pérdida de red, consulta por clave o reintenta con la misma clave; muestra «Comprobando si la operación se registró», no afirmar error/éxito sin certeza. Múltiples usuarios viendo stock deben refrescar tras mutaciones, revalidar al enfocar y antes de confirmar; los datos vistos pueden estar desactualizados y la BD resuelve el verdadero estado.

## 7. Lector de códigos de barras en video

Este módulo es prioritario. Diseña un componente reutilizable BarcodeScanner con estados explícitos (idle, requesting, scanning, detected, validating, paused, error, closed) y un parser independiente y probado. Debe funcionar dentro de los formularios de entrada/salida/consulta, no como demo aislada.

1. El usuario pulsa «Abrir cámara». Solicita permiso desde una acción explícita; usar video facingMode ideal environment, playsInline, muted, autoplay según compatibilidad. Permite elegir dispositivo después de conceder permiso; linterna/zoom únicamente si las capacidades reales lo soportan.
2. Mostrar previsualización en vivo con retícula horizontal y mensaje «Centra un solo código de barras». Si la biblioteca decodifica toda la imagen y no realmente la zona de la retícula, no afirmar que la recorta. Para limitar físicamente ROI, implementar recorte de frames y probarlo.
3. Detectar de forma continua Code 128; evitar que un mismo fotograma dispare múltiples eventos. Tras obtener un código compatible con el paso esperado, pausar aceptación hasta confirmar/agregar o pulsar «Siguiente». Usar lock/rearm, deduplicación por serial en la cola y feedback breve; no confiar solo en debounce temporal. Un mismo número de parte sí puede repetirse para varias cajas.
4. Escaneo de entrada secuencial seguro: primero P y luego S de la misma caja; mostrar ambos y compatibilidad. Requiere confirmación antes de agregar cada pareja. Permitir «Mantener mismo producto» para recepción homogénea con indicador visible, y repetir solo S bajo supervisión del operador; el usuario debe poder cambiar P y no asociar series sin conciencia del producto. No emparejar automáticamente dos códigos procedentes de cajas distintas en un fotograma. Si en el futuro se leen ambos simultáneamente, debe validarse correspondencia física y no sustituir este flujo confiable.
5. Escaneo de salida: aceptar solo S, buscar unidad en API, mostrar producto, estado y ubicación, agregar a cola si disponible. Un P muestra «Este código identifica el tipo de consumible; escanea el número de serie inferior». No crear unidades nuevas desde salida.
6. Consulta: P abre referencia y existencias; S abre ficha de unidad. Si no existe, mostrar «No registrado» y opciones permitidas, nunca asignar datos ficticios.
7. Proveer campos manuales con validación y focus correcto; lectores USB/Bluetooth tipo teclado pueden escribir y terminar con Enter. En captura manual no eliminar prefijos ambiguos. Indicar método de captura. No disparar envío accidental de un formulario por Enter del escáner.
8. Cámara debe detenerse al cerrar modal, cambiar vista, desmontar componente, cerrar sesión, salir de escaneo o perder visibilidad según comportamiento elegido; llamar controls.stop y detener tracks del MediaStream, gestionar promesas tardías y limpiar recursos. No mantener permisos/stream abierto en segundo plano. Al cambiar cámara, liberar anterior.
9. Mostrar guía de permisos y fallback ante NotAllowedError, NotFoundError, NotReadableError, falta de HTTPS, falta de soporte, cámara ocupada, errores de conexión. No inundar logs/toasts en frames sin código; son eventos normales. La cámara debe seguir siendo útil con iluminación moderada y mostrar consejo si cuesta leer. Avisos por vibración/sonido opcionales, configurables y nunca única señal.
10. Debe poderse realizar escaneo desde móvil real por HTTPS, no desde IP LAN http esperando que funcione. Localhost en el mismo dispositivo es excepción habitual; no es lo mismo que localhost de una computadora visto desde un teléfono. Documenta cómo montar certificado confiable/proxy HTTPS o entorno de staging autorizado.

Pruebas obligatorias: Code 128 P y S de muestra (usar serie sintética en fixtures si no hay autorización), repetición de frames, P en paso S, S en paso P, producto inexistente, serial duplicado, cancelación a mitad, apilado de varias cajas, cierre cámara y error de permiso. Validar al menos Android Chrome y Safari iOS si hay dispositivos disponibles, más escritorio. Si no se dispone de hardware, automatiza parser y simulación de lector y deja explícitamente pendiente prueba física.

## 8. Flujos funcionales de operación

### 8.1 Catálogo

ADMIN pulsa «Nuevo consumible». Formulario paso simple: categoría, P/N (manual o escaneo P), nombre, marca Lexmark, descripción, rendimiento opcional, modelos compatibles (selección múltiple), stock mínimo, imagen y estado. Verifica duplicado al capturar y definitivamente en servidor. Mostrar vista previa, confirmación «¿Crear referencia?» y éxito con acceso a ficha. Producto desconocido durante entrada: técnico puede guardar el borrador y solicitar alta; ADMIN puede crear referencia mediante subflujo sin perder datos, con confirmación separada. No autocrear por escaneo. Editar nombre, descripción, mínimo, imagen y compatibilidades audita antes/después; mostrar impacto si ya se usó. Desactivar lógico con advertencia, no ocultar el histórico ni dejar inaccesibles las unidades existentes; bloquear nuevas recepciones, permitir salida válida de unidades disponibles del catálogo desactivado con advertencia explícita o exigir reactivación por admin, elige política y documéntala (preferencia: permitir salida para agotar existencias). Desactivar modelo/ubicación solo si no rompe operación.

### 8.2 Entrada y conteo inicial

Pasos: (1) seleccionar almacén y referencia de entrega opcional; (2) capturar referencia P y serie S; (3) visualizar ficha y agregar unidad a cola; (4) repetir; (5) revisar lista con imagen, P/N, serie, categoría, cantidad agrupada y alertas; (6) diálogo de confirmación «Registrar entrada de N unidades» con destino y responsable; (7) enviar API con clave idempotente; (8) éxito, folio, fecha, cantidad y acceso a historial. Cero cambios permanentes antes de confirmación, eliminar de cola no elimina BD. Entrada inicial es mismo flujo con tipo OPENING, solo ADMIN; exportar listado para conciliar conteo inicial. No sembrar existencias reales automáticamente. En operación de 30 piezas solo un movimiento con 30 detalles. Si se detecta duplicado en cola o en DB, identificar cuál; no registrar ni duplicar. Al cancelar borrador no alterar stock; advertencia si hay cambios no guardados.

### 8.3 Salida/consumo

Pasos: (1) seleccionar destino edificio/piso/área con selector jerárquico, motivo/ticket de referencia opcional según configuración (por defecto pedir motivo y permitir ticket vacío), modelo de impresora receptor opcional sin inventario físico; (2) escanear S; (3) consultar unidad y verificar AVAILABLE, mostrar nombre/parte/serie/imagen, compatibilidad; (4) agregar a cola, repetir; (5) resumen con destino, unidades, referencias y existencia estimada antes/después (marcar estimación); (6) confirmar «Entregar N unidades a X»; (7) servidor valida y actualiza en una sola transacción; (8) mostrar folio y éxito. Si el modelo opcional no es compatible, rechazar; si no está seleccionado, permitir entrega indicando que no se verificó impresora. No afirmar instalación ni uso físico real. Si se registra salida duplicada o unidad no encontrada, mostrar estado y última operación según permisos. Si otra persona acaba de entregar la unidad, devolver 409 y permitir retirar de cola y revisar. No restar hasta que el servidor confirme.

### 8.4 Devoluciones y correcciones

RETURN busca S de unidad ISSUED, muestra historial y destino anterior, pide almacén receptor, motivo y condición (apta/disponible o cuarentena); registra el mismo UUID. Administrador gestiona cuarentena, liberación y baja por serie y motivo. Las correcciones y reversión requieren resumen de antes/después, confirmación reforzada y validación del servidor, y queda registro enlazado al movimiento original. No implementar borrado físico. Ninguna vista modifica un registro histórico.

### 8.5 Historial de unidad y movimientos

Desde cualquier serie, abrir ficha con producto, número de parte, serie, categoría, estado, ubicación actual, fecha de alta, responsable y línea cronológica de eventos (entró, salió, regresó, cuarentena, baja si aplica). Cada evento muestra folio, fecha/hora y responsable; enlazar a detalle de movimiento y, según rol, bitácora. Historial general paginado y ordenado por fecha descendente, filtros por tipo, usuario, categoría, P/N, S/N, rango de fecha y edificio. Detalle muestra cabecera, todos los detalles, referencias, observaciones y cambios. Exporta CSV respetando filtros y permisos; protege contra inyección de fórmulas CSV (campos textuales con prefijos peligrosos), usa UTF-8 y formato es-MX apropiado; limita exportaciones grandes o genera por lotes. No mostrar IDs internos como título de UI.

## 9. Bitácora de auditoría: requisitos específicos

No confundir historial de stock con auditoría. El historial explica movimientos de unidades; auditoría explica quién hizo qué, cuándo, sobre qué entidad y con qué resultado. El administrador puede investigar cambios sin confiar en mensajes del navegador.

Eventos mínimos: AUTH_LOGIN_SUCCESS y AUTH_LOGIN_FAILED si se dispone de evento verificable de Supabase Auth; AUTH_LOGOUT (solicitud explícita registrada por backend cuando la sesión aún es válida, sin afirmar que todos los cierres de pestaña son logout); ACCESS_DENIED; USER_INVITED/ROLE_CHANGED/USER_ACTIVATED/USER_DEACTIVATED; CATALOG_CREATED/UPDATED/DEACTIVATED; COMPATIBILITY_CHANGED; LOCATION_CREATED/UPDATED/DEACTIVATED; RECEIPT_CONFIRMED, OPENING_CONFIRMED, ISSUE_CONFIRMED, RETURN_CONFIRMED, QUARANTINE_CONFIRMED, RELEASE_CONFIRMED, WRITE_OFF_CONFIRMED, MOVEMENT_REVERSED; MOVEMENT_REJECTED; IMAGE_CHANGED; REPORT_EXPORTED y AUDIT_EXPORTED. Opcional auditar consultas sensibles, no registrar cada render, hover o fotograma de cámara. Si Supabase Auth emite logs en su propio sistema, documenta acceso/retención y método de integración autorizado. Para login directo del cliente, el backend puede registrar una sesión verificada al primer /me (deduplicar por sesión cuando sea viable), no fingir observación de intentos de login fallidos que solo ve Auth; no confiar en una notificación cliente como evidencia de autenticación. Los errores no deben almacenar credenciales ni enumerar usuarios.

Vista «Bitácora de actividad», accesible solo ADMIN:
- Tabla con hora precisa, usuario/responsable, acción traducida, entidad/folio, resultado, breve resumen. Filtros por intervalo, actor, tipo, entidad, resultado y búsqueda por folio/serie; paginación cursor o estable.
- Drawer o modal de detalle: ID de evento, correlación, entidad, movimiento relacionado, datos anteriores y posteriores permitidos, motivo y metadatos relevantes. No exponer JSON crudo sin sanitizar; representar diferencias legibles.
- Badges de estado y colores con iconos/texto. Mostrar «Sin eventos para estos filtros» y opción limpiar filtros.
- Exportación autorizada con auditoría de la propia exportación. Mantener orden, límites y zona horaria. No permitir editar, borrar o marcar eventos como inexistentes.
- Ejemplo ilustrativo: «21/12/2026 10:32:18 — Técnico A — Registró entrada de 3 tóners — MOV-000042 — Éxito» con detalle por unidades. «10:46:02 — Técnico B — Entregó 1 unidad de imagen al edificio X1 — MOV-000043 — Éxito». No sembrar estos registros en producción.
- Para cada mutación probar que actor autenticado y timestamp provienen del servidor; un cliente que falsifica actor_id en el body no debe cambiar el responsable. Registrar solo datos de antes/después necesarios.

## 10. API REST y contrato inicial

Versiona /api/v1. Documentación OpenAPI generada y ejemplos. Endpoints orientativos:
- GET /healthz (liveness sin datos sensibles), GET /readyz (readiness con comprobación DB no sensible, restringible).
- GET /me; PATCH /me/preferences (solo campos permitidos).
- GET /users; POST /users/invite; PATCH /users/{id}/role; PATCH /users/{id}/status.
- GET/POST /printer-models; PATCH /printer-models/{id}.
- GET /consumable-types.
- GET/POST /consumables; GET/PATCH /consumables/{id}; POST /consumables/{id}/image; DELETE /consumables/{id}/image (solo imagen).
- GET/POST /locations; PATCH /locations/{id}.
- GET /inventory/summary; GET /inventory/units; GET /inventory/units/{id}; GET /inventory/units/by-serial/{serial}.
- POST /barcodes/resolve (modo explícito P/S o RAW; para consulta; no muta). Alternativamente resolver mediante endpoints de búsqueda normalizados si no duplica lógica.
- POST /movements/receipts; POST /movements/opening; POST /movements/issues; POST /movements/returns; POST /movements/quarantine; POST /movements/release; POST /movements/write-off; POST /movements/{id}/reverse.
- GET /movements; GET /movements/{id}; GET /movements/by-idempotency-key/{key} (solo actor autorizado/ADMIN).
- GET /audit/events; GET /audit/events/{id}; GET /audit/export.
- GET /reports/dashboard; GET /reports/inventory.csv; GET /reports/movements.csv.

Cada elemento de recepción incluye product_id o referencia inequívoca validada, serial_number, opcional raw P/S conforme a método de captura, capture_method; cada salida incluye unit_id obtenido de consulta y, si se envía serie, verificar coincidencia; cabecera común incluye ubicación, referencias, notas, modelo destino opcional cuando proceda. Idempotency-Key como header UUID. No aceptar stock, actor_id, created_at o role en entradas generales. No confiar en estado prevalidado en frontend. Responses tipadas; devolver folio, identificador, fecha, cantidades por referencia y estados confirmados. Paginación con límite por defecto 25/50 y máximo configurable, filtros bien definidos, orden estable y límites de búsqueda.

Códigos: 200 lectura/resultado idempotente, 201 nueva creación, 400 solicitud inválida, 401 no autenticado, 403 falta permiso/perfil inactivo, 404 recurso inexistente (sin fuga de datos), 409 conflicto de estado/duplicado/idempotencia, 422 validación de campos, 429 rate limit, 503 dependencia temporalmente indisponible, 500 fallo interno genérico. Unificar error envelope: {code, message, field_errors?, details_seguros?, request_id}. Ejemplos de code: SERIAL_ALREADY_EXISTS, UNIT_NOT_AVAILABLE, PRODUCT_NOT_FOUND, INVALID_BARCODE, INCOMPATIBLE_PRINTER_MODEL, IDEMPOTENCY_CONFLICT, FORBIDDEN, STORAGE_UNAVAILABLE. Mapear errores a mensajes claros en español; nunca enviar stack traces, SQL o secretos.

## 11. UX/UI: dirección visual y experiencia

Construye una plataforma que se sienta como un producto SaaS profesional, moderno y original: atractiva incluso cuando no tiene inventario, sin sacrificar rapidez de operación. Evita estética de plantilla genérica, saturación, neones, gradientes excesivos, texturas de fondo que dañen legibilidad y dashboards llenos de información ornamental. El trabajo de un técnico es rápido y repetitivo: prioriza legibilidad, escaneo, confirmación y datos.

Identidad sugerida configurable: paleta clara de fondos gris muy suave #F5F7FA, superficies blancas, texto principal #142238, primario azul petróleo/azul #1D4ED8, acento turquesa #0E7490, éxito verde #15803D, advertencia ámbar #A16207, error rojo #B91C1C. Usa tokens de diseño (paleta, tipografía, bordes, sombras, radios, espaciado, estados) centralizados y verifica contraste WCAG AA. No usar únicamente color. Tipografía sans-serif profesional (por ejemplo Inter local o sistema), numerales tabulares para métricas, códigos monoespaciados legibles, tamaños fluidos sin texto minúsculo. Bordes suaves, sombras discretas, tarjetas con jerarquía explícita. Iconografía Lucide coherente, no emojis como iconos principales, etiquetas claras junto a iconos desconocidos. Tema claro como prioridad; oscuro opcional solo si todas las pantallas y contraste están bien probados.

### 11.1 Layout responsivo

Desktop: sidebar de navegación expandible, marca arriba, grupos de módulos sin redundancia, sección inferior de usuario y cerrar sesión; topbar con título, breadcrumbs solo cuando aporten navegación, búsqueda global (P/N o S/N), acciones contextuales y perfil. Contenido con espacios 24–32 px, ancho fluido, tarjetas y tablas con columnas legibles. En tablet colapsar sidebar. En móvil de 360–430 px, menú compacto/drawer, cabecera simple, acciones primarias fáciles de alcanzar, navegación inferior opcional (Inicio, Inventario, Escanear, Movimientos, Más) sin duplicar acciones innecesarias. Tablas se convierten en tarjetas/listas con campos principales, o scroll horizontal etiquetado cuando la tabla sea indispensable; no provocar scroll horizontal de página. Formularios una columna y acciones sticky sin ocultar campos/teclado; cámara en modal/pantalla completa según tamaño. Objetivos táctiles mínimo aproximado 44x44 px, soporte orientación vertical, teclado y screen reader. Probar 360, 390, 768, 1024 y 1440 px.

### 11.2 Pantallas

LOGIN: identidad neutral, imagen/ilustración original de impresión/almacén opcional, formulario enfocado, correo, contraseña, mostrar/ocultar, recuperar, estado de envío, error genérico y redirección. No mostrar métricas internas antes de autenticación.

DASHBOARD: saludo breve/fecha si aporta, acciones «Registrar entrada» y «Registrar salida», «Escanear». KPI de unidades disponibles de tóner, unidades de imagen, entradas y salidas del período seleccionado (etiquetar unidades vs movimientos), referencias agotadas/bajo mínimo. Gráfico de entradas/salidas por día o semana con rango, no inventar históricos; barras de stock por referencia/categoría; lista de movimientos recientes con destino/actor/folio y alertas bajo stock ordenadas por urgencia. Si hay cero datos, mostrar cifras 0 y guía de primer registro; si hay error no mostrar cero falso. Las sumas no duplican stock por compatibilidad.

INVENTARIO: vista por referencias con imagen, nombre, P/N, tipo, compatibles como chips, disponibilidad, mínimo y estado de stock. Toggle tabla/tarjetas si aporta valor. Filtros: categoría, modelos, disponibilidad, búsqueda parte/nombre/serie y estado activo; chips de filtros, reset, paginación y contadores. Ficha de referencia: imagen, atributos, stock, desglose por estado, lista paginada de unidades, últimas entradas/salidas y acciones permitidas. Ficha de serie con timeline. No confundir cantidad disponible y total histórico.

ENTRADA Y SALIDA: wizard visual con pasos claros y contador de unidades; panel cámara/manualmente, estado esperado P o S, tarjeta producto, lista de cola con quitar/editar antes de confirmar, tabla-resumen, destino/observaciones, botón confirmar visible, cancelar con protección de borrador. Para móvil mantener cámara suficientemente grande y lista resumida expandible; no introducir modal sobre modal; usar una secuencia clara. Al detectar código mostrar check, valor y siguiente paso, no marcar «registrado» todavía. Distinguir «Detectado», «Validado», «Agregado al borrador» y «Guardado en inventario».

HISTORIAL: filtros, timeline o tabla, insignias Entrada/Salida/Devolución/Ajuste con iconos y texto, acciones abrir detalle y exportar. Detalle con folio, fecha, actor, origen/destino, cantidad y unidades, estado histórico, reversión relacionada. La cantidad de una salida se muestra con signo o etiqueta solo si refleja su efecto real.

BITÁCORA: diferenciada del historial, con filtros avanzados y detalle legible, administración exclusivamente; evitar mostrar datos sensibles. USUARIOS: avatar por iniciales, nombre, rol, estado, búsqueda, invitación, cambio de rol/estado mediante diálogo; mostrar permisos antes de confirmar. CATÁLOGOS Y UBICACIONES: mantenimiento organizado, selector múltiple de compatibilidad, árbol de ubicaciones, botón nuevo y estado activo. REPORTES: rango de fecha, métricas definidas, filtros, CSV. PERFIL: nombre/correo, rol, preferencias de escaneo/tema si implementado, recuperación o cambio de contraseña mediante Auth.

### 11.3 Componentes y feedback

Componentes reutilizables: AppShell, Sidebar, Header, Button, IconButton, TextInput, Select/Combobox, MultiSelect, Badge, DataTable, Pagination, EmptyState, ErrorState, Skeleton, MetricCard, ProductCard, UnitStatus, BarcodeScanner, ScanQueue, Stepper, Dialog/AlertDialog, Drawer, Toast, Timeline, DateRangeFilter y ConfirmAction. No implementar controles inertes; los botones deben hacer lo que anuncian.

Para toda mutación significativa (crear/editar catálogo, confirmar movimiento, devolución, ajuste, cambio de rol, desactivar, borrar foto) presenta ventana de confirmación con verbo preciso y resumen concreto: «¿Registrar entrada de 12 unidades al almacén principal?», «¿Entregar 3 consumibles al edificio X2?», «¿Desactivar esta cuenta? No podrá ingresar». Botón cancelar, botón acción específico, restaurar focus al cerrar y permitir Escape salvo mientras la operación esté en curso. Acción irreversible/destructiva requiere motivo y estilo danger, sin confirmaciones genéricas engañosas. No exigir modal por cada foco, filtro o lectura automática; feedback inmediato de cada escaneo y confirmación de cada operación que realmente modifica datos. Al cerrar un borrador con cambios, confirmar descarte.

Después de confirmar, deshabilitar submit y mostrar spinner/mensaje «Registrando…». No volver a enviar por doble clic. Toast de éxito solamente tras commit confirmado, con folio y enlace de detalle. Error persistente junto al campo/formulario, instrucciones de recuperación y retry seguro, no solo toast efímero. Mostrar estado 401/403, 404, conflicto, timeout, sin conexión y 503 de forma útil. Mantener borrador en memoria al fallar, sin guardar datos sensibles en disco por defecto. Los estados loading, empty, error, success, no permission y disabled deben existir en todas las pantallas relevantes. Las animaciones son rápidas (150–250 ms), sutiles, respetan prefers-reduced-motion y nunca retrasan escaneo o acción. Diálogos accesibles con focus trap, nombres accesibles, aria-live para resultado de escaneo y mensajes, contraste AA. Todo texto, fechas, unidades y validaciones en español de México.

## 12. Requisitos no funcionales y operación

- Rendimiento: objetivo inicial p95 <= 2 s para consultas comunes desde red normal con un volumen de referencia de 10.000 unidades, 100.000 detalles/eventos y 10 usuarios concurrentes; cifras de diseño a medir, no promesas. Excluir latencia del dispositivo de la métrica de servidor y reportar tiempo end-to-end por separado. Evitar consultas de todas las filas; agregar, indexar, paginar y cachear lecturas con invalidación.
- Usabilidad: operación habitual de entrada/salida realizable sin teclado físico; navegación simple, botones táctiles, mensajes útiles. Escaneo sin subir fotos.
- Integridad: cero unidades duplicadas, stock negativo, salidas dobles o cambios sin movimiento confirmado/auditoría. Toda mutación válida conserva esas invariantes.
- Confiabilidad: rollback ante error, idempotencia ante timeout/retry, disponibilidad explícitamente comunicada; sin falsa sincronización offline. Si no hay red, permitir conservar borrador solo en sesión actual, impedir confirmación hasta recuperar conexión. No mostrar éxito local.
- Accesibilidad: WCAG AA como objetivo, navegación teclado, focus, lectores, contraste y texto alternativo; no esconder información crítica bajo hover.
- Compatibilidad: versiones estables de Android Chrome, Safari móvil y navegadores de escritorio modernos; documentar matriz real probada. Si navegador no permite cámara, captura manual sigue operativa.
- Observabilidad: logs técnicos JSON con nivel, servicio, request_id y latencia, sin datos sensibles; métricas de errores y disponibilidad, no incluir tokens. Rotación y retención definidas por operación institucional. No confundir log técnico con bitácora.
- Configuración: separar dev, test/staging y producción. No usar misma base para pruebas destructivas; seed de demostración explícitamente opt-in. Restaurar respaldos debe probarse en entorno aislado. Documentar plan/periodicidad de respaldos según disponibilidad del plan Supabase, exportación lógica de negocio cuando proceda y recuperación de Storage/Auth conforme a herramientas autorizadas; no afirmar capacidad de backup o SLA sin comprobar plan. Proponer al responsable RPO y RTO y confirmar antes de producción.
- Reutilización: no diseñar tablas independientes de workflow por cada categoría. Tóner y unidad de imagen comparten catálogo, escaneo, unidades y movimientos; solo cambian atributos y tipo.
- Internacionalización: UI español de México, fácil centralizar strings. Usar UTC internamente, timestamps sin ambigüedad en API ISO 8601 y fechas en America/Mexico_City.
- Privacidad y propiedad: acceso restringido a usuarios invitados, datos mínimos, sin exponer direcciones institucionales detalladas a servicios externos no autorizados, sin fotografías que revelen usuarios o documentos. Repositorio privado autorizado. Transferir operación, cuentas, credenciales y documentación a responsables autorizados; no depender de una cuenta personal para producción.
- Mantener documentación de configuración, cambios, decisiones, migraciones y dependencia. Antes de hacer un cambio destructivo de esquema o despliegue en un proyecto real, obtener aprobación y respaldo.

## 13. Entorno, variables y despliegue

El administrador del proyecto dispone de una cuenta Supabase; la credencial y la URL exactas las proporcionará cuando corresponda. No solicitar secretos en texto del prompt ni commitearlos. Crear .env.example para backend y frontend, con placeholders obvios. Ejemplos de variables (ajustar nombres finales de forma consistente):
- Backend: APP_ENV, DATABASE_URL, MIGRATION_DATABASE_URL (solo entorno de migración), SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY (solo funciones privilegiadas, si se necesita), SUPABASE_STORAGE_BUCKET, ALLOWED_ORIGINS, APP_BASE_URL, APP_TIMEZONE, LOG_LEVEL, MAX_BATCH_SIZE, REQUEST_TIMEOUT_SECONDS.
- Frontend: VITE_API_BASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY; únicamente variables aptas para exposición pública.
- Nunca incluir DATABASE_URL ni secret key bajo prefijo VITE_. Validar toda configuración al iniciar y explicar faltantes sin imprimir valores sensibles. Docker secrets o gestor de secretos autorizado para producción.

Documentar pasos reproducibles:
1. Clonar, instalar versiones soportadas, copiar .env.example y configurar credenciales en archivo ignorado.
2. Crear proyecto de desarrollo Supabase y activar email/password, deshabilitar registro público, configurar URLs de redirección de invitación y recuperación, revisar plantillas de correo y correo saliente conforme al plan; usar datos ficticios.
3. Crear roles mínimos DB, esquema privado, bucket privado y configuración de acceso con SQL/scripts revisados, sin desplegar en proyecto real automáticamente. Alembic es única fuente de migraciones de esquema de negocio. No ejecutar create_all en producción. Mantener migraciones reproducibles, probar upgrade desde cero y desde versión anterior; documentar reversión o migración compensatoria.
4. Ejecutar migraciones únicamente con credencial apropiada, seed idempotente de categorías y modelos, opcional edificios sugeridos tras validación. Referencia 66S4X00 puede crearse como catálogo verificado sin stock, con compatibilidad MX632/MS632. No usar serie real de la foto en datos de demo. Crear cuenta administrador por bootstrap seguro.
5. Levantar API y frontend con comandos locales exactos, Docker Compose con healthchecks donde proceda. El contenedor backend no contiene archivos secretos ni ejecuta migraciones destructivas en cada arranque.
6. Configurar HTTPS confiable, reverse proxy, origen permitido y ruta /api. Para probar con teléfono, ambos dispositivos deben tener acceso de red autorizado; usar staging HTTPS o proxy local con certificado confiable. No abrir puerto de PostgreSQL ni publicar indiscriminadamente el servidor institucional. Restringir Swagger/docs y endpoints admin de producción cuando sea necesario.
7. Verificar conexión DB remota y autenticación, login, recuperación, carga de imágenes, flujo de cámara por HTTPS, permisos, migraciones, pruebas E2E y backups. Registrar qué se probó y dónde.
8. Despliegue real únicamente tras autorización de alojamiento de datos, revisión de acceso, plan de respaldo y verificación de dispositivos. Definir responsable técnico y política de actualizaciones.

No asumas que haremos hosting del frontend/backend en Supabase; Supabase aloja PostgreSQL, Auth y Storage. La aplicación FastAPI y recursos estáticos se alojan en servidor/servicio aprobado aparte, con Docker si conviene. Proporciona configuración agnóstica al proveedor y no contrates ni publiques servicios sin autorización.

### 13.1 Referencias técnicas para verificar APIs actuales

Consultar documentación oficial y confirmar versiones antes de escribir integraciones:
- FastAPI: https://fastapi.tiangolo.com/
- SQLAlchemy: https://docs.sqlalchemy.org/
- Alembic: https://alembic.sqlalchemy.org/
- PostgreSQL: https://www.postgresql.org/docs/
- Supabase Auth/JWT: https://supabase.com/docs/guides/auth/jwts
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Postgres: https://supabase.com/docs/guides/database/connecting-to-postgres
- Supabase Storage: https://supabase.com/docs/guides/storage
- ZXing browser: https://github.com/zxing-js/browser
- Cámara: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- Referencia de producto comprobada: https://www.lexmark.com/es_mx/printers/supply/27998/Cartucho-de-toner-31K-del-programa-de-devolucion-para-Lexmar

No dependas de ejemplos antiguos sin verificar la firma exacta de los métodos y su compatibilidad.

## 14. Plan de pruebas y criterios de aceptación

Crea tests de unidad, integración y E2E. No simular la base en pruebas de concurrencia y transacciones: usar PostgreSQL aislado con migraciones reales. Para Auth, en unit tests mockear verificación de identidad, y en staging validar una cuenta de prueba real. Mockear cámara para tests automatizados y complementar con equipos físicos. Las pruebas nunca deben borrar un proyecto real. Cada fase debe pasar lint, typecheck, build y tests aplicables.

| ID | Escenario | Resultado exigido |
|---|---|---|
| CA-001 | Usuario no autenticado accede a ruta protegida/API | Login o 401, sin exponer datos |
| CA-002 | Técnico intenta directamente cambiar rol mediante API | 403, perfil intacto, auditoría de denegación cuando proceda |
| CA-003 | Admin invita a técnico y este inicia sesión | Perfil autorizado, rol correcto, solo permisos definidos |
| CA-004 | Perfil desactivado usa token aún vigente | 403, acceso denegado al consultar perfil |
| CA-005 | Último ADMIN intenta quitarse rol/desactivarse | Conflicto, permanece administrador activo |
| CA-006 | Escaneo bruto P66S4X00 | P/N 66S4X00, tipo PARTE |
| CA-007 | Escaneo bruto S + serie sintética válida | S/N exacto sin prefijo, tipo SERIE |
| CA-008 | Captura manual de serie que empieza por S, ya normalizada | No eliminar S original |
| CA-009 | Código inválido, vacío o P en modo salida | Mensaje contextual, sin modificar stock |
| CA-010 | Lecturas repetidas del mismo frame | Una sola captura; puede rearmar para próximo código |
| CA-011 | Crear referencia de tóner compatible con MX632/MS632 | Un solo producto con dos compatibilidades |
| CA-012 | Crear referencia de unidad de imagen | Categoría correcta, mismos flujos de inventario |
| CA-013 | Registrar entrada de 3 unidades con seriales nuevos | Un movimiento, 3 detalles, 3 AVAILABLE, stock +3, auditoría |
| CA-014 | Intentar entrada con serie existente o repetida en lote | 409/422, lote entero sin cambios |
| CA-015 | Guardar borrador de UI y cancelar | Ningún movimiento ni cambio de stock |
| CA-016 | Salida de una unidad a edificio | ISSUED y destino correctos, stock -1, actor/folio |
| CA-017 | Salida de serie desconocida/no disponible | Rechazo, no cambia stock |
| CA-018 | Dos usuarios confirman salida de misma unidad simultáneamente | Un éxito, un conflicto, exactamente un descuento |
| CA-019 | Dos usuarios registran misma serie nueva simultáneamente | Solo una unidad creada; otra operación rechazada |
| CA-020 | Lote de 5 donde una unidad perdió disponibilidad | Rollback de 5, no cabecera ni detalles huérfanos |
| CA-021 | Repetir POST con misma idempotency key y payload | Mismo folio, no duplica |
| CA-022 | Repetir clave con payload distinto | 409 |
| CA-023 | Falla escritura de auditoría en operación exitosa candidata | Rollback de mutación; no éxito |
| CA-024 | Devolución de unidad previamente salida, apta | Mismo UUID, AVAILABLE, stock +1 |
| CA-025 | Devolución dañada, cuarentena/baja | No cuenta como disponible |
| CA-026 | Reversión de movimiento elegible, motivo requerido | Evento compensatorio y original intacto; sin doble reversión |
| CA-027 | Reversión tras movimiento posterior de una unidad | Rechazar con instrucción de corrección |
| CA-028 | Usuario envía actor_id ajeno | No modifica actor registrado; deriva de JWT validado |
| CA-029 | Consultar stock filtrando dos modelos compatibles | Sin doble conteo |
| CA-030 | Stock alcanza mínimo o cero | Indicador/alerta en referencia y dashboard |
| CA-031 | Usuario consulta historial de serie | Ve cronología completa y responsable |
| CA-032 | Técnico intenta consultar/exportar bitácora admin | 403 |
| CA-033 | Admin filtra bitácora por actor/rango/acción | Resultados exactos, paginación estable, detalle y exportación |
| CA-034 | Intento de UPDATE/DELETE audit_events con runtime DB role | Rechazado |
| CA-035 | Imagen inválida/excesiva o URL no autorizada | Rechazar; no exponer bucket ni secreto |
| CA-036 | CSV con campo que parece fórmula | Exportación neutraliza fórmula |
| CA-037 | Cámara denegada/no disponible | Mensaje, captura manual operativa |
| CA-038 | Cerrar scanner o cambiar de ruta | Tracks de cámara detenidos |
| CA-039 | Abre cámara en Android real por HTTPS | Video y lectura Code 128 de tóner/unidad de imagen; documentar evidencia |
| CA-040 | Responsive móvil 360/390 y desktop 1440 | Sin recortes/scroll de página horizontal; controles accesibles |
| CA-041 | Error de red con commit posible | Estado incierto, consulta/reintento idempotente, sin duplicados |
| CA-042 | Sin conexión antes de confirmar | No altera stock ni finge guardado; recupera borrador en sesión |
| CA-043 | Cambio de modelo seleccionado a incompatible en salida | Backend rechaza con mensaje claro |
| CA-044 | Logout | Limpia caché privada, cierra cámara; rutas protegidas |
| CA-045 | Base vacía y API caída | Estado cero solo si respuesta válida; de lo contrario error, nunca datos de ejemplo |
| CA-046 | Creación de nueva referencia y modificación de mínimo | Bitácora antes/después con actor |
| CA-047 | Direct Data API como anon/authenticated consulta tablas privadas | Sin acceso |
| CA-048 | Revisión build frontend / logs / repositorio | Ningún secreto ni credencial privilegiada |
| CA-049 | Consulta de permisos por URL directa y botones ocultos | UI y API coherentes, no escalamiento |
| CA-050 | Migraciones desde base vacía + documentación | Esquema reproducible, integración y seed controlado |

Añade pruebas unitarias de normalización, transición de estados, compatibilidad, permisos, mínimos, formatos de fecha, idempotencia, validación P/S y errores. Pruebas de integración con restricciones DB, rollback, bloqueos, queries agregadas y exportación. E2E de login → dashboard → alta de producto → entrada de tóner y unidad de imagen → salida → historial → auditoría → devolución. Pruebas de accesibilidad, contraste, foco de diálogo y navegación por teclado. Revisión de seguridad: XSS en nombres/observaciones, SQL injection, IDOR, modificación de JWT, roles, URL firmadas, CORS y exposición de claves. Reporta resultados de pruebas ejecutadas, no inventes resultados. Si un test requiere teléfono real o credencial y no se puede ejecutar, indicar PENDIENTE y cómo completarlo.

## 15. Plan de ejecución por fases (orden obligatorio, ajustable con justificación)

No intentes construir un sistema inmenso en un solo cambio sin verificación. Mantén un plan/checklist y commits lógicos, si Git está disponible. Prioriza flujo vertical funcional antes de adornos opcionales.

**Fase 0 — levantamiento y diseño.** Inspecciona repositorio. Lee especificación, define ADR de arquitectura y Auth/roles, seguridad, nomenclatura, diagrama ER, máquina de estados, endpoints, mapa de navegación y criterios. Anota supuestos: almacén único, roles propuestos, edificios y mínimos configurables. Verificar librerías compatibles. No comenzar con pantallas simuladas desconectadas.

**Fase 1 — bases técnicas.** Scaffold backend y frontend, configuración, Docker/dev, lint/build, healthchecks, migraciones base, roles/grants DB y Auth, bootstrap admin. Pruebas de conexión y acceso. No crear usuarios ficticios con contraseñas hardcodeadas. Si Supabase no está disponible, generar integración y probar componentes independientes; no sustituir Supabase en producto final por almacenamiento local o auth falsa.

**Fase 2 — catálogos y perfiles.** Implementar API, RBAC, tablas y formularios de usuarios, modelos, tipos, consumibles, compatibilidad y ubicaciones, imágenes; auditar mutaciones. Definir diseño base y componentes. Demostrar alta real de ambos tipos de consumibles y modelos múltiples.

**Fase 3 — motor de inventario.** Implementar flujos server-side de apertura, entrada y salida, unidades, consultas, conteos, estado y auditoría transaccional. Pruebas de concurrencia y rollback antes de interfaz compleja. Integrar devolución, cuarentena, liberación, baja y reversión controladas. Validar cada transición.

**Fase 4 — escáner y operación end-to-end.** Implementar parser compartiendo contrato, cámara en vivo, fallback manual/teclado, flujo por lotes y confirmaciones. Integrar con backend real. Verificar P/S, control de capturas, UX móvil, estados de error/concurrencia. Prueba con etiquetas simuladas/test y validación física pendiente o real documentada.

**Fase 5 — visualización y reportes.** Dashboard, fichas, tabla de inventario, historial, bitácora, filtros y CSV, alertas; aplicar diseño visual coherente, responsive y accesible. Todos los datos dinámicos de API; eliminar mocks de producción.

**Fase 6 — endurecimiento.** Pruebas E2E y seguridad, revisar secretos, RLS/exposición, DB grants, logs, timeouts, idempotencia, accesibilidad, tamaños móviles, rendimiento con dataset ficticio. Resolver errores y omisiones. Revisar dependencias. Validar no fuga de video ni datos reales.

**Fase 7 — documentación y piloto.** README con comandos exactos, despliegue HTTPS, instrucciones Supabase, usuario admin, migraciones, configuración correo, seguridad, respaldo y restauración, guía de usuario con flujo escaneo y screenshots de la aplicación real si disponibles. Entregar checklist de piloto: inventario inicial, validar referencias y compatibilidades de ambos tipos, teléfonos permitidos, roles, prueba de concurrencia, recuperación de errores, autorización institucional. No publicar automáticamente. Registrar limitaciones y pendientes.

Orden de prioridades ante falta de tiempo: integridad y autenticación > escaneo real y operaciones de inventario > trazabilidad > UI responsiva y feedback > reportes/visualizaciones adicionales. No sacrifiques seguridad por apariencia ni declares MVP terminado si no se verificó lo esencial.

## 16. Extensibilidad para el futuro módulo de impresoras

Documenta pero no construyas en esta versión la futura entidad printers: UUID, FK printer_model_id, serial, asset_tag, ubicación, estado, fechas y atributos autorizados. Podrá añadirse por migración y módulo propio. La relación consumable_compatibilities ya permitirá validar consumibles contra su modelo. En una segunda fase se podrá añadir una operación INSTALLATION o un registro de instalación relacionado con consumable_unit y printer_id, diferenciado de ISSUE. Nunca inferir que todas las salidas históricas son instalaciones. Los edificios/pisos existentes, usuarios, permisos, auditoría y diseño visual se reutilizarán. No introducir FK obligatoria a una impresora todavía inexistente; documenta migración y compatibilidad del API.

## 17. Entregables y definición de terminado

Entrega un repositorio real con:
- frontend y backend funcionales, código tipado y estructura modular,
- migraciones y DDL, roles/grants seguros, semillas de desarrollo controladas,
- integración Supabase Auth, PostgreSQL y Storage para catálogo,
- escáner Code 128 por cámara en vivo, parser probado, fallback manual/teclado,
- inventario de ambos tipos con entradas y salidas por lote, devoluciones/correcciones y estado consistente,
- bitácora auditada, permisos, historial y reportes,
- UI responsiva y accesible, confirmaciones/feedback y estados reales, sin controles falsos ni métricas hardcodeadas,
- tests automatizados y registro de resultados, pruebas físicas pendientes si no hay dispositivos,
- Dockerfiles/Compose, .env.example, README y documentación técnica/operativa,
- diagramas de arquitectura, base de datos y estados; contrato OpenAPI,
- registro de decisiones, riesgos, limitaciones, siguientes pasos y puntos de extensión.

No consideres el desarrollo terminado hasta verificar que las pantallas consultan datos reales, que la autorización se aplica en backend, que las transacciones fueron probadas contra PostgreSQL, que el registro de actor no es manipulable, que las entradas/salidas actualizan stock sin duplicados y que cada evento relevante queda trazado. El MVP puede estar listo para piloto cuando los criterios automatizables pasen; no declarar listo para producción hasta completar pruebas físicas de cámara, autorización, configuración de red, respaldo y demás verificaciones operativas.

En cada reporte de avance, indica: fase completada, archivos modificados, decisiones técnicas, migraciones, comandos ejecutados, tests y resultados, pendientes reales y siguiente fase. Si fallan pruebas, corrígelas y vuelve a ejecutarlas. Si una instrucción de esta especificación resulta incompatible con una versión actual de librería, informa el motivo y elige una alternativa equivalente que preserve el requisito.

## 18. Decisiones pendientes del usuario y valores iniciales

No bloquees el desarrollo de componentes independientes por estas dudas. Los valores propuestos son configurables; antes de producción el usuario/responsable debe confirmar:
- Nombre definitivo y logotipo autorizado: usar Inventario TI provisional.
- Qué personas tendrán roles ADMIN/TECHNICIAN/VIEWER: iniciar con roles propuestos y bootstrap de un admin autorizado.
- Proyecto Supabase de desarrollo y producción, proveedor de hosting/servidor HTTPS y permiso de red para teléfonos: no usar credenciales reales hasta confirmación.
- Catálogo exacto de P/N de tóner y unidades de imagen: inicializar solo categorías y modelos; 66S4X00 como referencia verificada opcional, sin stock. Datos restantes mediante alta autorizada.
- Confirmar edificios, pisos, ubicaciones y almacén. Un almacén principal como supuesto inicial.
- Procedimiento de conteo físico inicial, referencias/ticket obligatorios, motivos permitidos, tratamiento de cajas con etiquetas dañadas y política de correcciones.
- Umbral mínimo por producto, límites de lote, período de reporte, retención de auditoría, backups y recuperación. Valores iniciales técnicos documentados no son reglas institucionales definitivas.
- Si el sistema necesita identificar quien recibe físicamente el consumible, decidir si se permite usar nombre o referencia mínima; por defecto registrar destino y técnico que entrega, no datos personales de terceros.
- Ejecutar piloto con etiquetas de tóner y unidades de imagen reales y teléfonos reales.
- Evaluar formalmente el inventario de impresoras físicas después de validar el MVP.

## 19. Primera respuesta y comienzo de implementación

Al recibir este prompt, responde con una descripción breve del entendimiento del proyecto, el alcance exacto (incluye tóner Y unidades de imagen, excluye impresoras físicas), un plan por fases, arquitectura, riesgos y decisiones que requieren autorización. Después inspecciona el repositorio y comienza Fase 0/Fase 1. Si cuentas con agentes/herramientas para editar archivos, haz el trabajo directamente. No respondas solamente con un tutorial ni solicites todos los datos pendientes de golpe. Pregunta únicamente cuando sea indispensable proceder.

Prioriza un producto operativo y sólido: el usuario debe poder abrir el sistema desde su teléfono, iniciar sesión, apuntar con su cámara al código de barras de una caja Lexmark, distinguir número de parte de número de serie, agregarla a una entrada, confirmar y consultar el stock actualizado; más tarde otro técnico puede escanear su serie para dar salida al consumible hacia un edificio, y el administrador puede comprobar en la bitácora el responsable, fecha, folio y detalles de ambos movimientos. Este flujo tiene que funcionar para tóner y unidades de imagen sin duplicar lógica. Construye todo alrededor de ese objetivo.
