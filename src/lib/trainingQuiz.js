// Pure helpers for training quizzes (no database access; unit tested).
// The database grades real attempts (submit_training_quiz); gradeQuizLocally is
// only for the designer's preview of unsaved questions.
import { cleanModelText, needsReview } from './trainingSlides'

export const MAX_QUIZ_ITEMS = 30          // replace_training_quiz limit
export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 6
export const DEFAULT_PASS_SCORE = 80

let keySeq = 0
function newKey() {
  keySeq += 1
  return `quiz-${Date.now().toString(36)}-${keySeq}`
}

// correct_index null means "not chosen yet".
export function emptyQuizItem() {
  return { key: newKey(), question: '', options: ['', '', '', ''], correct_index: null, explanation: '' }
}

// Editor items from get_training_quiz_for_edit (a plain array, already in quiz order).
export function quizItemsFromEdit(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map(r => ({
      key: r.id || newKey(),
      question: r.question || '',
      options: Array.isArray(r.options) ? r.options.map(o => String(o ?? '')) : ['', ''],
      correct_index: Number.isInteger(r.correct_index) ? r.correct_index : null,
      explanation: r.explanation || '',
    }))
}

// Editor items from a generate-training-quiz response.
export function quizItemsFromAi(items) {
  return (Array.isArray(items) ? items : []).map(it => {
    const options = Array.isArray(it?.options) ? it.options.map(o => cleanModelText(o, 200, false)) : []
    const correct = Number.isInteger(it?.correct_index) && it.correct_index >= 0 && it.correct_index < options.length ? it.correct_index : null
    return { key: newKey(), question: cleanModelText(it?.question, 300, false), options, correct_index: correct, explanation: cleanModelText(it?.explanation, 300, false) }
  }).filter(it => it.question && it.options.length >= MIN_OPTIONS).slice(0, MAX_QUIZ_ITEMS)
}

export function setOption(item, index, value) {
  const options = item.options.slice()
  options[index] = value
  return { ...item, options }
}

export function addOption(item) {
  if (item.options.length >= MAX_OPTIONS) return item
  return { ...item, options: [...item.options, ''] }
}

// Removing an option keeps the chosen correct option pointing at the same text.
export function removeOption(item, index) {
  if (item.options.length <= MIN_OPTIONS || index < 0 || index >= item.options.length) return item
  const options = item.options.filter((_, i) => i !== index)
  let correct = item.correct_index
  if (correct === index) correct = null
  else if (correct !== null && correct > index) correct -= 1
  return { ...item, options, correct_index: correct }
}

// Problems that stop the quiz from being saved: [{ index, message }], empty when valid.
// `index` is the 0-based question index, or -1 for the whole quiz.
export function validateQuizItems(items) {
  const problems = []
  const list = Array.isArray(items) ? items : []
  if (list.length > MAX_QUIZ_ITEMS) problems.push({ index: -1, message: `A quiz can have at most ${MAX_QUIZ_ITEMS} questions.` })
  list.forEach((it, i) => {
    const n = `Question ${i + 1}`
    const options = Array.isArray(it?.options) ? it.options : []
    if (!String(it?.question || '').trim()) problems.push({ index: i, message: `${n} needs question text.` })
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) problems.push({ index: i, message: `${n} needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options.` })
    if (options.some(o => !String(o ?? '').trim())) problems.push({ index: i, message: `${n} has an empty option.` })
    const c = it?.correct_index
    if (!Number.isInteger(c) || c < 0 || c >= options.length) problems.push({ index: i, message: `${n} needs the correct option chosen.` })
  })
  return problems
}

// p_items for replace_training_quiz, in editor order.
export function quizItemsForRpc(items) {
  return (items || []).map(it => ({
    question: String(it.question || '').trim(),
    options: it.options.map(o => String(o ?? '').trim()),
    correct_index: it.correct_index,
    explanation: String(it.explanation || '').trim() || null,
  }))
}

// Pass mark from the form: a whole number 1 to 100, or null when invalid.
export function parsePassScore(value) {
  const s = String(value ?? '').trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n >= 1 && n <= 100 ? n : null
}

// Trainee answers: { [itemId]: optionIndex }.
export function allAnswered(items, answers) {
  return (items || []).length > 0 && items.every(it => Number.isInteger(answers?.[it.id]))
}

// p_answers for submit_training_quiz: only questions in this quiz, only chosen indexes.
export function buildSubmitAnswers(items, answers) {
  const out = {}
  for (const it of items || []) {
    const v = answers?.[it.id]
    if (Number.isInteger(v) && v >= 0 && v < (it.options?.length ?? 0)) out[it.id] = v
  }
  return out
}

