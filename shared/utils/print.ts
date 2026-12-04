import type { CustomerRecord, DocumentType, PrintProfile } from '../types/pos'
import { formatCustomerContactName } from './pos'

export function buildCustomerPrintBlock(customer: CustomerRecord) {
  const customerContactName = formatCustomerContactName(customer)
  const customerAddress = [
    customer.addressLine1,
    customer.addressLine2,
    [customer.postalCode, customer.city].filter(Boolean).join(' ').trim()
  ].filter((line): line is string => Boolean(line))

  const windowLines = [
    customer.displayName,
    customerContactName,
    ...customerAddress,
    customer.phone,
    customerAddress.length ? null : customer.email
  ].filter((line): line is string => Boolean(line))

  return { customerContactName, customerAddress, windowLines }
}

const documentPrintProfiles: Record<DocumentType, PrintProfile[]> = {
  sav: ['a4'],
  quote: ['a4'],
  customer_order: ['a4'],
  invoice: ['a4', 'thermal']
}

const ticketPrintProfiles: PrintProfile[] = ['a4', 'thermal']

export const printProfileLabels: Record<PrintProfile, string> = {
  a4: 'A4',
  thermal: 'Thermique 80 mm'
}

export function getDocumentPrintProfiles(type: DocumentType | null | undefined) {
  if (!type) {
    return []
  }

  return [...documentPrintProfiles[type]]
}

export function supportsDocumentPrintProfile(
  type: DocumentType | null | undefined,
  profile: PrintProfile
) {
  return getDocumentPrintProfiles(type).includes(profile)
}

export function getTicketPrintProfiles() {
  return [...ticketPrintProfiles]
}

export function supportsTicketPrintProfile(profile: PrintProfile) {
  return ticketPrintProfiles.includes(profile)
}
