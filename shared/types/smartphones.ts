import type { tradeInConditions } from '../constants/smartphones'

export interface SmartphoneTradeIn {
  condition: typeof tradeInConditions[number]
  notes: string
  estimateCents: number
  deductionCents: number
  resaleCents: number | null
  readyForSale: boolean
}

export interface SmartphoneStock {
  id: number
  model: string
  /** IMEI or serial number for devices without a cellular modem. */
  imei: string
  sku: string
  capacity: string
  supplier: string
  stockedAt: string
  sold: boolean
  tradeIn?: SmartphoneTradeIn
}

export type SmartphoneImeiLookup
  = | { status: 'found', model: string }
    | { status: 'not_found' | 'unavailable' }

export type SmartphoneReservationStatus = 'pending' | 'contacted' | 'sold'

export interface SmartphoneReservationRequest {
  id: number
  name: string
  phone: string
  model: string
  storage: string
  requestedAt: string
  status: SmartphoneReservationStatus
  notes: string
}
