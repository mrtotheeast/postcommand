import { supabase } from './supabase'

// Employee status and role changes go through database functions, which check
// permission and rank, set the *_at timestamps, write the reason to employee_hr
// and record employee_change_log. Do not update employee.status / role directly.

// Statuses Reactivate applies to. Rehire applies to 'terminated', Restore to 'archived'.
export const REACTIVATE_FROM = ['suspended', 'on_leave', 'inactive']

// Statuses the database will not accept without a reason.
export const REASON_REQUIRED = ['suspended', 'terminated', 'archived']

// Which return-to-active action fits a status, or null if the employee is already active.
export function activationModeFor(status) {
  if (REACTIVATE_FROM.includes(status)) return 'reactivate'
  if (status === 'terminated') return 'rehire'
  if (status === 'archived') return 'restore'
  return null
}

// Permission the UI checks before offering a move INTO `status` (null = no specific key).
export function permissionForStatus(status) {
  return { suspended: 'employees.suspend', terminated: 'employees.terminate', archived: 'employees.archive' }[status] || null
}

// Permission the UI checks before offering a return to active FROM `status`.
// The database picks the real key itself; this only decides what to show.
export function permissionForActivation(fromStatus) {
  return { terminated: 'employees.rehire', archived: 'employees.archive', suspended: 'employees.suspend' }[fromStatus] || null
}

// Returns { error } (null on success). Error is the Supabase/Postgres error object.
export async function setEmployeeStatus(employeeId, status, reason = null) {
  const r = reason?.trim() || null
  if (REASON_REQUIRED.includes(status) && !r) return { error: { message: 'A reason is required.' } }
  const { error } = await supabase.rpc('set_employee_status', { p_employee: employeeId, p_status: status, p_reason: r })
  return { error: error || null }
}

// Reactivate (suspended / on leave / inactive), rehire (terminated) or restore (archived).
export function returnEmployeeToActive(emp) {
  return setEmployeeStatus(emp.id, 'active', null)
}

// Updates employee.role and user_profile.role together. Returns { error }.
export async function setUserRole(employeeId, newRole, reason = null) {
  const { error } = await supabase.rpc('set_user_role', { p_employee: employeeId, p_new_role: newRole, p_reason: reason?.trim() || null })
  return { error: error || null }
}
