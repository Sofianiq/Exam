import { describe, expect, it } from 'vitest'
import type { StudentSummary } from '../lib/calc'
import type { Grade, Settings, Student, Subject } from '../lib/types'
import { masterGroups } from './masterLayout'
import { MS_PAGE_ROWS, MS_SHEET, clipNames, fitDigits, fitText, msLayout, msPageTotals, msPages, statusBrief } from './masterPages'
import { buildClassResults } from './results'

const settings = {
  pass_mark: 50,
  grade_scale: [
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  max_failed_subjects: 2,
  second_round_deduction: 10,
  second_round_cap: null,
} as unknown as Settings
const subject = (i: number, extra: Partial<Subject> = {}): Subject =>
  ({ id: `s${i}`, name: `مادة ${i}`, units: 3, term: i < 8 ? 1 : 2, sort: i, coursework_max: 40, cw_practical_max: 15, practical_max: 25, final_max: 35, final_min: null, status: 'approved', r2_status: 'approved', ...extra }) as Subject
const student = (id: string): Student => ({ id, full_name: `طالب ${id}`, status: 'active', stage: 1, seq: 1 }) as Student
const grade = (s: string, st: string, v: Partial<Grade>): Grade => ({ subject_id: s, student_id: st, cw_theory: 15, cw_practical: 10, final_practical: 15, final_theory: 20, special: null, ...v }) as Grade
const make = (n: number, r2: boolean, decided: number) => {
  const subs = Array.from({ length: n }, (_, i) => subject(i))
  const grades = subs.flatMap((x, i) => [
    grade(x.id, 'a', r2 ? { final_practical: 5, final_theory: 5, r2_final_practical: 15, r2_final_theory: 25 } : {}),
    grade(x.id, 'b', i < decided ? { cw_theory: 10, final_practical: 10, final_theory: 18, decision: 2 } : {}),
  ])
  return buildClassResults(subs, [student('a'), student('b')], grades, settings, 'term')
}
const total = (l: ReturnType<typeof msLayout>) => l.seq + l.name + l.sum + l.average + l.rank + l.result + l.check + l.cols.flat().reduce((a, b) => a + b, 0)

describe('الماستر شيت المطبوع: A3 وعشرة طلبة في الورقة', () => {
  it('عشرة طلبة في كل ورقة، بتسلسل متصل ودون فقد أو تكرار', () => {
    const rows = Array.from({ length: 24 }, (_, i) => i + 1)
    const pages = msPages(rows)
    expect(pages.map((p) => [p.no, p.from, p.rows.length])).toEqual([
      [1, 1, 10],
      [2, 11, 10],
      [3, 21, 4],
    ])
    expect(pages.flatMap((p) => p.rows)).toEqual(rows)
    expect(msPages(rows.slice(0, 20))).toHaveLength(2)
    expect(msPages([])).toEqual([])
    expect(MS_PAGE_ROWS).toBe(10)
  })

  it('الأعمدة تملأ عرض الورقة تماماً، والأرقام تتسع في أعمدتها مهما كثرت', () => {
    for (const [n, r2, decided] of [[5, false, 0], [8, false, 3], [8, true, 0], [9, true, 5]] as const) {
      const d = make(n, r2, decided)
      const groups = masterGroups(d.subjects, d.rows, false)
      const l = msLayout(groups, false, false)
      expect(total(l)).toBeCloseTo(MS_SHEET.width - 2 * MS_SHEET.padX, 6)
      // رقمان في أضيق عمود
      const narrow = Math.min(...l.cols.flat())
      expect(2 * 0.6 * l.digits * (25.4 / 72)).toBeLessThan(narrow)
      expect(l.digits).toBeGreaterThanOrEqual(8.8)
      expect(l.row).toBeGreaterThan(15)
    }
    // ثماني مواد بلا دور ثانٍ: أرقام كبيرة
    const d = make(8, false, 0)
    expect(msLayout(masterGroups(d.subjects, d.rows, false), false, false).digits).toBeGreaterThanOrEqual(13)
  })

  it('السنوية: عمود لكل مادة، وأوسع حيث وُجدت درجة قرار', () => {
    const d = make(17, true, 4)
    const groups = masterGroups(d.subjects, d.rows, true)
    const l = msLayout(groups, true, true)
    expect(l.cols.every((c) => c.length === 1)).toBe(true)
    expect(l.cols[3][0]).toBeGreaterThan(l.cols[4][0] * 1.5)
    expect(total(l)).toBeCloseTo(404, 6)
    expect(l.digits).toBeGreaterThanOrEqual(13)
  })

  it('مجموع الورقة للتدقيق = مجموع ما طُبع في العمود', () => {
    const d = make(2, false, 1)
    const groups = masterGroups(d.subjects, d.rows, false)
    // المادة الأولى: أ 25/15/20/60، ب 20/10/18 ← 48 + 2 = 50
    expect(msPageTotals(groups, d.rows, false)).toEqual([
      [45, 25, 38, 110],
      [50, 30, 40, 120],
    ])
  })

  it('مقاسات الخط: الرقم الثلاثي أصغر من الثنائي، والاسم الطويل يصغر ولا يُكسر', () => {
    expect(fitDigits(3, 8, 15)).toBeLessThan(fitDigits(2, 8, 15))
    expect(fitText('فيزياء', 30, 2, 11)).toBe(11)
    const long = fitText('حقوق الإنسان والديمقراطية وجرائم نظام البعث في العراق', 24, 2, 11)
    expect(long).toBeLessThan(9)
    expect(long).toBeGreaterThanOrEqual(6)
  })

  it('خانة النتيجة: كلمة وتحتها المواد أو السبب', () => {
    const s = (v: Partial<StudentSummary>) => ({ finalFailed: [], cleared: [], missing: 0, bar: null, statusText: '', ...v }) as unknown as StudentSummary
    expect(statusBrief(s({ status: 'pass', statusText: 'ناجح بقرار' }), 'active')).toEqual({ word: 'ناجح بقرار', detail: null, tone: 'pass' })
    expect(statusBrief(s({ status: 'carry', finalFailed: ['أ', 'ب'] }), 'active')).toEqual({ word: 'مكمل', detail: 'أ، ب', tone: 'carry' })
    expect(statusBrief(s({ status: 'fail', bar: 'half' }), 'active')).toMatchObject({ word: 'راسب في الدور الأول', detail: 'لم يجتز أكثر من نصف المواد' })
    expect(statusBrief(s({ status: 'pass_r2', cleared: ['أ'], statusText: 'ناجح (كان محملاً بـ: أ)' }), 'active')).toMatchObject({ word: 'ناجح', detail: 'كان محملاً بـ: أ' })
    expect(statusBrief(s({ status: 'incomplete', missing: 7 }), 'active')).toMatchObject({ word: 'غير مكتملة', detail: 'تنقص 7 مواد' })
    expect(statusBrief(s({ status: 'pass' }), 'withdrawn')).toMatchObject({ word: 'منسحب', tone: 'muted' })
    const names = ['التشريح البشري', 'الكيمياء الحياتية', 'الفيزياء الطبية', 'اللغة الإنجليزية']
    expect(clipNames(names, 40)).toBe('التشريح البشري، الكيمياء الحياتية ومادتان أخريان')
    expect(clipNames(names, 14)).toBe('التشريح البشري و3 مواد أخرى')
    expect(clipNames(names, 10)).toBe('التشريح… و3 مواد أخرى')
    expect(clipNames(names, 400)).toBe(names.join('، '))
  })
})
