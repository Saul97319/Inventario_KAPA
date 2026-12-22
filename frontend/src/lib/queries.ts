import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from './api'
import type { ConsumableType, Location, PrinterModel } from './types'

export const useLocations = () =>
  useQuery({ queryKey: ['locations'], queryFn: () => api.get<Location[]>('/locations'), staleTime: 60_000 })
export const usePrinterModels = () =>
  useQuery({ queryKey: ['printer-models'], queryFn: () => api.get<PrinterModel[]>('/printer-models'), staleTime: 60_000 })
export const useTypes = () =>
  useQuery({ queryKey: ['types'], queryFn: () => api.get<ConsumableType[]>('/consumable-types'), staleTime: Infinity })
export const useActors = () =>
  useQuery({ queryKey: ['actors'], queryFn: () => api.get<{ id: string; display_name: string }[]>('/movements/actors'), staleTime: 60_000 })

/** Tras cualquier cambio, todo lo derivado del inventario se vuelve a pedir. */
export const refreshInventory = (client: QueryClient) =>
  Promise.all(['consumables', 'units', 'movements', 'dashboard', 'audit'].map((k) => client.invalidateQueries({ queryKey: [k] })))
