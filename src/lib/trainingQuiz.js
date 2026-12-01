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

// Editor items from get_training_quiz_for_edit rows (sorted by position when present).
export function quizItemsFromEdit(rows) {
  return (Array.isArray(rows) ? rows : [])
    .slice()
    .sort((a, b) => (a?.position ?? 0) - (b?.position ?? 0))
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
  return { score, passed, correct_count: correct, total, pass_score: pass, missed: passed ? [] : missed }
}

// Whether a course may be assigned. quizCount is the saved question count, or
// null while it is still being checked.
export function assignBlockReason(course, quizCount) {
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
