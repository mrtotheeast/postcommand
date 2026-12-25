import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { lineIsValid, invoiceLineErrors, invoiceSendBlock, invoiceRowSendBlock, invoiceEditBlock, invoiceCanVoid } from './invoiceRules'
import { invoiceSendBlock as serverSendBlock, invoiceSendRefusal } from '../../supabase/functions/_shared/invoiceRules.ts'
import { collectErrors } from './formErrors'

const EMPTY = { description: '', quantity: 1, unit_price: 0, amount: 0 }
const first = map => Object.keys(collectErrors(map))[0] || null
const fn = name => readFileSync(fileURLToPath(new URL(`../../supabase/functions/${name}/index.ts`, import.meta.url)), 'utf8')

describe('invoice form: line items', () => {
  it('all lines empty: Save is refused with a message on the first line', () => {
    const errs = invoiceLineErrors([{ ...EMPTY }, { ...EMPTY }])
    expect(first(errs)).toBe('item_0_description')
    expect(errs.item_0_description).toBe('Add at least one line with a description, quantity and rate.')
  })

  it('no lines at all is refused too', () => {
    expect(first(invoiceLineErrors([]))).toBe('item_0_description')
  })

  it('a line needs a description, a quantity above 0 and a rate above 0', () => {
    expect(lineIsValid({ description: 'Security services', quantity: 8, unit_price: 35 })).toBe(true)
    expect(lineIsValid({ description: 'Security services', quantity: 8, unit_price: 0 })).toBe(false)
    expect(lineIsValid({ description: 'Security services', quantity: 0, unit_price: 35 })).toBe(false)
    expect(lineIsValid({ description: '  ', quantity: 8, unit_price: 35 })).toBe(false)
    expect(lineIsValid({ description: 'x', quantity: '', unit_price: '35' })).toBe(false)
  })

  it('a description with a $0 rate is refused (it would make a $0.00 invoice)', () => {
    const errs = invoiceLineErrors([{ description: 'Security services', quantity: 8, unit_price: 0 }])
    expect(collectErrors(errs)).toEqual({ item_0_unit_price: 'Enter a rate above 0.' })
  })

  it('a rate without a description is refused', () => {
    const errs = invoiceLineErrors([{ description: '', quantity: 1, unit_price: 50 }])
    expect(collectErrors(errs)).toEqual({ item_0_description: 'Enter a description for this line, or remove it.' })
  })

  it('one valid line passes; untouched blank rows are ignored', () => {
    const errs = invoiceLineErrors([{ description: 'Patrol', quantity: 4, unit_price: 40 }, { ...EMPTY }])
    expect(collectErrors(errs)).toEqual({})
  })

  it('points at the first bad line, in screen order', () => {
    const errs = invoiceLineErrors([{ description: 'Patrol', quantity: 4, unit_price: 40 }, { description: 'Overtime', quantity: 0, unit_price: 60 }])
    expect(first(errs)).toBe('item_1_quantity')
  })
})

describe('Send and Mark Sent are blocked for empty or $0.00 invoices', () => {
  it('no items', () => {
    expect(invoiceSendBlock({ total: 100, itemCount: 0 })).toMatch(/no line items/)
    expect(invoiceRowSendBlock({ total: 100, invoice_item: [] })).toMatch(/no line items/)
    expect(invoiceRowSendBlock({ total: 100 })).toMatch(/no line items/)
  })
  it('$0.00 total', () => {
    expect(invoiceSendBlock({ total: 0, itemCount: 2 })).toMatch(/\$0\.00/)
    expect(invoiceSendBlock({ total: 0.004, itemCount: 2 })).toMatch(/\$0\.00/)
    expect(invoiceSendBlock({ total: null, itemCount: 2 })).toMatch(/\$0\.00/)
  })
  it('a real invoice can be sent', () => {
    expect(invoiceRowSendBlock({ total: 320, invoice_item: [{ id: 1 }] })).toBeNull()
  })
  it('the server copy gives the same answers', () => {
    const cases = [[0, 0], [100, 0], [0, 1], [0.004, 3], [12.5, 1], [null, null], ['250', '2']]
    for (const [total, itemCount] of cases) expect(serverSendBlock({ total, itemCount })).toBe(invoiceSendBlock({ total, itemCount }))
  })
})

