import type { SavDetails } from '../../shared/types/sav'
import type { SmartphoneTradeIn } from '../../shared/types/smartphones'
import { sql } from 'drizzle-orm'
import { type AnySQLiteColumn, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { sentMailStatuses } from '../../shared/constants/email'
import { lineCategoryHints } from '../../shared/constants/pos'
import type { PaymentCategoryAllocation } from '../../shared/types/payment-categories'

export const backupSettings = sqliteTable('backup_settings', {
  id: integer('id').primaryKey(),
  refreshTokenEncrypted: text('refresh_token_encrypted'),
  accountEmail: text('account_email'),
  dailyEnabled: integer('daily_enabled', { mode: 'boolean' }).notNull().default(false)
})

export const backupRuns = sqliteTable('backup_runs', {
  id: text('id').primaryKey(),
  trigger: text('trigger', { enum: ['manual', 'scheduled'] }).notNull(),
  status: text('status', { enum: ['running', 'success', 'failed'] }).notNull(),
  startedAt: integer('started_at').notNull(),
  completedAt: integer('completed_at'),
  bytes: integer('bytes'),
  path: text('path'),
  contentHash: text('content_hash'),
  errorCode: text('error_code'),
  scheduleKey: text('schedule_key')
}, table => ({
  startedIdx: index('backup_runs_started_idx').on(table.startedAt),
  runningIdx: uniqueIndex('backup_runs_running_idx').on(table.status).where(sql`${table.status} = 'running'`),
  scheduleIdx: uniqueIndex('backup_runs_schedule_idx').on(table.scheduleKey)
}))

// Scope rows retain their monotonically increasing revision after lease expiry.
export const dossierScopes = sqliteTable('dossier_scopes', {
  key: text('key').primaryKey(),
  revision: integer('revision').notNull().default(0),
  generation: integer('generation').notNull().default(0),
  token: text('token'),
  ownerTabId: text('owner_tab_id'),
  ownerUserId: integer('owner_user_id'),
  ownerName: text('owner_name'),
  ownerStation: text('owner_station'),
  expiresAt: integer('expires_at').notNull().default(0)
})

export const dossierPresences = sqliteTable('dossier_presences', {
  id: text('id').primaryKey(),
  scopeKey: text('scope_key').notNull(),
  tabId: text('tab_id').notNull(),
  userId: integer('user_id').notNull(),
  name: text('name').notNull(),
  station: text('station').notNull(),
  dirty: integer('dirty', { mode: 'boolean' }).notNull().default(false),
  expiresAt: integer('expires_at').notNull()
}, table => ({
  scopeIdx: index('dossier_presences_scope_idx').on(table.scopeKey, table.expiresAt),
  expiryIdx: index('dossier_presences_expiry_idx').on(table.expiresAt)
}))

// One handover state shared by a dossier and its documents.
export const dossierHandovers = sqliteTable('dossier_handovers', {
  key: text('key').primaryKey(),
  collected: integer('collected', { mode: 'boolean' }).notNull().default(false),
  localOnly: integer('local_only', { mode: 'boolean' }).notNull().default(false),
  updatedAt: text('updated_at').notNull(),
  updatedBy: integer('updated_by').notNull(),
  operationId: text('operation_id'),
  operationExpiresAt: integer('operation_expires_at').notNull().default(0)
})

export const customers = sqliteTable('customers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().default(''),
  companyName: text('company_name'),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  addressLine1: text('address_line_1'),
  addressLine2: text('address_line_2'),
  postalCode: text('postal_code'),
  city: text('city'),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  emailIdx: index('customers_email_idx').on(table.email),
  normalizedEmailIdx: index('customers_normalized_email_idx').on(sql`lower(trim(${table.email}))`),
  nameOrderIdx: index('customers_name_order_idx').on(table.name, table.id),
  phoneIdx: index('customers_phone_idx').on(table.phone)
}))

// One stable walk-in identity, independent of its editable customer name or notes.
export const counterCustomer = sqliteTable('counter_customer', {
  id: integer('id').primaryKey(),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' })
})

