// Server copy of src/lib/invoiceRules.js invoiceSendBlock (kept in step by
// src/lib/invoiceRules.test.js). No Deno imports, so tests can load it.

export function invoiceSendBlock({ total, itemCount }: { total: unknown; itemCount: unknown }): string | null {
  if (!(Number(itemCount) > 0)) return 'This invoice has no line items. Add at least one line before sending.'
  if (!(Math.round((Number(total) || 0) * 100) > 0)) return 'This invoice total is $0.00. Add a line with a rate before sending.'
  return null
}

// deno-lint-ignore no-explicit-any
type Db = { from: (t: string) => any }

// Count the invoice's line items and return the refusal reason, or null.
export async function invoiceSendRefusal(db: Db, invoice: { id: string; total: unknown }): Promise<string | null> {
  const { count, error } = await db.from('invoice_item').select('id', { count: 'exact', head: true }).eq('invoice_id', invoice.id)
  if (error) throw new Error('Could not check the invoice line items')
  return invoiceSendBlock({ total: invoice.total, itemCount: count ?? 0 })
}
