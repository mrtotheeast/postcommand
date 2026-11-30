import { supabase } from './supabase'
import { slidesForSave, slidesToText } from './trainingSlides'
import { blankToNull } from './formValues'
import { dbErrorMessage } from './dbErrors'

// Database access for slide-based training. Every function returns or throws
// the real error message; nothing fails silently.

// Assignment status values used by the app.
export const ASSIGNMENT_STATUS = { ASSIGNED: 'pending', STARTED: 'in_progress', COMPLETED: 'completed', OVERDUE: 'overdue' }

const SLIDE_COLUMNS = 'id,course_id,position,title,body,speaker_notes,image_path,video_path,video_url'

export async function loadSlides(courseId) {
  const { data, error } = await supabase.from('training_slide').select(SLIDE_COLUMNS).eq('course_id', courseId).order('position')
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not load slides.' }))
  return data || []
}

// Save the course row, then replace its slides.
// The app cannot run a database transaction across requests, so slides are
// replaced as: snapshot old slides -> delete -> insert all new slides in one
// request. If the insert fails, the old slides are put back and an error is
// thrown, so a failed save never leaves the course without its slides.
// (An RPC doing this in one transaction would remove the restore step.)
// Returns the course id.
export async function saveCourseWithSlides({ course, companyId, employeeId, fields, slides }) {
  const rows = slidesForSave(slides)
  const now = new Date().toISOString()
  const payload = {
    company_id: companyId,
    title: fields.title.trim(),
    description: fields.description.trim() || null,
    duration_minutes: parseInt(fields.duration_minutes) || null,
    status: fields.status,
    // Legacy plain-text copy for the app on main, which only reads content.
    content: slidesToText(rows) || null,
    source: fields.source || 'manual',
    ai_drafted: !!fields.ai_drafted,
    ai_reviewed_at: blankToNull(fields.ai_reviewed_at) || null,
    updated_at: now,
  }

  let courseId = course?.id
  if (courseId) {
    const { error } = await supabase.from('training_course').update(payload).eq('id', courseId).eq('company_id', companyId)
    if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not save the course.' }))
  } else {
    const { data, error } = await supabase.from('training_course').insert({ ...payload, created_by: employeeId || null }).select('id').single()
    if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not save the course.' }))
    courseId = data.id
  }

  const previous = course?.id ? await loadSlides(courseId) : []
  const { error: delErr } = await supabase.from('training_slide').delete().eq('course_id', courseId)
  if (delErr) throw new Error(`The course details were saved, but the slides were not changed: ${dbErrorMessage(delErr)}`)

  if (rows.length > 0) {
    const { error: insErr } = await supabase.from('training_slide').insert(rows.map(r => ({ ...r, company_id: companyId, course_id: courseId, updated_at: now })))
    if (insErr) {
      let restored = true
      if (previous.length > 0) {
        const { error: restoreErr } = await supabase.from('training_slide').insert(previous.map(p => ({ ...p, company_id: companyId })))
        restored = !restoreErr
      }
      throw new Error(restored
        ? `The course details were saved, but the slides were not changed: ${dbErrorMessage(insErr)}`
        : `The slides could not be saved and the previous slides could not be restored. Do not close this form; try saving again. (${dbErrorMessage(insErr)})`)
    }
  }
  return courseId
}

// Assign a course to employees. Returns { error } with the database message.
export async function assignTraining({ companyId, courseId, employeeIds, assignedBy, dueDate }) {
  if (!employeeIds?.length) return { error: null }
  const today = new Date()
  const assigned = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const rows = employeeIds.map(eid => ({
    company_id: companyId,
    employee_id: eid,
    training_id: courseId,
    assigned_by: assignedBy || null,
    assigned_date: assigned,
    due_date: blankToNull(dueDate),
    status: ASSIGNMENT_STATUS.ASSIGNED,
    progress_percentage: 0,
  }))
  const { error } = await supabase.from('training_assignment').insert(rows)
  return { error: error ? dbErrorMessage(error, { fallback: 'Could not assign the course.' }) : null }
}

async function updateOwnAssignment(id, changes) {
  const { data, error } = await supabase.from('training_assignment').update(changes).eq('id', id).select('id')
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not save your progress.' }))
  if (!data?.length) throw new Error('Could not save your progress. You can only update your own training.')
}

// First open: record the start. Safe to call again; it only changes a not-yet-started row.
export async function startAssignment(assignment) {
  if (assignment.status === ASSIGNMENT_STATUS.STARTED || assignment.status === ASSIGNMENT_STATUS.COMPLETED) return
  await updateOwnAssignment(assignment.id, {
    status: ASSIGNMENT_STATUS.STARTED,
    start_date: assignment.start_date || new Date().toISOString(),
    progress_percentage: assignment.progress_percentage || 0,
  })
}

export async function saveProgress(assignmentId, percent) {
  await updateOwnAssignment(assignmentId, { progress_percentage: Math.min(99, Math.max(0, Math.round(percent))) })
}

export async function finishAssignment(assignmentId) {
  await updateOwnAssignment(assignmentId, {
    status: ASSIGNMENT_STATUS.COMPLETED,
    progress_percentage: 100,
    completion_date: new Date().toISOString(),
  })
}