export const companySettings = sqliteTable('company_settings', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address'),
  postalCode: text('postal_code'),
  city: text('city'),
  countryCode: text('country_code'),
  phone: text('phone'),
  email: text('email'),
  website: text('website'),
  vatNumber: text('vat_number'),
  bankName: text('bank_name'),
  iban: text('iban'),
  paymentTerms: text('payment_terms'),
  footerNotes: text('footer_notes'),
  customerSmsTemplatesJson: text('customer_sms_templates_json'),
  logoDataUrl: text('logo_data_url'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
})

export const catalogItems = sqliteTable('catalog_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sku: text('sku'),
  mobileSentrixJson: text('mobilesentrix_json'),
  type: text('type', { enum: ['product', 'repair', 'service'] }).notNull(),
  category: text('category').notNull().default('Autre'),
  brand: text('brand'),
  model: text('model'),
  serviceKind: text('service_kind'),
  keywordsJson: text('keywords_json'),
  defaultPrice: integer('default_price').notNull(),
  vatRate: real('vat_rate').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  nameIdx: index('catalog_items_name_idx').on(table.name),
  skuIdx: index('catalog_items_sku_lookup_idx').on(table.sku),
  typeIdx: index('catalog_items_type_idx').on(table.type),
  typeOrderIdx: index('catalog_items_type_order_idx').on(table.type, table.category, table.name, table.id),
  categoryIdx: index('catalog_items_category_idx').on(table.category),
  brandIdx: index('catalog_items_brand_idx').on(table.brand),
  modelIdx: index('catalog_items_model_idx').on(table.model),
  serviceKindIdx: index('catalog_items_service_kind_idx').on(table.serviceKind),
  activeIdx: index('catalog_items_is_active_idx').on(table.isActive)
}))

export const tickets = sqliteTable('tickets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ticketNumber: text('ticket_number').notNull(),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  type: text('type', { enum: ['repair', 'support', 'sale'] }).notNull(),
  status: text('status', {
    enum: [
      'new',
      'diagnosis',
      'awaiting_customer_approval',
      'approved',
      'in_progress',
      'waiting_parts',
      'ready_for_pickup',
      'delivered',
      'closed',
      'cancelled'
    ]
  }).notNull().default('new'),
  brand: text('brand'),
  model: text('model'),
  serialNumber: text('serial_number'),
  imei: text('imei'),
  accessCode: text('access_code'),
  simCode: text('sim_code'),
  issueDescription: text('issue_description').notNull(),
  internalNotes: text('internal_notes'),
  openedAt: text('opened_at').notNull(),
  closedAt: text('closed_at'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  numberIdx: uniqueIndex('tickets_ticket_number_idx').on(table.ticketNumber),
  customerIdx: index('tickets_customer_id_idx').on(table.customerId),
  statusIdx: index('tickets_status_idx').on(table.status),
  statusClosedAtIdx: index('tickets_status_closed_at_idx').on(table.status, table.closedAt),
  openedAtIdx: index('tickets_opened_at_idx').on(table.openedAt),
  statusOpenedAtIdIdx: index('tickets_status_opened_at_id_idx').on(table.status, table.openedAt, table.id)
}))

export const ticketEvents = sqliteTable('ticket_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  kind: text('kind', {
    enum: ['ticket_created', 'ticket_status_changed', 'ticket_closed', 'ticket_note_added', 'document_created', 'payment_recorded', 'ticket_sms_qr_opened']
  }).notNull(),
  label: text('label').notNull(),
  note: text('note'),
  metadataJson: text('metadata_json'),
  occurredAt: text('occurred_at').notNull(),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  ticketIdx: index('ticket_events_ticket_id_idx').on(table.ticketId),
  occurredAtIdx: index('ticket_events_occurred_at_idx').on(table.occurredAt),
  kindIdx: index('ticket_events_kind_idx').on(table.kind)
}))

