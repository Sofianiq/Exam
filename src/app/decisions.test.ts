// قوائم درجات القرار: من يستفيد، والنتيجة قبل القرار وبعده، ومن لا يشمله ولماذا (CLAUDE.md القسم 3-ج، T46–T57)
import { describe, expect, it } from 'vitest'
import { withRound1Rules } from '../lib/calc'
import type { DecisionGrant, Grade, MarkDecision, Settings, Student, Subject } from '../lib/types'
import { benefitOf, buildDecisionBoard, decisionStats, grantItems, impactByMarks, type BoardInput } from './decisions'

const settings = withRound1Rules(
  { pass_mark: 50, grade_scale: [{ min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }], second_round_deduction: 10, second_round_cap: null, max_failed_subjects: 2 } as Settings,
  [{ id: 'y', label: '2026-2027' }],
)
const names = ['أ', 'ب', 'ج', 'د', 'هـ', 'و']
const subject = (i: number, v: Partial<Subject> = {}) =>
  ({ id: `s${i}`, name: `مادة ${i}`, year_id: 'y', department_id: 'd', stage: 1, shift: 'morning', term: i <= 3 ? 1 : 2, sort: i, units: 2, coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, status: 'approved', r2_status: 'draft', ministerial: false, final_min: null, ...v }) as Subject
const student = (id: string, v: Partial<Student> = {}) => ({ id, full_name: `طالب ${id}`, year_id: 'y', department_id: 'd', stage: 1, shift: 'morning', seq: 1, status: 'active', ...v }) as Student
const decision = (v: Partial<MarkDecision> = {}) => ({ id: 'ق', year_id: 'y', marks: 10, basis: 'student', round: 1, scope: 'all', stages: null, only_change: false, adds_to: null, ...v }) as MarkDecision
const subjects = [1, 2, 3, 4, 5, 6].map((i) => subject(i))
/** مجموع كل مادة من الست لطالب (السعي 20) */
const marks = (id: string, totals: (number | null)[], v: (i: number) => Partial<Grade> = () => ({})) =>
  totals.map((t, i) => ({ subject_id: `s${i + 1}`, student_id: id, cw_theory: 20, final_theory: t == null ? null : t - 20, special: null, note: null, ...v(i) }) as Grade)

const build = (students: Student[], grades: Grade[], v: Partial<BoardInput> = {}) => {
  const d = v.decision ?? decision()
  return buildDecisionBoard({ decision: d, decisions: [d], grants: [], subjects, students, grades, settings, departments: [{ id: 'd', sort: 1 }], ...v })
}
const brief = (rows: { student: Student; lines: { subject: Subject; before: number; marks: number }[] }[]) => rows.map((r) => [r.student.id, r.lines.map((x) => `${x.subject.id}:${x.before}+${x.marks}`).join(' ')])

