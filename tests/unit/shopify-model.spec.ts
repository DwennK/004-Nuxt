import { describe, expect, it } from 'vitest'
import { moneyToCents, normalizeShopifyOrder } from '../../server/utils/shopify/model'
import { money, orderFixture, partiallyRefundedOrder, unpaidOrder } from '../fixtures/shopify'

describe('Shopify monetary reconciliation', () => {
  it('keeps CHF totals, actual VAT and a reference line', () => {
    const result = normalizeShopifyOrder(orderFixture())
    expect(result.totals).toMatchObject({ total: 10810, taxAmount: 810, subtotal: 10000 })
    expect(result.lines.at(-1)).toMatchObject({ unitPrice: 0, label: 'Commande Shopify #1001' })
    expect(result.payments[0]).toMatchObject({ amount: 10810, paidAt: '2026-08-20T10:00:00Z' })
  })

  it('includes all allocated discounts, shipping and free products', () => {
    const order = unpaidOrder()
    order.lineItems[0]!.originalTotalSet = money('118.10')
    order.lineItems[0]!.discountAllocations = [{ allocatedAmountSet: money('10.00') }]
    order.lineItems.push({ ...order.lineItems[0]!, id: 'free', name: 'Cadeau', originalTotalSet: money('0'), discountAllocations: [], taxLines: [] })
    order.shippingLines = [{ id: 'shipping', title: 'Poste', isRemoved: false, discountedPriceSet: money('10.81'), taxLines: [{ rate: 0.081, priceSet: money('0.81') }] }]
    order.currentTotalPriceSet = order.totalOutstandingSet = money('118.91')
    order.currentTotalTaxSet = money('8.91')
    const result = normalizeShopifyOrder(order)
    expect(result.totals.total).toBe(11891)
    expect(result.lines.some(l => l.label.startsWith('Cadeau') && l.unitPrice === 0)).toBe(true)
  })

  it('adds tax to tax-exclusive prices exactly once', () => {
    const order = orderFixture()
    order.taxesIncluded = false
    order.lineItems[0]!.originalTotalSet = money('100')
    expect(normalizeShopifyOrder(order).totals.total).toBe(10810)
  })

  it('splits indivisible unit prices and never invents VAT', () => {
    const order = unpaidOrder()
    Object.assign(order.lineItems[0]!, { quantity: 3, currentQuantity: 3, originalTotalSet: money('10'), taxLines: [] })
    order.currentTotalPriceSet = order.totalOutstandingSet = money('10')
    order.currentTotalTaxSet = money('0')
    const result = normalizeShopifyOrder(order)
    expect(result.lines.slice(0, 2)).toMatchObject([{ quantity: 2, unitPrice: 333, vatRate: 0 }, { quantity: 1, unitPrice: 334, vatRate: 0 }])
    expect(result.totals.total).toBe(1000)
  })

  it('ignores authorizations and failed attempts, and supports partial captures', () => {
    const order = orderFixture()
    order.transactions.push({ ...order.transactions[0]!, id: 'auth', kind: 'AUTHORIZATION' }, { ...order.transactions[0]!, id: 'failed', status: 'FAILURE' })
    order.transactions[0]!.kind = 'CAPTURE'
    order.transactions[0]!.amountSet = money('50')
    order.totalReceivedSet = money('50')
    order.totalOutstandingSet = money('58.10')
    order.displayFinancialStatus = 'PARTIALLY_PAID'
    order.transactionsCount.count = 3
    expect(normalizeShopifyOrder(order).payments).toHaveLength(1)
  })

  it('imports retained quantities and VAT with gross receipts and linked refunds', () => {
    const order = partiallyRefundedOrder()
    order.transactions.reverse() // Shopify ordering must not determine parent insertion order.
    const result = normalizeShopifyOrder(order)
    expect(result.lines[0]).toMatchObject({ quantity: 1, unitPrice: 10810, vatRate: 8.1 })
    expect(result.totals).toMatchObject({ total: 10810, taxAmount: 810 })
    expect(result.payments).toMatchObject([
      { kind: 'receipt', amount: 21620, parentTransactionId: null },
      { kind: 'refund', amount: -10810, parentTransactionId: 'gid://shopify/OrderTransaction/1' }
    ])
  })

  it('reconciles returned tax-exclusive products without counting their VAT twice', () => {
    const order = partiallyRefundedOrder()
    order.taxesIncluded = false
    order.lineItems[0]!.originalTotalSet = money('200')
    order.refunds[0]!.refundLineItems.nodes[0]!.subtotalSet = money('100')
    expect(normalizeShopifyOrder(order).totals).toMatchObject({ total: 10810, taxAmount: 810 })
  })

  it('accumulates several refunds against the same receipt', () => {
    const order = partiallyRefundedOrder()
    Object.assign(order.lineItems[0]!, { quantity: 3, originalTotalSet: money('324.30'), taxLines: [{ rate: 0.081, priceSet: money('24.30') }] })
    order.totalReceivedSet = order.transactions[0]!.amountSet = money('324.30')
    order.totalRefundedSet = money('216.20')
    order.refunds.push({ ...structuredClone(order.refunds[0]!), id: 'second-refund' })
    order.transactions.push({ ...structuredClone(order.transactions[1]!), id: 'second-refund-transaction' })
    order.transactionsCount.count++
    const result = normalizeShopifyOrder(order)
    expect(result.payments.map(p => p.amount)).toEqual([32430, -10810, -10810])
    expect(result.totals.total).toBe(10810)
  })

  it('uses actual refunded allocations instead of prorating discounts by quantity', () => {
    const order = partiallyRefundedOrder()
    Object.assign(order.lineItems[0]!, { originalTotalSet: money('20'), discountAllocations: [{ allocatedAmountSet: money('3') }], taxLines: [] })
    Object.assign(order.refunds[0]!.refundLineItems.nodes[0]!, { subtotalSet: money('8'), totalTaxSet: money('0') })
    order.totalReceivedSet = order.transactions[0]!.amountSet = money('17')
    order.totalRefundedSet = order.transactions[1]!.amountSet = money('8')
    order.currentTotalPriceSet = money('9')
    order.currentTotalTaxSet = money('0')
    expect(normalizeShopifyOrder(order).lines[0]).toMatchObject({ quantity: 1, unitPrice: 900 })
  })

  it('omits fully returned products while retaining other products and rates', () => {
    const order = partiallyRefundedOrder()
    order.lineItems[0]!.quantity = 1
    order.lineItems[0]!.currentQuantity = 0
    order.lineItems[0]!.originalTotalSet = money('108.10')
    order.lineItems[0]!.taxLines[0]!.priceSet = money('8.10')
    order.lineItems.push({ ...order.lineItems[0]!, id: 'retained', name: 'Livre', currentQuantity: 1, originalTotalSet: money('102.60'), taxLines: [{ rate: 0.026, priceSet: money('2.60') }] })
    order.totalReceivedSet = order.transactions[0]!.amountSet = money('210.70')
    order.currentTotalPriceSet = money('102.60')
    order.currentTotalTaxSet = money('2.60')
    const result = normalizeShopifyOrder(order)
    expect(result.lines).toHaveLength(2)
    expect(result.lines[0]).toMatchObject({ label: 'Livre · SKU SCREEN-1', vatRate: 2.6, unitPrice: 10260 })
  })

  it.each([true, false])('reconciles a shipping refund (taxes included: %s)', (taxesIncluded) => {
    const order = orderFixture()
    order.taxesIncluded = taxesIncluded
    if (!taxesIncluded) order.lineItems[0]!.originalTotalSet = money('100')
    order.shippingLines = [{ id: 'shipping', title: 'Poste', isRemoved: false, discountedPriceSet: money(taxesIncluded ? '10.81' : '10'), taxLines: [{ rate: 0.081, priceSet: money('0.81') }] }]
    order.totalReceivedSet = order.transactions[0]!.amountSet = money('118.91')
    order.totalRefundedSet = money('10.81')
    order.displayFinancialStatus = 'PARTIALLY_REFUNDED'
    order.transactions.push({ ...order.transactions[0]!, id: 'refund-shipping', kind: 'REFUND', amountSet: money('10.81'), parentTransaction: { id: order.transactions[0]!.id } })
    order.transactionsCount.count++
    order.refunds = [{ id: 'refund', note: null, refundLineItems: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } }, refundShippingLines: { nodes: [{ shippingLine: { id: 'shipping' }, subtotalAmountSet: money(taxesIncluded ? '10.81' : '10'), taxAmountSet: money('0.81') }], pageInfo: { hasNextPage: false, endCursor: null } } }]
    expect(normalizeShopifyOrder(order).totals).toMatchObject({ total: 10810, taxAmount: 810 })
  })

  it.each(['parent', 'parent-limit', 'date', 'test', 'currency', 'pending', 'duplicate', 'amount', 'quantity', 'vat', 'truncated', 'unknown-line', 'full', 'missing-details'])('rejects unsafe partial refunds: %s', (condition) => {
    const order = partiallyRefundedOrder()
    const refund = order.transactions[1]!
    if (condition === 'parent') refund.parentTransaction = null
    if (condition === 'parent-limit') {
      order.transactions[0]!.amountSet = money('100')
      order.transactions.push({ ...order.transactions[0]!, id: 'another-receipt', amountSet: money('116.20') })
      order.transactionsCount.count++
    }
    if (condition === 'date') refund.processedAt = '2026-08-19T10:00:00Z'
    if (condition === 'test') refund.test = true
    if (condition === 'currency') refund.amountSet.shopMoney.currencyCode = 'EUR'
    if (condition === 'pending') refund.status = 'PENDING'
    if (condition === 'duplicate') refund.id = order.transactions[0]!.id
    if (condition === 'amount') refund.amountSet = money('108.11')
    if (condition === 'quantity') order.lineItems[0]!.currentQuantity = 2
    if (condition === 'vat') order.refunds[0]!.refundLineItems.nodes[0]!.totalTaxSet = money('8.11')
    if (condition === 'truncated') order.refunds[0]!.refundLineItems.pageInfo.hasNextPage = true
    if (condition === 'unknown-line') order.refunds[0]!.refundLineItems.nodes[0]!.lineItem.id = 'unknown'
    if (condition === 'full') order.displayFinancialStatus = 'REFUNDED'
    if (condition === 'missing-details') order.refunds = []
    expect(() => normalizeShopifyOrder(order)).toThrow()
  })

  it('requires manual reconciliation for a 1062-style replacement missing from Shopify', () => {
    const order = partiallyRefundedOrder()
    Object.assign(order.lineItems[0]!, { quantity: 1, currentQuantity: 0, originalTotalSet: money('205'), taxLines: [{ rate: 0.081, priceSet: money('15.36') }] })
    Object.assign(order.refunds[0]!.refundLineItems.nodes[0]!, { subtotalSet: money('205'), totalTaxSet: money('15.36') })
    order.totalReceivedSet = order.transactions[0]!.amountSet = money('205')
    order.totalRefundedSet = order.transactions[1]!.amountSet = money('40')
    order.currentTotalPriceSet = order.currentTotalTaxSet = money('0')
    expect(() => normalizeShopifyOrder(order)).toThrow(/articles de remplacement/)
  })

  it.each(['1e3', 'NaN', '', '1.001', '9007199254740991'])('rejects malformed or unrepresentable money %s', (value) => {
    expect(() => moneyToCents(value)).toThrow()
  })

  it.each(['refunded', 'cancelled', 'gift_card', 'store_credit', 'fees', 'currency', 'truncated', 'total', 'vat', 'excess'])('blocks unsupported/inconsistent order: %s', (condition) => {
    const order = orderFixture()
    if (condition === 'refunded') order.totalRefundedSet = money('1')
    if (condition === 'cancelled') order.cancelledAt = order.createdAt
    if (condition === 'gift_card' || condition === 'store_credit') order.transactions[0]!.gateway = condition
    if (condition === 'fees') order.currentTotalAdditionalFeesSet = money('1')
    if (condition === 'currency') order.presentmentCurrencyCode = 'EUR'
    if (condition === 'truncated') order.transactionsCount.count = 2
    if (condition === 'total') order.currentTotalPriceSet = money('108.11')
    if (condition === 'vat') order.currentTotalTaxSet = money('8.11')
    if (condition === 'excess') order.transactions[0]!.amountSet = money('200')
    expect(() => normalizeShopifyOrder(order)).toThrow()
  })
})
