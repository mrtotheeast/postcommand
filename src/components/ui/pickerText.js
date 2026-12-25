// Labels and search text for the employee and site pickers (Combobox).
// Fields that a screen did not load are simply skipped.

export function employeeLabel(e) {
  if (!e) return ''
  return [e.first_name, e.last_name].filter(Boolean).join(' ') || e.email || 'Unnamed employee'
}

export function employeeDescription(e) {
  if (!e) return null
  const parts = [e.position_title, e.employee_id_number ? `#${e.employee_id_number}` : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

export function employeeSearchText(e) {
  if (!e) return ''
  return [e.first_name, e.last_name, e.employee_id_number, e.email, e.position_title].filter(Boolean).join(' ')
}

export function siteDescription(s) {
  if (!s) return null
  const parts = [s.address, s.city, s.state].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

export function siteSearchText(s) {
  if (!s) return ''
  return [s.name, s.address, s.address_line_2, s.city, s.state, s.zip_code].filter(Boolean).join(' ')
}