export const documents = sqliteTable('documents', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  documentNumber: text('document_number').notNull(),
  type: text('type', { enum: ['quote', 'customer_order', 'invoice', 'sav'] }).notNull(),
  status: text('status', { enum: ['draft', 'issued', 'paid', 'cancelled'] }).notNull().default('draft'),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
  savId: integer('sav_id').references((): AnySQLiteColumn => documents.id, { onDelete: 'restrict' }),
  sav: text('sav_details', { mode: 'json' }).$type<SavDetails>(),
  issuedAt: text('issued_at').notNull(),
  dueDate: text('due_date'),
  subtotal: integer('subtotal').notNull(),
  taxAmount: integer('tax_amount').notNull(),
  total: integer('total').notNull(),
  creditedTotal: integer('credited_total').notNull().default(0),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  numberIdx: uniqueIndex('documents_document_number_idx').on(table.documentNumber),
  customerIdx: index('documents_customer_id_idx').on(table.customerId),
  ticketIdx: index('documents_ticket_id_idx').on(table.ticketId),
  savIdx: index('documents_sav_id_idx').on(table.savId),
  settlementScopeIdx: index('documents_settlement_scope_idx').on(table.ticketId, table.customerId, table.type, table.status),
  typeIdx: index('documents_type_idx').on(table.type),
  typeIssuedAtIdIdx: index('documents_type_issued_at_id_idx').on(table.type, table.issuedAt, table.id),
  statusIdx: index('documents_status_idx').on(table.status),
  issuedAtIdx: index('documents_issued_at_idx').on(table.issuedAt),
  issuedAtIdIdx: index('documents_issued_at_id_idx').on(table.issuedAt, table.id)
}))

export const numberSequences = sqliteTable('number_sequences', {
  scope: text('scope').primaryKey(),
  lastValue: integer('last_value').notNull()
})

export const documentLines = sqliteTable('document_lines', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  documentId: integer('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, { onDelete: 'set null' }),
  label: text('label').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(),
  vatRate: real('vat_rate').notNull(),
  lineTotal: integer('line_total').notNull(),
  categoryHint: text('category_hint', { enum: lineCategoryHints })
}, table => ({
  documentIdx: index('document_lines_document_id_idx').on(table.documentId),
  catalogItemIdx: index('document_lines_catalog_item_id_idx').on(table.catalogItemId),
  categoryIdx: index('document_lines_category_hint_idx').on(table.categoryHint)
}))

export const documentImports = sqliteTable('document_imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  documentId: integer('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  source: text('source', {
    enum: [
      'woocommerce_order',
      'shopify_order',
      'shopify_payment',
      'api_document_create',
      'api_sale_create_and_pay',
      'api_document_mark_paid',
      'api_payment_create',
      'api_payment_refund',
      'api_payment_void'
    ]
  }).notNull(),
  externalId: text('external_id').notNull(),
  externalNumber: text('external_number').notNull(),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  documentIdx: index('document_imports_document_id_idx').on(table.documentId),
  sourceExternalIdIdx: uniqueIndex('document_imports_source_external_id_idx').on(table.source, table.externalId),
  sourceExternalNumberIdx: index('document_imports_source_external_number_idx').on(table.source, table.externalNumber)
}))

export const ticketLines = sqliteTable('ticket_lines', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, { onDelete: 'set null' }),
  label: text('label').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(),
  vatRate: real('vat_rate').notNull(),
  lineTotal: integer('line_total').notNull(),
  categoryHint: text('category_hint', { enum: lineCategoryHints })
}, table => ({
  ticketIdx: index('ticket_lines_ticket_id_idx').on(table.ticketId),
  catalogItemIdx: index('ticket_lines_catalog_item_id_idx').on(table.catalogItemId),
  categoryIdx: index('ticket_lines_category_hint_idx').on(table.categoryHint)
}))

