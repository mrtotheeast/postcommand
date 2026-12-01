import { describe, it, expect } from 'vitest'
import {
  emptyQuizItem, quizItemsFromEdit, quizItemsFromAi, setOption, addOption, removeOption,
  validateQuizItems, quizItemsForRpc, parsePassScore, allAnswered, buildSubmitAnswers,
  gradeQuizLocally, assignBlockReason, opensAtQuiz, MAX_QUIZ_ITEMS, MAX_OPTIONS, MIN_OPTIONS,
} from './trainingQuiz'

const item = (over = {}) => ({ key: over.key || 'k', question: 'Q?', options: ['A', 'B', 'C'], correct_index: 1, explanation: 'Because B.', ...over })

describe('validateQuizItems', () => {
  it('accepts a complete question', () => {
    expect(validateQuizItems([item()])).toEqual([])
  })
  it('accepts an empty quiz (it just cannot be assigned)', () => {
    expect(validateQuizItems([])).toEqual([])
  })
  it('requires question text', () => {
    expect(validateQuizItems([item({ question: '  ' })]).map(p => p.message)).toEqual(['Question 1 needs question text.'])
  })
  it('requires 2 to 6 options', () => {
    expect(validateQuizItems([item({ options: ['A'], correct_index: 0 })])[0].message).toBe('Question 1 needs 2 to 6 options.')
    expect(validateQuizItems([item({ options: ['1', '2', '3', '4', '5', '6', '7'], correct_index: 0 })])[0].message).toBe('Question 1 needs 2 to 6 options.')
    expect(validateQuizItems([item({ options: ['1', '2'], correct_index: 0 })])).toEqual([])
    expect(validateQuizItems([item({ options: ['1', '2', '3', '4', '5', '6'], correct_index: 5 })])).toEqual([])
  })
  it('rejects empty options', () => {
    expect(validateQuizItems([item({ options: ['A', ' ', 'C'] })])[0].message).toBe('Question 1 has an empty option.')
  })
  it('requires exactly one correct option chosen, in range', () => {
    expect(validateQuizItems([item({ correct_index: null })])[0].message).toBe('Question 1 needs the correct option chosen.')
    expect(validateQuizItems([item({ correct_index: 3 })])[0].message).toBe('Question 1 needs the correct option chosen.')
    expect(validateQuizItems([item({ correct_index: 0.5 })])[0].message).toBe('Question 1 needs the correct option chosen.')
  })
  it('reports which question has the problem', () => {
    expect(validateQuizItems([item(), item({ question: '' })]).map(p => p.index)).toEqual([1])
  })
  it('limits the quiz to 30 questions', () => {
    const many = Array.from({ length: MAX_QUIZ_ITEMS + 1 }, (_, i) => item({ key: String(i) }))
    expect(validateQuizItems(many)[0]).toEqual({ index: -1, message: 'A quiz can have at most 30 questions.' })
    expect(MAX_QUIZ_ITEMS).toBe(30)
  })
  it('a new empty question is invalid until filled in', () => {
    expect(validateQuizItems([emptyQuizItem()]).length).toBeGreaterThan(0)
  })
})

describe('option editing', () => {
  it('setOption does not mutate', () => {
    const it0 = item()
    const next = setOption(it0, 0, 'Z')
    expect(next.options).toEqual(['Z', 'B', 'C'])
    expect(it0.options).toEqual(['A', 'B', 'C'])
  })
  it('addOption stops at 6', () => {
    const six = item({ options: ['1', '2', '3', '4', '5', '6'] })
    expect(addOption(six)).toBe(six)
    expect(addOption(item()).options).toHaveLength(4)
    expect(MAX_OPTIONS).toBe(6)
  })
  it('removeOption keeps the correct option pointing at the same text', () => {
    expect(removeOption(item({ correct_index: 2 }), 0)).toMatchObject({ options: ['B', 'C'], correct_index: 1 })
    expect(removeOption(item({ correct_index: 0 }), 2)).toMatchObject({ options: ['A', 'B'], correct_index: 0 })
    expect(removeOption(item({ correct_index: 1 }), 1)).toMatchObject({ options: ['A', 'C'], correct_index: null })
  })
  it('removeOption stops at 2', () => {
    const two = item({ options: ['A', 'B'], correct_index: 0 })
    expect(removeOption(two, 0)).toBe(two)
    expect(MIN_OPTIONS).toBe(2)
  })
})

