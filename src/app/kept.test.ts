import { describe, expect, it } from 'vitest'
import { withRound1Rules } from '../lib/calc'
import { enteredText, matchSubjects, passedOrigin, subjectKey } from '../lib/kept'
import type { AcademicYear, Department, Grade, Settings, Student, Subject } from '../lib/types'
import { slipModel } from '../components/ResultSlip'
import { subjectNeed } from '../lib/decisions'
import { runHealthCheck } from './health'
import { buildKeptPlan, keptRows, linkKey, linkRows, keepersOf, sameStageOf, type KeptInput } from './kept'
import { masterCell, masterGroups } from './masterLayout'
import { buildOfficialGroups, toPrinted } from './official'
import { verifyOfficial } from './officialVerify'
import { buildPortalSnapshots } from './portal'
import { buildPromotionPlan, type PromotionYear } from './promotion'
import { buildClassResults, buildStudentReport } from './results'
import { buildStatistics } from './statistics'

// المواد المستوفاة للراسب المعيد (CLAUDE.md القسم 3-هـ، والقسم 8: T69 وT72–T75). احتسابها في rules.test.ts، وتنفيذها (T76 وT77) في
// demoBackend.test.ts وrls_test.sql

const Y25: AcademicYear = { id: 'y25', label: '2025-2026' }
const Y26: AcademicYear = { id: 'y26', label: '2026-2027' }
const settings = withRound1Rules({ pass_mark: 50, max_failed_subjects: 2, second_round_deduction: 10, second_round_cap: null, grade_scale: [{ min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }] } as unknown as Settings, [Y25, Y26])
const departments = [{ id: 'd1', name: 'تقنيات التخدير', sort: 1, stages: 4, has_evening: true }] as Department[]

const student = (id: string, year: AcademicYear, extra: Partial<Student> = {}): Student =>
  ({ id, full_name: 'علي حسن كاظم', status: 'active', year_id: year.id, department_id: 'd1', stage: 1, shift: 'morning', seq: 1, notes: null, verify_code: id, gender: 'male', student_no: '900', ...extra }) as Student
const NAMES = ['علم الأحياء 1', 'الكيمياء', 'التشريح', 'اللغة الإنجليزية', 'علم الأحياء 2', 'الحاسوب', 'الفسلجة', 'حقوق الإنسان']
/** ثماني مواد لصف: أربع في كل فصل */
const classSubjects = (year: AcademicYear, names = NAMES, extra: Partial<Subject> = {}): Subject[] =>
  names.map(
    (name, i) =>
      ({
        id: `${year.id}/${extra.shift ?? 'morning'}/${i}`, year_id: year.id, department_id: 'd1', stage: 1, shift: 'morning', term: i < names.length / 2 ? 1 : 2, name, units: 2, sort: i, teacher_ids: [],
        coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, status: 'approved', r2_status: 'approved', ministerial: false, final_min: null, ...extra,
      }) as Subject,
  )
type V = Partial<Grade>
const grade = (subject: Subject, st: Student, v: V): Grade =>
  ({ subject_id: subject.id, student_id: st.id, cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: '', updated_by: null, ...v }) as Grade
const ok: V = { cw_theory: 30, final_theory: 37 } // 67
const bad: V = { cw_theory: 15, final_theory: 20, r2_final_theory: 20 } // 35
const late: V = { cw_theory: 20, final_theory: 20, r2_final_theory: 45 } // 65، وبعد الخصم 55
const decided: V = { cw_theory: 20, final_theory: 28, decision: 2 } // 48 + 2

const old = student('s1', Y25)
const record = student('n1', Y26)
const subjects25 = classSubjects(Y25)
const year25 = (rows: V[], list = subjects25, st = old): PromotionYear => ({ year: Y25, subjects: list, students: [st], grades: rows.map((v, i) => grade(list[i], st, v)) })
/** رسب في 3 مواد، ومن الخمس المجتازة واحدة في الدور الثاني وأخرى بقرار */
const FAILED: V[] = [ok, bad, late, bad, decided, ok, bad, ok]

