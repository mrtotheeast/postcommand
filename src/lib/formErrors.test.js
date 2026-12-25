import { describe, it, expect, vi } from 'vitest'
import { collectErrors, fieldKey, focusFirstError, requireText, requireEmail, notBefore, positiveNumber } from './formErrors'
import { readableError } from './dbErrors'

describe('collectErrors', () => {
  it('keeps only fields with a message, in the order given', () => {
    expect(collectErrors({ a: null, b: 'Enter b.', c: false, d: '', e: 'Enter e.', f: undefined })).toEqual({ b: 'Enter b.', e: 'Enter e.' })
    expect(Object.keys(collectErrors({ z: 'z', a: 'a' }))).toEqual(['z', 'a'])
  })
  it('handles an empty or missing map', () => {
    expect(collectErrors({})).toEqual({})
    expect(collectErrors(null)).toEqual({})
  })
})

describe('fieldKey', () => {
  it('joins scope and name, or returns the name alone', () => {
    expect(fieldKey(':r1:', 'email')).toBe(':r1::email')
    expect(fieldKey('', 'email')).toBe('email')
  })
})

describe('focusFirstError', () => {
  function fakeRoot(found) {
    const control = { focus: vi.fn() }
    const wrap = { scrollIntoView: vi.fn(), querySelector: vi.fn(() => control) }
    const root = { querySelector: vi.fn(() => (found ? wrap : null)) }
    return { root, wrap, control }
  }
  it('scrolls to the field and focuses its control', () => {
    const { root, wrap, control } = fakeRoot(true)
    expect(focusFirstError(root, 'scope:name')).toBe(true)
    expect(root.querySelector).toHaveBeenCalledWith('[data-field-wrap="scope:name"]')
    expect(wrap.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(control.focus).toHaveBeenCalledWith({ preventScroll: true })
  })
  it('escapes quotes in the name', () => {
    const { root } = fakeRoot(true)
    focusFirstError(root, 'a"b')
    expect(root.querySelector).toHaveBeenCalledWith('[data-field-wrap="a\\"b"]')
  })
  it('returns false when the field is not on screen', () => {
    expect(focusFirstError(fakeRoot(false).root, 'x')).toBe(false)
    expect(focusFirstError(fakeRoot(true).root, '')).toBe(false)
  })
})

describe('validators', () => {
  it('requireText treats blank and whitespace as missing', () => {
    expect(requireText('', 'Enter a name.')).toBe('Enter a name.')
    expect(requireText('   ', 'Enter a name.')).toBe('Enter a name.')
    expect(requireText(null, 'Enter a name.')).toBe('Enter a name.')
    expect(requireText('Ann', 'Enter a name.')).toBeNull()
    expect(requireText(0, 'x')).toBeNull()
  })
  it('requireEmail', () => {
    expect(requireEmail('')).toBe('Enter an email address.')
    expect(requireEmail('', { required: false })).toBeNull()
    expect(requireEmail('ann@example')).toMatch(/valid email/)
    expect(requireEmail('ann example.com', { required: false })).toMatch(/valid email/)
    expect(requireEmail(' ann@example.com ')).toBeNull()
  })
  it('notBefore compares dates and skips when either is blank', () => {
    expect(notBefore('2026-01-01', '2026-02-01', 'too early')).toBe('too early')
    expect(notBefore('2026-02-01', '2026-02-01', 'too early')).toBeNull()
    expect(notBefore('', '2026-02-01', 'too early')).toBeNull()
    expect(notBefore('2026-01-01', '', 'too early')).toBeNull()
  })
  it('positiveNumber', () => {
    expect(positiveNumber('', 'm')).toBe('m')
    expect(positiveNumber('abc', 'm')).toBe('m')
    expect(positiveNumber('0', 'm')).toBe('m')
    expect(positiveNumber('0', 'm', { allowZero: true })).toBeNull()
    expect(positiveNumber('2.5', 'm')).toBeNull()
  })
})

describe('readableError (database errors in plain English)', () => {
  const TECH = /violates|constraint|relation|column|PGRST|JWT|syntax|uuid|duplicate key/i
  it('never shows raw database text', () => {
    const raw = [
      { code: '23502', message: 'null value in column "name" of relation "site" violates not-null constraint' },
      { code: 'PGRST204', message: "Could not find the 'foo' column of 'site' in the schema cache" },
      { code: '22P02', message: 'invalid input syntax for type uuid: ""' },
      { message: 'JWT expired' },
    ]
    for (const e of raw) expect(readableError(e)).not.toMatch(TECH)
  })
  it('uses the fallback for unknown technical errors', () => {
    expect(readableError({ message: 'relation "x" does not exist' }, { fallback: 'Could not save.' })).toBe('Could not save.')
    expect(readableError(null, { fallback: 'Could not save.' })).toBe('Could not save.')
  })
  it('explains duplicates and network failures', () => {
    expect(readableError({ code: '23505', message: 'duplicate key value violates unique constraint "invoice_number_key"' }, { duplicate: 'That invoice number is already used.' })).toBe('That invoice number is already used.')
    expect(readableError({ code: '23505', message: 'duplicate key value violates unique constraint "employee_email_key"' })).toBe('That email address is already in use.')
    expect(readableError({ code: '23505', message: 'duplicate key' })).toBe('That record already exists.')
    expect(readableError(new TypeError('Failed to fetch'))).toMatch(/Could not reach the server/)
  })
  it('passes readable messages through', () => {
    expect(readableError({ code: 'P0001', message: 'This shift overlaps another shift.' })).toBe('This shift overlaps another shift.')
  })
})
