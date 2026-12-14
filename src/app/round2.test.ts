import { describe, expect, it } from 'vitest'
import type { Subject, SubjectProgress } from '../lib/types'
import { round2Rows, round2State, round2Summary, visibleForRound2 } from './round2'

const subject = (id: string, extra: Partial<Subject> = {}): Subject =>
  ({ id, year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning', term: 1, name: `مادة ${id}`, sort: 0, teacher_ids: ['t1'], status: 'approved', r2_status: 'draft', ...extra }) as Subject

const progress = (subject_id: string, needed: number, done: number): SubjectProgress =>
  ({ subject_id, year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning', term: 1, status: 'approved', n_students: 30, n_complete: 30, n_pass: 30 - needed, n_fail: needed, n_special: 0, avg_total: 60, r2_status: 'draft', n_r2_needed: needed, n_r2_done: done }) as SubjectProgress

describe('round 2 follow-up', () => {
  it('derives the state of each round-2 list', () => {
    expect(round2State({ status: 'submitted', r2_status: 'draft' }, 3, 0)).toBe('waiting_r1')
    expect(round2State({ status: 'approved', r2_status: 'draft' }, 3, 1)).toBe('todo')
    expect(round2State({ status: 'approved', r2_status: 'draft' }, 3, 3)).toBe('ready')
    expect(round2State({ status: 'approved', r2_status: 'returned' }, 3, 3)).toBe('returned')
    expect(round2State({ status: 'approved', r2_status: 'submitted' }, 3, 3)).toBe('submitted')
    expect(round2State({ status: 'approved', r2_status: 'approved' }, 3, 3)).toBe('approved')
  })

  it('lists only subjects with round-2 students, work first', () => {
    const rows = round2Rows(
      [subject('a', { r2_status: 'approved' }), subject('b'), subject('c', { status: 'draft' }), subject('d'), subject('e', { r2_status: 'returned' })],
      [progress('a', 2, 2), progress('b', 4, 1), progress('c', 1, 0), progress('d', 0, 0), progress('e', 2, 2)],
    )
    expect(rows.map((r) => [r.subject.id, r.state])).toEqual([
      ['e', 'returned'],
      ['b', 'todo'],
      ['c', 'waiting_r1'],
      ['a', 'approved'],
    ])
    expect(round2Summary(rows)).toMatchObject({ subjects: 4, students: 8, entered: 5, pendingEntry: 2, approved: 1, waitingR1: 1 })
  })

  it('shows a teacher his subjects and a head his department', () => {
    const a = subject('a', { teacher_ids: ['t1'], department_id: 'd1' })
    const b = subject('b', { teacher_ids: ['t2'], department_id: 'd2' })
    expect(visibleForRound2({ id: 't1', role: 'teacher', department_id: 'd1' }, a)).toBe(true)
    expect(visibleForRound2({ id: 't1', role: 'teacher', department_id: 'd1' }, b)).toBe(false)
    expect(visibleForRound2({ id: 'h', role: 'head', department_id: 'd2' }, b)).toBe(true)
    expect(visibleForRound2({ id: 'h', role: 'head', department_id: 'd2' }, a)).toBe(false)
    expect(visibleForRound2({ id: 'x', role: 'committee', department_id: null }, a)).toBe(true)
  })
})
