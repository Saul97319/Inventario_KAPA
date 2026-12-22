# Arquitectura

```mermaid
flowchart LR
  subgraph Dispositivo
    C[Cámara] -->|video local, no se envía| Z[ZXing]
    Z --> W[SPA React]
  end
  W -->|correo y contraseña| A[Supabase Auth]
  W -->|Bearer JWT, /api/v1| P[Proxy HTTPS]
  P --> F[FastAPI]
  F -->|valida token| A
  F -->|inventory_runtime, TLS| D[(PostgreSQL Supabase)]
  F -->|clave secreta| S[Supabase Storage privado]
  W -->|URL firmada temporal| S
```

## Backend (`backend/app`)

| Módulo | Responsabilidad |
|---|---|
| `core` | configuración, errores, logging, límites |
| `db` | base ORM, sesión, reintentos |
| `shared` | códigos de barras, fechas, CSV, paginación |
| `modules/auth` | verificación de token, permisos, `/me` |
| `modules/users` | perfiles e invitaciones |
| `modules/catalog` | referencias, modelos, compatibilidad, imágenes |
| `modules/locations` | almacén, edificios, pisos, áreas |
| `modules/inventory` | unidades y consultas de existencias |
| `modules/movements` | **único** lugar que cambia el estado de una unidad |
| `modules/audit` | bitácora |
| `modules/reporting` | panel y CSV |

## Secuencia de una mutación de inventario

1. Validar token, perfil activo y permiso.
2. Abrir transacción; candado por actor + clave de idempotencia; si ya existe, devolver el original (o 409 si cambió el contenido).
3. Bloquear el perfil, la ubicación, las referencias y las unidades en orden de UUID.
4. Validar transición; insertar cabecera, detalles y evento de auditoría; actualizar unidades; confirmar todo junto.
5. Si algo falla: rollback completo y, en otra transacción, evento `MOVEMENT_REJECTED`.
