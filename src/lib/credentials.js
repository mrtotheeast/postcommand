// Employee credentials live in the `credential` table (single source of truth).
// Rows come from staff (Employee Profile > Credentials) or from the NPS Hub
// sync (source 'nps_hub'). Rows are never deleted: the table has a retention
// guard, so a credential is withdrawn by setting status 'revoked'.
// Pure helpers only (unit tested); database calls are in the screens.

export const HUB_SOURCE = 'nps_hub'
export const CREDENTIAL_STATUS = { ACTIVE: 'active', EXPIRED: 'expired', REVOKED: 'revoked' }
export const EXPIRING_SOON_DAYS = 60

export const CREDENTIAL_TYPES = ['firearms', 'guard_card', 'cpr', 'first_aid', 'background_check', 'taser', 'pepper_spray', 'driver_license', 'other']

export const CREDENTIAL_COLUMNS = 'id,company_id,employee_id,credential_type,credential_name,credential_number,issue_date,expiry_date,issuing_authority,notes,status,verification_url,source'

export function emptyCredentialForm() {
  return { type: 'guard_card', name: '', number: '', issued_date: '', expiry_date: '', issuing_authority: '', notes: '' }
}

// "guard_card" -> "Guard card"
export function typeLabel(type) {
  const t = String(type || '').replace(/_/g, ' ').trim()
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Credential'
}

function todayStr(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const blank = v => { const t = String(v ?? '').trim(); return t || null }

// Problems that stop the form from saving (empty list when valid).
export function validateCredentialForm(form) {
  const problems = []
  if (!CREDENTIAL_TYPES.includes(form?.type)) problems.push('Choose a credential type.')
  if (form?.type === 'other' && !blank(form?.name)) problems.push('Enter a name for this credential.')
  const issued = blank(form?.issued_date), expiry = blank(form?.expiry_date)
  if (issued && expiry && expiry < issued) problems.push('The expiry date is before the issued date.')
  return problems
}

// Form fields -> a new `credential` row.
// Mapping: type -> credential_type (+ credential_name for display), number ->
// credential_number, issued_date -> issue_date, expiry_date, issuing_authority, notes.
export function credentialFromForm(form, { companyId, employeeId }, now = new Date()) {
  const expiry = blank(form.expiry_date)
  return {
    company_id: companyId,
    employee_id: employeeId,
    credential_type: form.type,
    credential_name: blank(form.name) || typeLabel(form.type),
    credential_number: blank(form.number),
    issue_date: blank(form.issued_date),
    expiry_date: expiry,
    issuing_authority: blank(form.issuing_authority),
    notes: blank(form.notes),
    status: expiry && expiry < todayStr(now) ? CREDENTIAL_STATUS.EXPIRED : CREDENTIAL_STATUS.ACTIVE,
  }
}

export function isFromHub(row) {
  return row?.source === HUB_SOURCE
}

// Hub rows are managed by the Hub (its sync rewrites status), so staff cannot revoke them here.
export function canRevoke(row) {
  return !!row && !isFromHub(row) && row.status !== CREDENTIAL_STATUS.REVOKED
}

// What to show: revoked wins; otherwise expired / expiring soon by date; else the stored status.
export function credentialState(row, now = new Date()) {
  if (row?.status === CREDENTIAL_STATUS.REVOKED) return 'revoked'
  const expiry = row?.expiry_date
  const today = todayStr(now)
  if (expiry && expiry < today) return 'expired'
  if (expiry) {
    const days = (Date.parse(`${expiry}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / 86400000
    if (days <= EXPIRING_SOON_DAYS) return 'expiring'
  }
  if (row?.status === CREDENTIAL_STATUS.EXPIRED) return 'expired'
  return 'active'
}

// Display order: active and expiring by expiry date (no expiry last), then expired, then revoked.
export function sortCredentials(rows, now = new Date()) {
  const rank = { expiring: 0, active: 0, expired: 1, revoked: 2 }
  return (rows || []).slice().sort((a, b) => {
    const r = rank[credentialState(a, now)] - rank[credentialState(b, now)]
    if (r) return r
    const ea = a.expiry_date || '9999-12-31', eb = b.expiry_date || '9999-12-31'
    return ea < eb ? -1 : ea > eb ? 1 : 0
  })
}

// Title line: the stored name, else the type label.
export function credentialTitle(row) {
  return blank(row?.credential_name) || typeLabel(row?.credential_type)
}

// Only https verification links are shown.
export function safeVerificationUrl(row) {
  const u = row?.verification_url
  return typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u) ? u : null
}

// "2026-12-22" -> "Dec 22, 2026" as a calendar day (no UTC shift to the day before).
export function formatDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
  if (!m) return value ? String(value) : ''
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
