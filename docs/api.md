# API

Base `/api/v1`. Contrato completo en [openapi.json](openapi.json); interactivo en `/api/v1/docs` salvo en producción.

- **Autenticación:** `Authorization: Bearer <access token de Supabase>`. El responsable siempre se deriva del token; `actor_id`, `stock`, `created_at` y cualquier campo desconocido producen 422.
- **Movimientos:** exigen `Idempotency-Key: <UUID>`. 201 al crear; 200 con el movimiento original si se repite; 409 `IDEMPOTENCY_CONFLICT` si cambió el contenido. `GET /movements/by-idempotency-key/{key}` resuelve un envío de resultado incierto.
- **Paginación:** `page`, `page_size` (25 por defecto, 100 máximo). La bitácora usa `cursor` y `next_cursor`.
- **Fechas:** ISO 8601 en UTC. Los filtros `date_from` y `date_to` son días de America/Mexico_City, inclusivos.

```json
POST /api/v1/movements/receipts
{
  "destination_location_id": "…",
  "items": [{
    "consumable_id": "…",
    "serial_number": "CABTEST00001",
    "capture_method": "CAMERA",
    "raw_part": "P66S4X00",
    "raw_serial": "SCABTEST00001"
  }]
}
```

## Errores

```json
{ "code": "SERIAL_ALREADY_EXISTS", "message": "…", "details": { "serials": ["…"] }, "request_id": "…" }
```

| HTTP | Códigos principales |
|---|---|
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN`, `PROFILE_INACTIVE`, `PROFILE_NOT_AUTHORIZED` |
| 404 | `PRODUCT_NOT_FOUND`, `UNIT_NOT_FOUND`, `MOVEMENT_NOT_FOUND` |
| 409 | `SERIAL_ALREADY_EXISTS`, `UNIT_NOT_AVAILABLE`, `INVALID_UNIT_STATE`, `IDEMPOTENCY_CONFLICT`, `NOT_REVERSIBLE`, `ALREADY_REVERSED`, `LAST_ADMIN`, `PRODUCT_INACTIVE` |
| 422 | `VALIDATION_ERROR`, `INVALID_BARCODE`, `INCOMPATIBLE_PRINTER_MODEL`, `MIXED_SOURCE`, `DUPLICATE_SERIAL_IN_BATCH`, `BATCH_TOO_LARGE`, `EXPORT_TOO_LARGE` |
| 413, 429, 503 | `PAYLOAD_TOO_LARGE`, `RATE_LIMITED`, `DATABASE_UNAVAILABLE`, `AUTH_UNAVAILABLE`, `STORAGE_UNAVAILABLE` |
