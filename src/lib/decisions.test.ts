// درجات القرار: حالات CLAUDE.md القسم 8 (T46–T55). والحالتان T51 وT56 في demoBackend.test.ts وفي اختبارات قاعدة البيانات
import { describe, expect, it } from 'vitest'
import { computeRow, summarizeStudent } from './calc'
import { capOf, distribute, grantError, leftFor, subjectNeed, usedOf, withGrants, withoutGrants } from './decisions'
import type { DecisionGrant, Grade, MarkDecision, Student, Subject } from './types'

const settings = { pass_mark: 50, grade_scale: [{ min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }], second_round_deduction: 10, max_failed_subjects: 2 }
const student = { id: 'st', full_name: 'طالب', status: 'active', year_id: 'y', department_id: 'd', stage: 1, shift: 'morning' } as Student
const subject = (id: string, v: Partial<Subject> = {}) =>
  ({ id, name: id, year_id: 'y', department_id: 'd', stage: 1, shift: 'morning', term: 1, units: 2, coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, status: 'approved', r2_status: 'draft', ministerial: false, final_min: null, ...v }) as Subject
/** مجموع موزّع بين السعي والامتحان */
const grade = (subject_id: string, total: number, v: Partial<Grade> = {}) => ({ subject_id, student_id: 'st', cw_theory: 20, final_theory: total - 20, special: null, note: null, ...v }) as Grade
const decision = (id: string, v: Partial<MarkDecision> = {}) => ({ id, year_id: 'y', marks: 10, basis: 'student', round: 1, scope: 'all', stages: null, only_change: false, adds_to: null, ...v }) as MarkDecision

/** ما يُقترح للطالب في مواده: معرّف المادة ← الدرجات */
function offer(subs: Subject[], grades: Grade[], d: MarkDecision, all = [d], grants: DecisionGrant[] = []) {
  const needs = subs.flatMap((s) => {
    const n = subjectNeed(s, grades.find((g) => g.subject_id === s.id), d, settings)
    return n.need == null ? [] : [{ id: s.id, need: n.need }]
  })
  return Object.fromEntries(distribute(needs, leftFor(d, all, grants, 'st'), d.basis).map((x) => [x.id, x.need]))
}
const grant = (decision_id: string, subject_id: string, marks: number, before: number) => ({ decision_id, subject_id, student_id: 'st', round: 1, marks, before, after: 50, approved_at: 'x' }) as DecisionGrant

const three = [subject('م1'), subject('م2'), subject('م3')]
const marks = [grade('م1', 47), grade('م2', 48), grade('م3', 48)]

