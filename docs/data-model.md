# Modelo de datos

Esquema privado `inventory_app`. Fuente de verdad: `backend/migrations/`.

```mermaid
erDiagram
  profiles ||--o{ movements : registra
  consumable_types ||--o{ consumables : clasifica
  consumables ||--o{ consumable_compatibilities : ""
  printer_models ||--o{ consumable_compatibilities : ""
  consumables ||--o{ consumable_units : "tiene unidades"
  locations ||--o{ locations : contiene
  locations ||--o{ consumable_units : ubica
  movements ||--|{ movement_items : detalla
  consumable_units ||--o{ movement_items : "historial"
  movements |o--o| movements : revierte
  movements ||--o{ audit_events : ""
```

## Máquina de estados de una unidad

```mermaid
stateDiagram-v2
  [*] --> AVAILABLE: OPENING / RECEIPT
  AVAILABLE --> ISSUED: ISSUE
  ISSUED --> AVAILABLE: RETURN apta
  ISSUED --> QUARANTINED: RETURN con daño
  AVAILABLE --> QUARANTINED: QUARANTINE
  QUARANTINED --> AVAILABLE: RELEASE
  AVAILABLE --> WRITTEN_OFF: WRITE_OFF
  QUARANTINED --> WRITTEN_OFF: WRITE_OFF
  AVAILABLE --> QUARANTINED: REVERSAL de una entrada
```

`REVERSAL` del resto de los tipos devuelve cada unidad al estado y ubicación previos guardados en `movement_items`.

## Jerarquía de ubicaciones

`WAREHOUSE` y `BUILDING` no tienen padre; `FLOOR` cuelga de `BUILDING`; `AREA` de `BUILDING` o `FLOOR`. Como el tipo es inmutable, los ciclos son imposibles.

## Extensión futura: impresoras físicas (no implementada)

Una tabla `printers` (UUID, FK `printer_model_id`, serie, etiqueta patrimonial, ubicación, estado) y un movimiento `INSTALLATION` con `printer_id` nullable se añadirían por migración. `consumable_compatibilities` ya permite validar contra el modelo. Las salidas históricas **no** deben reinterpretarse como instalaciones.
