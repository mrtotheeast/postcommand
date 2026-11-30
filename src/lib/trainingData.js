import { supabase } from './supabase'
import { slidesForSave, slidesForRpc, slidesToText, MAX_SLIDES } from './trainingSlides'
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

// Save the course row, then replace its slides with one RPC call. Returns the course id.
export async function saveCourseWithSlides({ course, companyId, employeeId, fields, slides }) {
  if (slidesForRpc(slides).length > MAX_SLIDES) throw new Error(`A course can have at most ${MAX_SLIDES} slides.`)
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

  // replace_training_slides deletes and re-inserts the course's slides in one
  // transaction (caller's permissions; positions follow array order), so a
  // failure leaves the previous slides untouched.
  const { error: slideErr } = await supabase.rpc('replace_training_slides', { p_course: courseId, p_slides: slidesForRpc(slides) })
  if (slideErr) throw new Error(`The course details were saved, but the slides were not changed: ${dbErrorMessage(slideErr)}`)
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