const plan = (over: Partial<KeptInput> = {}) => buildKeptPlan({ repeaters: [{ student: old, record }], from: year25(FAILED), now: { subjects: classSubjects(Y26), grades: [] }, settings, ...over })[0]
const names = (list: { subject: Subject }[]) => list.map((x) => x.subject.name)

describe('خطة المواد المستوفاة للمعيد', () => {
  it('T69 وT73: مستوفٍ لما اجتازه بدرجته النهائية (وإن كان في الدور الثاني أو بقرار)، ويعيد ما رسب فيه', () => {
    const p = plan()
    expect(p.keep.map((x) => [x.subject.name, x.mark, x.year])).toEqual([
      ['علم الأحياء 1', 67, '2025-2026'],
      ['التشريح', 55, '2025-2026'],
      ['علم الأحياء 2', 50, '2025-2026'],
      ['الحاسوب', 67, '2025-2026'],
      ['حقوق الإنسان', 67, '2025-2026'],
    ])
    expect(p.repeat.map((x) => [x.subject.name, x.mark, x.unmatched])).toEqual([
      ['الكيمياء', '35', false],
      ['اللغة الإنجليزية', '35', false],
      ['الفسلجة', '35', false],
    ])
    expect([p.kept, p.broken, p.spare, p.empty]).toEqual([[], [], [], false])
    expect(keptRows([p])[0]).toEqual({ student_id: 'n1', from_id: 's1', subject_id: 'y26/morning/0', from_subject_id: 'y25/morning/0', mark: 67 })
  })

  it('T74: ما لم يُثبَّت ينتظر، وما ثُبّت لا يُعاد، وما تغيّر أصله يُعرض ليُحدَّث', () => {
    const now = classSubjects(Y26)
    const kept = (i: number, mark: number): Grade => grade(now[i], record, { final_override: mark, kept_year: '2025-2026', kept_subject_id: `y25/morning/${i}`, kept_student_id: 's1' })
    const p = plan({ now: { subjects: now, grades: [kept(0, 67), kept(2, 58), kept(1, 60)] } })
    expect(names(p.kept)).toEqual(['علم الأحياء 1'])
    expect(p.keep.map((x) => [x.subject.name, x.mark, x.was])).toEqual([
      ['التشريح', 55, 58],
      ['علم الأحياء 2', 50, null],
      ['الحاسوب', 67, null],
      ['حقوق الإنسان', 67, null],
    ])
    // ومثبتة لم يعد أصلها مجتازاً: لا تُحدَّث، بل يُلغى تثبيتها
    expect(p.broken.map((x) => x.name)).toEqual(['الكيمياء'])
    expect(plan({ now: { subjects: [], grades: [] } })).toMatchObject({ empty: true, keep: [], repeat: [] })
  })

  it('ما أُلغي تثبيته قصداً يعيده، ولا يعود إلى ما يُثبَّت حتى يطلبه المستخدم؛ وأصله متاح لمادة أخرى', () => {
    const now = classSubjects(Y26)
    const p = plan({ now: { subjects: now, grades: [grade(now[0], record, { cw_theory: 21, kept_subject_id: 'y25/morning/0', kept_student_id: 's1' })] } })
    expect(names(p.keep)).not.toContain('علم الأحياء 1')
    expect(p.released.map((x) => [x.subject.name, x.mark, x.entered])).toEqual([['علم الأحياء 1', 67, 'سعي 21']])
    expect(names(p.repeat)).toHaveLength(3)
    // اختير لها مقابل خاطئ ثم أُلغي: المادة الصحيحة تجد مقابلها بالاسم
    const wrong = plan({ now: { subjects: now, grades: [grade(now[1], record, { kept_subject_id: 'y25/morning/2', kept_student_id: 's1' })] } })
    expect(names(wrong.keep)).toContain('التشريح')
    expect(names(wrong.repeat)).toContain('الكيمياء')
    expect(wrong.released).toEqual([])
  })

  it('من صُحّحت نتيجته بعد التثبيت فلم يعد راسباً: لا يُثبَّت له شيء، وتظهر مواده المثبتة ليُلغى تثبيتها', () => {
    const now = classSubjects(Y26)
    const kept = (i: number, mark: number): Grade => grade(now[i], record, { final_override: mark, kept_year: '2025-2026', kept_subject_id: `y25/morning/${i}`, kept_student_id: 's1' })
    const other = { student: old, record, outcome: 'carry' as const }
    const p = plan({ repeaters: [other], now: { subjects: now, grades: [kept(0, 67), kept(2, 58)] } })
    expect([p.keep, names(p.kept), p.broken.map((x) => x.name)]).toEqual([[], ['علم الأحياء 1'], ['التشريح']])
    expect(keptRows([p])).toEqual([])
    expect(buildKeptPlan({ repeaters: [other], from: year25(FAILED), now: { subjects: now, grades: [] }, settings })).toEqual([])
  })

  it('مستوفاة حُذفت سنة اجتيازها الأولى: أصلها سجله السابق نفسه، ويبقى من سنتها', () => {
    const before = year25([{ final_override: 71, kept_year: '2024-2025' }, bad, ok, bad, ok, ok, bad, ok])
    const [x] = plan({ from: before }).keep
    expect([x.mark, x.year]).toEqual([71, '2024-2025'])
    expect(passedOrigin(subjects25[0], before.grades[0], '2025-2026', settings)).toMatchObject({ kept_subject_id: 'y25/morning/0', kept_student_id: 's1' })
    // وما أُدخل له فيها هذه السنة لا يعني أنها أُلغيت
    const now = classSubjects(Y26)
    expect(names(plan({ from: before, now: { subjects: now, grades: [grade(now[0], record, { cw_theory: 20 })] } }).keep)).toContain('علم الأحياء 1')
  })

  it('مواد لا مقابل لها بالاسم تُجمع للصف كله، ومعها ما اجتازه أحد معيديه ولم يُستعمل', () => {
    const now = classSubjects(Y26, ['علم الأحياء 1', 'الكيمياء', 'التشريح', 'اللغة الإنجليزية', 'علم الأحياء 2', 'مبادئ الحاسبات', 'الفسلجة', 'مادة مستحدثة'])
    const other = { student: { ...old, id: 's2', full_name: 'حسن علي' }, record: { ...record, id: 'n2', full_name: 'حسن علي' } }
    const from = year25(FAILED)
    const grades = [...from.grades, ...FAILED.map((v, i) => grade(subjects25[i], other.student, i === 7 ? bad : v))]
    const plans = buildKeptPlan({ repeaters: [{ student: old, record }, other], from: { ...from, grades }, now: { subjects: now, grades: [] }, settings })
    expect(linkRows(plans).map((r) => [r.subject.name, r.options.map((o) => o.name), r.students])).toEqual([
      ['مبادئ الحاسبات', ['الحاسوب', 'حقوق الإنسان'], 2],
      ['مادة مستحدثة', ['الحاسوب', 'حقوق الإنسان'], 2],
    ])
    expect(linkRows([plan()])).toEqual([])
  })

  it('T72: من أعاد ثم رسب ثانية تبقى له المادة من سنة اجتيازها الأولى', () => {
    const rows: V[] = [{ final_override: 71, kept_year: '2024-2025', kept_subject_id: 'y24/0', kept_student_id: 'e1' }, ok, bad, bad, bad, ok, ok, ok]
    const p = plan({ from: year25(rows) })
    expect(p.keep.map((x) => [x.subject.name, x.mark, x.year]).slice(0, 2)).toEqual([
      ['علم الأحياء 1', 71, '2024-2025'],
      ['الكيمياء', 67, '2025-2026'],
    ])
    const now = classSubjects(Y26)
    const done = plan({ from: year25(rows), now: { subjects: now, grades: [grade(now[0], record, { final_override: 71, kept_year: '2024-2025', kept_subject_id: 'y24/0', kept_student_id: 'e1' })] } })
    expect(names(done.kept)).toEqual(['علم الأحياء 1'])
  })

  it('T75: ما لا مقابل له بالاسم لا يُعدّ مستوفى حتى يحدد المستخدم مقابله، ومقابله مادة اجتازها فعلاً', () => {
    const now = classSubjects(Y26, ['علم الأحياء 1', 'الكيمياء', 'تشريح الإنسان', 'اللغة الإنجليزية', 'علم الأحياء 2', 'الحاسوب', 'فسلجة الإنسان', 'أخلاقيات المهنة'])
    const input = { now: { subjects: now, grades: [] } }
    const p = plan(input)
    expect(names(p.keep)).toEqual(['علم الأحياء 1', 'علم الأحياء 2', 'الحاسوب'])
    expect(p.repeat.filter((x) => x.unmatched).map((x) => x.subject.name)).toEqual(['تشريح الإنسان', 'فسلجة الإنسان', 'أخلاقيات المهنة'])
    expect(p.spare.map((x) => x.name)).toEqual(['التشريح', 'حقوق الإنسان'])
    const linked = plan({ ...input, links: { [linkKey(now[2], old)]: 'y25/morning/2', [linkKey(now[6], old)]: 'y25/morning/6', [linkKey(now[7], old)]: 'y25/morning/2' } })
    expect(linked.keep.map((x) => [x.subject.name, x.from.name, x.mark])).toContainEqual(['تشريح الإنسان', 'التشريح', 55])
    // مقابلها مادة رسب فيها: يعيدها. ومادة سابقة واحدة لا تكفي لمادتين
    expect(linked.repeat.map((x) => [x.subject.name, x.unmatched])).toEqual([
      ['الكيمياء', false],
      ['اللغة الإنجليزية', false],
      ['فسلجة الإنسان', false],
      ['أخلاقيات المهنة', true],
    ])
    expect(linked.spare.map((x) => x.name)).toEqual(['حقوق الإنسان'])
  })

  it('ما أُدخل له هذه السنة في مادة مستوفاة يُعرض قبل مسحه', () => {
    const now = classSubjects(Y26)
    const p = plan({ now: { subjects: now, grades: [grade(now[0], record, { cw_theory: 23 }), grade(now[2], record, { special: 'absent' }), grade(now[5], record, { note: 'ملاحظة' })] } })
    expect(p.keep.map((x) => x.entered)).toEqual(['سعي 23', 'غائب', '', '', ''])
    const split = { ...now[0], cw_practical_max: 15, practical_max: 25, final_max: 35 } as Subject
    expect(enteredText(split, grade(split, record, { cw_theory: 10, final_practical: 20, r2_final_theory: 3 }))).toBe('سعي 10، امتحان 20، دور ثانٍ')
    expect(enteredText(split, undefined)).toBe('')
  })

  it('لا تُعدّ مستوفاة إلا نتيجة معتمدة', () => {
    const draft = classSubjects(Y25, NAMES, { status: 'submitted' })
    expect(plan({ from: year25(FAILED, draft) }).keep).toEqual([])
    const noR2 = classSubjects(Y25, NAMES, { r2_status: 'draft' })
    expect(names(plan({ from: year25(FAILED, noR2) }).keep)).not.toContain('التشريح')
  })

  it('المعيد من نقل دراسته بين الصباحي والمسائي: موادّه من صفه الجديد', () => {
    const evening = student('n1', Y26, { shift: 'evening' })
    const p = plan({ repeaters: [{ student: old, record: evening }], now: { subjects: [...classSubjects(Y26), ...classSubjects(Y26, NAMES, { shift: 'evening' })], grades: [] } })
    expect(p.keep.map((x) => x.subject.id)[0]).toBe('y26/evening/0')
    expect(p.keep).toHaveLength(5)
  })
})

