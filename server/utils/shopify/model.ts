import { createError } from 'h3'
import { z } from 'zod'
import { calculateCommercialTotals } from '~~/shared/domain/commercial/money'

const money = z.object({ shopMoney: z.object({ amount: z.string(), currencyCode: z.string() }) })
const tax = z.object({ rate: z.number().nonnegative(), priceSet: money })
const pageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() })
const address = z.object({
  firstName: z.string().nullable(), lastName: z.string().nullable(), company: z.string().nullable(),
  address1: z.string().nullable(), address2: z.string().nullable(), zip: z.string().nullable(),
  city: z.string().nullable(), phone: z.string().nullable()
})
export const shopifyOrderSchema = z.object({
  id: z.string(), name: z.string(), createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
  cancelledAt: z.string().nullable(), test: z.boolean(), taxesIncluded: z.boolean(),
  currencyCode: z.string(), presentmentCurrencyCode: z.string(), note: z.string().nullable(),
  email: z.string().nullable(), phone: z.string().nullable(),
  billingAddress: address.nullable(), shippingAddress: address.nullable(),
  displayFinancialStatus: z.string().nullable(), displayFulfillmentStatus: z.string(),
  currentTotalPriceSet: money, currentTotalTaxSet: money, totalReceivedSet: money,
  totalOutstandingSet: money, totalRefundedSet: money,
  currentTotalDutiesSet: money.nullable(), currentTotalAdditionalFeesSet: money.nullable(), totalTipReceivedSet: money,
  lineItems: z.array(z.object({
    id: z.string(), name: z.string(), sku: z.string().nullable(), quantity: z.number().int().positive(),
    currentQuantity: z.number().int().nonnegative(), isGiftCard: z.boolean(),
    customAttributes: z.array(z.object({ key: z.string(), value: z.string() })),
    originalTotalSet: money,
    discountAllocations: z.array(z.object({ allocatedAmountSet: money })), taxLines: z.array(tax)
  })),
  shippingLines: z.array(z.object({ id: z.string(), title: z.string(), isRemoved: z.boolean(), discountedPriceSet: money, taxLines: z.array(tax) })),
  transactions: z.array(z.object({
    id: z.string(), kind: z.string(), status: z.string(), test: z.boolean(),
    gateway: z.string().nullable(), formattedGateway: z.string().nullable(),
    createdAt: z.string().datetime(), processedAt: z.string().datetime().nullable(), amountSet: money,
    parentTransaction: z.object({ id: z.string() }).nullable()
  })),
  refunds: z.array(z.object({
    id: z.string(), note: z.string().nullable(),
    refundLineItems: z.object({ nodes: z.array(z.object({
      lineItem: z.object({ id: z.string() }), quantity: z.number().int().positive(), subtotalSet: money, totalTaxSet: money
    })), pageInfo }),
    refundShippingLines: z.object({ nodes: z.array(z.object({
      shippingLine: z.object({ id: z.string() }), subtotalAmountSet: money, taxAmountSet: money
    })), pageInfo })
  })),
  transactionsCount: z.object({ count: z.number().int(), precision: z.string() })
})

export type ShopifyOrder = z.infer<typeof shopifyOrderSchema>
export type ShopifyLine = { label: string, quantity: number, unitPrice: number, vatRate: number }
export type ShopifyPayment = { transactionId: string, kind: 'receipt' | 'refund', parentTransactionId: string | null, amount: number, paidAt: string, gateway: string }

export function shopifyError(message: string, code = 'SHOPIFY_UNSUPPORTED_ORDER', statusCode = 422): never {
  throw createError({ statusCode, statusMessage: message, data: { code } })
}

export function moneyToCents(amount: string) {
  // Decimal strings only: never silently accept NaN, exponent notation or a missing amount.
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount)
  if (!match || /[1-9]/.test((match[3] || '').slice(2))) {
    return shopifyError('Un montant Shopify ne peut pas être représenté en centimes.')
  }
  const value = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0').slice(0, 2))
  if (!Number.isSafeInteger(value)) return shopifyError('Montant Shopify hors limites.')
  return match[1] ? -value : value
}

function cents(value: z.infer<typeof money>) {
  if (value.shopMoney.currencyCode !== 'CHF') return shopifyError('Seules les commandes et transactions en CHF sont prises en charge.')
  return moneyToCents(value.shopMoney.amount)
}