describe('توزيع درجات القرار (T46–T55)', () => {
  it('T46: 47 و48 و48 مع 10 درجات ← 3 + 2 + 2 = 7 من 10، والمواد الثلاث 50', () => {
    const o = offer(three, marks, decision('ق'))
    expect(o).toEqual({ م1: 3, م2: 2, م3: 2 })
    const after = withGrants(marks, Object.entries(o).map(([subject_id, m]) => ({ subject_id, student_id: 'st', round: 1, marks: m, before: 0 })))
    const rows = three.map((s, i) => computeRow(s, after[i], settings))
    expect(rows.map((r) => [r.beforeDecision, r.finalTotal, r.byDecision])).toEqual([[47, 50, true], [48, 50, true], [48, 50, true]])
    expect(summarizeStudent(three, rows, settings, 'term', 1)).toMatchObject({ status: 'pass', statusText: 'ناجح بقرار' })
    // وبإزالتها تعود الدرجات كما كانت
    expect(withoutGrants(after, [grant('ق', 'م1', 3, 47)])[0].decision).toBeNull()
  })

  it('T47: الدرجات نفسها مع 5 درجات ← مادتا 48 تنجحان (4 من 5) وتبقى 47', () => {
    expect(offer(three, marks, decision('ق', { marks: 5 }))).toEqual({ م2: 2, م3: 2 })
  })

  it('T48: لا تُمنح درجات لا تكفي للوصول إلى 50', () => {
    expect(offer(three.slice(0, 2), [grade('م1', 49), grade('م2', 44)], decision('ق', { marks: 5 }))).toEqual({ م1: 1 })
  })

  it('T49: المادة الوزارية يُشترط فيها 30 في الامتحان أولاً، والقرار يُضاف إلى المجموع', () => {
    const min = subject('و', { ministerial: true, final_min: 30 })
    const need = (cw: number, exam: number) => subjectNeed(min, grade('و', 0, { cw_theory: cw, final_theory: exam }), decision('ق'), settings)
    expect(need(20, 29)).toMatchObject({ before: 49, need: null, block: 'exam', exam: 29 })
    expect(need(18, 30)).toMatchObject({ before: 48, need: 2, block: null })
    // المجموع 55 والامتحان 25: لا ينفعه القرار
    expect(need(30, 25)).toMatchObject({ before: 55, block: 'exam' })
  })

  it('T50: 5 ثم 5: المتبقي من الأول لا يُضاف إلى الثاني إلا إذا أُشّر جمعهما', () => {
    const [a, b] = [decision('أ', { marks: 5 }), decision('ب', { marks: 5 })]
    const g = [grade('م1', 42)]
    expect(offer(three.slice(0, 1), g, a, [a, b])).toEqual({})
    expect(offer(three.slice(0, 1), g, b, [a, b])).toEqual({})
    const joined = { ...b, adds_to: 'أ' }
    expect(capOf(joined, [a, joined])).toBe(10)
    expect(offer(three.slice(0, 1), g, joined, [a, joined])).toEqual({ م1: 8 })
    // استخدم 3 من الأول: يبقى له 7 من العشرة
    const used = [grant('أ', 'م2', 3, 47)]
    expect([usedOf(joined, [a, joined], used, 'st'), leftFor(joined, [a, joined], used, 'st')]).toEqual([3, 7])
    // واستخدم 8 من المجموعين: لا يُمنح بالأول بعدها ما يجعل المجموع أكثر من 10
    expect(leftFor(a, [a, joined], [grant('ب', 'م1', 8, 42)], 'st')).toBe(2)
  })

  it('T52: قرار الدور الثاني يُضاف إلى مجموعه بلا خصم دون الخمسين، ودور النجاح الثاني', () => {
    const s = subject('م', { r2_status: 'approved' })
    const g = grade('م', 40, { r2_final_theory: 28 })
    const d = decision('ق', { round: 2, marks: 5 })
    expect(subjectNeed(s, g, d, settings)).toMatchObject({ before: 48, need: 2, block: null })
    const r = computeRow(s, { ...g, r2_decision: 2 }, settings)
    expect([r.finalTotal, r.finalRound, r.beforeDecision, r.byDecision]).toEqual([50, 2, 48, true])
    // من أدى الدور الثاني لا يشمله قرار الدور الأول، ومن لم تُعتمد قائمته ينتظر
    expect(subjectNeed(s, g, decision('ق'), settings).block).toBe('round2')
    expect(subjectNeed({ ...s, r2_status: 'submitted' }, g, d, settings).block).toBe('waiting_r2')
    expect(subjectNeed(s, grade('م', 70), d, settings).block).toBe('passed')
  })

  it('T53: الغائب والمحروم والمؤجل والدرجة الناقصة والقائمة غير المعتمدة لا يشملها القرار', () => {
    const d = decision('ق')
    const block = (s: Subject, g: Grade | undefined) => subjectNeed(s, g, d, settings).block
    const s = three[0]
    for (const special of ['absent', 'banned', 'postponed'] as const) expect(block(s, grade('م1', 48, { special }))).toBe('special')
    expect(block(s, undefined)).toBe('missing')
    expect(block(s, grade('م1', 48, { final_theory: null }))).toBe('missing')
    expect(block(subject('م1', { status: 'submitted' }), marks[0])).toBe('unapproved')
    expect(block(s, grade('م1', 48, { final_override: 48 }))).toBe('fixed')
    expect(block(s, grade('م1', 48, { decision: 2 }))).toBe('granted')
    expect(block(s, grade('م1', 50))).toBe('passed')
  })

  it('T54: قرار لكل مادة: كل مادة ينقصها الحد أو أقل', () => {
    const g = [grade('م1', 45), grade('م2', 46), grade('م3', 47)]
    expect(offer(three, g, decision('ق', { marks: 5, basis: 'subject' }))).toEqual({ م1: 5, م2: 4, م3: 3 })
    expect(offer(three, g, decision('ق', { marks: 4, basis: 'subject' }))).toEqual({ م2: 4, م3: 3 })
  })

  it('القرار للمواد الوزارية وحدها، أو لغيرها', () => {
    const subs = [subject('م1'), subject('و', { ministerial: true, final_min: 30 })]
    const g = [grade('م1', 48), grade('و', 48, { cw_theory: 15, final_theory: 33 })]
    expect(offer(subs, g, decision('ق', { scope: 'ministerial' }))).toEqual({ و: 2 })
    expect(offer(subs, g, decision('ق', { scope: 'regular' }))).toEqual({ م1: 2 })
  })

  it('درجة قديمة بكسر: تُكمَّل إلى 50 كما يُجبر المجموع', () => {
    const g = grade('م1', 47.5)
    const n = subjectNeed(three[0], g, decision('ق'), settings)
    expect(n).toMatchObject({ before: 48, need: 2 })
    expect(computeRow(three[0], { ...g, decision: 2 }, settings).total).toBe(50)
  })

  it('التوزيع ينجح أكبر عدد من المواد بأقل الدرجات (مقارنة بكل الاحتمالات)', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let k = 0; k < 400; k++) {
      const needs = Array.from({ length: 1 + rnd(7) }, (_, i) => ({ id: i, need: 1 + rnd(9) }))
      const left = 1 + rnd(12)
      const got = distribute(needs, left, 'student')
      const sum = (l: { need: number }[]) => l.reduce((a, x) => a + x.need, 0)
      let best = [0, 0]
      for (let m = 0; m < 1 << needs.length; m++) {
        const pick = needs.filter((_, i) => m & (1 << i))
        const s = sum(pick)
        if (s <= left && (pick.length > best[0] || (pick.length === best[0] && s < best[1]))) best = [pick.length, s]
      }
      expect([got.length, sum(got)]).toEqual(best)
    }
  })
})