describe('العائد من تأجيل الفصل الثاني (القسم 3-و)', () => {
  const away = student('s1', Y25, { status: 'postponed' })
  const none: V = {}
  /** خطة مؤجل سُجل في مرحلته من جديد: درجاته في السنة المنتهية بترتيب المواد (أربع في كل فصل) */
  const back = (rows: V[], { list = subjects25, ...over }: Partial<KeptInput> & { list?: Subject[] } = {}) =>
    buildKeptPlan({ repeaters: [{ student: away, record, outcome: 'postponed' }], from: year25(rows, list, away), now: { subjects: classSubjects(Y26), grades: [] }, settings, ...over })

  it('T81: اجتاز كل مواد الفصل الأول ← مستوفٍ لها بدرجاتها النهائية، ويؤدي مواد الفصل الثاني بلا أي درجة سابقة', () => {
    const [p] = back([ok, late, decided, ok, none, none, none, none])
    expect(p.keep.map((x) => [x.subject.name, x.mark, x.year])).toEqual([
      ['علم الأحياء 1', 67, '2025-2026'],
      ['الكيمياء', 55, '2025-2026'],
      ['التشريح', 50, '2025-2026'],
      ['اللغة الإنجليزية', 67, '2025-2026'],
    ])
    expect(p.repeat.map((x) => [x.subject.name, x.mark, x.unmatched])).toEqual([
      ['علم الأحياء 2', '', false],
      ['الحاسوب', '', false],
      ['الفسلجة', '', false],
      ['حقوق الإنسان', '', false],
    ])
    expect([p.outcome, p.blocked, p.broken, p.spare]).toEqual(['postponed', null, [], []])
    expect(keptRows([p])).toHaveLength(4)
  })

  it('T83: بقيت عليه مادة من الفصل الأول، أو قائمة منه لم تُعتمد ← لا تُنقل له درجة ويُعرض سببه', () => {
    const [lost] = back([ok, bad, ok, ok, none, none, none, none])
    expect([lost.keep, lost.blocked]).toEqual([[], 'لم يجتز من مواد الفصل الأول: الكيمياء'])
    expect(keptRows([lost])).toEqual([])
    const open = subjects25.map((x, i) => (i === 3 ? { ...x, status: 'submitted' as const } : x))
    expect(back([ok, ok, ok, ok, none, none, none, none], { list: open }).map((p) => [p.keep, p.blocked])).toEqual([[[], 'لم تُعتمد من قوائم الفصل الأول: اللغة الإنجليزية']])
    // من أجّل السنة كلها، أو لم يجتز شيئاً: ليس في البطاقة ما يُعرض له
    expect(back([none, none, none, none, none, none, none, none])).toEqual([])
    expect(back([{ cw_theory: 20 }, bad, none, none, none, none, none, none])).toEqual([])
  })

  it('T84: درجة أُدخلت له في الفصل الثاني قبل تأجيله لا تُنقل ولو بلغت النجاح، ولا يُسأل عن مقابل مواده', () => {
    const [p] = back([ok, ok, ok, ok, ok, { cw_theory: 30 }, none, none])
    expect(names(p.keep)).toHaveLength(4)
    expect(p.repeat.map((x) => x.subject.name)).toEqual(['علم الأحياء 2', 'الحاسوب', 'الفسلجة', 'حقوق الإنسان'])
    const now = classSubjects(Y26, ['علم الأحياء 1', 'كيمياء عامة', 'التشريح', 'اللغة الإنجليزية', 'علم الأحياء 2', 'مبادئ الحاسبات', 'الفسلجة', 'حقوق الإنسان'])
    const plans = back([ok, ok, ok, ok, ok, none, none, none], { now: { subjects: now, grades: [] } })
    expect(linkRows(plans).map((r) => [r.subject.name, r.options.map((o) => o.name)])).toEqual([['كيمياء عامة', ['الكيمياء']]])
  })

  it('T85: معيد أُجّلت دراسته يبقى مستوفياً لما كان مستوفياً له من الفصلين، ولو لم يجتز الفصل الأول كله', () => {
    const before: V = { final_override: 71, kept_year: '2024-2025', kept_subject_id: 'y24/1', kept_student_id: 's0' }
    const [p] = back([before, bad, ok, ok, before, none, none, none])
    expect(p.keep.map((x) => [x.subject.name, x.mark, x.year])).toEqual([
      ['علم الأحياء 1', 71, '2024-2025'],
      ['علم الأحياء 2', 71, '2024-2025'],
    ])
    expect(p.blocked).toBe('لم يجتز من مواد الفصل الأول: الكيمياء')
  })

  it('صُحّحت درجة من الفصل الأول بعد التثبيت فلم يعد مجتازاً له كله: لا يُثبَّت له شيء، وتظهر المثبتة ليُلغى تثبيتها', () => {
    const now = classSubjects(Y26)
    const kept = (i: number, mark: number): Grade => grade(now[i], record, { final_override: mark, kept_year: '2025-2026', kept_subject_id: `y25/morning/${i}`, kept_student_id: 's1' })
    const [p] = back([ok, bad, ok, ok, none, none, none, none], { now: { subjects: now, grades: [kept(0, 67), kept(1, 60)] } })
    expect([p.keep, p.kept, p.broken.map((x) => x.name), p.blocked]).toEqual([[], [], ['علم الأحياء 1', 'الكيمياء'], 'لم يجتز من مواد الفصل الأول: الكيمياء'])
  })

  it('صفه الجديد بلا مواد بعد: يظهر لتُضاف، ومن لا يبقى له شيء لا يظهر', () => {
    expect(back([ok, ok, ok, ok, none, none, none, none], { now: { subjects: [], grades: [] } })[0]).toMatchObject({ empty: true, keep: [], blocked: null })
    expect(back([none, none, none, none, none, none, none, none], { now: { subjects: [], grades: [] } })).toEqual([])
  })
})

