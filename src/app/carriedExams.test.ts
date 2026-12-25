import { describe, expect, it } from 'vitest'
import { latestApproved, nextCarried, stripCarried } from '../lib/carried'
import type { CarriedGrade, Department, Grade, Settings, Student, Subject, VerifiedSubject, YearCarried } from '../lib/types'
import { buildCarriedExams } from './carriedExams'
import { buildCarriedReport } from './carried'
import { buildOfficialGroups, summaryRows, toPrinted } from './official'
import { verifyOfficial } from './officialVerify'
import { slipModel } from '../components/ResultSlip'
import { buildPortalSnapshots } from './portal'
import { buildClassResults, buildStudentReport, rowFromVerified } from './results'
import { buildStatistics } from './statistics'

const settings = {
  pass_mark: 50,
  max_failed_subjects: 2,
  second_round_deduction: 10,
  second_round_cap: null,
  grade_scale: [
    { min: 80, label: 'جيد جداً' },
    { min: 70, label: 'جيد' },
    { min: 60, label: 'متوسط' },
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
} as unknown as Settings
const departments = [{ id: 'd1', name: 'التخدير', sort: 1, stages: 4 }] as Department[]
const subject = (id: string, term: 1 | 2, extra: Partial<Subject> = {}): Subject =>
  ({ id, year_id: 'y0', department_id: 'd1', stage: 1, shift: 'morning', term, name: `مادة ${id}`, units: 3, teacher_ids: [], coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, status: 'approved', r2_status: 'approved', ministerial: false, final_min: null, sort: 0, ...extra }) as Subject
const student = (id: string, full_name: string, seq: number): Student => ({ id, full_name, seq, status: 'active', year_id: 'y0', department_id: 'd1', stage: 1, shift: 'morning', gender: 'male', notes: null, verify_code: id }) as Student
const carried = (v: Partial<CarriedGrade> & { exam_year?: string } = {}): YearCarried =>
  ({ subject_id: 'a', student_id: 's1', exam_year_id: 'y1', exam_year: '2026-2027', cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, note: null, approved_round: 0, updated_at: '', updated_by_name: null, approved_at: null, approved_by_name: null, ...v }) as YearCarried
const grade = (subject_id: string, student_id: string, cw: number, fin: number, r2: number | null = null, c?: YearCarried): Grade =>
  ({ subject_id, student_id, cw_theory: cw, cw_practical: null, final_practical: null, final_theory: fin, special: null, note: null, r2_final_practical: null, r2_final_theory: r2, r2_special: null, updated_at: '', updated_by: null, carried: c ?? null }) as Grade

const subs = [subject('a', 1), subject('b', 1), subject('c', 2), subject('d', 2)]
const students = [student('s1', 'علي حسن', 1), student('s2', 'زيد عمر', 2)]
/** علي: محمل بالمادة a (18+15، وفي الدور الثاني 18+20 = 38)، وزيد ناجح بمعدل 65 */
const grades = (c?: YearCarried) => [
  grade('a', 's1', 18, 15, 20, c),
  ...['b', 'c', 'd'].map((x) => grade(x, 's1', 30, 40)),
  ...['a', 'b', 'c', 'd'].map((x) => grade(x, 's2', 30, 35)),
]
const annual = (c?: YearCarried) => buildClassResults(subs, students, grades(c), settings, 'annual').rows

describe('امتحان المواد المحمل بها (CLAUDE.md القسم 3-أ)', () => {
  it('قبل امتحان التحميل: ناجح بالتحميل بدرجته بعد الدور الثاني', () => {
    const [a] = annual()
    expect(a.summary).toMatchObject({ status: 'pass_carry', finalFailed: ['مادة a'], cleared: [] })
    expect(a.results[0]).toMatchObject({ finalTotal: 38 })
  })

  it('T33: الدرجة المعتمدة تحل محل القديمة، والنتيجة «ناجح»، والقديمة محفوظة مع العلامة', () => {
    const [a] = annual(carried({ cw_theory: 30, final_theory: 35, approved_round: 1 }))
    expect(a.results[0]).toMatchObject({ coursework: 30, finalTotal: 65, finalPassed: true, carried: { year: '2026-2027' } })
    expect(a.results[0].carried!.before).toMatchObject({ finalTotal: 38, finalPassed: false })
    // خلايا الماستر شيت تعرض السعي والامتحان الجديدين
    expect(a.grades[0]).toMatchObject({ cw_theory: 30, final_theory: 35, r2_final_theory: null })
    expect(a.summary).toMatchObject({ status: 'pass_r2', finalFailed: [], cleared: ['مادة a'], statusText: 'ناجح (كان محملاً بـ: مادة a)' })
    // المعدل من الدرجة الجديدة: (65 + 70×3) ÷ 4
    expect(a.summary.average).toBe(68.75)
    expect(a.before).toMatchObject({ status: 'pass_carry', average: 62 })
  })

  it('لا يتغير تسلسل بقية الطلبة بعد التحديث', () => {
    const ranks = (c?: YearCarried) => annual(c).map((r) => r.rank)
    expect(ranks()).toEqual([2, 1])
    expect(ranks(carried({ cw_theory: 40, final_theory: 60, approved_round: 1 }))).toEqual([2, 1])
  })

  it('T34: درجة محفوظة لم تُعتمد لا أثر لها، ودور ثانٍ لم يُعتمد لا يظهر', () => {
    expect(annual(carried({ cw_theory: 30, final_theory: 35 }))[0].summary.status).toBe('pass_carry')
    const waiting = annual(carried({ cw_theory: 30, final_theory: 10, r2_final_theory: 50, approved_round: 1 }))[0]
    expect(waiting.results[0]).toMatchObject({ finalTotal: 40, finalPassed: false })
    // ينتظر الدور الثاني لامتحان التحميل: يبقى ناجحاً بالتحميل لا «مكملاً»
    expect(waiting.summary).toMatchObject({ status: 'pass_carry', finalFailed: ['مادة a'] })
  })

  it('الدور الثاني لامتحان التحميل بالخصم العام، ولو كانت المادة مرحّلة بلا خصم', () => {
    const legacy = [subject('a', 1, { r2_deduction: 0 }), ...subs.slice(1)]
    const rows = buildClassResults(legacy, students, grades(carried({ cw_theory: 30, final_theory: 10, r2_final_theory: 35, approved_round: 2 })), settings, 'annual').rows
    expect(rows[0].results[0]).toMatchObject({ finalTotal: 55, finalPassed: true, finalRound: 2 })
  })

  it('T35: لم يجتز امتحان التحميل: يبقى ناجحاً بالتحميل بدرجته الجديدة', () => {
    const [a] = annual(carried({ cw_theory: 20, final_theory: 10, r2_final_theory: 22, approved_round: 2 }))
    expect(a.results[0]).toMatchObject({ finalTotal: 42, finalPassed: false, carried: { year: '2026-2027' } })
    expect(a.summary.status).toBe('pass_carry')
    expect(a.summary.statusText).toBe('ناجح بالتحميل (مادة a)')
  })

  it('المادة الوزارية: شرط 30 من 60 يسري على امتحان التحميل', () => {
    const min = [subject('a', 1, { ministerial: true, final_min: 30 }), ...subs.slice(1)]
    const [a] = buildClassResults(min, students, grades(carried({ cw_theory: 35, final_theory: 29, approved_round: 1 })), settings, 'annual').rows
    expect(a.results[0]).toMatchObject({ finalTotal: 64, finalPassed: false, finalBelowMin: true })
  })

  it('لا يحل امتحان تحميل محل درجة صار الطالب مجتازاً فيها (بعد تصحيح أو اعتراض)', () => {
    const fixed = grades(carried({ cw_theory: 0, final_theory: 0, approved_round: 1 }))
    fixed[0] = { ...fixed[0], final_theory: 40, r2_final_theory: null }
    const r = buildClassResults(subs, students, fixed, settings, 'annual').rows[0].results[0]
    expect(r.finalTotal).toBe(58)
    expect(r.carried).toBeUndefined()
  })

  it('تقرير الطالب والنتيجة الرسمية يعرضان الدرجة السارية', () => {
    const r = buildStudentReport(subs, grades(carried({ cw_theory: 30, final_theory: 35, approved_round: 1 })), 's1', settings, true)
    expect(r.annual).toMatchObject({ status: 'pass_r2', cleared: ['مادة a'] })
    expect(r.sections[0].items[0].result.finalTotal).toBe(65)
  })

  it('النتيجة المطبوعة وبوابة الطالب: «ناجح (كان محملاً)» مع اسم المادة وسنة الامتحان', () => {
    const gs = grades(carried({ cw_theory: 30, final_theory: 35, approved_round: 1 }))
    const slip = slipModel(students[0], buildStudentReport(subs, gs, 's1', settings, true), 0)
    expect(slip).toMatchObject({ status: 'pass_r2', statusText: 'ناجح (كان محملاً)', failed: [], cleared: { names: ['مادة a'], year: '2026-2027' }, round: 'الأول والثاني' })
    expect(slip.sections[0].rows[0]).toMatchObject({ label: 'متوسط', note: 'ناجح (تحميل)', tone: 'ok' })
    const published = buildPortalSnapshots('results', 0, subs, students, gs, settings).find((x) => x.student_id === 's1')!
    expect(published.data).toMatchObject({ statusText: 'ناجح (كان محملاً)' })
    // قبل الامتحان: ناجح بالتحميل مع المادة المحمل بها
    expect(slipModel(students[0], buildStudentReport(subs, grades(), 's1', settings, true), 0)).toMatchObject({ statusText: 'ناجح بالتحميل', failedTitle: 'المواد المحملة', failed: ['مادة a'], cleared: null })
  })

  it('صفحة التحقق تحسب النتيجة نفسها مما تعيده قاعدة البيانات', () => {
    const base = { name: 'مادة a', term: 1, units: 3, ministerial: false, approved: true, special: null, total: 33, passed: false, r2_approved: true, r2_special: null, r2_total: 38, r2_passed: false } as VerifiedSubject
    const exam = { year: '2026-2027', special: null, total: 44, passed: false, r2_approved: true, r2_special: null, r2_total: 55, r2_passed: true }
    const cfg = settings as unknown as Parameters<typeof rowFromVerified>[1]
    expect(rowFromVerified({ ...base, carried: exam }, cfg)).toMatchObject({ finalTotal: 55, finalPassed: true, finalRound: 2, carried: { year: '2026-2027', before: { finalTotal: 38 } } })
    expect(rowFromVerified({ ...base, carried: { ...exam, r2_approved: false, r2_total: null, r2_passed: null } }, cfg)).toMatchObject({ finalTotal: 44, finalPassed: false })
    // مادة اجتازها أصلاً: لا أثر لامتحان تحميل
    expect(rowFromVerified({ ...base, r2_total: 60, r2_passed: true, carried: exam }, cfg)).toMatchObject({ finalTotal: 60 })
    expect(rowFromVerified(base, cfg).carried).toBeUndefined()
  })

  it('T36: القوائم الرسمية والإحصاءات وقائمة المحملين لا تتغير', () => {
    const with_ = grades(carried({ cw_theory: 30, final_theory: 35, approved_round: 1 }))
    const input = { subjects: subs, students, settings, departments }
    const lists = (g: Grade[]) => buildOfficialGroups({ ...input, grades: g })
    expect(summaryRows(lists(with_))).toEqual(summaryRows(lists(grades())))
    expect(lists(with_)[0].lists.carry[0].lines[0].grade).toBe('38')
    expect(verifyOfficial({ ...input, years: [{ id: 'y0', label: '2025-2026' }], grades: with_ }, toPrinted(lists(with_)))).toMatchObject({ carry: 1, differences: [], blockers: [] })
    const st = (g: Grade[]) => buildStatistics({ ...input, grades: g, scope: 0, official: true }).counts
    expect(st(with_)).toEqual(st(grades()))
    expect(buildCarriedReport(subs, students, with_, settings).students).toHaveLength(1)
    expect(stripCarried(with_)[0].carried).toBeNull()
  })
})

describe('قائمة إدخال درجات التحميل', () => {
  const items = (rows: YearCarried[]) => buildCarriedExams({ subjects: subs, students, grades: grades(), settings, departments, carried: rows, examYear: { id: 'y1', label: '2026-2027' } })
  it('لكل طالب محمل ومادته حالة واضحة', () => {
    const state = (v?: Partial<CarriedGrade> & { exam_year?: string }) => items(v ? [carried(v)] : [])[0].state
    expect(items([])).toHaveLength(1)
    expect(state()).toBe('waiting')
    expect(state({ cw_theory: 30 })).toBe('partial')
    expect(state({ cw_theory: 30, final_theory: 35 })).toBe('entered')
    expect(state({ cw_theory: 30, final_theory: 35, approved_round: 1 })).toBe('passed')
    expect(state({ cw_theory: 20, final_theory: 10, approved_round: 1 })).toBe('round2')
    expect(state({ cw_theory: 20, final_theory: 10, r2_final_theory: 45, approved_round: 1 })).toBe('entered')
    expect(state({ cw_theory: 20, final_theory: 10, r2_final_theory: 45, approved_round: 2 })).toBe('passed')
    expect(state({ cw_theory: 20, special: 'absent', r2_special: 'absent', approved_round: 2 })).toBe('failed')
    // اجتازها في سنة امتحان أسبق
    expect(state({ exam_year_id: 'yx', exam_year: '2025-2026', cw_theory: 30, final_theory: 35, approved_round: 1 })).toBe('cleared')
  })
  it('الدرجة السابقة هي آخر نتيجة معتمدة قبل هذه السنة', () => {
    expect(items([])[0].previous).toMatchObject({ total: 38, year: null })
    const [it2] = items([carried({ exam_year_id: 'yx', exam_year: '2025-2026', cw_theory: 20, final_theory: 5, r2_final_theory: 25, approved_round: 2 }), carried({ cw_theory: 30, final_theory: 35 })])
    expect(it2.previous).toMatchObject({ total: 45, year: '2025-2026' })
    expect(it2.result).toMatchObject({ finalTotal: 65 })
  })
  it('آخر امتحان معتمد هو الساري', () => {
    const rows = [carried({ exam_year: '2026-2027', approved_round: 1 }), carried({ exam_year: '2027-2028', approved_round: 0 }), carried({ exam_year: '2025-2026', approved_round: 2 })]
    expect(latestApproved(rows)?.exam_year).toBe('2026-2027')
    expect(latestApproved([])).toBeNull()
  })
})

describe('حفظ درجة التحميل واعتمادها (كما في save_carried_grade)', () => {
  const sub = subject('a', 1, { cw_practical_max: 15, practical_max: 25, final_max: 35, r2_deduction: 0 })
  const base = carried({ cw_theory: 15, cw_practical: 10, final_practical: 5, final_theory: 10 })
  const next = (old: CarriedGrade | null, patch: Parameters<typeof nextCarried>[2], approve = false) => nextCarried(sub, old, patch, settings, { approve, name: 'علي' })
  it('يجبر الكسور ويهمل المكونات غير الموجودة في المادة', () => {
    expect(next(null, { cw_theory: 19.5, final_theory: 19.4 })).toMatchObject({ values: { cw_theory: 20, final_theory: 19 }, approved_round: 0 })
    expect(nextCarried(subs[0], null, { cw_theory: 30, cw_practical: 5, final_theory: 40 }, settings)).toMatchObject({ values: { cw_practical: null } })
  })
  it('يرفض الدرجة خارج المدى والسجل الفارغ', () => {
    expect(next(null, { cw_theory: 26 })).toEqual({ error: 'درجة السعي (النظري) يجب أن تكون بين 0 و 25' })
    expect(next(null, {})).toEqual({ error: 'أدخل درجة أو حالة واحدة على الأقل' })
  })
  it('لا اعتماد لدرجات ناقصة، ولا دور ثانٍ قبل اعتماد الأول أو لمن اجتازه', () => {
    expect(next(null, { cw_theory: 20 }, true)).toEqual({ error: 'أكمل درجات علي قبل اعتمادها' })
    expect(next(base, { r2_final_theory: 30 })).toEqual({ error: 'اعتمد درجة الدور الأول قبل إدخال درجة الدور الثاني' })
    expect(next({ ...base, final_theory: 30, approved_round: 1 }, { r2_final_theory: 30 })).toEqual({ error: 'الطالب مجتاز في الدور الأول ولا يحتاج إلى دور ثانٍ' })
  })
  it('المعتمد مقفل: يُلغى اعتماده قبل تعديله', () => {
    expect(next({ ...base, approved_round: 1 }, { cw_theory: 20 })).toEqual({ error: 'درجات الدور الأول معتمدة. ألغِ الاعتماد قبل تعديلها' })
    expect(next({ ...base, approved_round: 2 }, { note: 'x' })).toEqual({ error: 'درجة علي معتمدة. ألغِ الاعتماد قبل تعديلها' })
  })
  it('ما اعتُمد واجتازه الطالب لا يُعتمد ثانية', () => {
    expect(next({ ...base, final_theory: 30, approved_round: 1 }, {}, true)).toEqual({ error: 'درجة علي معتمدة مسبقاً' })
  })
  it('يعتمد الدور الأول ثم الثاني', () => {
    expect(next(base, {}, true)).toMatchObject({ approved_round: 1 })
    const one = { ...base, approved_round: 1 as const }
    expect(next(one, { r2_final_theory: 30 }, true)).toEqual({ error: 'أكمل درجات الدور الثاني لـ علي قبل اعتمادها' })
    expect(next(one, { r2_final_theory: 30, r2_final_practical: 20 }, true)).toMatchObject({ approved_round: 2, values: { r2_final_theory: 30, r2_final_practical: 20 } })
    // الغائب عن الدور الثاني: حالته تكفي للاعتماد، ولا تبقى له درجة امتحان
    expect(next(one, { r2_final_theory: 30, r2_special: 'absent' }, true)).toMatchObject({ approved_round: 2, values: { r2_final_theory: null, r2_special: 'absent' } })
  })
})