describe('قائمة المستفيدين من القرار', () => {
  const students = names.map((n) => student(n))
  const grades = [
    ...marks('أ', [47, 48, 60, 48, 70, 80]), // مثال القواعد: 7 من 10 وينجح
    ...marks('ب', [49, 46, 60, 60, 60, 38]), // تنجح مادتان (5 من 10) وتبقى 38
    ...marks('ج', [70, 80, 60, 60, 60, 60]),
    ...marks('د', [48, 48, 30, 30, 60, 60]), // لم يجتز 4 من 6: راسب في الدور الأول، وبالقرار يصبح 2
    ...marks('هـ', [60, 60, 60, 60, 60, null], (i) => (i === 5 ? { special: 'absent' } : {})),
    ...marks('و', [60, 60, 60, 60, 60, 35]),
  ]
  const board = build(students, grades)

  it('T46: يظهر كل طالب مع مواده ودرجتها قبل القرار وما يُضاف إليها ومجموع ما يستخدمه', () => {
    expect(brief(board.candidates)).toEqual([
      ['أ', 's1:47+3 s2:48+2 s4:48+2'],
      ['ب', 's1:49+1 s2:46+4'],
      ['د', 's1:48+2 s2:48+2'],
    ])
    expect(board.candidates.map((r) => [r.used, r.cap, r.usedBefore])).toEqual([[7, 10, 0], [5, 10, 0], [4, 10, 0]])
  })

  it('والنتيجة قبل القرار وبعده', () => {
    expect(board.candidates.map((r) => [r.from.status, r.to.status, r.benefit])).toEqual([
      ['carry', 'pass', 'pass'],
      ['carry', 'carry', 'fewer'],
      ['fail', 'carry', 'round2'],
    ])
    expect(board.candidates[0].to.statusText).toBe('ناجح بقرار')
    expect(board.candidates[1].rest.map((x) => x.text)).toEqual(['تحتاج 12 والمتاح 5'])
  })

  it('ومن لا يشمله القرار مع سببه، ولا يُذكر الناجح', () => {
    expect(board.excluded.map((r) => [r.student.id, r.rest.map((x) => x.text)])).toEqual([
      ['هـ', ['غائب']],
      ['و', ['تحتاج 15 والمتاح 10']],
    ])
  })

  it('T55: كتاب يشترط تغيّر النتيجة لا يُقترح به من تقل مواده فقط', () => {
    const b = build(students, grades, { decision: decision({ only_change: true }) })
    expect(b.candidates.map((r) => r.student.id)).toEqual(['أ', 'د'])
    expect(b.excluded.find((r) => r.student.id === 'ب')!.rest[0].text).toBe('لا تتغير نتيجته')
  })

  it('سنة لم تكتمل: تُقترح المواد وتُترك النتيجة، إلا إذا اشترط الكتاب تغيّرها', () => {
    const partial = { subjects: subjects.map((x) => (x.term === 2 ? { ...x, status: 'draft' as const } : x)) }
    expect(build(students, grades, partial).candidates.map((r) => r.benefit)).toEqual(['open', 'open', 'open'])
    expect(build(students, grades, { ...partial, decision: decision({ only_change: true }) }).candidates).toEqual([])
  })

  it('اختيار اللجنة لمواد غيرها ضمن الحد نفسه', () => {
    const d = decision({ marks: 4 })
    const input: BoardInput = { decision: d, decisions: [d], grants: [], subjects, students, grades, settings, departments: [] }
    expect(brief(buildDecisionBoard(input).candidates)[0]).toEqual(['أ', 's2:48+2 s4:48+2'])
    expect(brief(buildDecisionBoard(input, new Map([['أ', new Set(['s1'])]])).candidates)[0]).toEqual(['أ', 's1:47+3'])
    // لا يتجاوز الاختيار الحد
    expect(brief(buildDecisionBoard(input, new Map([['أ', new Set(['s1', 's2', 's4'])]])).candidates)[0]).toEqual(['أ', 's2:48+2 s4:48+2'])
    // إلغاء كل المواد يخرج الطالب من المرشحين
    expect(buildDecisionBoard(input, new Map([['أ', new Set<string>()]])).candidates.some((r) => r.student.id === 'أ')).toBe(false)
  })

  it('المراحل المشمولة وحدها، والطالب المستمر وحده', () => {
    expect(build(students, grades, { decision: decision({ stages: [4] }) }).candidates).toEqual([])
    expect(build([student('أ', { status: 'withdrawn' })], grades).candidates).toEqual([])
  })

  it('إحصاء القرار وأثر كل حد', () => {
    const s = decisionStats(board.candidates)
    expect([s.students, s.subjects, s.marks]).toEqual([3, 7, 16])
    expect(s.byBenefit).toEqual({ pass: 1, carry: 0, round2: 1, fewer: 1, open: 0 })
    expect(s.byMarks).toEqual([{ marks: 4, students: 1 }, { marks: 5, students: 1 }, { marks: 7, students: 1 }])
    expect(s.classes.map((c) => [c.students, c.subjects, c.marks])).toEqual([[3, 7, 16]])
    expect(s.topSubjects[0]).toMatchObject({ name: 'مادة 2', students: 3, marks: 8 })
    const impact = impactByMarks({ decision: decision(), decisions: [], grants: [], subjects, students, grades, settings, departments: [] }, 10)
    expect(impact[9]).toEqual({ marks: 10, students: 3, subjects: 7, used: 16 })
    expect(impact.slice(0, 5).map((x) => x.students)).toEqual([1, 3, 3, 3, 3])
  })
})