describe('من تبقى له درجات', () => {
  const keepers = (rows: V[], target: Student[], st = old) => {
    const from = year25(rows, subjects25, st)
    const plan = buildPromotionPlan({ from, earlier: [], target: { year: Y26, students: target }, settings, departments })
    return keepersOf(sameStageOf(plan.classes.flatMap((c) => c.items)), from, settings).map((x) => [x.student.id, x.record.id])
  }
  it('الراسب المسجل في مرحلته وقسمه؛ لا الناجح، ولا من سُجل في مرحلة أخرى، ولا المنسحب', () => {
    expect(keepers(FAILED, [record])).toEqual([['s1', 'n1']])
    expect(keepers(FAILED, [])).toEqual([])
    expect(keepers(FAILED, [student('n1', Y26, { stage: 2 })])).toEqual([])
    expect(keepers(FAILED, [student('n1', Y26, { status: 'withdrawn' })])).toEqual([])
    expect(keepers(Array(8).fill(ok), [record])).toEqual([])
  })

  it('والمؤجل إن اجتاز الفصل الأول كله، أو كان مستوفياً لمادة قبل تأجيله (القسم 3-و)', () => {
    const away = student('s1', Y25, { status: 'postponed' })
    expect(keepers([ok, ok, late, ok, {}, {}, {}, {}], [record], away)).toEqual([['s1', 'n1']])
    expect(keepers([ok, bad, ok, ok, {}, {}, {}, {}], [record], away)).toEqual([])
    expect(keepers([bad, bad, bad, bad, { final_override: 60, kept_year: '2024-2025' }, {}, {}, {}], [record], away)).toEqual([['s1', 'n1']])
  })
})

