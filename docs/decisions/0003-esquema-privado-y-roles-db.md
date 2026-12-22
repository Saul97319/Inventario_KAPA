# ADR 0003 — Esquema privado y privilegio mínimo en PostgreSQL

**Estado:** aceptada

- Todo vive en `inventory_app`, que no se expone en la Data API y tiene permisos revocados a `PUBLIC`, `anon` y `authenticated`.
- Dos roles: el de migraciones (dueño, DDL) y `inventory_runtime` (la API).
- `inventory_runtime` solo tiene `SELECT, INSERT` en `audit_events`, `movements` y `movement_items`. En `consumable_units` solo puede actualizar `state`, `current_location_id` y `updated_at`: el número de serie es **inmutable** incluso ante un error de la aplicación.
- El dueño del esquema conserva poder total; no se afirma inmutabilidad frente a él.
