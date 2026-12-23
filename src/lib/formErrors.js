// Pure helpers behind FormField / useFieldErrors (unit tested).

// { field: message | false | null } -> { field: message } for the fields that
// failed, keeping the order given (the first one is focused).
export function collectErrors(map) {
  const out = {}
  for (const [name, message] of Object.entries(map || {})) {
    if (typeof message === 'string' && message.trim()) out[name] = message
  }
  return out
}

// Wrapper id for a field: "<form scope>:<field name>" (scope may be empty).
export function fieldKey(scope, name) {
  return scope ? `${scope}:${name}` : String(name)
}

// Scroll to the field's wrapper and focus its first focusable control.
// Returns true when a field was found.
export function focusFirstError(container, name) {
  const root = container || (typeof document !== 'undefined' ? document : null)
  if (!root || !name) return false
  const wrap = root.querySelector(`[data-field-wrap="${String(name).replace(/["\\]/g, '\\$&')}"]`)
  if (!wrap) return false
  if (typeof wrap.scrollIntoView === 'function') wrap.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const control = wrap.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])')
  if (control && typeof control.focus === 'function') control.focus({ preventScroll: true })
  return true
}

// Common checks. Each returns a message when the value fails, otherwise null.
const text = v => String(v ?? '').trim()

export function requireText(value, message) {
  return text(value) ? null : message
}

export function requireEmail(value, { required = true, message = 'Enter a valid email address, like name@example.com.' } = {}) {
  const t = text(value)
  if (!t) return required ? 'Enter an email address.' : null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? null : message
}

// "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" strings compare correctly as text.
export function notBefore(later, earlier, message) {
  const a = text(later), b = text(earlier)
  if (!a || !b) return null
  return a < b ? message : null
}

export function positiveNumber(value, message, { allowZero = false } = {}) {
  const t = text(value)
  if (!t) return message
  const n = Number(t)
  if (!Number.isFinite(n)) return message
  return (allowZero ? n >= 0 : n > 0) ? null : message
}
