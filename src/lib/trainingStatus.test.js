import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ASSIGNMENT_STATUSES, ASSIGNMENT_STATUS, ASSIGNMENT_STATUS_META, assignmentStatusMeta, isOpenAssignment } from './trainingStatus'

// The training_assignment.status CHECK constraint in the database.
const DB_ALLOWED = ['assigned', 'in_progress', 'completed', 'failed', 'overdue', 'waived']

const SRC = join(fileURLToPath(new URL('.', import.meta.url)), '..')

function sourceFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(js|jsx)$/.test(name) && !/\.test\.(js|jsx)$/.test(name) ? [p] : []
  })
}

// Files that read or write training assignments.
const trainingFiles = sourceFiles(SRC)
  .map(p => ({ file: relative(SRC, p), text: readFileSync(p, 'utf8') }))
  .filter(f => /training_assignment|trainingData|trainingStatus/.test(f.text))

// Status literals used for training assignments in a file:
// - comparisons on assignment rows: a.status === 'x', assignment.status !== 'x'
// - the viewer's status state: status === 'x', setStatus('x')
// - .eq('status', 'x') / .neq / .in('status', [...]) and status: 'x' inside a
//   supabase.from('training_assignment') call chain
function assignmentStatusLiterals(text) {
  const found = []
  for (const m of text.matchAll(/\b(?:a|assignment)\.status\s*[!=]==?\s*['"]([\w-]+)['"]/g)) found.push(m[1])
  for (const m of text.matchAll(/['"]([\w-]+)['"]\s*[!=]==?\s*\b(?:a|assignment)\.status\b/g)) found.push(m[1])
  for (const m of text.matchAll(/(?<![.\w])status\s*[!=]==?\s*['"]([\w-]+)['"]/g)) found.push(m[1])
  for (const m of text.matchAll(/\bsetStatus\(\s*['"]([\w-]+)['"]/g)) found.push(m[1])
  for (const m of text.matchAll(/from\(\s*['"]training_assignment['"]\s*\)/g)) {
    // The chain runs until the next .from( (another table) or 800 characters.
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 800)
    const next = rest.search(/\bfrom\(/)
    const c = next === -1 ? rest : rest.slice(0, next)
    for (const m of c.matchAll(/\.(?:eq|neq)\(\s*['"]status['"]\s*,\s*['"]([\w-]+)['"]/g)) found.push(m[1])
    for (const m of c.matchAll(/\.in\(\s*['"]status['"]\s*,\s*\[([^\]]*)\]/g)) {
      for (const v of m[1].matchAll(/['"]([\w-]+)['"]/g)) found.push(v[1])
    }
    for (const m of c.matchAll(/\bstatus\s*:\s*['"]([\w-]+)['"]/g)) found.push(m[1])
  }
  return found
}

describe('training assignment status values', () => {
  it('the shared list matches the database CHECK constraint', () => {
    expect([...ASSIGNMENT_STATUSES].sort()).toEqual([...DB_ALLOWED].sort())
    expect(Object.values(ASSIGNMENT_STATUS).sort()).toEqual([...DB_ALLOWED].sort())
    expect(Object.keys(ASSIGNMENT_STATUS_META).sort()).toEqual([...DB_ALLOWED].sort())
  })

  it('new assignments start as "assigned", shown as "Assigned"', () => {
    expect(ASSIGNMENT_STATUS.ASSIGNED).toBe('assigned')
    expect(assignmentStatusMeta('assigned').label).toBe('Assigned')
  })

  it('open assignments are assigned or in progress only', () => {
    expect(isOpenAssignment({ status: 'assigned' })).toBe(true)
    expect(isOpenAssignment({ status: 'in_progress' })).toBe(true)
    for (const s of ['completed', 'failed', 'overdue', 'waived', 'pending']) expect(isOpenAssignment({ status: s })).toBe(false)
  })

  it('finds the files that use training assignments', () => {
    const names = trainingFiles.map(f => f.file)
    expect(names).toEqual(expect.arrayContaining([
      join('lib', 'trainingData.js'),
      join('pages', 'training', 'Training.jsx'),
      join('pages', 'personnel', 'EmployeeProfile.jsx'),
    ]))
    // Guard against the scanner silently matching nothing.
    const training = trainingFiles.find(f => f.file === join('pages', 'training', 'Training.jsx'))
    expect(assignmentStatusLiterals(training.text).length).toBeGreaterThan(5)
  })

  it('every training assignment status literal in src/ is allowed by the database', () => {
    const bad = trainingFiles.flatMap(f =>
      assignmentStatusLiterals(f.text).filter(v => !DB_ALLOWED.includes(v)).map(v => `${f.file}: '${v}'`))
    expect(bad).toEqual([])
  })

  it('the scanner catches a disallowed value', () => {
    const sample = `x.filter(a => a.status === 'pending')
      supabase.from('training_assignment').select('id').eq('status', 'not_started')
      supabase.from('training_assignment').insert({ employee_id: 1, status: 'started' })`
    expect(assignmentStatusLiterals(sample)).toEqual(['pending', 'not_started', 'started'])
  })
})
