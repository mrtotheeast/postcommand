import { describe, it, expect, vi, beforeEach } from 'vitest'

// A fake Supabase client that records every call in order.
const calls = []
let invokeResult = { data: null, error: null }
let rpcErrors = {}

function tableQuery(table) {
  const q = {
    insert(row) { calls.push(['insert', table, row]); return q },
    update(row) { calls.push(['update', table, row]); return q },
    select() { return q },
    eq() { return q },
    single: async () => ({ data: { id: 'new-course' }, error: null }),
    then(resolve) { return Promise.resolve({ data: null, error: null }).then(resolve) },
  }
  return q
}

vi.mock('./supabase', () => ({
  supabase: {
    from: table => tableQuery(table),
    rpc: async (name, args) => { calls.push(['rpc', name, args]); return { data: null, error: rpcErrors[name] || null } },
    functions: { invoke: async (name, opts) => { calls.push(['invoke', name, opts.body]); return invokeResult } },
  },
}))

const { saveCourseThenDraftQuiz } = await import('./trainingData')

const fields = { title: 'Radio', description: '', duration_minutes: '20', status: 'active', requires_quiz: false, quiz_pass_score: '80' }
const slides = [{ title: 'One', body: 'Text' }]
const draftItems = [{ question: 'Q1', options: ['a', 'b', 'c', 'd'], correct_index: 0, explanation: 'e' }]

beforeEach(() => {
  calls.length = 0
  rpcErrors = {}
  invokeResult = { data: { items: draftItems, requested: 5 }, error: null }
})

describe('saveCourseThenDraftQuiz (Draft a quiz with AI when I save)', () => {
  it('saves the course, then the slides, then asks for a quiz, in that order', async () => {
    await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(calls.map(c => `${c[0]}:${c[1]}`)).toEqual(['insert:training_course', 'rpc:replace_training_slides', 'invoke:generate-training-quiz'])
    expect(calls[1][2].p_course).toBe('new-course')
    expect(calls[2][2]).toEqual({ course_id: 'new-course' })
  })

  it('never saves the quiz itself; the designer reviews and saves it', async () => {
    await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(calls.some(c => c[1] === 'replace_training_quiz')).toBe(false)
  })

  it('saves the course as a quiz-required Draft', async () => {
    await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(calls[0][2]).toMatchObject({ status: 'draft', requires_quiz: true })
  })

  it('updates an existing course instead of inserting a second one', async () => {
    await saveCourseThenDraftQuiz({ course: { id: 'c1' }, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(calls.map(c => `${c[0]}:${c[1]}`)).toEqual(['update:training_course', 'rpc:replace_training_slides', 'invoke:generate-training-quiz'])
    expect(calls[2][2]).toEqual({ course_id: 'c1' })
  })

  it('returns the draft and any warning', async () => {
    invokeResult = { data: { items: draftItems, requested: 5, warning: 'Only 1 question could be written from this text' }, error: null }
    const r = await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(r).toEqual({ courseId: 'new-course', draft: { items: draftItems, requested: 5, warning: 'Only 1 question could be written from this text' }, error: null })
  })

  it('keeps the course saved and returns the real error when generation fails', async () => {
    invokeResult = { data: null, error: { context: { status: 400, json: async () => ({ error: 'Add slides or notes first' }) } } }
    const r = await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(r).toEqual({ courseId: 'new-course', draft: null, error: 'Add slides or notes first' })
    expect(calls.map(c => c[1])).toContain('replace_training_slides')
  })

  it('reports rate limiting clearly', async () => {
    invokeResult = { data: null, error: { context: { status: 429, json: async () => ({ error: 'Too many requests' }) } } }
    const r = await saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })
    expect(r.error).toBe('Too many requests, try again in an hour')
  })

  it('does not ask for a quiz when the slides fail to save', async () => {
    rpcErrors = { replace_training_slides: { code: 'P0001', message: 'A course can have at most 60 slides.' } }
    await expect(saveCourseThenDraftQuiz({ course: null, companyId: 'co', employeeId: 'emp', fields, slides })).rejects.toThrow(/slides were not changed/)
    expect(calls.some(c => c[0] === 'invoke')).toBe(false)
  })
})