describe('المقترح والمعتمد', () => {
  const st = student('أ')
  const raw = marks('أ', [47, 48, 60, 48, 70, 80])
  const input: BoardInput = { decision: decision(), decisions: [decision()], grants: [], subjects, students: [st], grades: raw, settings, departments: [] }
  const grant = (subject_id: string, before: number, m: number, approved = false): DecisionGrant =>
    ({ decision_id: 'ق', subject_id, student_id: 'أ', round: 1, marks: m, before, after: 50, created_at: '', created_by_name: null, approved_at: approved ? '2027-07-01' : null, approved_by_name: null })

  it('T51: المقترح لا يغيّر النتيجة الحالية، ويُعرض أثره لو اعتُمد', () => {
    const items = grantItems(buildDecisionBoard(input).candidates)
    expect(items).toEqual([{ subject_id: 's1', student_id: 'أ', marks: 3, before: 47 }, { subject_id: 's2', student_id: 'أ', marks: 2, before: 48 }, { subject_id: 's4', student_id: 'أ', marks: 2, before: 48 }])
    const b = buildDecisionBoard({ ...input, grants: items.map((x) => grant(x.subject_id, x.before, x.marks)) })
    expect([b.candidates.length, b.proposed.length, b.approved.length]).toEqual([0, 1, 0])
    expect(b.proposed[0]).toMatchObject({ used: 7, usedBefore: 0, benefit: 'pass' })
    expect([b.proposed[0].from.status, b.proposed[0].to.status]).toEqual(['carry', 'pass'])
  })

  it('مقترح تغيّرت درجته بعد إعداده يُعلَّم ولا يدخل في النتيجة المتوقعة', () => {
    const b = buildDecisionBoard({ ...input, grants: [grant('s1', 46, 4), grant('s2', 48, 2)] })
    expect(b.proposed[0].lines.map((x) => x.problem ?? null)).toEqual(['تغيّرت الدرجة من 46 إلى 47 بعد إعداد القائمة', null])
  })

  it('المعتمد: النتيجة قبل القرار تُحسب بإزالته، وما بقي من الحد يرشّح مادة أخرى', () => {
    const grades = raw.map((g) => (g.subject_id === 's1' ? { ...g, decision: 3 } : g.subject_id === 's2' ? { ...g, decision: 2 } : g))
    const b = buildDecisionBoard({ ...input, grades, grants: [grant('s1', 47, 3, true), grant('s2', 48, 2, true)] })
    expect(b.approved[0]).toMatchObject({ used: 5, usedBefore: 0, benefit: 'fewer' })
    expect(b.approved[0].lines.every((x) => !x.problem)).toBe(true)
    expect(brief(b.candidates)).toEqual([['أ', 's4:48+2']])
    expect(b.candidates[0]).toMatchObject({ used: 2, usedBefore: 5, benefit: 'pass' })
    // درجة سُجلت بلا قرار مطابق تُكشف
    const broken = buildDecisionBoard({ ...input, grades: raw, grants: [grant('s1', 47, 3, true)] })
    expect(broken.approved[0].lines[0].problem).toMatch(/درجة القرار المسجلة 0 لا 3/)
  })

  it('T52: قرار الدور الثاني لمن اعتُمدت نتيجة دوره الثاني', () => {
    const d = decision({ round: 2, marks: 5 })
    const subs = subjects.map((x) => ({ ...x, r2_status: 'approved' as const }))
    // 40 في الدور الأول ثم 20 + 28 = 48 في الثاني؛ ومادة ثانية 20 + 20 = 40
    const g = marks('أ', [40, 40, 60, 60, 70, 80], (i) => (i === 0 ? { r2_final_theory: 28 } : i === 1 ? { r2_final_theory: 20 } : {}))
    const b = buildDecisionBoard({ ...input, decision: d, decisions: [d], subjects: subs, grades: g })
    expect(brief(b.candidates)).toEqual([['أ', 's1:48+2']])
    expect([b.candidates[0].from.statusText, b.candidates[0].to.statusText]).toEqual(['ناجح بالتحميل (مادة 1، مادة 2)', 'ناجح بالتحميل (مادة 2)'])
    expect(b.candidates[0].benefit).toBe('fewer')
  })

  it('T57: قرار الدور الثاني لا يشمل الراسب في الدور الأول، إلا باستثناء وزاري للسنة', () => {
    const d = decision({ round: 2 })
    const subs = subjects.map((x) => ({ ...x, r2_status: 'approved' as const }))
    // لم يجتز 4 من 6 في الدور الأول، وله درجة دور ثانٍ 20 + 28 = 48
    const g = marks('أ', [40, 40, 40, 40, 70, 80], (i) => (i === 0 ? { r2_final_theory: 28 } : {}))
    const at: BoardInput = { ...input, decision: d, decisions: [d], subjects: subs, grades: g }
    const b = buildDecisionBoard(at)
    expect(b.candidates).toEqual([])
    expect(b.excluded[0].rest.map((x) => x.text)).toEqual(Array(4).fill('راسب في الدور الأول ولا دور ثانياً له'))
    expect(impactByMarks(at, 10)[9].students).toBe(0)
    // ومقترح أو معتمد من قبل يُعلَّم
    const old = { ...grant('s1', 48, 2), round: 2 as const }
    expect(buildDecisionBoard({ ...at, grants: [old] }).proposed[0].lines[0].problem).toBe('راسب في الدور الأول ولا دور ثانياً له')
    const allowed = withRound1Rules(settings, [{ id: 'y', label: '2026-2027', allow_r2_over_half: true }])
    expect(brief(buildDecisionBoard({ ...at, settings: allowed }).candidates)).toEqual([['أ', 's1:48+2']])
    // وقرار الدور الأول يشمله: قد يحق له به الدور الثاني
    expect(brief(buildDecisionBoard({ ...at, decision: decision(), decisions: [decision()], grades: marks('أ', [47, 40, 40, 40, 70, 80]) }).candidates)).toEqual([['أ', 's1:47+3']])
  })

  it('العبور: راسب في ثلاث مواد يصبح ناجحاً بالتحميل', () => {
    expect(benefitOf({ status: 'fail' } as never, { status: 'pass_carry' } as never)).toBe('carry')
    expect(benefitOf({ status: 'pass_carry' } as never, { status: 'pass_r2' } as never)).toBe('pass')
  })
})
