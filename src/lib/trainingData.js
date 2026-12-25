import { supabase } from './supabase'
import { slidesForSave, slidesForRpc, slidesToText, MAX_SLIDES } from './trainingSlides'
import { quizItemsForRpc, validateQuizItems, parsePassScore, DEFAULT_PASS_SCORE, quizFromRpc, quizResultFromRpc } from './trainingQuiz'
import { blankToNull } from './formValues'
import { dbErrorMessage } from './dbErrors'

// Database access for slide-based training. Every function returns or throws
// the real error message; nothing fails silently.

import { ASSIGNMENT_STATUS } from './trainingStatus'
export { ASSIGNMENT_STATUS }

const SLIDE_COLUMNS = 'id,course_id,position,title,body,speaker_notes,image_path,video_path,video_url'

export async function loadSlides(courseId) {
  const { data, error } = await supabase.from('training_slide').select(SLIDE_COLUMNS).eq('course_id', courseId).order('position')
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not load slides.' }))
  return data || []
}

// Save the course row, replace its slides with one RPC call, then (when the
// course requires a quiz and `quiz` is given) replace the quiz with one RPC call.
// Pass quiz = null to leave the saved quiz untouched (e.g. it failed to load).
// Returns the course id.
export async function saveCourseWithSlides({ course, companyId, employeeId, fields, slides, quiz = null }) {
  if (slidesForRpc(slides).length > MAX_SLIDES) throw new Error(`A course can have at most ${MAX_SLIDES} slides.`)
  const requiresQuiz = !!fields.requires_quiz
  const passScore = requiresQuiz ? parsePassScore(fields.quiz_pass_score) : (parsePassScore(fields.quiz_pass_score) ?? DEFAULT_PASS_SCORE)
  if (requiresQuiz && passScore === null) throw new Error('The pass mark must be a whole number from 1 to 100.')
  if (requiresQuiz && quiz) {
    const problems = validateQuizItems(quiz)
    if (problems.length) throw new Error(problems[0].message)
  }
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
    requires_quiz: requiresQuiz,
    quiz_pass_score: passScore,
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

  if (requiresQuiz && quiz) {
    const { error: quizErr } = await supabase.rpc('replace_training_quiz', { p_course: courseId, p_items: quizItemsForRpc(quiz) })
    if (quizErr) throw new Error(`The course and slides were saved, but the quiz was not changed: ${dbErrorMessage(quizErr)}`)
  }
  return courseId
}

// Designer: the saved quiz WITH correct answers (training.manage only).
// Returns a plain array of { id, question, options, correct_index, explanation }.
export async function loadQuizForEdit(courseId) {
  const { data, error } = await supabase.rpc('get_training_quiz_for_edit', { p_course: courseId })
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not load the quiz.' }))
  return Array.isArray(data) ? data : []
}

// Trainee: the quiz for their own assignment, without answers.
// Returns { pass_score, items: [{ id, question, options }] }.
export async function loadQuiz(assignmentId) {
  const { data, error } = await supabase.rpc('get_training_quiz', { p_assignment: assignmentId })
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not load the quiz.' }))
  return quizFromRpc(data)
}

// Trainee: graded on the server; a pass completes the assignment.
// Returns { score, passed, correct_count, total, pass_score, missed, explanations }.
export async function submitQuiz(assignmentId, answers) {
  const { data, error } = await supabase.rpc('submit_training_quiz', { p_assignment: assignmentId, p_answers: answers })
  if (error) throw new Error(dbErrorMessage(error, { fallback: 'Could not submit the quiz.' }))
  if (!data || typeof data !== 'object') throw new Error('Could not submit the quiz. The server returned no result.')
  return quizResultFromRpc(data)
}

// Designer: AI draft of quiz questions for a saved course. Nothing is saved.
// Returns { items, requested, warning } (warning when the text supports fewer than 5).
export async function generateQuizDraft(courseId) {
  const { data, error } = await supabase.functions.invoke('generate-training-quiz', { body: { course_id: courseId } })
  if (error) {
    // supabase-js puts the HTTP response on error.context for non-2xx replies.
    const status = error?.context?.status
    let message = null
    try { message = (await error.context.json())?.error } catch { /* not JSON */ }
    if (status === 429) throw new Error('Too many requests, try again in an hour')
    if ((status === 400 || status === 404 || status === 403) && message) throw new Error(message)
    throw new Error(message ? `${message}, try again.` : 'Could not generate quiz, try again.')
  }
  if (data?.error) throw new Error(data.error)
  const items = Array.isArray(data?.items) ? data.items : []
  if (items.length === 0) throw new Error('Could not generate quiz, try again.')
  return { items, requested: data?.requested ?? null, warning: data?.warning || null }
}

// "Draft a quiz with AI when I save": save the course (as draft) and slides
// first, leaving any saved quiz untouched, THEN ask for a quiz draft. The draft
// is not saved; the designer reviews it and saves again. A generation failure
// does not undo the save: returns { courseId, draft: null, error }.
export async function saveCourseThenDraftQuiz({ course, companyId, employeeId, fields, slides }) {
  const courseId = await saveCourseWithSlides({ course, companyId, employeeId, fields: { ...fields, requires_quiz: true, status: 'draft' }, slides, quiz: null })
  try {
    return { courseId, draft: await generateQuizDraft(courseId), error: null }
  } catch (e) {
    return { courseId, draft: null, error: e.message || 'Could not generate quiz, try again.' }
  }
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

// Quiz-required course: the slides are done; the quiz result completes it.
export async function markSlidesDone(assignmentId) {
  await updateOwnAssignment(assignmentId, { progress_percentage: 100 })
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