describe('مقابلة أسماء المواد بين السنتين', () => {
  it('لا فرق في الهمزات والأقواس وموضع الرقم وصورته', () => {
    for (const name of ['علم الأحياء المجهرية الطبية 1', 'علم الاحياء المجهرية الطبيه (1)', 'علم الأحياء المجهرية الطبية1', 'علم الأحياء، المجهرية الطبية ١']) expect(subjectKey(name)).toBe('علم الاحياء المجهريه الطبيه 1')
    expect(subjectKey('علم الأحياء 1')).not.toBe(subjectKey('علم الأحياء 2'))
  })
  it('بالفصل أولاً، ثم بالاسم وحده إن لم يتكرر؛ والمكرر لا يُحسم', () => {
    const s = (id: string, name: string, term: 1 | 2) => ({ id, name, term }) as Subject
    const now = [s('a', 'اللغة الإنجليزية', 1), s('b', 'اللغة الإنجليزية', 2), s('c', 'الحاسوب', 2), s('d', 'التشريح', 1), s('e', 'التشريح', 1)]
    const before = [s('1', 'اللغة الانجليزية', 2), s('2', 'اللغة الانجليزية', 1), s('3', 'الحاسوب', 1), s('4', 'التشريح', 1)]
    expect([...matchSubjects(now, before)].map(([k, x]) => [k, x.id])).toEqual([
      ['a', '2'],
      ['b', '1'],
      ['c', '3'],
    ])
  })
})

