import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  credentialFromForm, validateCredentialForm, emptyCredentialForm, typeLabel, credentialState,
  sortCredentials, credentialTitle, isFromHub, canRevoke, safeVerificationUrl, formatDay, CREDENTIAL_COLUMNS,
} from './credentials'

const NOW = new Date(2026, 11, 22, 10, 0, 0)   // Dec 22 2026, local time
const ids = { companyId: 'co', employeeId: 'emp' }

describe('credentialFromForm (field mapping)', () => {
  it('maps the old form fields to credential columns', () => {
    const row = credentialFromForm({ type: 'guard_card', name: '', number: ' GC-123 ', issued_date: '2026-01-05', expiry_date: '2028-01-05', issuing_authority: 'State Board', notes: 'n' }, ids, NOW)
    expect(row).toEqual({
      company_id: 'co', employee_id: 'emp',
      credential_type: 'guard_card', credential_name: 'Guard card', credential_number: 'GC-123',
      issue_date: '2026-01-05', expiry_date: '2028-01-05', issuing_authority: 'State Board', notes: 'n',
      status: 'active',
    })
  })
  it('uses a custom name when given', () => {
    expect(credentialFromForm({ ...emptyCredentialForm(), type: 'other', name: 'Baton certification' }, ids, NOW).credential_name).toBe('Baton certification')
  })
  it('blank fields become null', () => {
    const row = credentialFromForm(emptyCredentialForm(), ids, NOW)
    expect([row.credential_number, row.issue_date, row.expiry_date, row.issuing_authority, row.notes]).toEqual([null, null, null, null, null])
  })
  it('an already-past expiry is saved as expired', () => {
    expect(credentialFromForm({ ...emptyCredentialForm(), expiry_date: '2026-12-21' }, ids, NOW).status).toBe('expired')
    expect(credentialFromForm({ ...emptyCredentialForm(), expiry_date: '2026-12-22' }, ids, NOW).status).toBe('active')
  })
  it('never writes source, id, or a revoked status', () => {
    const row = credentialFromForm(emptyCredentialForm(), ids, NOW)
    expect(row).not.toHaveProperty('source')
    expect(row).not.toHaveProperty('id')
    expect(row.status).not.toBe('revoked')
  })
})

describe('validateCredentialForm', () => {
  it('accepts the default form', () => {
    expect(validateCredentialForm(emptyCredentialForm())).toEqual([])
  })
  it('requires a name for "other"', () => {
    expect(validateCredentialForm({ ...emptyCredentialForm(), type: 'other' })).toEqual(['Enter a name for this credential.'])
  })
  it('rejects an unknown type and expiry before issue', () => {
    expect(validateCredentialForm({ ...emptyCredentialForm(), type: 'x' })).toContain('Choose a credential type.')
    expect(validateCredentialForm({ ...emptyCredentialForm(), issued_date: '2026-05-01', expiry_date: '2026-04-01' })).toEqual(['The expiry date is before the issued date.'])
  })
})

describe('credentialState and display', () => {
  it('revoked wins over dates', () => {
    expect(credentialState({ status: 'revoked', expiry_date: '2030-01-01' }, NOW)).toBe('revoked')
  })
  it('uses the expiry date: expired, expiring within 60 days, active', () => {
    expect(credentialState({ status: 'active', expiry_date: '2026-12-21' }, NOW)).toBe('expired')
    expect(credentialState({ status: 'active', expiry_date: '2026-12-22' }, NOW)).toBe('expiring')
    expect(credentialState({ status: 'active', expiry_date: '2027-02-20' }, NOW)).toBe('expiring')
    expect(credentialState({ status: 'active', expiry_date: '2027-02-21' }, NOW)).toBe('active')
    expect(credentialState({ status: 'active', expiry_date: null }, NOW)).toBe('active')
  })
  it('a stored expired status without a date still shows expired', () => {
    expect(credentialState({ status: 'expired', expiry_date: null }, NOW)).toBe('expired')
  })
  it('sorts current first by expiry (no expiry last), then expired, then revoked', () => {
    const rows = [
      { id: 'rev', status: 'revoked', expiry_date: '2027-01-01' },
      { id: 'none', status: 'active', expiry_date: null },
      { id: 'old', status: 'active', expiry_date: '2025-01-01' },
      { id: 'late', status: 'active', expiry_date: '2029-01-01' },
      { id: 'soon', status: 'active', expiry_date: '2027-01-10' },
    ]
    expect(sortCredentials(rows, NOW).map(r => r.id)).toEqual(['soon', 'late', 'none', 'old', 'rev'])
  })
  it('title is the stored name, else the type', () => {
    expect(credentialTitle({ credential_name: 'Armed Guard Course', credential_type: 'training_certificate' })).toBe('Armed Guard Course')
    expect(credentialTitle({ credential_name: '', credential_type: 'first_aid' })).toBe('First aid')
    expect(typeLabel('')).toBe('Credential')
  })
  it('formats date-only values as that calendar day', () => {
    expect(formatDay('2026-12-22')).toBe('Dec 22, 2026')
    expect(formatDay(null)).toBe('')
  })
})

describe('NPS Hub rows and revoke', () => {
  const hub = { source: 'nps_hub', status: 'active' }
  it('labels rows synced from the Hub', () => {
    expect(isFromHub(hub)).toBe(true)
    expect(isFromHub({ source: 'manual' })).toBe(false)
    expect(isFromHub({})).toBe(false)
  })
  it('staff can revoke their own rows, not Hub rows or already revoked ones', () => {
    expect(canRevoke({ status: 'active' })).toBe(true)
    expect(canRevoke({ status: 'expired' })).toBe(true)
    expect(canRevoke(hub)).toBe(false)
    expect(canRevoke({ status: 'revoked' })).toBe(false)
    expect(canRevoke(null)).toBe(false)
  })
  it('only shows https verification links', () => {
    expect(safeVerificationUrl({ verification_url: 'https://npsportal.app/v/abc' })).toBe('https://npsportal.app/v/abc')
    expect(safeVerificationUrl({ verification_url: 'javascript:alert(1)' })).toBeNull()
    expect(safeVerificationUrl({ verification_url: 'http://x.y' })).toBeNull()
  })
  it('selects the columns the screen and the sync use', () => {
    for (const c of ['credential_type', 'credential_name', 'credential_number', 'issue_date', 'expiry_date', 'issuing_authority', 'notes', 'status', 'source', 'verification_url']) {
      expect(CREDENTIAL_COLUMNS.split(',')).toContain(c)
    }
  })
})

describe('no screen deletes credentials or uses the retired table', () => {
  const SRC = join(fileURLToPath(new URL('.', import.meta.url)), '..')
  const files = (function walk(dir) {
    return readdirSync(dir).flatMap(n => {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) return walk(p)
      return /\.(js|jsx)$/.test(n) && !/\.test\./.test(n) ? [p] : []
    })
  })(SRC)
  const text = files.map(p => readFileSync(p, 'utf8')).join('\n')
  it('nothing in src reads or writes employee_credential', () => {
    expect(text).not.toMatch(/['"]employee_credential['"]/)
  })
  it('nothing in src deletes from credential', () => {
    expect(text).not.toMatch(/from\(\s*['"]credential['"]\s*\)[^;]*\.delete\(/)
  })
})
