import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// payroll.view is read-only; changes and exports need payroll.edit
// (migration 20261225012219_payroll_view_is_read_only_and_lock_sent_invoices).
const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('payroll.edit gating', () => {
  const ts = read('../pages/timesheets/Timesheets.jsx')
  const gusto = read('../../supabase/functions/gusto-proxy/index.ts')

  it('Timesheets exports use payroll.edit, not rank', () => {
    expect(ts).toContain("const canEditPayroll = usePermission('payroll.edit')")
    expect(ts).toContain('const canExport = canEditPayroll')
    expect(ts).not.toMatch(/canExport\s*=\s*atLeast/)
  })

  it('Close Period needs payroll.edit', () => {
    expect(ts).toContain('{canEditPayroll && <button onClick={closePeriod}')
  })

  it('Tax Forms needs payroll.view to see and payroll.edit to download', () => {
    expect(ts).toContain("...(canViewPayroll?[['taxforms','Tax Forms']]:[])")
    expect(ts).toContain('canDownload={canEditPayroll}')
  })

  it('gusto-proxy needs payroll.edit for every action except reading a pay stub link', () => {
    expect(gusto).toContain("await requirePermission(caller, 'payroll.view')")
    expect(gusto).toContain("if (action !== 'pay-stub-url') await requirePermission(caller, 'payroll.edit')")
  })
})

describe('Close Period', () => {
  const ts = read('../pages/timesheets/Timesheets.jsx')
  it('calls close_pay_period instead of writing a status the database does not allow', () => {
    expect(ts).toContain("supabase.rpc('close_pay_period'")
    expect(ts).not.toContain("update({ status:'closed' })")
  })
  it('No Show All is removed (the database has no no_show status)', () => {
    expect(ts).not.toContain('noShowAll')
    expect(ts).not.toContain("status: 'no_show'")
  })
  it('clock-out finds the open timesheet by clock-in time, not date', () => {
    const ci = read('../pages/clockin/clockin.jsx')
    expect(ci).toContain(".gte('clock_in', new Date(Date.now() - OPEN_TIMESHEET_LOOKBACK_MS).toISOString())")
    expect(ci).not.toContain(".gte('date', startOfDay")
  })
})