// Preview grading of editor items, same result shape as submit_training_quiz.
// Items use `key` as their id here.
export function gradeQuizLocally(items, answers, passScore) {
  const list = items || []
  const total = list.length
  const missed = []
  let correct = 0
  for (const it of list) {
    if (answers?.[it.key] === it.correct_index) correct += 1
    else missed.push({ id: it.key, explanation: it.explanation || '' })
  }
  const score = total ? Math.round((correct / total) * 100) : 0
  const pass = passScore ?? DEFAULT_PASS_SCORE
  const passed = total > 0 && score >= pass
  return {
    score, passed, correct_count: correct, total, pass_score: pass,
    missed: passed ? [] : missed,
    explanations: passed ? list.map(it => ({ id: it.key, explanation: it.explanation || '' })) : [],
  }
}

// get_training_quiz -> { pass_score, items: [{ id, question, options }] }.
// Missing pieces become safe empties; nothing else is read.
export function quizFromRpc(data) {
  const items = Array.isArray(data?.items) ? data.items : []
  return {
    pass_score: Number.isFinite(data?.pass_score) ? data.pass_score : null,
    items: items.map(it => ({ id: it.id, question: it.question || '', options: Array.isArray(it.options) ? it.options : [] })),
  }
}

// submit_training_quiz result. `missed` (fail) and `explanations` (pass) are
// [{ id, explanation }] lists; missing lists become empty.
export function quizResultFromRpc(data) {
  const list = v => (Array.isArray(v) ? v : []).filter(x => x && x.id).map(x => ({ id: x.id, explanation: x.explanation || '' }))
  return {
    score: Number(data?.score) || 0,
    passed: data?.passed === true,
    correct_count: Number(data?.correct_count) || 0,
    total: Number(data?.total) || 0,
    pass_score: data?.pass_score ?? null,
    missed: list(data?.missed),
    explanations: list(data?.explanations),
  }
}

// Explanation to show under each question after submitting: on a fail only the
// missed questions, on a pass every question (from `explanations`).
export function explanationsToShow(result) {
  if (!result) return new Map()
  const source = result.passed ? result.explanations : result.missed
  return new Map((source || []).filter(x => x.explanation).map(x => [x.id, x.explanation]))
}

// Whether a course may be assigned. quizCount is the saved question count, or
// null while it is still being checked.
export function assignBlockReason(course, quizCount) {
  // A draft course (including one held as draft while its AI quiz is reviewed) cannot be assigned.
  if (course?.status === 'draft') return 'This course is a draft. Finish it (for a quiz course, review and save the quiz), set it to Active, then assign it.'
  if (needsReview(course)) return 'This course was drafted by AI and must be reviewed before it can be assigned. Open the course, check every slide, and click Mark reviewed.'
  if (course?.requires_quiz) {
    if (quizCount === null || quizCount === undefined) return 'Checking the quiz...'
    if (quizCount === 0) return 'This course requires a quiz but has no questions yet. Edit the course and add or generate quiz questions before assigning it.'
  }
  return null
}

// My Training: open straight to the quiz when the slides are done but the quiz is not.
export function opensAtQuiz(assignment, course) {
  return !!course?.requires_quiz && assignment?.status !== 'completed' && Number(assignment?.progress_percentage) >= 100
}

// "Generate quiz with AI" button. Returns { enabled, reason }; reason is the
// short line shown next to a disabled button (never left unexplained).
// Conditions, in order:
//   saving        - the course is being saved
//   generating    - a draft is already being written
//   requiresQuiz  - "Require a quiz to finish" is ticked
//   courseId      - the course has been saved (the function reads saved data)
//   hasSavedText  - the SAVED course has slides, content or notes to write from
//                   (null while its slides are loading)
//   quizState     - 'loaded' | 'loading' | 'error' (the saved quiz, for edit)
export function quizGenerateState({ saving, generating, requiresQuiz, courseId, hasSavedText, quizState }) {
  if (saving) return { enabled: false, reason: 'Saving...' }
  if (generating) return { enabled: false, reason: 'Generating...' }
  if (!requiresQuiz) return { enabled: false, reason: 'Quiz not enabled' }
  if (!courseId) return { enabled: false, reason: 'Save the course first' }
  if (hasSavedText === null || hasSavedText === undefined) return { enabled: false, reason: 'Loading slides...' }
  if (!hasSavedText) return { enabled: false, reason: 'Add slides first' }
  if (quizState === 'loading') return { enabled: false, reason: 'Loading quiz...' }
  if (quizState === 'error') return { enabled: false, reason: 'The saved quiz could not be loaded' }
  return { enabled: true, reason: null }
}

// Line shown in the editor after a draft is generated.
export function generationNotice(draft) {
  const n = draft?.items?.length || 0
  return `Generated ${n} question${n === 1 ? '' : 's'}.${draft?.warning ? ` ${draft.warning}.` : ''}`
}
