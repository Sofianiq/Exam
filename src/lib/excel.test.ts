import { describe, expect, it } from 'vitest'
import { buildClassResults } from '../app/results'
import { buildMasterWorkbook } from './excel'
import type { Grade, Settings, Student, Subject } from './types'

const settings = {
  university_name: 'جامعة السراج الأهلية',
  college_name: 'كلية التقنيات الصحية والطبية',
  pass_mark: 50,
  grade_scale: [
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  max_failed_subjects: 2,
  second_round_deduction: 10,
  second_round_cap: null,
} as unknown as Settings
const subject = (id: string, term: 1 | 2): Subject =>
  ({ id, name: `مادة ${id}`, units: 3, term, sort: 0, coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, final_min: null, status: 'approved', r2_status: 'approved' }) as Subject
const student = (i: number): Student => ({ id: `s${i}`, full_name: `الطالب رقم ${i}`, status: 'active', stage: 1, seq: i, student_no: null, notes: null }) as Student
const grade = (s: string, st: number, v: Partial<Grade> = {}): Grade => ({ subject_id: s, student_id: `s${st}`, cw_theory: 30, final_theory: 40, special: null, ...v }) as Grade

const people = Array.from({ length: 23 }, (_, i) => student(i + 1))
const subjects = [subject('a', 1), subject('b', 2)]
const grades = people.flatMap((_, i) => [
  grade('a', i + 1, i === 0 ? { cw_theory: 20, final_theory: 28, decision: 2 } : {}),
  grade('b', i + 1, i === 1 ? { cw_theory: 20, final_theory: 10, r2_final_theory: 44 } : {}),
])
const build = async (annual: boolean) => {
  const subs = annual ? subjects : [subjects[0]]
  const data = buildClassResults(subs, people, grades, settings, annual ? 'annual' : 'term')
  const wb = await buildMasterWorkbook({ settings, deptName: 'تقنيات', yearLabel: '2025-2026', stage: 1, shift: 'morning', termLabel: 'الفصل', compact: annual, data })
  return wb.worksheets[0]
}

describe('الماستر شيت في Excel', () => {
  it('A3 أفقي بنسبة ثابتة، وفاصل صفحة بعد كل عشرة طلبة، والعناوين في كل صفحة', async () => {
    const ws = await build(false)
    expect(ws.pageSetup).toMatchObject({ paperSize: 8, orientation: 'landscape', scale: 90, printTitlesRow: '1:8' })
    expect(ws.pageSetup.fitToPage).toBeFalsy()
    // الصفوف 9–18 ثم 19–28 ثم 29–31
    const breaks = (ws as unknown as { rowBreaks: { id: number }[] }).rowBreaks.map((b) => b.id)
    expect(breaks).toEqual([18, 28, 31])
    expect(ws.getCell(9, 2).value).toBe('الطالب رقم 1')
    expect(ws.getCell(31, 2).value).toBe('الطالب رقم 23')
    // عرض الأعمدة لا يتجاوز الورقة (404 مم) حتى لا ينقسم الجدول على صفحتين
    const width = (ws.columns.reduce((a, c) => a + (c.width ?? 0) * 7, 0) / 96) * 25.4
    expect(width).toBeCloseTo(404, 0)
    expect(width * 0.9).toBeLessThan(380)
    // ارتفاع العناوين وعشرة صفوف بنسبة الطباعة ضمن الورقة (279 مم بعد الهوامش) حتى لا ينتقل صف إلى ورقة أخرى
    const height = ((Array.from({ length: 18 }, (_, i) => ws.getRow(i + 1).height).reduce((a, b) => a + b, 0) * 25.4) / 72) * 0.9
    expect(height).toBeGreaterThan(230)
    expect(height).toBeLessThan(260)
  })

  it('درجة القرار: السابقة رقم في خانة يقطعها خط أحمر مائل، والجديدة بجانبها رقم يُجمع', async () => {
    const ws = await build(false)
    // ت، الاسم، السعي، الامتحان النهائي، قبل القرار، النهائية
    expect([3, 4].map((c) => ws.getCell(7, c).value)).toEqual(['السعي', 'الامتحان النهائي'])
    // النسبة رقم بتنسيق مئوي، لا نص
    expect([3, 4, 6].map((c) => [ws.getCell(8, c).value, ws.getCell(8, c).numFmt])).toEqual([[0.4, '0%'], [0.6, '0%'], [1, '0%']])
    expect([3, 4].map((c) => ws.getCell(9, c).value)).toEqual([20, 28])
    const [before, after] = [ws.getCell(9, 5), ws.getCell(9, 6)]
    expect([before.value, after.value]).toEqual([48, 50])
    expect(before.border.diagonal).toMatchObject({ up: true, color: { argb: 'FFD0102B' } })
    expect(after.border.diagonal).toBeUndefined()
    expect(after.border.bottom).toMatchObject({ color: { argb: 'FFEE9A9F' } })
    // طالب بلا قرار: خانة فارغة بلا خط
    expect(ws.getCell(10, 5).value).toBeNull()
    expect(ws.getCell(10, 5).border.diagonal).toBeUndefined()
  })

  it('السنوية: ما حُسم في الدور الثاني يبقى رقماً، والعلامة بتنسيقه', async () => {
    const ws = await build(true)
    // أ: قبل القرار والنهائية (3، 4)، ب: النهائية (5)
    const c = ws.getCell(10, 5)
    expect([c.value, c.numFmt]).toEqual([54, '0.##" د2"'])
    expect(ws.getCell(9, 4).value).toBe(50)
  })
})
