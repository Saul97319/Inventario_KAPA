import type { Availability, LocationType, MovementType, Role, UnitState } from './types'

const TZ = 'America/Mexico_City'
const full = new Intl.DateTimeFormat('es-MX', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
const short = new Intl.DateTimeFormat('es-MX', {
  timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const dayFmt = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const num = new Intl.NumberFormat('es-MX')

/** 21/12/2026 10:32:18 en hora del centro de México. */
export const dateTime = (iso: string) => full.format(new Date(iso)).replace(',', '')
export const dateTimeShort = (iso: string) => short.format(new Date(iso)).replace(',', '')
/** Para fechas sin hora (AAAA-MM-DD), que no deben cambiar de día por la zona horaria. */
export const day = (isoDate: string) => dayFmt.format(new Date(`${isoDate}T00:00:00Z`))
export const today = () => isoDay.format(new Date())
export const daysAgo = (n: number) => isoDay.format(new Date(Date.now() - n * 86_400_000))
export const number = (n: number) => num.format(n)
export const units = (n: number) => `${num.format(n)} ${n === 1 ? 'unidad' : 'unidades'}`

export const ROLE: Record<Role, string> = { ADMIN: 'Administrador', TECHNICIAN: 'Técnico', VIEWER: 'Consulta' }
export const STATE: Record<UnitState, string> = {
  AVAILABLE: 'Disponible', ISSUED: 'Entregada', QUARANTINED: 'En cuarentena', WRITTEN_OFF: 'Baja',
}
export const MOVEMENT: Record<MovementType, string> = {
  OPENING: 'Conteo inicial', RECEIPT: 'Entrada', ISSUE: 'Salida', RETURN: 'Devolución',
  QUARANTINE: 'Cuarentena', RELEASE: 'Liberación', WRITE_OFF: 'Baja', REVERSAL: 'Reversión',
}
export const AVAILABILITY: Record<Availability, string> = { IN_STOCK: 'Suficiente', LOW: 'Stock bajo', OUT: 'Agotado' }
export const LOCATION: Record<LocationType, string> = {
  WAREHOUSE: 'Almacén', BUILDING: 'Edificio', FLOOR: 'Piso', AREA: 'Área',
}