describe('قبول درجات القرار', () => {
  const d = decision('ق', { marks: 5 })
  const check = (v: Partial<Parameters<typeof grantError>[0]> = {}) => grantError({ decision: d, all: [d], grants: [], subject: three[1], student, grade: marks[1], item: { marks: 2, before: 48 }, settings, ...v })

  it('تُقبل الدرجات التي تُكمل المادة إلى 50 ضمن الحد', () => expect(check()).toBeNull())

  it('وتُرفض مع سبب واضح', () => {
    expect(check({ item: { marks: 3, before: 48 } })).toMatch(/50 بالضبط/)
    expect(check({ item: { marks: 2, before: 47 } })).toMatch(/تغيّرت الدرجة من 47 إلى 48/)
    expect(check({ grants: [grant('ق', 'م1', 4, 46)] })).toMatch(/تحتاج 2 والمتاح 1/)
    expect(check({ grants: [grant('ق', 'م2', 2, 48)] })).toMatch(/لها درجة قرار مسجلة/)
    expect(check({ decision: { ...d, stages: [4] } })).toMatch(/المرحلة غير مشمولة/)
    expect(check({ student: { ...student, status: 'withdrawn' } })).toMatch(/غير مستمر/)
    expect(check({ student: { ...student, stage: 2 } })).toMatch(/لا ينتمي/)
    expect(check({ subject: { ...three[1], status: 'returned' } })).toMatch(/غير معتمدة/)
  })
})
