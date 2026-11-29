// Fixed list of employee_document.doc_type values, shared by every upload screen.
// The database treats a document as medical when doc_type contains medical,
// doctor, physician, health or diagnos, so health records must use 'medical'
// (never 'other') to get the stricter medical-record access rules.
export const DOCUMENT_TYPES = [
  { value: 'guard_license',    label: 'Guard License / SORA' },
  { value: 'background_check', label: 'Background Check' },
  { value: 'cpr_cert',         label: 'CPR Certification' },
  { value: 'first_aid',        label: 'First Aid Certification' },
  { value: 'firearms_cert',    label: 'Firearms Certification' },
  { value: 'id_badge',         label: 'ID / Badge' },
  { value: 'i9',               label: 'I-9 Employment Eligibility' },
  { value: 'w4',               label: 'W-4 Tax Form' },
  { value: 'handbook_ack',     label: 'Handbook Acknowledgment' },
  { value: 'write_up',         label: 'Write-Up' },
  { value: 'contract',         label: 'Employment Contract' },
  { value: 'medical',          label: 'Medical (doctor note, health record)' },
  { value: 'other',            label: 'Other (not medical)' },
]

export const MEDICAL_TYPE_HINT = 'Anything about health, injury, illness or a doctor visit must use Medical. Medical documents are visible only to people allowed to see medical records.'

// Same rule the database uses to treat a document as medical.
const MEDICAL_WORDS = /medical|doctor|physician|health|diagnos/i
export function isMedicalType(docType) {
  return MEDICAL_WORDS.test(String(docType || ''))
}

// Label for a stored doc_type. Older rows hold free text (e.g. "Doctor Note"); show those as-is.
export function documentTypeLabel(value) {
  return DOCUMENT_TYPES.find(t => t.value === value)?.label || value || 'Document'
}