export const payments = sqliteTable('payments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  documentId: integer('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['receipt', 'refund'] }).notNull().default('receipt'),
  originalPaymentId: integer('original_payment_id').references((): AnySQLiteColumn => payments.id, { onDelete: 'restrict' }),
  recordedBy: text('recorded_by'),
  voidedAt: text('voided_at'),
  voidReason: text('void_reason'),
  method: text('method', { enum: ['cash', 'card_twint', 'bank_transfer', 'stripe', 'shopify'] }).notNull(),
  status: text('status', { enum: ['pending', 'paid', 'refunded', 'cancelled'] }).notNull().default('pending'),
  amount: integer('amount').notNull(),
  paidAt: text('paid_at').notNull(),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  originalPaymentIdx: index('payments_original_payment_idx').on(table.originalPaymentId),
  documentIdx: index('payments_document_id_idx').on(table.documentId),
  documentSettlementIdx: index('payments_document_settlement_idx').on(table.documentId, table.status, table.amount),
  paidAtIdx: index('payments_paid_at_idx').on(table.paidAt),
  paidPeriodIdx: index('payments_paid_period_idx').on(table.status, table.paidAt, table.method, table.amount, table.documentId),
  methodIdx: index('payments_method_idx').on(table.method),
  statusIdx: index('payments_status_idx').on(table.status),
  customerIdx: index('payments_customer_id_idx').on(table.customerId),
  documentPaidAtIdIdx: index('payments_document_id_paid_at_id_idx').on(table.documentId, table.paidAt, table.id)
}))

// Reporting metadata only: never edits the payment ledger or commercial lines.
export const paymentClassifications = sqliteTable('payment_classifications', {
  paymentId: integer('payment_id').primaryKey().references(() => payments.id, { onDelete: 'cascade' }),
  allocations: text('allocations', { mode: 'json' }).$type<PaymentCategoryAllocation[] | null>(),
  revision: integer('revision').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
  updatedBy: integer('updated_by').notNull()
})

// Commercial reductions are distinct from cash movements. The cached document
// total is maintained atomically by migration triggers for all SQL callers.
export const documentCredits = sqliteTable('document_credits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  documentId: integer('document_id').notNull().references(() => documents.id, { onDelete: 'restrict' }),
  paymentId: integer('payment_id').notNull().references(() => payments.id, { onDelete: 'restrict' }),
  amount: integer('amount').notNull(),
  reason: text('reason').notNull(),
  createdAt: text('created_at').notNull()
}, table => ({
  documentIdx: index('document_credits_document_idx').on(table.documentId),
  paymentIdx: uniqueIndex('document_credits_payment_idx').on(table.paymentId)
}))

export const smartphoneStocks = sqliteTable('smartphone_stocks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  model: text('model').notNull(),
  imei: text('imei'),
  sku: text('sku'),
  capacity: text('capacity').notNull(),
  supplier: text('supplier'),
  tradeIn: text('trade_in_json', { mode: 'json' }).$type<SmartphoneTradeIn>(),
  stockedAt: text('stocked_at').notNull(),
  sold: integer('sold', { mode: 'boolean' }).notNull().default(false)
}, table => ({
  modelIdx: index('smartphone_stocks_model_idx').on(table.model),
  soldIdIdx: index('smartphone_stocks_sold_id_idx').on(table.sold, table.id),
  imeiIdx: uniqueIndex('smartphone_stocks_imei_idx').on(table.imei),
  skuIdx: uniqueIndex('smartphone_stocks_sku_idx').on(table.sku)
}))

export const employees = sqliteTable('employees', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().default(''),
  email: text('email'),
  color: text('color').notNull(),
  vacationDaysPerYear: integer('vacation_days_per_year').notNull().default(25),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  nameIdx: index('employees_name_idx').on(table.name),
  activeIdx: index('employees_is_active_idx').on(table.isActive)
}))

export const vacationEntries = sqliteTable('vacation_entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  type: text('type', { enum: ['full_day', 'half_day_am', 'half_day_pm'] }).notNull().default('full_day'),
  status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
  businessDays: real('business_days').notNull(),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  employeeIdx: index('vacation_entries_employee_id_idx').on(table.employeeId),
  startDateIdx: index('vacation_entries_start_date_idx').on(table.startDate),
  endDateIdx: index('vacation_entries_end_date_idx').on(table.endDate),
  statusIdx: index('vacation_entries_status_idx').on(table.status)
}))

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(sql`0`),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
}, table => ({
  emailIdx: uniqueIndex('users_email_idx').on(table.email)
}))

