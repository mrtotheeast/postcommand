// training_assignment.status values. Must match the database CHECK constraint
// exactly (default 'assigned'); trainingStatus.test.js scans src/ to enforce it.
export const ASSIGNMENT_STATUSES = ['assigned', 'in_progress', 'completed', 'failed', 'overdue', 'waived']

export const ASSIGNMENT_STATUS = {
  ASSIGNED: 'assigned',
  STARTED: 'in_progress',
  COMPLETED: 'completed',
  FAILED: 'failed',
  OVERDUE: 'overdue',
  WAIVED: 'waived',
}

export const ASSIGNMENT_STATUS_META = {
  assigned:    { bg: 'var(--border)',           color: 'var(--text-muted)',    label: 'Assigned' },
  in_progress: { bg: 'var(--color-info-bg)',    color: 'var(--color-info)',    label: 'In Progress' },
  completed:   { bg: 'var(--color-success-bg)', color: 'var(--color-success)', label: 'Completed' },
  failed:      { bg: 'var(--color-danger-bg)',  color: 'var(--color-danger)',  label: 'Failed' },
  overdue:     { bg: 'var(--color-danger-bg)',  color: 'var(--color-danger)',  label: 'Overdue' },
  waived:      { bg: 'rgba(130,130,130,0.12)',  color: 'var(--text-muted)',    label: 'Waived' },
}

export function assignmentStatusMeta(status) {
  return ASSIGNMENT_STATUS_META[status] || { bg: 'var(--border)', color: 'var(--text-muted)', label: status || 'Unknown' }
}

// Still to do: assigned or started, not finished or waived.
export function isOpenAssignment(a) {
  return a?.status === ASSIGNMENT_STATUS.ASSIGNED || a?.status === ASSIGNMENT_STATUS.STARTED
}