describe('loading and saving', () => {
  it('quizItemsFromEdit sorts by position and keeps correct_index', () => {
    const items = quizItemsFromEdit([
      { id: 'b', position: 2, question: 'Second', options: ['x', 'y'], correct_index: 0, explanation: null },
      { id: 'a', position: 1, question: 'First', options: ['x', 'y'], correct_index: 1, explanation: 'e' },
    ])
    expect(items.map(i => [i.key, i.question, i.correct_index, i.explanation])).toEqual([['a', 'First', 1, 'e'], ['b', 'Second', 0, '']])
  })
  it('quizItemsFromAi cleans text and drops a bad correct_index', () => {
    const items = quizItemsFromAi([
      { question: 'What is **this** https://x.y', options: ['A', 'B', 'C', 'D'], correct_index: 2, explanation: 'See [1].' },
      { question: 'Bad index', options: ['A', 'B'], correct_index: 5, explanation: '' },
      { question: '', options: ['A', 'B'], correct_index: 0 },
    ])
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ question: 'What is this', correct_index: 2, explanation: 'See .' })
    expect(items[1].correct_index).toBeNull()
  })
  it('quizItemsForRpc sends only the accepted fields, trimmed, in order', () => {
    expect(quizItemsForRpc([item({ key: 'x', question: ' Q ', options: [' A ', 'B'], correct_index: 0, explanation: ' ' })]))
      .toEqual([{ question: 'Q', options: ['A', 'B'], correct_index: 0, explanation: null }])
  })
  it('parsePassScore accepts whole numbers 1 to 100 only', () => {
    expect(parsePassScore('80')).toBe(80)
    expect(parsePassScore(1)).toBe(1)
    expect(parsePassScore('100')).toBe(100)
    for (const bad of ['0', '101', '', '75.5', '-5', 'abc', null]) expect(parsePassScore(bad)).toBeNull()
  })
})

describe('trainee submit payload', () => {
  const quiz = [{ id: 'q1', options: ['a', 'b'] }, { id: 'q2', options: ['a', 'b', 'c'] }]
  it('allAnswered needs every question answered', () => {
    expect(allAnswered(quiz, { q1: 0 })).toBe(false)
    expect(allAnswered(quiz, { q1: 0, q2: 2 })).toBe(true)
    expect(allAnswered([], {})).toBe(false)
  })
  it('buildSubmitAnswers maps item id to chosen index and drops stray or out-of-range answers', () => {
    expect(buildSubmitAnswers(quiz, { q1: 1, q2: 0, other: 1 })).toEqual({ q1: 1, q2: 0 })
    expect(buildSubmitAnswers(quiz, { q1: 5, q2: '1' })).toEqual({})
  })
})

describe('preview grading', () => {
  const items = [item({ key: 'a', correct_index: 0, explanation: 'ea' }), item({ key: 'b', correct_index: 1, explanation: 'eb' }), item({ key: 'c', correct_index: 2, explanation: 'ec' }), item({ key: 'd', correct_index: 0, explanation: 'ed' })]
  it('passes at or above the pass mark with no missed list', () => {
    expect(gradeQuizLocally(items, { a: 0, b: 1, c: 2, d: 1 }, 75)).toEqual({ score: 75, passed: true, correct_count: 3, total: 4, pass_score: 75, missed: [] })
  })
  it('fails below the pass mark and lists missed questions with explanations only', () => {
    const r = gradeQuizLocally(items, { a: 0, b: 0, c: 0, d: 0 }, 80)
    expect(r).toMatchObject({ score: 50, passed: false, correct_count: 2, total: 4, pass_score: 80 })
    expect(r.missed).toEqual([{ id: 'b', explanation: 'eb' }, { id: 'c', explanation: 'ec' }])
    expect(JSON.stringify(r)).not.toMatch(/correct_index/)
  })
  it('an empty quiz never passes', () => {
    expect(gradeQuizLocally([], {}, 1).passed).toBe(false)
  })
})

describe('can-assign rule', () => {
  it('blocks an unreviewed AI course', () => {
    expect(assignBlockReason({ ai_drafted: true, ai_reviewed_at: null }, 0)).toMatch(/drafted by AI/)
  })
  it('blocks a quiz-required course with no questions', () => {
    expect(assignBlockReason({ requires_quiz: true }, 0)).toMatch(/requires a quiz but has no questions/)
  })
  it('waits while the question count is unknown', () => {
    expect(assignBlockReason({ requires_quiz: true }, null)).toBe('Checking the quiz...')
  })
  it('allows a quiz course with questions, and any course without a quiz', () => {
    expect(assignBlockReason({ requires_quiz: true }, 3)).toBeNull()
    expect(assignBlockReason({ requires_quiz: false }, null)).toBeNull()
    expect(assignBlockReason({}, 0)).toBeNull()
  })
})

describe('opensAtQuiz (resume)', () => {
  it('opens the quiz when slides are done on a quiz course that is not completed', () => {
    expect(opensAtQuiz({ status: 'in_progress', progress_percentage: 100 }, { requires_quiz: true })).toBe(true)
  })
  it('does not otherwise', () => {
    expect(opensAtQuiz({ status: 'completed', progress_percentage: 100 }, { requires_quiz: true })).toBe(false)
    expect(opensAtQuiz({ status: 'in_progress', progress_percentage: 99 }, { requires_quiz: true })).toBe(false)
    expect(opensAtQuiz({ status: 'in_progress', progress_percentage: 100 }, { requires_quiz: false })).toBe(false)
  })
})
