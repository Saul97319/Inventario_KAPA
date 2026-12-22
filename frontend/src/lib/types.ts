export type Role = 'ADMIN' | 'TECHNICIAN' | 'VIEWER'
export type Permission =
  | 'READ' | 'MOVE' | 'ADJUST' | 'CATALOG_WRITE' | 'LOCATION_WRITE' | 'AUDIT_READ' | 'EXPORT' | 'USERS_MANAGE'
export type UnitState = 'AVAILABLE' | 'ISSUED' | 'QUARANTINED' | 'WRITTEN_OFF'
export type MovementType =
  | 'OPENING' | 'RECEIPT' | 'ISSUE' | 'RETURN' | 'QUARANTINE' | 'RELEASE' | 'WRITE_OFF' | 'REVERSAL'
export type LocationType = 'WAREHOUSE' | 'BUILDING' | 'FLOOR' | 'AREA'
export type TypeCode = 'TONER' | 'IMAGING_UNIT'
export type Availability = 'IN_STOCK' | 'LOW' | 'OUT'
export type CaptureMethod = 'CAMERA' | 'MANUAL' | 'KEYBOARD'

export interface Page<T> { items: T[]; total: number; page: number; page_size: number }

export interface Me {
  id: string
  display_name: string
  email: string
  role: Role
  permissions: Permission[]
  preferences: { scan_sound: boolean; scan_vibration: boolean }
  app: { name: string; timezone: string; max_batch_size: number; issue_reason_required: boolean; max_image_bytes: number }
}

export interface User {
  id: string; display_name: string; email: string; role: Role; is_active: boolean
  created_at: string; deactivated_at: string | null
}

export interface PrinterModel { id: string; brand: string; model: string; description: string | null; is_active: boolean }
export interface ConsumableType { id: string; code: TypeCode; display_name: string }

export interface Consumable {
  id: string
  type: ConsumableType
  brand: string
  part_number: string
  name: string
  description: string | null
  color: string | null
  rated_yield_pages: number | null
  is_return_program: boolean | null
  minimum_stock: number
  is_active: boolean
  image_url: string | null
  printer_models: { id: string; brand: string; model: string }[]
  available: number
  issued: number
  quarantined: number
  written_off: number
  availability: Availability
  updated_at: string
}

export interface Location {
  id: string; code: string; name: string; type: LocationType; parent_id: string | null; is_active: boolean; path: string
}

export interface Unit {
  id: string; serial_number: string; state: UnitState; location: Location | null; received_at: string
  consumable_id: string; part_number: string; consumable_name: string; type_code: TypeCode; type_name: string
}

export interface UnitEvent {
  movement_id: string; folio: string; movement_type: MovementType; occurred_at: string; actor_name: string
  from_state: UnitState | null; to_state: UnitState; from_location: Location | null; to_location: Location | null
  reason: string | null
}

export interface UnitDetail {
  id: string; serial_number: string; state: UnitState; location: Location | null; received_at: string
  created_by_name: string; capture_method: string; consumable: Consumable; events: UnitEvent[]
}

export interface MovementSummary {
  id: string; folio: string; movement_type: MovementType; occurred_at: string; actor_id: string; actor_name: string
  source: Location | null; destination: Location | null; quantity: number; stock_effect: number
  ticket_reference: string | null; delivery_reference: string | null; reason: string | null; is_reversed: boolean
}

export interface MovementItem {
  unit_id: string; consumable_id: string; consumable_name: string; type_code: TypeCode; type_name: string
  part_number: string; serial_number: string; from_state: UnitState | null; to_state: UnitState
  from_location: Location | null; to_location: Location | null; capture_method: string
}

export interface MovementDetail extends MovementSummary {
  notes: string | null
  target_printer_model: { id: string; brand: string; model: string } | null
  reversal_of: { id: string; folio: string } | null
  reversed_by: { id: string; folio: string } | null
  by_part: { part_number: string; name: string; quantity: number }[]
  items: MovementItem[]
}

export interface InventorySummary {
  by_type: { type_code: TypeCode; type_name: string; available: number }[]
  by_state: Record<UnitState, number>
  low_references: number
  out_references: number
}

export interface Dashboard {
  date_from: string; date_to: string; granularity: 'day' | 'week'
  inventory: InventorySummary
  received: { units: number; movements: number }
  issued: { units: number; movements: number }
  returned: { units: number; movements: number }
  series: { bucket: string; received: number; issued: number }[]
  top_stock: Consumable[]
  low_stock: Consumable[]
  recent: MovementSummary[]
}

export interface Resolved {
  kind: 'PART' | 'SERIAL'; value: string; consumable: Consumable | null; unit: UnitDetail | null
}

export interface AuditRow {
  id: number; occurred_at: string; actor_id: string | null; actor_name: string | null; actor_role: Role | null
  action: string; action_label: string; entity_type: string; entity_id: string | null
  movement_id: string | null; folio: string | null; outcome: 'SUCCESS' | 'DENIED' | 'FAILED'; message: string | null
}

export interface AuditDetail extends AuditRow {
  request_id: string | null; source: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
  metadata: Record<string, unknown> | null
}
