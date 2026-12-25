import { describe, expect, it } from 'vitest'
import { englishNames, formatCode, slipMetrics, slipModel, slipNotes } from '../components/ResultSlip'
import { gradeRanges } from '../lib/calc'
import type { CurriculumItem, Grade, Settings, Student, Subject, VerifiedResult, VerifiedSubject } from '../lib/types'
import { buildClassResults, buildStudentReport, buildVerifiedReport, officialGrade, rowFromVerified } from './results'

const settings: Settings = {
  university_name: 'جامعة السراج الأهلية',
  college_name: 'كلية التقنيات الصحية والطبية',
  entry_open: true,
  pass_mark: 50,
  grade_scale: [
    { min: 90, label: 'امتياز' },
    { min: 80, label: 'جيد جداً' },
    { min: 70, label: 'جيد' },
    { min: 60, label: 'متوسط' },
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  idle_minutes: 60,
  current_year_id: null,
  second_round_cap: null,
  max_failed_subjects: 2,
  second_round_deduction: 0,
  hide_grades_when_closed: true,
  dean_name: null,
  committee_head_name: null,
}

const subject = (id: string, name: string, term: 1 | 2, units: number, extra: Partial<Subject> = {}): Subject => ({
  id,
  year_id: 'y',
  department_id: 'd',
  stage: 2,
  shift: 'morning',
  term,
  name,
  code: null,
  units,
  teacher_ids: [],
  coursework_max: 30,
  cw_practical_max: 0,
  practical_max: 0,
  final_max: 70,
  status: 'approved',
  status_note: null,
  submitted_at: null,
  submitted_by: null,
  reviewed_at: null,
  reviewed_by: null,
  sort: 0,
  ministerial: false,
  final_min: null,
  r2_status: 'draft',
  r2_note: null,
  r2_submitted_at: null,
  r2_reviewed_at: null,
  r2_reviewed_by: null,
  cw_status: 'approved',
  cw_note: null,
  cw_submitted_at: null,
  cw_submitted_by: null,
  cw_reviewed_at: null,
  cw_reviewed_by: null,
  ...extra,
})

const grade = (subject_id: string, cw: number, fin: number, extra: Partial<Grade> = {}): Grade => ({
  subject_id,
  student_id: 'st',
  cw_theory: cw,
  cw_practical: null,
  final_practical: null,
  final_theory: fin,
  special: null,
  note: null,
  r2_final_practical: null,
  r2_final_theory: null,
  r2_special: null,
  updated_at: '',
  updated_by: null,
  ...extra,
})

const student = { status: 'active' } as Pick<Student, 'status'>

describe('result slip (labels only)', () => {
  const subs = [subject('a', 'تشريح', 1, 3), subject('b', 'فسلجة', 1, 2), subject('c', 'كيمياء', 2, 4)]

  it('shows grade labels, units and the overall label for one term', () => {
    const report = buildStudentReport(subs, [grade('a', 25, 60), grade('b', 20, 45), grade('c', 28, 64)], 'st', settings)
    const m = slipModel(student, report, 1)
    expect(m.sections).toHaveLength(1)
    expect(m.sections[0].rows.map((r) => [r.name, r.label, r.note])).toEqual([
      ['تشريح', 'جيد جداً', 'ناجح'],
      ['فسلجة', 'متوسط', 'ناجح'],
    ])
    expect(m).toMatchObject({ units: 5, status: 'pass', statusText: 'ناجح', failed: [], round: 'الأول' })
    // (85×3 + 65×2) / 5 = 77 → جيد
    expect(m.overallLabel).toBe('جيد')
  })

  it('names the subjects of a carried student and of a failed student', () => {
    const carry = buildStudentReport(subs, [grade('a', 10, 20), grade('b', 20, 45), grade('c', 28, 64)], 'st', settings)
    const m = slipModel(student, carry, 0)
    expect(m).toMatchObject({ status: 'carry', statusText: 'مكمل', failed: ['تشريح'], failedTitle: 'المواد المكمل فيها' })
    expect(m.sections).toHaveLength(2)
    expect(m.sections[0].rows[0]).toMatchObject({ label: 'ضعيف', note: 'مكمل', tone: 'carry' })

    // بعد الدور الثاني: ثلاث مواد راسبة (أكثر من حد التحميل) = راسب
    const r2 = { r2_final_theory: 20 }
    const subsR2 = subs.map((x) => ({ ...x, r2_status: 'approved' as const }))
    const fail = buildStudentReport(subsR2, [grade('a', 10, 20, r2), grade('b', 5, 20, r2), grade('c', 10, 30, r2)], 'st', settings)
    const f = slipModel(student, fail, 0)
    expect(f).toMatchObject({ status: 'fail', statusText: 'راسب', failedTitle: 'المواد الراسب فيها' })
    expect(f.failed).toEqual(['تشريح', 'فسلجة', 'كيمياء'])
    expect(f.sections[0].rows[0]).toMatchObject({ note: 'راسب', tone: 'fail' })
  })

  it('marks راسب in the annual result when failing three subjects or more across both terms', () => {
    const four = [...subs, subject('d', 'حاسوب', 2, 2)]
    // قبل الدور الثاني: «مكمل» مهما كان عدد المواد (CLAUDE.md T8)
    const before = buildStudentReport(four, [grade('a', 10, 20), grade('b', 10, 20), grade('c', 10, 30), grade('d', 25, 50)], 'st', settings)
    expect(before.annual.status).toBe('carry')
    // بعد الدور الثاني: مادتان في الفصل الأول ومادة في الثاني ← كل فصل وحده «ناجح بالتحميل»، والنتيجة السنوية (مجموع الفصلين) «راسب»
    const r2 = { r2_final_theory: 20 }
    const r = buildStudentReport(four, [grade('a', 10, 20, r2), grade('b', 10, 20, r2), grade('c', 10, 30, r2), grade('d', 25, 50)], 'st', settings)
    expect(r.sections.map((s) => s.summary.status)).toEqual(['pass_carry', 'pass_carry'])
    expect(r.annual).toMatchObject({ status: 'fail', statusText: 'راسب', finalFailed: ['تشريح', 'فسلجة', 'كيمياء'] })
    const m = slipModel(student, r, 0)
    expect(m).toMatchObject({ status: 'fail', statusText: 'راسب', failedTitle: 'المواد الراسب فيها', failed: ['تشريح', 'فسلجة', 'كيمياء'] })
    expect(m.sections[0].rows[0]).toMatchObject({ note: 'راسب', tone: 'fail' })
    // مادة في كل فصل (مادتان في مجموع الفصلين) = مكمل لا راسب
    const two = buildStudentReport(four, [grade('a', 10, 20), grade('b', 20, 45), grade('c', 10, 30), grade('d', 25, 50)], 'st', settings)
    expect(two.annual.status).toBe('carry')
  })

  it('marks a student who failed up to two subjects after round 2 as ناجح بالتحميل (in the term and in the year)', () => {
    const subsR2 = subs.map((x) => ({ ...x, r2_status: 'approved' as const }))
    const r = buildStudentReport(subsR2, [grade('a', 10, 20, { r2_final_theory: 20 }), grade('b', 20, 45), grade('c', 28, 64)], 'st', settings)
    expect(r.sections[0].summary).toMatchObject({ status: 'pass_carry', finalFailed: ['تشريح'] })
    expect(r.annual).toMatchObject({ status: 'pass_carry', finalFailed: ['تشريح'] })
    expect(slipModel(student, r, 0)).toMatchObject({ status: 'pass_carry', statusText: 'ناجح بالتحميل', failedTitle: 'المواد المحملة', failed: ['تشريح'] })
    const t1 = slipModel(student, r, 1)
    expect(t1).toMatchObject({ status: 'pass_carry', failedTitle: 'المواد المحملة' })
    expect(t1.sections[0].rows[0]).toMatchObject({ note: 'محملة', tone: 'carry' })
  })

  it('gives an overall grade only to passing results (not to incomplete, مكمل or راسب results)', () => {
    // مكمل في مادة: لا تقدير عام
    const carry = slipModel(student, buildStudentReport(subs, [grade('a', 10, 20), grade('b', 20, 45), grade('c', 28, 64)], 'st', settings), 1)
    expect(carry).toMatchObject({ status: 'carry', overallLabel: null })
    // السنوية غير مكتملة (الفصل الثاني لم يُرصد): لا تقدير عام سنوي، ويبقى تقدير الفصل الأول الناجح
    const partial = slipModel(student, buildStudentReport(subs, [grade('a', 25, 60), grade('b', 20, 45)], 'st', settings), 0)
    expect(partial).toMatchObject({ status: 'incomplete', overallLabel: null })
    expect(partial.sections.map((x) => x.label)).toEqual(['جيد', null])
    // الناجح: التقدير العام يظهر
    expect(slipModel(student, buildStudentReport(subs, [grade('a', 25, 60), grade('b', 20, 45), grade('c', 28, 64)], 'st', settings), 0).overallLabel).toBe('جيد جداً')
  })

  it('notes a subject postponed with an excuse as «مؤجل», not «مكمل»', () => {
    const m = slipModel(student, buildStudentReport(subs, [grade('a', 25, 60), grade('b', 20, 0, { special: 'postponed', final_theory: null })], 'st', settings), 1)
    expect(m.sections[0].rows[1]).toMatchObject({ label: 'مؤجل', note: 'مؤجل', tone: 'muted' })
  })

  it('marks subjects passed in the second round', () => {
    const subsR2 = [subject('a', 'تشريح', 1, 3, { r2_status: 'approved' })]
    const report = buildStudentReport(subsR2, [grade('a', 10, 20, { r2_final_theory: 50 })], 'st', settings)
    const m = slipModel(student, report, 1)
    // السعي 10 ثابت + نهائي الدور الثاني 50 = 60
    expect(m.sections[0].rows[0]).toMatchObject({ label: 'متوسط', note: 'ناجح (د2)', tone: 'ok' })
    expect(m).toMatchObject({ status: 'pass_r2', round: 'الأول والثاني' })
  })

  it('prints approved grades only (like the QR verification page)', () => {
    const draft = subject('d', 'مسودة', 1, 2, { status: 'submitted' })
    const r2Pending = subject('e', 'دور ثانٍ غير معتمد', 1, 2, { r2_status: 'submitted' })
    expect(officialGrade(draft, grade('d', 25, 60))).toBeUndefined()
    expect(officialGrade(r2Pending, grade('e', 10, 20, { r2_final_theory: 50 }))).toMatchObject({ final_theory: 20, r2_final_theory: null })
    const report = buildStudentReport([draft, r2Pending], [grade('d', 25, 60), grade('e', 10, 20, { r2_final_theory: 50 })], 'st', settings, true)
    const m = slipModel(student, report, 1)
    // الترتيب أبجدي عند تساوي التسلسل: «دور ثانٍ…» قبل «مسودة»
    expect(m.sections[0].rows.map((r) => r.label)).toEqual(['ضعيف', '—'])
    expect(m.status).toBe('incomplete')
  })

  it('shows withdrawn students as such', () => {
    const report = buildStudentReport(subs, [], 'st', settings)
    expect(slipModel({ status: 'withdrawn' }, report, 0)).toMatchObject({ status: 'withdrawn', statusText: 'منسحب', failed: [] })
  })

  it('formats the verification code in groups of four', () => {
    expect(formatCode('8843DAD56288CB68')).toBe('8843-DAD5-6288-CB68')
  })
})

describe('T45: نتيجة الفصل الواحد للراسب في الدور الأول (CLAUDE.md القسمان 3-ب و4)', () => {
  // الفصل الأول: 3 مواد غير مجتازة من 3؛ الثاني: مادة غير مجتازة من 2؛ والثالث صف آخر اجتاز فصله الثاني كله
  const subs = [subject('a', 'مادة أ', 1, 3), subject('b', 'مادة ب', 1, 3), subject('c', 'مادة ج', 1, 3), subject('d', 'مادة د', 2, 3), subject('e', 'مادة هـ', 2, 3)]
  const low = (id: string, extra: Partial<Grade> = {}) => grade(id, 10, 20, extra)
  const pass = (id: string) => grade(id, 25, 45)
  const st = { ...student, id: 'st', full_name: 'علي حسن', year_id: 'y', department_id: 'd', stage: 2, shift: 'morning', seq: 1 } as Student
  const now = { ...settings, round1_rules: { y: { half: true, absence: true } } }
  const both = (grades: Grade[], over: Settings = now) => {
    const report = buildStudentReport(subs, grades, 'st', over)
    const sheet = ([1, 2] as const).map((t) => buildClassResults(subs.filter((x) => x.term === t), [st], grades, over, 'term', subs).rows[0].summary)
    // صفحة الطالب والماستر شيت بالنتيجة نفسها
    expect(sheet).toEqual(report.sections.map((x) => x.summary))
    return [...report.sections.map((x) => x.summary), report.annual]
  }

  it('4 من 5: راسب في الفصلين لا «مكمل»، ولا تُنتظر له مادة', () => {
    const list = both([low('a'), low('b'), low('c'), low('d'), pass('e')])
    expect(list.map((x) => [x.status, x.bar, x.pendingR2.length])).toEqual([
      ['fail', 'half', 0],
      ['fail', 'half', 0],
      ['fail', 'half', 0],
    ])
    expect(list[1].statusText).toBe('راسب في الدور الأول (لم يجتز أكثر من نصف مواد السنة)')
    expect(list[1].finalFailed).toEqual(['مادة د'])
    // قبل 2026-2027 يبقى مكملاً
    expect(both([low('a'), low('b'), low('c'), low('d'), pass('e')], settings).map((x) => x.status)).toEqual(['carry', 'carry', 'carry'])
  })

  it('الغياب في فصل: ناجح في الفصل الذي اجتاز كل مواده، وراسب في غيره وفي السنة', () => {
    const list = both([pass('a'), pass('b'), pass('c'), { ...grade('d', 25, 0), final_theory: null, special: 'absent' }, pass('e')])
    expect(list.map((x) => x.status)).toEqual(['pass', 'fail', 'fail'])
    expect(list[1].statusText).toBe('راسب (غائب بلا عذر عن الدور الأول: مادة د)')
    // له مادة غير مجتازة في الفصل الآخر أيضاً: لا دور ثانياً لها
    const other = both([low('a'), pass('b'), pass('c'), { ...grade('d', 25, 0), final_theory: null, special: 'absent' }, pass('e')])
    expect(other[0]).toMatchObject({ status: 'fail', statusText: 'راسب في الدور الأول (غياب بلا عذر)', finalFailed: ['مادة أ'] })
  })

  it('قبل اكتمال مواد السنة لا يُحكم بالنصف في نتيجة الفصل', () => {
    expect(both([low('a'), low('b'), low('c'), low('d')]).map((x) => x.status)).toEqual(['carry', 'incomplete', 'incomplete'])
  })

  it('النتيجة المطبوعة للطالب تذكر المواد بعنوان «راسب في»', () => {
    const m = slipModel(student, buildStudentReport(subs, [low('a'), low('b'), low('c'), low('d'), pass('e')], 'st', now, true), 2)
    expect(m).toMatchObject({ status: 'fail', failed: ['مادة د'], overallLabel: null })
  })
})

describe('public verification', () => {
  const vs = (name: string, term: 1 | 2, extra: Partial<VerifiedSubject>): VerifiedSubject => ({
    name,
    term,
    units: 3,
    ministerial: false,
    approved: true,
    special: null,
    total: null,
    passed: null,
    r2_approved: false,
    r2_special: null,
    r2_total: null,
    r2_passed: null,
    ...extra,
  })
  const v: VerifiedResult = {
    code: 'ABCDABCDABCDABCD',
    student: { full_name: 'طالب', stage: 2, shift: 'morning', status: 'active', seq: 1 },
    department: { name: 'قسم', head_name: null },
    year: '2026-2027',
    settings,
    subjects: [
      vs('أ', 1, { total: 80, passed: true }),
      // تقويمية: المجموع 64 لكنه راسب لعدم بلوغ حد الامتحان الوزاري
      vs('ب', 1, { total: 64, passed: false, ministerial: true }),
      vs('ج', 2, { approved: false }),
    ],
  }

  it('rebuilds labels and statuses from approved totals', () => {
    const r = buildVerifiedReport(v)
    expect(r.sections).toHaveLength(2)
    const [a, b] = r.sections[0].items.map((x) => x.result)
    expect(a).toMatchObject({ finalLabel: 'جيد جداً', finalPassed: true })
    expect(b).toMatchObject({ finalLabel: 'ضعيف', finalPassed: false, needsR2: true })
    expect(r.sections[0].summary).toMatchObject({ status: 'carry', r1Failed: ['ب'] })
    // مادة الفصل الثاني لم تُعتمد بعد ← النتيجة السنوية غير مكتملة
    expect(r.annual.status).toBe('incomplete')
  })

  it('uses the approved second round as the final result', () => {
    const row = rowFromVerified(vs('ب', 1, { total: 40, passed: false, r2_approved: true, r2_total: 58, r2_passed: true }), settings)
    expect(row).toMatchObject({ finalRound: 2, finalTotal: 58, finalPassed: true, finalLabel: 'مقبول' })
  })

  it('ملاحظات النتيجة المطبوعة بنص القواعد، ولا تُفهم نتيجة الفصل نهائيةً', () => {
    const subs = [subject('a', 'مادة أ', 1, 3), subject('b', 'مادة ب', 1, 3), subject('c', 'مادة ج', 1, 3, { status: 'submitted' }), subject('d', 'مادة د', 2, 3), subject('e', 'مادة هـ', 2, 3)]
    const notes = (grades: Grade[], scope: 0 | 1 | 2, over: Partial<Settings> = {}, list = subs) => slipNotes(slipModel(student, buildStudentReport(list, grades, 'st', { ...settings, ...over }, true), scope), scope)
    const ok = (id: string) => grade(id, 25, 45)
    const low = (id: string, extra: Partial<Grade> = {}) => grade(id, 10, 20, extra)
    const all = subs.map((x) => ({ ...x, status: 'approved' as const, r2_status: 'approved' as const }))
    const TERM = 'هذه نتيجة فصل واحد؛ والنتيجة النهائية تُحتسب من مواد الفصلين معاً.'
    // مادة لم تُعتمد
    expect(notes(['a', 'b', 'c', 'd', 'e'].map(ok), 1)).toEqual(['نتيجة غير نهائية: مادة واحدة لم تُعتمد بعد.', TERM])
    expect(notes(['a', 'b', 'c', 'd', 'e'].map(ok), 0, {}, all)).toEqual([])
    expect(notes(['a', 'b', 'c', 'd', 'e'].map(ok), 2, {}, all)).toEqual([TERM])
    // محمل في السنوية
    expect(notes([low('a', { r2_final_theory: 5 }), ...['b', 'c', 'd', 'e'].map(ok)], 0, {}, all)).toEqual(['تُؤدّى المواد المحملة في العام الدراسي اللاحق.'])
    expect(notes([low('a'), ...['b', 'c', 'd', 'e'].map(ok)], 0, {}, all)).toEqual(['تُؤدّى المواد المذكورة في امتحان الدور الثاني.'])
    // راسب في الدور الأول: السبب ومادته في التعليمات، ولا يُذكر دور ثانٍ
    const rules = { round1_rules: { y: { half: true, absence: true } } }
    const barred = notes([{ ...grade('a', 25, 0), final_theory: null, special: 'absent' }, ...['b', 'c', 'd', 'e'].map(ok)], 0, rules, all)
    expect(barred).toHaveLength(1)
    expect(barred[0]).toContain('غياب بلا عذر (المادة 8 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026)')
  })

  it('أسماء المواد بالإنكليزية من الخطة: بالمرحلة والفصل والاسم نفسه مهما كُتبت همزته', () => {
    const item = (stage: number, term: 1 | 2, name: string, name_en: string | null) => ({ stage, term, name, name_en }) as CurriculumItem
    const map = englishNames([item(2, 1, 'أمراض انتقالية 1', 'Communicable Diseases 1'), item(1, 1, 'اللغة العربية', 'Arabic Language'), item(2, 2, 'صحة بيئة 2', null)], 2)
    expect([...map.values()]).toEqual(['Communicable Diseases 1'])
    expect(englishNames([item(2, 1, 'امراض انتقالية 1', 'X')], 2).keys().next().value).toBe(map.keys().next().value)
  })

  it('سُلّم التقديرات: حدود كل تقدير من الإعدادات', () => {
    expect(gradeRanges(settings.grade_scale).map((g) => [g.label, g.from, g.to])).toEqual([
      ['امتياز', 90, 100],
      ['جيد جداً', 80, 89],
      ['جيد', 70, 79],
      ['متوسط', 60, 69],
      ['مقبول', 50, 59],
      ['ضعيف', null, 49],
    ])
  })

  it('slipMetrics: صف أضيق كلما زادت المواد، ولا تتجاوز الصفوف المكان المتاح، والسطور الإضافية تُخصم منه', () => {
    const rows = [5, 8, 10, 12, 13, 16, 18, 22, 26].map((n) => ({ n, ...slipMetrics(n) }))
    for (const [i, r] of rows.entries()) {
      expect(r.row * r.n).toBeLessThanOrEqual(r.compact ? 85.5 : 63.6)
      if (i && rows[i - 1].compact === r.compact) expect(r.row).toBeLessThanOrEqual(rows[i - 1].row)
      expect(r.font).toBeGreaterThanOrEqual(5.8)
    }
    expect(rows.map((r) => r.compact)).toEqual([false, false, false, false, true, true, true, true, true])
    expect(slipMetrics(10, 2).row).toBeLessThan(slipMetrics(10).row)
  })
})