/** المعيد في صفه الجديد مع طالبين آخرين: مستوفٍ لخمس مواد ويعيد ثلاثاً */
describe('المستوفاة في بقية النظام', () => {
  const now = classSubjects(Y26, NAMES, { ministerial: true, final_min: 30 })
  const others = [student('a', Y26, { full_name: 'سعد جبار ناصر', seq: 2, student_no: '901' }), student('b', Y26, { full_name: 'ليث عادل حميد', seq: 3, student_no: '902' })]
  const students = [record, ...others]
  const keep: V = { final_override: 90, kept_year: '2025-2026' }
  /** ما أداه المعيد: المواد 1 و3 و6 */
  const own = (again: V[]) => now.map((x, i) => grade(x, record, [1, 3, 6].includes(i) ? again[[1, 3, 6].indexOf(i)] : keep))
  const grades = (again: V[] = [ok, ok, ok]) => [...own(again), ...others.flatMap((st) => now.map((x) => grade(x, st, ok)))]
  const input = { subjects: now, students, grades: grades(), settings, departments }

  it('T78: إحصاء المادة بمن أداها هذه السنة وحدهم، والطالب معدود في صفه', () => {
    const res = buildClassResults(now, students, input.grades, settings, 'annual')
    expect(res.subjectStats.map((x) => [x.count, x.complete, x.avg]).slice(0, 2)).toEqual([[2, 2, 67], [3, 3, 67]])
    const st = buildStatistics({ ...input, scope: 0, official: true })
    expect(st.departments[0].subjects.map((x) => [x.students, x.complete, x.pass, x.average, x.max]).slice(0, 2)).toEqual([[2, 2, 2, 67, 67], [3, 3, 3, 67, 67]])
    expect(st.counts).toMatchObject({ students: 3, pass: 3, passR1: 3 })
    // ومعدله من مواده كلها: (5 × 90 + 3 × 67) ÷ 8
    expect(res.rows[0].summary).toMatchObject({ status: 'pass', average: 81.38, units: 16 })
  })

  it('القوائم الرسمية: ناجح من الدور الأول بتقدير مواده كلها، ويطابقها الاحتساب المستقل بلا مانع', () => {
    const scale = { ...settings, grade_scale: [{ min: 80, label: 'جيد جداً' }, { min: 50, label: 'مقبول' }, { min: 0, label: 'ضعيف' }] }
    const run = (g: Grade[], stage = 1) => {
      const at = <T extends { stage: number }>(list: T[]) => list.map((x) => ({ ...x, stage }))
      const all = { subjects: at(now), students: at(students), grades: g, settings: scale, departments }
      const groups = buildOfficialGroups(all)
      return { groups, report: verifyOfficial({ ...all, years: [Y26] }, toPrinted(groups)) }
    }
    const good = run(grades())
    expect(good.groups[0].lists.pass.find((x) => x.id === 'n1')).toMatchObject({ label: 'جيد جداً', round: 'الأول' })
    expect([good.report.differences, good.report.blockers]).toEqual([[], []])
    const twice = run(grades([bad, bad, ok]))
    expect(twice.groups[0].lists.carry.map((x) => [x.id, x.lines.length])).toEqual([['n1', 2]])
    expect(twice.report.differences).toEqual([])
    const fourth = run(grades([bad, ok, ok]), 4)
    expect(fourth.groups[0].lists.fail.map((x) => x.id)).toEqual(['n1'])
    expect(fourth.report.differences).toEqual([])
    // T79: نصف المواد من كل مواد صفه: 3 من 8 لا تمنع الدور الثاني، والاحتسابان متفقان
    const three = run(grades([bad, bad, bad]))
    expect(three.groups[0].lists.fail.map((x) => [x.id, x.count])).toEqual([['n1', '3']])
    expect(three.report.differences).toEqual([])
  })

  it('فحص السلامة لا يعدّها ناقصة ولا درجة مثبتة دون حد الامتحان، والترحيل في السنة التالية يعدّ نتيجته محسومة', () => {
    expect(runHealthCheck(input).issues.filter((x) => x.level !== 'info')).toEqual([])
    const plan27 = buildPromotionPlan({ from: { year: Y26, subjects: now, students, grades: input.grades }, earlier: [], target: { year: { id: 'y27', label: '2027-2028' }, students: [] }, settings, departments })
    expect(plan27.classes[0].items.map((x) => [x.student.id, x.outcome, x.state])).toContainEqual(['n1', 'pass', 'next'])
  })

  it('فحص السلامة يذكر من ينتظر التثبيت ومن تغيّر أصل درجاته، لكل صف مرة', () => {
    const who = (full_name: string, x: { waiting?: boolean; stale?: number; stage?: number }) => ({ student_id: full_name, full_name, department_id: 'd1', stage: x.stage ?? 1, shift: 'morning' as const, waiting: !!x.waiting, stale: x.stale ?? 0 })
    const report = runHealthCheck({ subjects: [], students: [], grades: [], settings, repeaters: [who('أ', { waiting: true }), who('ب', { waiting: true, stale: 2 }), who('ج', { waiting: true, stage: 2 })] })
    const kept = report.issues.filter((i) => i.kind === 'kept_waiting' || i.kind === 'kept_stale')
    expect(kept.map((i) => [i.kind, i.level, i.stage, i.names, i.link])).toEqual([
      ['kept_stale', 'error', 1, ['ب'], '/promotion'],
      ['kept_waiting', 'warning', 1, ['أ', 'ب'], '/promotion'],
      ['kept_waiting', 'warning', 2, ['ج'], '/promotion'],
    ])
  })

  it('ولا يشملها قرار الدرجات: مجتازة', () => {
    expect(subjectNeed({ ...now[0], r2_status: 'draft' }, own([ok, ok, ok])[0], { round: 1, scope: 'all' }, settings)).toMatchObject({ need: null, block: 'passed' })
  })

  it('الماستر شيت: بلا سعي ولا امتحان، ودرجتها بعلامة وتفسير', () => {
    const res = buildClassResults(now, students, input.grades, settings, 'annual')
    const [g] = masterGroups(res.subjects, res.rows, false)
    expect(g.cols.map((c) => masterCell(g, c, res.rows[0], false).text)).toEqual(['', '', '90'])
    expect(masterCell(g, g.final, res.rows[0], false)).toMatchObject({ value: 90, tone: 'kept', mark: 'س', note: 'مستوفاة', hint: 'مستوفاة: اجتازها في 2025-2026 ولا يعيدها' })
    const [year] = masterGroups(res.subjects, res.rows, true)
    expect(masterCell(year, year.final, res.rows[0], true)).toMatchObject({ mark: 'س', note: 'مستوفاة' })
  })

  it('نتيجة الطالب وبوابته: «مستوفاة» بتقديرها، ولا تظهر في سعي السنة', () => {
    const slip = slipModel(record, buildStudentReport(now, input.grades, 'n1', settings, true), 0)
    expect(slip.sections[0].rows.map((x) => [x.name, x.label, x.note, x.tone]).slice(0, 2)).toEqual([
      ['علم الأحياء 1', 'مقبول', 'مستوفاة', 'ok'],
      ['الكيمياء', 'مقبول', 'ناجح', 'ok'],
    ])
    const cw = buildPortalSnapshots('coursework', 1, now.map((x) => ({ ...x, cw_status: 'approved' as const })), students, input.grades, settings)
    expect((cw[0].data as { subjects: { name: string; cw: number | null }[] }).subjects.map((x) => [x.name, x.cw])).toEqual([['الكيمياء', 30], ['اللغة الإنجليزية', 30]])
    expect((cw[1].data as { subjects: unknown[] }).subjects).toHaveLength(4)
  })
})