export const loginAttempts = sqliteTable('login_attempts', {
  key: text('key').primaryKey(),
  failCount: integer('fail_count').notNull().default(0),
  firstFailedAt: integer('first_failed_at').notNull().default(0),
  lockedUntil: integer('locked_until').notNull().default(0),
  updatedAt: integer('updated_at').notNull().default(0)
})

// Durable POS history, independent of the provider's message-preview retention.
export const sentEmails = sqliteTable('sent_emails', {
  id: text('id').primaryKey(),
  documentId: integer('document_id').references(() => documents.id, { onDelete: 'set null' }),
  actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
  idempotencyKey: text('idempotency_key').notNull(),
  fingerprint: text('fingerprint').notNull(),
  from: text('from_address').notNull(),
  to: text('to_addresses', { mode: 'json' }).$type<string[]>().notNull(),
  replyTo: text('reply_to', { mode: 'json' }).$type<string[]>().notNull(),
  subject: text('subject').notNull(),
  bodyText: text('body_text').notNull(),
  attachments: text('attachments', { mode: 'json' }).$type<Array<{ filename: string, type: string, size: number }>>().notNull(),
  providerMessageId: text('provider_message_id'),
  status: text('status', { enum: sentMailStatuses }).notNull(),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  lastEventAt: text('last_event_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
}, table => ({
  idempotencyIdx: uniqueIndex('sent_emails_idempotency_idx').on(table.idempotencyKey),
  providerIdx: uniqueIndex('sent_emails_provider_idx').on(table.providerMessageId),
  createdIdx: index('sent_emails_created_idx').on(table.createdAt, table.id),
  documentIdx: index('sent_emails_document_idx').on(table.documentId)
}))

// Also holds early events until send() has returned the provider message ID.
export const sentEmailEvents = sqliteTable('sent_email_events', {
  id: text('id').primaryKey(),
  providerMessageId: text('provider_message_id').notNull(),
  recipient: text('recipient').notNull(),
  sender: text('sender').notNull(),
  status: text('status', { enum: sentMailStatuses }).notNull(),
  occurredAt: text('occurred_at').notNull(),
  createdAt: text('created_at').notNull()
}, table => ({
  messageIdx: index('sent_email_events_message_idx').on(table.providerMessageId, table.occurredAt)
}))

export const smartphoneReservationRequests = sqliteTable('smartphone_reservation_requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  model: text('model').notNull(),
  storage: text('storage').notNull(),
  requestedAt: text('requested_at').notNull(),
  status: text('status', { enum: ['pending', 'contacted', 'sold'] }).notNull().default('pending'),
  notes: text('notes')
}, table => ({
  nameIdx: index('smartphone_reservation_requests_name_idx').on(table.name),
  requestedAtIdx: index('smartphone_reservation_requests_requested_at_idx').on(table.requestedAt),
  requestedAtIdIdx: index('smartphone_reservation_requests_requested_at_id_idx').on(table.requestedAt, table.id),
  statusIdx: index('smartphone_reservation_requests_status_idx').on(table.status),
  statusRequestedAtIdIdx: index('smartphone_reservation_requests_status_requested_at_id_idx').on(table.status, table.requestedAt, table.id)
}))

// Versioned reference data, independent from stock and customer records.
export const tacBlocks = sqliteTable('tac_blocks', {
  id: text('id').primaryKey(),
  version: text('version').notNull(),
  prefix: text('prefix').notNull(),
  payload: text('payload').notNull()
}, table => ({
  versionPrefixIdx: uniqueIndex('tac_blocks_version_prefix_idx').on(table.version, table.prefix)
}))

export const tacSyncState = sqliteTable('tac_sync_state', {
  id: integer('id').primaryKey(),
  activeVersion: text('active_version'),
  previousVersion: text('previous_version'),
  sourceCommit: text('source_commit'),
  checkedAt: integer('checked_at'),
  updatedAt: integer('updated_at'),
  entryCount: integer('entry_count').notNull().default(0),
  ignoredCount: integer('ignored_count').notNull().default(0),
  conflictCount: integer('conflict_count').notNull().default(0),
  lockToken: text('lock_token'),
  lockUntil: integer('lock_until').notNull().default(0),
  lastError: text('last_error')
})