function makeLines(label: string, quantity: number, total: number, taxes: z.infer<typeof tax>[], taxTotal = taxes.reduce((sum, item) => sum + cents(item.priceSet), 0)): ShopifyLine[] {
  if (!Number.isSafeInteger(total) || total < 0) return shopifyError('Le montant d’une ligne Shopify est invalide.')
  if (taxTotal < 0 || taxTotal > total) return shopifyError('La TVA Shopify est incohérente.')
  if (quantity === 0) {
    if (total !== 0 || taxTotal !== 0) return refundError()
    return []
  }
  const vatRate = taxTotal === 0 ? 0 : Number((taxes.reduce((sum, item) => sum + item.rate, 0) * 100).toFixed(6))
  const unitPrice = Math.floor(total / quantity)
  const remainder = total - unitPrice * quantity
  const lines: ShopifyLine[] = []
  if (quantity - remainder > 0) lines.push({ label, quantity: quantity - remainder, unitPrice, vatRate })
  if (remainder > 0) lines.push({ label, quantity: remainder, unitPrice: unitPrice + 1, vatRate })
  if (calculateCommercialTotals(lines).taxAmount !== taxTotal) {
    return shopifyError(`La TVA de « ${label} » ne se réconcilie pas exactement avec le POS.`)
  }
  return lines
}

function refundError(): never {
  return shopifyError('Le remboursement ne correspond pas exactement aux articles conservés et à leur TVA. Vérifiez les articles de remplacement, les remises et les frais dans Shopify ; sinon, un rapprochement manuel est nécessaire.', 'SHOPIFY_REFUND_RECONCILIATION')
}

function refundedLines(order: ShopifyOrder) {
  const products = new Map<string, { quantity: number, total: number, tax: number }>()
  const shipping = new Map<string, { quantity: number, total: number, tax: number }>()
  let total = 0
  if (new Set(order.refunds.map(refund => refund.id)).size !== order.refunds.length) return refundError()
  for (const refund of order.refunds) {
    if (refund.refundLineItems.pageInfo.hasNextPage || refund.refundShippingLines.pageInfo.hasNextPage) {
      return shopifyError('Ce remboursement contient trop de lignes pour un import automatique. Un rapprochement manuel est nécessaire.', 'SHOPIFY_REFUND_RECONCILIATION')
    }
    const entries = [
      ...refund.refundLineItems.nodes.map(line => ({ id: line.lineItem.id, quantity: line.quantity, subtotal: line.subtotalSet, tax: line.totalTaxSet, map: products, known: order.lineItems.some(item => item.id === line.lineItem.id) })),
      ...refund.refundShippingLines.nodes.map(line => ({ id: line.shippingLine.id, quantity: 0, subtotal: line.subtotalAmountSet, tax: line.taxAmountSet, map: shipping, known: order.shippingLines.some(item => item.id === line.shippingLine.id) }))
    ]
    for (const entry of entries) {
      const tax = cents(entry.tax)
      const amount = cents(entry.subtotal) + (order.taxesIncluded ? 0 : tax)
      if (!entry.known || amount < 0 || tax < 0 || tax > amount) return refundError()
      const prior = entry.map.get(entry.id) || { quantity: 0, total: 0, tax: 0 }
      entry.map.set(entry.id, { quantity: prior.quantity + entry.quantity, total: prior.total + amount, tax: prior.tax + tax })
      total += amount
    }
  }
  if (total !== cents(order.totalRefundedSet)) return refundError()
  return { products, shipping }
}

