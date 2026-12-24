import { describe, expect, it } from 'vitest'
import type { Grade, Settings, Student, Subject } from '../lib/types'
import { buildCarriedReport } from './carried'

const settings = {
  pass_mark: 50,
  rounding: 'round',
  grade_scale: [
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  average_mode: 'weighted',
  max_failed_subjects: 2,
  second_round_deduction: 0,
  second_round_cap: null,
} as unknown as Settings

const subject = (id: string, term: 1 | 2, extra: Partial<Subject> = {}): Subject =>
  ({ id, year_id: 'y', department_id: 'd1', stage: 2, shift: 'morning', term, name: `مادة ${id}`, units: 2, sort: 0, teacher_ids: [], coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, status: 'approved', r2_status: 'approved', final_min: null, ...extra }) as Subject
const student = (id: string, name: string): Student => ({ id, full_name: name, status: 'active', year_id: 'y', department_id: 'd1', stage: 2, shift: 'morning', seq: 1 }) as Student
const g = (subject_id: string, student_id: string, cw: number, fin: number, r2?: number): Grade =>
  ({ subject_id, student_id, cw_theory: cw, cw_practical: null, final_practical: null, final_theory: fin, special: null, note: null, r2_final_practical: null, r2_final_theory: r2 ?? null, r2_special: null, updated_at: '', updated_by: null }) as Grade

describe('carried students', () => {
  const subs = [subject('a', 1), subject('b', 1), subject('c', 2), subject('d', 2)]
  const studs = [student('s1', 'أحمد'), student('s2', 'بشرى'), student('s3', 'جعفر')]
  const grades = [
    // أحمد: راسب في مادة من كل فصل بعد الدور الثاني → ناجح بالتحميل بمادتين
    g('a', 's1', 20, 20, 20), g('b', 's1', 30, 40), g('c', 's1', 10, 10, 15), g('d', 's1', 30, 40),
    // بشرى: ناجحة في كل شيء
    g('a', 's2', 30, 40), g('b', 's2', 30, 40), g('c', 's2', 30, 40), g('d', 's2', 30, 40),
    // جعفر: راسب في ثلاث مواد بعد الدور الثاني → راسب (ليس محمّلاً)
    g('a', 's3', 10, 10, 10), g('b', 's3', 10, 10, 10), g('c', 's3', 10, 10, 10), g('d', 's3', 30, 40),
  ]

  it('lists each carried student with the carried subjects and their terms', () => {
    const r = buildCarriedReport(subs, studs, grades, settings)
    expect(r.students.map((c) => c.student.full_name)).toEqual(['أحمد'])
    expect(r.students[0]).toMatchObject({ basis: 'annual' })
    expect(r.students[0].subjects.map((x) => [x.subject.name, x.term, x.final])).toEqual([
      ['مادة a', 1, 40],
      ['مادة c', 2, 25],
    ])
    expect(r.bySubject.map((x) => [x.name, x.count])).toEqual([
      ['مادة a', 1],
      ['مادة c', 1],
    ])
  })

  it('does not use a single term to list a student as carried (CLAUDE.md section 4)', () => {
    // الفصل الثاني لم يُرصد بعد: النتيجة السنوية غير مكتملة فلا يُدرج أحد
    const onlyFirst = grades.filter((x) => x.subject_id === 'a' || x.subject_id === 'b')
    expect(buildCarriedReport(subs, studs, onlyFirst, settings).students).toEqual([])
    // صف ليست له إلا مواد فصل واحد: لا نتيجة سنوية بعد
    expect(buildCarriedReport(subs.slice(0, 2), studs, grades, settings).students).toEqual([])
  })

  it('lists carried students from approved grades only', () => {
    // قائمة مادة d لم تُعتمد بعد، أو دور ثانٍ لم يُعتمد: النتيجة ليست نهائية فلا يُدرج أحد
    expect(buildCarriedReport([subs[0], subs[1], subs[2], subject('d', 2, { status: 'submitted' })], studs, grades, settings).students).toEqual([])
    expect(buildCarriedReport([subject('a', 1, { r2_status: 'submitted' }), subs[1], subs[2], subs[3]], studs, grades, settings).students).toEqual([])
  })
})