describe('server-side refusal', () => {
  function fakeDb({ count = 0, error = null } = {}) {
    const calls = []
    const q = { select: (...a) => { calls.push(['select', ...a]); return q }, eq: (...a) => { calls.push(['eq', ...a]); return Promise.resolve({ count, error }) } }
    return { calls, from: t => { calls.push(['from', t]); return q } }
  }

  it('refuses an invoice with no invoice_item rows', async () => {
    const db = fakeDb({ count: 0 })
    await expect(invoiceSendRefusal(db, { id: 'inv1', total: 500 })).resolves.toMatch(/no line items/)
    expect(db.calls).toContainEqual(['from', 'invoice_item'])
    expect(db.calls).toContainEqual(['eq', 'invoice_id', 'inv1'])
  })
  it('refuses a $0.00 invoice that has items', async () => {
    await expect(invoiceSendRefusal(fakeDb({ count: 2 }), { id: 'inv1', total: 0 })).resolves.toMatch(/\$0\.00/)
  })
  it('allows a normal invoice', async () => {
    await expect(invoiceSendRefusal(fakeDb({ count: 2 }), { id: 'inv1', total: 320 })).resolves.toBeNull()
  })
  it('fails closed when the item count cannot be read', async () => {
    await expect(invoiceSendRefusal(fakeDb({ error: { message: 'x' } }), { id: 'inv1', total: 320 })).rejects.toThrow()
  })

  it('send-email checks before every invoice email (user and scheduled paths)', () => {
    const src = fn('send-email')
    expect(src).toContain("import { invoiceSendRefusal } from '../_shared/invoiceRules.ts'")
    const checks = src.match(/const refusal = await invoiceSendRefusal\(admin, inv\)\n\s*if \(refusal\) throw new HttpError\(422, refusal\)\n\s*invoice = inv/g) || []
    expect(checks.length).toBe(2)
    expect(src.match(/invoice = inv\b/g).length).toBe(2)   // no other way to load an invoice
  })
  it('scheduled sending skips empty invoices', () => {
    expect(fn('process-scheduled-invoices')).toMatch(/invoiceSendRefusal\(supabase, invoice\)\n\s*if \(refusal\) \{ skipped\+\+; continue \}/)
  })
  it('generate-invoice-pdf refuses an invoice with no items', () => {
    expect(fn('generate-invoice-pdf')).toMatch(/invoice\.invoice_item\.length === 0\) \{\n\s*throw new HttpError\(422/)
  })
})

describe('invoiceEditBlock', () => {
  it('allows new invoices and unsent drafts', () => {
    expect(invoiceEditBlock(null)).toBeNull()
    expect(invoiceEditBlock({ status: 'draft', sent_at: null })).toBeNull()
    expect(invoiceEditBlock({ status: 'send_failed', sent_at: null })).toBeNull()
  })
  it('locks anything with sent_at, whatever the status', () => {
    expect(invoiceEditBlock({ status: 'draft', sent_at: '2026-12-01T00:00:00Z' })).toMatch(/sent/)
  })
  it('locks sent, paid, overdue, void and cancelled invoices even without sent_at', () => {
    for (const status of ['sent', 'paid', 'overdue', 'void', 'cancelled']) {
      expect(invoiceEditBlock({ status, sent_at: null })).toMatch(/sent/)
    }
  })
})

describe('sent-invoice lock wiring', () => {
  const src = readFileSync(new URL('../pages/invoices/Invoices.jsx', import.meta.url), 'utf8')
  it('Mark Sent also records sent_at', () => {
    expect(src).toContain("status === 'sent' ? { status, sent_at: new Date().toISOString() } : { status }")
  })
  it('the invoice form refuses to save a locked invoice', () => {
    expect(src).toMatch(/const locked = invoiceEditBlock\(invoice\)\s*\n\s*if \(locked\)/)
  })
})

describe('invoiceCanVoid', () => {
  it('allows sent and overdue invoices, and anything with sent_at', () => {
    expect(invoiceCanVoid({ status: 'sent' })).toBe(true)
    expect(invoiceCanVoid({ status: 'overdue' })).toBe(true)
    expect(invoiceCanVoid({ status: 'send_failed', sent_at: '2026-12-01T00:00:00Z' })).toBe(true)
  })
  it('refuses drafts, paid, void and cancelled invoices', () => {
    expect(invoiceCanVoid(null)).toBe(false)
    expect(invoiceCanVoid({ status: 'draft' })).toBe(false)
    expect(invoiceCanVoid({ status: 'send_failed' })).toBe(false)
    for (const status of ['paid', 'void', 'cancelled']) expect(invoiceCanVoid({ status, sent_at: '2026-12-01T00:00:00Z' })).toBe(false)
  })
})

describe('close-period, invoice lock and void migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261225015426_close_period_permission_invoice_lock_and_void.sql', import.meta.url), 'utf8')
  it('closes a period with a column and an RPC that needs payroll.edit, never a status value', () => {
    expect(sql).toContain('add column if not exists period_closed_at timestamptz')
    expect(sql).toMatch(/function public\.close_pay_period[\s\S]*?if not public\.has_permission\('payroll\.edit'\)/)
    expect(sql).not.toMatch(/status\s*(=|:=)\s*'closed'/)
    expect(sql).toContain('before insert or update or delete on public.timesheet')
  })
  it('limits people to clocking in and out of their own timesheets', () => {
    expect(sql).toContain("raise exception 'You can only clock out of your own timesheet. Ask a supervisor to correct it.'")
    expect(sql).toContain('new.clock_out := now();')
    expect(sql).toContain('new.clock_in := now();')
    expect(sql).toMatch(/alter policy timesheet_update_own_v2 on public\.timesheet\s+using \(.*clock_out is null and status = 'pending'\)/)
  })
  it('adds the manual-entry columns and uses the site, then company, then New York time zone for the work date', () => {
    expect(sql).toContain('add column if not exists is_manual_entry boolean not null default false')
    expect(sql).toContain('add column if not exists entered_by uuid references public.employee(id) on delete set null')
    expect(sql).toContain('new.date := public.timesheet_work_date(new.site_id, new.company_id, new.clock_in);')
    expect(sql).toMatch(/from public\.site s where s\.id = p_site[\s\S]*from public\.company c where c\.id = p_company[\s\S]*tz := 'America\/New_York'/)
    expect(sql).not.toMatch(/at time zone 'utc'/)
  })
  it('lets approvers insert manual entries for others only', () => {
    expect(sql).toMatch(/create policy timesheet_insert_manual_v2[\s\S]*employee_id is distinct from \(select auth_employee_id\(\)\)[\s\S]*can_act_on\('timesheets\.approve', employee_id\)/)
  })
  it('locks the four extra fields on sent invoices', () => {
    for (const f of ['due_date', 'client_email', 'client_address', 'notes']) {
      expect(sql).toContain(`new.${f}`)
      expect(sql).toContain(`old.${f}`)
    }
  })
  it('backfills sent_at only for sent, paid and overdue invoices', () => {
    expect(sql).toMatch(/where sent_at is null\s+and status in \('sent','paid','overdue'\)/)
  })
  it('stamps who and when on void', () => {
    expect(sql).toContain('new.voided_at := now();')
    expect(sql).toContain('new.voided_by := auth.uid();')
  })
  it('has no comment lines, so it can be run as-is', () => {
    expect(sql).not.toMatch(/^\s*--/m)
  })
})