export function normalizeShopifyOrder(order: ShopifyOrder) {
  if (order.test || order.cancelledAt) return shopifyError('Les commandes de test ou annulées ne peuvent pas être importées.')
  if (order.currencyCode !== 'CHF' || order.presentmentCurrencyCode !== 'CHF') return shopifyError('Seules les commandes en CHF sont prises en charge.')
  const refundedAmount = cents(order.totalRefundedSet)
  if (order.displayFinancialStatus === 'PARTIALLY_REFUNDED' && refundedAmount === 0) return refundError()
  if (refundedAmount < 0 || order.displayFinancialStatus === 'REFUNDED' || (refundedAmount > 0 && refundedAmount >= cents(order.totalReceivedSet))) {
    return shopifyError('Les commandes intégralement remboursées nécessitent un rapprochement manuel.')
  }
  if ([order.currentTotalDutiesSet, order.currentTotalAdditionalFeesSet, order.totalTipReceivedSet].some(value => value && cents(value) !== 0)) {
    return shopifyError('Les droits de douane, frais supplémentaires et pourboires nécessitent un traitement manuel.')
  }
  if (order.transactionsCount.precision !== 'EXACT' || order.transactionsCount.count !== order.transactions.length) {
    return shopifyError('La liste des transactions Shopify est incomplète.')
  }
  if (!order.lineItems.length) return shopifyError('Cette commande ne contient aucun article.')
  if (new Set(order.lineItems.map(line => line.id)).size !== order.lineItems.length || new Set(order.shippingLines.map(line => line.id)).size !== order.shippingLines.length) return refundError()
  const returned = refundedLines(order)
  const lines = order.lineItems.flatMap((line) => {
    if (line.isGiftCard) return shopifyError('Les cartes cadeaux nécessitent un traitement manuel.')
    const refund = returned.products.get(line.id) || { quantity: 0, total: 0, tax: 0 }
    if (line.quantity - refund.quantity !== line.currentQuantity) return refundError()
    const discount = line.discountAllocations.reduce((sum, item) => sum + cents(item.allocatedAmountSet), 0)
    const taxTotal = line.taxLines.reduce((sum, item) => sum + cents(item.priceSet), 0)
    const total = cents(line.originalTotalSet) - discount + (order.taxesIncluded ? 0 : taxTotal)
    const attributes = line.customAttributes.filter(a => !a.key.startsWith('_')).map(a => `${a.key}: ${a.value}`)
    const label = [line.name, line.sku ? `SKU ${line.sku}` : null, ...attributes].filter(Boolean).join(' · ')
    return makeLines(label, line.currentQuantity, total - refund.total, line.taxLines, taxTotal - refund.tax)
  })
  for (const shipping of order.shippingLines) {
    const refund = returned.shipping.get(shipping.id) || { total: 0, tax: 0 }
    if (shipping.isRemoved && !refund.total) continue
    const taxTotal = shipping.taxLines.reduce((sum, item) => sum + cents(item.priceSet), 0)
    lines.push(...makeLines(`Livraison · ${shipping.title}`, shipping.isRemoved ? 0 : 1, cents(shipping.discountedPriceSet) + (order.taxesIncluded ? 0 : taxTotal) - refund.total, shipping.taxLines, taxTotal - refund.tax))
  }
  lines.push({ label: `Commande Shopify ${order.name}`, quantity: 1, unitPrice: 0, vatRate: 0 })
  const totals = calculateCommercialTotals(lines)
  if (totals.total !== cents(order.currentTotalPriceSet) || totals.taxAmount !== cents(order.currentTotalTaxSet)) {
    if (refundedAmount > 0) return refundError()
    return shopifyError('Le total TTC ou la TVA Shopify ne correspond pas aux lignes importées. Aucun document n’a été créé.')
  }
  if (order.transactions.some(t => t.kind === 'REFUND' && !['SUCCESS', 'FAILURE', 'ERROR'].includes(t.status))) {
    return shopifyError('Un remboursement Shopify est encore en attente. Réessayez après sa confirmation.', 'SHOPIFY_REFUND_PENDING')
  }
  const payments: ShopifyPayment[] = order.transactions.filter(t => t.status === 'SUCCESS' && ['SALE', 'CAPTURE', 'REFUND'].includes(t.kind)).map((t): ShopifyPayment => {
    if (t.test || !t.gateway || /gift[ _-]?card|store[ _-]?credit/i.test(t.gateway)) return shopifyError('Ce mode de règlement Shopify nécessite un rapprochement manuel.')
    const amount = cents(t.amountSet)
    if (amount < 0) return shopifyError('Un paiement Shopify est négatif.')
    if (t.kind === 'REFUND' && amount === 0) return refundError()
    return { transactionId: t.id, kind: t.kind === 'REFUND' ? 'refund' : 'receipt', parentTransactionId: t.kind === 'REFUND' ? t.parentTransaction?.id || null : null, amount: t.kind === 'REFUND' ? -amount : amount, paidAt: t.processedAt || t.createdAt, gateway: t.formattedGateway || t.gateway }
  }).filter(t => t.amount !== 0)
  const receipts = new Map(payments.filter(p => p.kind === 'receipt').map(p => [p.transactionId, p]))
  const refundedByParent = new Map<string, number>()
  for (const payment of payments.filter(p => p.kind === 'refund')) {
    const parent = receipts.get(payment.parentTransactionId || '')
    if (!parent || Date.parse(payment.paidAt) < Date.parse(parent.paidAt)) return refundError()
    const amount = (refundedByParent.get(parent.transactionId) || 0) - payment.amount
    if (amount > parent.amount) return refundError()
    refundedByParent.set(parent.transactionId, amount)
  }
  const received = [...receipts.values()].reduce((sum, p) => sum + p.amount, 0)
  const refunded = payments.filter(p => p.kind === 'refund').reduce((sum, p) => sum - p.amount, 0)
  const net = received - refunded
  if (new Set(payments.map(p => p.transactionId)).size !== payments.length || received !== cents(order.totalReceivedSet) || refunded !== refundedAmount || net < 0 || net > totals.total || totals.total - net !== cents(order.totalOutstandingSet)) {
    return shopifyError('Les encaissements Shopify ne se réconcilient pas avec le solde de la commande.')
  }
  if (refundedAmount > 0 && totals.total <= 0) return refundError()
  payments.sort((a, b) => Number(a.kind === 'refund') - Number(b.kind === 'refund') || Date.parse(a.paidAt) - Date.parse(b.paidAt))
  return { lines, totals, payments }
}
