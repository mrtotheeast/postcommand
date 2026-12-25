// Invoice rules shared by the invoice form and the send buttons.
// The server copy is supabase/functions/_shared/invoiceRules.ts (same text;
// src/lib/invoiceRules.test.js checks the two agree).

const num = v => (String(v ?? '').trim() === '' ? NaN : Number(v))

// A line counts when it has a description, a quantity above 0 and a rate above 0.
export function lineIsValid(it) {
  return !!String(it?.description ?? '').trim() && num(it?.quantity) > 0 && num(it?.unit_price) > 0
}

// A line the user has not touched at all (the default empty row).
export function lineIsBlank(it) {
  const desc = String(it?.description ?? '').trim()
  const price = num(it?.unit_price)
  return !desc && (Number.isNaN(price) || price === 0)
}

// Field errors for the line items, keyed item_<i>_<field>, in screen order.
// Blank rows are ignored; partly filled rows must be completed; at least one
// valid row is required (the message goes on the first row).
export function invoiceLineErrors(items) {
  const map = {}
  const list = Array.isArray(items) ? items : []
  list.forEach((it, idx) => {
    if (lineIsBlank(it)) return
    const desc = String(it?.description ?? '').trim()
    map[`item_${idx}_description`] = desc ? null : 'Enter a description for this line, or remove it.'
    map[`item_${idx}_quantity`] = num(it?.quantity) > 0 ? null : 'Enter a quantity above 0.'
    map[`item_${idx}_unit_price`] = num(it?.unit_price) > 0 ? null : 'Enter a rate above 0.'
  })
  if (!list.some(lineIsValid) && !Object.values(map).some(Boolean)) {
    map.item_0_description = 'Add at least one line with a description, quantity and rate.'
  }
  return map
}

// Why an invoice cannot be sent (or marked sent), or null when it can.
export function invoiceSendBlock({ total, itemCount }) {
  if (!(Number(itemCount) > 0)) return 'This invoice has no line items. Add at least one line before sending.'
  if (!(Math.round((Number(total) || 0) * 100) > 0)) return 'This invoice total is $0.00. Add a line with a rate before sending.'
  return null
}

// Same check for an invoice row loaded with invoice_item(*).
export function invoiceRowSendBlock(inv) {
  return invoiceSendBlock({ total: inv?.total, itemCount: Array.isArray(inv?.invoice_item) ? inv.invoice_item.length : 0 })
}

// Why an invoice's content (client, dates, lines, totals) cannot be edited or
// the invoice deleted, or null when it can. Once an invoice is sent it is a
// record the client has; the database trigger invoice_lock_sent and the
// invoice_item policy refuse changes once sent_at is set. Status changes such
// as Mark Paid stay allowed.
const EDITABLE_STATUSES = new Set(['draft', 'send_failed'])
export function invoiceEditBlock(inv) {
  if (!inv) return null
  if (inv.sent_at || !EDITABLE_STATUSES.has(inv.status || 'draft')) {
    return 'This invoice has been sent and can no longer be changed.'
  }
  return null
}

// A sent invoice that is not paid can be voided. Voiding keeps the record; the
// database stamps voided_at and voided_by (trigger invoice_void_guard). Unsent
// drafts are deleted instead.
export function invoiceCanVoid(inv) {
  if (!inv || ['paid', 'void', 'cancelled'].includes(inv.status)) return false
  return !!inv.sent_at || inv.status === 'sent' || inv.status === 'overdue'
}
