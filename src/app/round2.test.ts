import { describe, expect, it } from 'vitest'
import type { Grade, Settings, Student, Subject, SubjectProgress } from '../lib/types'
import { barredFromRound2 } from '../lib/round1'
import { round2Roster, round2Rows, round2State, round2Summary, visibleForRound2 } from './round2'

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

  it('lists the round-2 attendance roster of a subject in class order', () => {
    const settings = { pass_mark: 50, grade_scale: [{ min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }] } as unknown as Settings
    const sub = subject('s1', { coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, final_min: null })
    const st = (id: string, seq: number, extra: Partial<Student> = {}): Student =>
      ({ id, seq, full_name: `طالب ${id}`, status: 'active', year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning', ...extra }) as Student
    const g = (student_id: string, cw: number | null, fin: number | null, special: Grade['special'] = null): Grade =>
      ({ subject_id: 's1', student_id, cw_theory: cw, cw_practical: null, final_practical: null, final_theory: fin, special, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null }) as Grade
    const students = [st('a', 3), st('b', 1), st('c', 2), st('d', 4, { status: 'withdrawn' }), st('e', 5), st('f', 6, { stage: 2 })]
    const grades = [g('a', 30, 40), g('b', 10, 20), g('c', 20, null, 'absent'), g('d', 5, 5), g('e', 15, null), g('f', 5, 5)]
    // a ناجح، b راسب، c غائب، d منسحب، e درجاته ناقصة، f من مرحلة أخرى
    expect(round2Roster(sub, students, grades, settings).map((x) => x.id)).toEqual(['b', 'c'])
  })

  it('المادة 8 من تعليمات 11 لسنة 2026: من لا يحق لهم الدور الثاني خارج القائمة', () => {
    const settings = { pass_mark: 50, grade_scale: [{ min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }] } as unknown as Settings
    const now = { ...settings, round1_rules: { y: { half: true, absence: true } } }
    const parts = { coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, final_min: null }
    const subs = [subject('s1', parts), subject('s2', parts), subject('s3', { ...parts, term: 2 }), subject('s4', { ...parts, term: 2 })]
    const st = (id: string, seq: number): Student => ({ id, seq, full_name: `طالب ${id}`, status: 'active', year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning' }) as Student
    const g = (subject_id: string, student_id: string, fin: number | null, special: Grade['special'] = null): Grade => ({ subject_id, student_id, cw_theory: 20, final_theory: fin, special }) as Grade
    const of = (id: string, ...f: (number | null)[]) => subs.map((x, i) => g(x.id, id, f[i], f[i] == null ? 'absent' : null))
    // a نصف المواد، b أكثر من النصف، c غائب في مادة واحدة وغير مجتاز لأخرى، d محروم
    const grades = [...of('a', 5, 40, 5, 40), ...of('b', 5, 5, 5, 40), ...of('c', 5, 40, 40, null), g('s1', 'd', null, 'banned'), ...of('d', 0, 40, 40, 40).slice(1)]
    const students = [st('a', 1), st('b', 2), st('c', 3), st('d', 4)]
    const barred = barredFromRound2(subs, students, grades, now)
    expect([...barred]).toEqual([['b', 'half'], ['c', 'absence']])
    expect(round2Roster(subs[0], students, grades, now, barred).map((x) => x.id)).toEqual(['a', 'd'])
    // من بلغ 50 بقرار الدور الأول لا دور ثانياً له في المادة، ومن قلّت به مواده عن النصف يحق له
    const decided = grades.map((x) => (x.subject_id === 's1' && (x.student_id === 'a' || x.student_id === 'b') ? { ...x, decision: 25 } : x))
    const after = barredFromRound2(subs, students, decided, now)
    expect([...after.keys()]).toEqual(['c'])
    expect(round2Roster(subs[0], students, decided, now, after).map((x) => x.id)).toEqual(['d'])
    expect(round2Roster(subs[1], students, decided, now, after).map((x) => x.id)).toEqual(['b'])
    // السنوات السابقة بلا أثر، والقائمة غير المعتمدة لا يُحكم منها
    expect(barredFromRound2(subs, students, grades, settings).size).toBe(0)
    expect([...barredFromRound2(subs.map((x) => (x.id === 's4' ? { ...x, status: 'submitted' as const } : x)), students, grades, now)]).toEqual([['b', 'half']])
  })
})
