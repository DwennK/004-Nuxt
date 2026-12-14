import { z } from 'zod'
import { normalizeSmartphoneIdentifier, tradeInOfferCents } from '../utils/smartphones'
import { smartphoneSuppliers, tradeInConditions } from '../constants/smartphones'
import { isValidImei, normalizeImei } from '../utils/pos'

export const smartphoneImeiLookupSchema = z.object({
  imei: z.string().trim().regex(/^[\d\s]+$/, 'IMEI invalide')
    .transform(value => normalizeImei(value) || '')
    .refine(isValidImei, 'IMEI invalide')
})

export const smartphoneStockFormSchema = z.object({
  model: z.string().trim().min(2, 'Trop court'),
  imei: z.string().optional().default('').transform(normalizeSmartphoneIdentifier),
  capacity: z.string().trim().min(2, 'Capacité invalide'),
  supplier: z.enum(['', ...smartphoneSuppliers]).default(''),
  stockedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide')
})

const cents = z.number().int().nonnegative().max(99999999)
export const smartphoneTradeInSchema = z.object({
  condition: z.enum(tradeInConditions),
  notes: z.string().trim().max(1000),
  estimateCents: cents.positive(),
  deductionCents: cents,
  resaleCents: cents.positive().nullable(),
  readyForSale: z.boolean()
}).refine(data => tradeInOfferCents(data.estimateCents, data.deductionCents) > 0, {
  message: 'La déduction doit être inférieure à l’estimation.',
  path: ['deductionCents']
})

// Keep compatibility with existing records and callers without exposing these
// legacy fields in the IMEI editor or resetting them when they are omitted.
const legacySku = z.string().trim().refine(value => !value || value.length >= 3, 'SKU invalide')

export const smartphoneStockSchema = smartphoneStockFormSchema.extend({
  tradeIn: smartphoneTradeInSchema.optional(),
  sku: legacySku.default(''),
  sold: z.boolean().default(false)
}).refine(value => !value.tradeIn || value.imei.length > 0, { path: ['imei'], message: 'Indiquez l’IMEI ou le numéro de série.' })

export const updateSmartphoneStockSchema = smartphoneStockFormSchema.extend({
  tradeIn: smartphoneTradeInSchema.optional(),
  id: z.coerce.number().int().positive(),
  supplier: smartphoneStockFormSchema.shape.supplier.removeDefault().optional(),
  sku: legacySku.optional(),
  sold: z.boolean().optional()
}).refine(value => !value.tradeIn || value.imei.length > 0, { path: ['imei'], message: 'Indiquez l’IMEI ou le numéro de série.' })
