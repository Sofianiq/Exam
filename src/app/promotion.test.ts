import { describe, expect, it } from 'vitest'
import { withRound1Rules } from '../lib/calc'
import type { AcademicYear, CarriedGrade, Department, Grade, Settings, Student, Subject, YearCarried } from '../lib/types'
import { buildPromotionPlan, countStates, defaultMove, nearName, promotionRows, sourceYearOf, targetClasses, targetYearOf, type PlanItem, type PromotionYear } from './promotion'

// حالات الترحيل الإلزامية (CLAUDE.md القسم 3-د، والقسم 8: T58–T66). تنفيذها وإلغاؤه (T67 وT68) في demoBackend.test.ts وrls_test.sql

const settings = { pass_mark: 50, max_failed_subjects: 2, second_round_deduction: 10, second_round_cap: null, grade_scale: [{ min: 0, label: '-' }] } as unknown as Settings
const departments = [
  { id: 'd1', name: 'تقنيات التخدير', sort: 1, stages: 4, has_evening: true },
  { id: 'd2', name: 'تقنيات الأشعة', sort: 2, stages: 4, has_evening: false },
] as Department[]
const Y24: AcademicYear = { id: 'y24', label: '2024-2025' }
const Y25: AcademicYear = { id: 'y25', label: '2025-2026' }
const Y26: AcademicYear = { id: 'y26', label: '2026-2027' }
const Y27: AcademicYear = { id: 'y27', label: '2027-2028' }

const student = (id: string, name: string, extra: Partial<Student> = {}): Student =>
  ({ id, full_name: name, status: 'active', year_id: 'y25', department_id: 'd1', stage: 1, shift: 'morning', seq: 1, notes: null, verify_code: id, gender: 'male', student_no: null, ...extra }) as Student

/** أربع مواد للصف: اثنتان في كل فصل */
const subjectsOf = (k: Pick<Student, 'year_id' | 'department_id' | 'stage' | 'shift'>, extra: Partial<Subject> = {}): Subject[] =>
  (['a', 'b', 'c', 'd'] as const).map(
    (x, i) =>
      ({
        id: `${k.year_id}/${k.department_id}/${k.stage}/${k.shift}/${x}`,
        year_id: k.year_id,
        department_id: k.department_id,
        stage: k.stage,
        shift: k.shift,
        term: i < 2 ? 1 : 2,
        name: `مادة ${x}`,
        units: 3,
        teacher_ids: [],
        coursework_max: 40,
        cw_practical_max: 0,
        practical_max: 0,
        final_max: 60,
        status: 'approved',
        r2_status: 'approved',
        ministerial: false,
        final_min: null,
        sort: i,
        ...extra,
      }) as Subject,
  )
type G = [number | null, number | null, (number | null)?]
const ok: G = [30, 40]
/** لم يجتزها في الدورين */
const bad: G = [15, 20, 25]
const zero: G = [0, 0, 0]
const marks = (st: Student, subs: Subject[], rows: G[]): Grade[] =>
  rows.map(
    ([cw, fin, r2], i) =>
      ({
        subject_id: subs[i].id, student_id: st.id, cw_theory: cw, cw_practical: null, final_practical: null, final_theory: fin, special: null, note: null,
        r2_final_practical: null, r2_final_theory: r2 ?? null, r2_special: null, updated_at: '', updated_by: null,
      }) as Grade,
  )

/** سنة كاملة: لكل طالب نتيجته في مواد صفه */
function year(y: AcademicYear, list: [Student, G[] | null][], extra: Partial<Subject> = {}): PromotionYear {
  const students = list.map(([st], i) => ({ ...st, year_id: y.id, seq: st.seq === 1 ? i + 1 : st.seq }))
  const subjects = [...new Map(students.map((st) => [`${st.department_id}/${st.stage}/${st.shift}`, st])).values()].flatMap((st) => subjectsOf(st, extra))
  const grades = list.flatMap(([, rows], i) => (rows ? marks(students[i], subjects.filter((x) => x.department_id === students[i].department_id && x.stage === students[i].stage && x.shift === students[i].shift), rows) : []))
  return { year: y, subjects, students, grades }
}
const plan = (from: PromotionYear, target: Student[] = [], earlier: PromotionYear[] = [], to: AcademicYear = Y26) =>
  buildPromotionPlan({
    from,
    earlier,
    target: { year: to, students: target.map((x) => ({ ...x, year_id: to.id })) },
    settings: withRound1Rules(settings, [Y24, Y25, Y26, Y27]),
    departments,
  })
const all = (p: ReturnType<typeof plan>) => p.classes.flatMap((c) => c.items)
const item = (p: ReturnType<typeof plan>, id: string): PlanItem => all(p).find((x) => x.student.id === id)!
/** الحالة وما يمكن اختياره */
const short = (x: PlanItem) => [x.outcome, x.state, x.moves]
const PASS = [ok, ok, ok, ok]
const CARRY1 = [bad, ok, ok, ok]
const CARRY2 = [bad, ok, bad, ok]
const FAIL = [bad, bad, bad, ok]

describe('ترحيل الطلبة إلى السنة الجديدة (CLAUDE.md القسم 3-د)', () => {
  it('T58 وT59: الناجح والمحمل إلى المرحلة التالية، والراسب يبقى في مرحلته', () => {
    const p = plan(
      year(Y25, [
        [student('s1', 'علي حسن كاظم'), PASS],
        [student('s2', 'سعد جبار ناصر'), CARRY2],
        [student('s3', 'كرار ناجي فاضل'), FAIL],
        [student('s4', 'ليث عادل حميد', { stage: 4, shift: 'evening' }), CARRY1], // لا تحميل في الرابعة: راسب
      ]),
    )
    expect(short(item(p, 's1'))).toEqual(['pass', 'next', ['next']])
    expect(short(item(p, 's2'))).toEqual(['carry', 'next', ['next']])
    expect(short(item(p, 's3'))).toEqual(['fail', 'stay', ['stay']])
    expect(short(item(p, 's4'))).toEqual(['fail', 'stay', ['stay']])
    expect(p.classes.map((c) => [c.department.id, c.stage, c.shift, c.items.length])).toEqual([
      ['d1', 1, 'morning', 3],
      ['d1', 4, 'evening', 1],
    ])
    expect(p.differences).toEqual([])
    expect(all(p).every((x) => x.reasons.length === 0)).toBe(true)
  })

  it('T60: الناجح في المرحلة الأخيرة أنهى مراحله، فلا يُرحَّل', () => {
    const p = plan(year(Y25, [[student('s1', 'علي حسن كاظم', { stage: 4 }), PASS]]))
    expect(short(item(p, 's1'))).toEqual(['pass', 'done', []])
  })

  it('المحمل في آخر مرحلة من قسم مراحله ثلاث: لا قاعدة له، فينتظر قرار المستخدم', () => {
    const from = year(Y25, [[student('s1', 'علي حسن كاظم', { stage: 3 }), CARRY1]])
    const p = buildPromotionPlan({ from, earlier: [], target: { year: Y26, students: [] }, settings, departments: departments.map((d) => ({ ...d, stages: 3 })) })
    expect(short(item(p, 's1'))).toEqual(['carry', 'ask', ['stay']])
    expect(item(p, 's1').reasons[0]).toContain('المرحلة الأخيرة')
  })

  it('T61: ما لم تُحسم نتيجته لا يُرحَّل: قائمة لم تُعتمد، أو درجة ناقصة، أو مكمل ينتظر الدور الثاني', () => {
    const st = student('s1', 'علي حسن كاظم')
    const pending = year(Y25, [[st, [[15, 20], ok, ok, ok]]])
    expect(short(item(plan(pending), 's1'))).toEqual(['open', 'open', []])
    expect(item(plan(pending), 's1').notes).toEqual(['ينتظر نتيجة الدور الثاني'])
    const missing = plan(year(Y25, [[st, [ok, ok, ok, [30, null]]]]))
    expect(short(item(missing, 's1'))).toEqual(['open', 'open', []])
    const draft = plan(year(Y25, [[st, PASS]], { status: 'submitted' }))
    expect(short(item(draft, 's1'))).toEqual(['open', 'open', []])
    const oneTerm = year(Y25, [[st, PASS]])
    expect(short(item(plan({ ...oneTerm, subjects: oneTerm.subjects.filter((x) => x.term === 1) }), 's1'))).toEqual(['open', 'open', []])
    // صف بلا مواد أصلاً: يظهر طلبته غير محسومين، ولا يُحذفون من القائمة
    expect(short(item(plan({ ...oneTerm, subjects: [], grades: [] }), 's1'))).toEqual(['open', 'open', []])
  })

  it('درجة مثبتة لمادة وزارية امتحانها أقل من 30: قرار معلّق (القسم 10)، فلا تُعدّ نتيجة محسومة', () => {
    const from = year(Y25, [[student('s1', 'علي حسن كاظم'), PASS]], { ministerial: true, final_min: 30 })
    from.grades = from.grades.map((g, i) => (i ? g : { ...g, final_theory: 20, final_override: 50 }))
    const p = plan(from)
    expect(short(item(p, 's1'))).toEqual(['open', 'open', []])
    expect(item(p, 's1').notes[0]).toContain('أقل من 30')
  })

  it('T81: المؤجل الذي اجتاز الفصل الأول كله يُذكر له ما يبقى من درجاته (القسم 3-و)', () => {
    const y = year(Y25, [
      [student('s1', 'علي حسن كاظم', { status: 'postponed' }), PASS],
      [student('s2', 'سعد جبار ناصر', { status: 'postponed' }), FAIL],
      [student('s3', 'كرار ناجي فاضل'), PASS],
    ])
    const p = plan(y)
    expect(item(p, 's1').notes).toEqual(['اجتاز مواد الفصل الأول كلها: تبقى له درجاتها، ويؤدي الفصل الثاني (المادة 22)'])
    expect(short(item(p, 's1'))).toEqual(['postponed', 'ask', ['stay']])
    expect(item(p, 's2').notes).toEqual([])
  })

  it('T62: المؤجل ينتظر قرار المستخدم ويبقى في مرحلته إن رُحّل، والمنسحب لا يُرحَّل', () => {
    const p = plan(
      year(Y25, [
        [student('s1', 'علي حسن كاظم', { status: 'postponed' }), null],
        [student('s2', 'سعد جبار ناصر', { status: 'withdrawn' }), PASS],
        [student('s3', 'كرار ناجي فاضل'), PASS],
      ]),
    )
    expect(short(item(p, 's1'))).toEqual(['postponed', 'ask', ['stay']])
    expect(item(p, 's1').reasons).toHaveLength(1)
    expect(short(item(p, 's2'))).toEqual(['withdrawn', 'withdrawn', []])
  })

  describe('T63 وT64: من سُجل في السنة الجديدة', () => {
    const base = () =>
      year(Y25, [
        [student('s1', 'علي حسن كاظم', { student_no: '0012' }), PASS],
        [student('s2', 'فاطمة عبد الله أحمد', { gender: 'female' }), PASS],
        [student('s3', 'كرار ناجي فاضل'), FAIL],
        [student('s4', 'ليث عادل حميد'), FAIL],
      ])

    it('يُعرف بالرقم الجامعي ولو اختلف اسمه أو قسمه، وبالاسم نفسه في القسم مع اختلاف الهمزة والمسافة', () => {
      const p = plan(base(), [
        student('t1', 'علي حسن كاظم الجبوري', { stage: 2, student_no: ' 0012 ' }),
        student('t2', 'فاطمه عبدالله احمد', { stage: 2, gender: 'female' }),
        student('t3', 'كرار ناجي فاضل', { stage: 1 }),
      ])
      expect(all(p).map((x) => [x.student.id, x.state, x.record?.id ?? null])).toEqual([
        ['s1', 'registered', 't1'],
        ['s2', 'registered', 't2'],
        ['s3', 'registered', 't3'],
        ['s4', 'stay', null],
      ])
      const moved = plan(base(), [student('t1', 'علي حسن كاظم', { stage: 1, student_no: '0012', department_id: 'd2' })])
      expect(item(moved, 's1')).toMatchObject({ state: 'registered', notes: ['مسجل في قسم تقنيات الأشعة'] })
    })

    it('رقمان جامعيان مختلفان: ليسا الطالب نفسه ولو تطابق الاسم', () => {
      const p = plan(base(), [student('t1', 'علي حسن كاظم', { stage: 2, student_no: '9999' })])
      expect(item(p, 's1')).toMatchObject({ state: 'ask', record: null, moves: [] }) // الاسم نفسه في الصف نفسه: يُميَّز أولاً
      const other = plan(base(), [student('t1', 'علي حسن كاظم', { stage: 1, student_no: '9999' })])
      expect(item(other, 's1')).toMatchObject({ state: 'next', record: null, moves: ['next'] })
    })

    it('الاسم نفسه في قسم آخر بلا رقم: ينتظر قرار المستخدم ولا يُعدّ مسجلاً', () => {
      const p = plan(base(), [student('t1', 'كرار ناجي فاضل', { department_id: 'd2' })])
      expect(item(p, 's3')).toMatchObject({ state: 'ask', record: null, moves: ['stay'] })
      expect(item(p, 's3').reasons[0]).toContain('تقنيات الأشعة')
    })

    it('T64: راسب مسجل في المرحلة التالية، وناجح بقي في مرحلته: يُعرضان للتصحيح ولا يُغيَّران', () => {
      const p = plan(base(), [student('t1', 'علي حسن كاظم', { stage: 1 }), student('t3', 'كرار ناجي فاضل', { stage: 2 })])
      expect(item(p, 's1')).toMatchObject({ outcome: 'pass', state: 'conflict', moves: [] })
      expect(item(p, 's3')).toMatchObject({ outcome: 'fail', state: 'conflict', moves: [] })
      expect(item(p, 's3').reasons).toEqual(['راسب في 2025-2026، ومسجل في المرحلة الثانية'])
      expect(promotionRows(p, {}, new Set()).map((r) => r.id)).toEqual(['s2', 's4'])
    })

    it('أنهى مراحله أو انسحب وهو مسجل في السنة الجديدة: يُعرض للتصحيح', () => {
      const p = plan(
        year(Y25, [
          [student('s1', 'علي حسن كاظم', { stage: 4 }), PASS],
          [student('s2', 'سعد جبار ناصر', { status: 'withdrawn' }), null],
          [student('s3', 'كرار ناجي فاضل', { status: 'postponed' }), null],
          [student('s4', 'ليث عادل حميد', { status: 'postponed' }), null],
        ]),
        [student('t1', 'علي حسن كاظم', { stage: 4 }), student('t2', 'سعد جبار ناصر'), student('t3', 'كرار ناجي فاضل', { stage: 2 }), student('t4', 'ليث عادل حميد', { shift: 'evening' })],
      )
      expect(['s1', 's2', 's3', 's4'].map((id) => item(p, id).state)).toEqual(['conflict', 'conflict', 'conflict', 'registered'])
      expect(item(p, 's4').notes).toEqual(['مؤجل في 2025-2026', 'مسجل في الدراسة المسائية'])
    })

    it('سجل رُحّل من السنة السابقة يُعرف برابطه ولو تغيّر اسمه ورقمه، ثم بحساب البوابة', () => {
      const p = plan(base(), [
        student('t1', 'علي حسين', { stage: 2, student_no: '777', promoted_from: 's1' }),
        student('t2', 'فاطمة الزهراء', { stage: 2, portal_account_id: 'p9' }),
      ])
      expect(item(p, 's1')).toMatchObject({ state: 'registered', promoted: true })
      const from = base()
      from.students = from.students.map((x) => (x.id === 's2' ? { ...x, portal_account_id: 'p9' } : x))
      expect(item(plan(from, [student('t2', 'فاطمة الزهراء', { stage: 2, portal_account_id: 'p9' })]), 's2')).toMatchObject({ state: 'registered', promoted: false })
    })

    it('طالبان بالاسم نفسه في القسم: كل منهما بسجله في الصف المتوقع، ولا يُحسب السجل الواحد لاثنين', () => {
      const from = year(Y25, [
        [student('s1', 'علي حسن كاظم'), PASS],
        [student('s2', 'علي حسن كاظم', { stage: 2 }), PASS],
      ])
      const both = plan(from, [student('t3', 'علي حسن كاظم', { stage: 3 }), student('t2', 'علي حسن كاظم', { stage: 2 })])
      expect([item(both, 's1').record?.id, item(both, 's2').record?.id]).toEqual(['t2', 't3'])
      const one = plan(from, [student('t3', 'علي حسن كاظم', { stage: 3 })])
      expect([item(one, 's1').record?.id, item(one, 's2').record?.id]).toEqual([undefined, 't3'])
      expect(item(one, 's1').state).toBe('next')
    })

    it('ناقل وراسب بالاسم نفسه يلتقيان في الصف الجديد: يُميَّز الاسم أولاً، ولا يمس ذلك غيرهما', () => {
      const from = year(Y25, [
        [student('s1', 'علي حسن كاظم'), PASS],
        [student('s2', 'علي حسن كاظم', { stage: 2 }), FAIL],
        [student('s3', 'سعد جبار ناصر'), PASS],
        [student('s4', 'سعد جبار ناصر', { stage: 2 }), PASS],
      ])
      const p = plan(from)
      expect(['s1', 's2', 's3', 's4'].map((id) => [item(p, id).state, item(p, id).moves])).toEqual([['ask', []], ['ask', []], ['next', ['next']], ['next', ['next']]])
      expect(item(p, 's1').reasons).toEqual(['في صفه الجديد طالب آخر بالاسم نفسه: ميّز الاسم أولاً بإضافة اسم الجد أو اللقب'])
      expect(promotionRows(p, { s1: 'next', s2: 'stay' }, new Set()).map((r) => r.id)).toEqual(['s3', 's4'])
      // أحدهما مسجل في السنة الجديدة: يبقى التعارض للآخر وحده
      const one = plan(from, [student('t2', 'علي حسن كاظم', { stage: 2, promoted_from: 's2' })])
      expect([item(one, 's1').state, item(one, 's1').moves, item(one, 's2').state]).toEqual(['ask', [], 'registered'])
    })

    it('لم تُحسم نتيجته وهو مسجل: لا يُحكم على مرحلته، ويُذكر ذلك', () => {
      const p = plan(year(Y25, [[student('s1', 'علي حسن كاظم'), [[15, 20], ok, ok, ok]]]), [student('t1', 'علي حسن كاظم', { stage: 2 })])
      expect(item(p, 's1')).toMatchObject({ outcome: 'open', state: 'registered' })
      expect(item(p, 's1').notes).toContain('مسجل قبل أن تُحسم نتيجته')
    })
  })

  describe('الاسم القريب', () => {
    it('يُسأل عنه إن كان في القسم نفسه وفي مرحلة محتملة، ويُختار له الحكم إن لم يكن هو', () => {
      const from = year(Y25, [[student('s1', 'علي حسن كاظم جواد'), PASS]])
      const ask = plan(from, [student('t1', 'علي حسن كاظم', { stage: 2 })])
      expect(item(ask, 's1')).toMatchObject({ state: 'ask', moves: ['next'] })
      expect(item(ask, 's1').reasons).toEqual(['في السنة الجديدة اسم قريب: «علي حسن كاظم» (المرحلة الثانية، صباحي)'])
      expect(item(ask, 's1').similar.map((x) => x.id)).toEqual(['t1'])
      // مرحلة لا يُحتمل أن يكون فيها، أو رقمان مختلفان
      expect(item(plan(from, [student('t1', 'علي حسن كاظم', { stage: 3 })]), 's1').state).toBe('next')
      const numbered = year(Y25, [[student('s1', 'علي حسن كاظم جواد', { student_no: '1' }), PASS]])
      expect(item(plan(numbered, [student('t1', 'علي حسن كاظم', { stage: 2, student_no: '2' })]), 's1').state).toBe('next')
    })
    it('ما يُعدّ قريباً: اسم ناقص، أو حرفان على الأكثر؛ لا اسم يختلف بكلمة', () => {
      const near = (a: string, b: string) => [nearName(a, b), nearName(b, a)]
      expect(near('علي حسن كاظم', 'علي حسن كاظم الجبوري')).toEqual([true, true])
      expect(near('علي حسن كاظم جواد', 'علي كاظم جواد')).toEqual([true, true]) // سقط اسم من الوسط
      expect(near('زهراء محمد جاسم', 'زهره محمد جاسم')).toEqual([true, true])
      expect(near('حسين علي ناصر', 'حسن علي ناصر')).toEqual([true, true])
      expect(near('علي حسن كاظم', 'علي حسن ناصر')).toEqual([false, false])
      expect(near('علي حسن', 'علي حسن كاظم')).toEqual([true, true])
      expect(near('علي', 'علي حسن كاظم')).toEqual([false, false])
      expect(near('محمد علي', 'أحمد محمد علي')).toEqual([false, false])
    })
  })

  describe('T65: مواد محملة باقية من سنة أسبق (القسم 10 البند 2)', () => {
    const old = (id: string, name: string, rows: G[]) => [student(id, name), rows] as [Student, G[]]
    const cleared = (y: PromotionYear, subject: string, theory: number): PromotionYear => ({
      ...y,
      grades: y.grades.map((g) => (g.subject_id.endsWith(subject) ? { ...g, carried: { subject_id: g.subject_id, student_id: g.student_id, exam_year_id: 'y25', exam_year: '2025-2026', approved_round: 1, cw_theory: 30, final_theory: theory } as unknown as CarriedGrade & YearCarried } : g)),
    })
    const now = (rows: G[], extra: Partial<Student> = {}) => year(Y25, [[student('s1', 'علي حسن كاظم', { stage: 2, ...extra }), rows]])

    it('المجموع 3 ← ينتظر القرار، والمجموع 2 ← ينتقل مع ذكرها', () => {
      const e = year(Y24, [old('e1', 'علي حسن كاظم', CARRY1)])
      const three = plan(now(CARRY2), [], [e])
      expect(short(item(three, 's1'))).toEqual(['carry', 'ask', ['next', 'stay']])
      expect(item(three, 's1').reasons[0]).toContain('مادة a (2024-2025)')
      const two = plan(now(CARRY1), [], [e])
      expect(short(item(two, 's1'))).toEqual(['carry', 'next', ['next']])
      expect(item(two, 's1').notes[0]).toContain('مادة a (2024-2025)')
      expect(short(item(plan(now(PASS), [], [e]), 's1'))).toEqual(['pass', 'next', ['next']])
    })

    it('ما اجتازه في امتحان التحميل لا يُعدّ، وما أداه ولم يجتزه يُعدّ', () => {
      const e = year(Y24, [old('e1', 'علي حسن كاظم', CARRY1)])
      expect(item(plan(now(CARRY2), [], [cleared(e, '/a', 40)]), 's1')).toMatchObject({ state: 'next', reasons: [], notes: [] })
      expect(item(plan(now(CARRY2), [], [cleared(e, '/a', 10)]), 's1').state).toBe('ask')
    })

    it('أنهى المرحلة الأخيرة وبقيت عليه مادة: ينتظر القرار', () => {
      const e = year(Y24, [[student('e1', 'علي حسن كاظم', { stage: 3 }), CARRY1]])
      const p = plan(now(PASS, { stage: 4 }), [], [e])
      expect(short(item(p, 's1'))).toEqual(['pass', 'ask', ['stay']])
    })

    it('الراسب يعيد السنة: مواد سنته الراسبة ليست مواد تحميل باقية', () => {
      const e = year(Y24, [old('e1', 'علي حسن كاظم', FAIL)])
      expect(short(item(plan(year(Y25, [[student('s1', 'علي حسن كاظم'), CARRY2]]), [], [e]), 's1'))).toEqual(['carry', 'next', ['next']])
    })
  })

  describe('T66: الرسوب المتكرر، والغياب عن فصل كامل', () => {
    const at = (y: AcademicYear, id: string, rows: G[] | null, extra: Partial<Student> = {}) => year(y, [[student(id, 'علي حسن كاظم', extra), rows]])

    it('راسب في سنتين متتاليتين ينتظر القرار، ومن رسب سابقاً ثم نجح ينتقل', () => {
      const p = plan(at(Y25, 's1', FAIL), [], [at(Y24, 'e1', FAIL)])
      expect(short(item(p, 's1'))).toEqual(['fail', 'ask', ['stay']])
      expect(item(p, 's1').reasons).toEqual(['راسب في سنتين متتاليتين: 2024-2025 و2025-2026 (المادة 18: ترقين القيد)'])
      expect(short(item(plan(at(Y25, 's1', PASS), [], [at(Y24, 'e1', FAIL)]), 's1'))).toEqual(['pass', 'next', ['next']])
    })

    it('بين السنتين سنة تأجيل: تُذكر السنتان وينتظر القرار؛ وبينهما نجاح: يبقى بلا سؤال، ثم تُسأل الثالثة', () => {
      const between = (rows: G[] | null, extra: Partial<Student> = {}) => plan(at(Y26, 's1', FAIL), [], [at(Y25, 'm1', rows, extra), at(Y24, 'e1', FAIL)], Y27)
      expect(item(between(null, { status: 'postponed' }), 's1')).toMatchObject({ state: 'ask' })
      expect(item(between(null, { status: 'postponed' }), 's1').reasons[0]).toContain('2024-2025 و2026-2027')
      expect(item(between(PASS), 's1')).toMatchObject({ state: 'stay', reasons: [] })
      const Y23: AcademicYear = { id: 'y23', label: '2023-2024' }
      const three = plan(at(Y26, 's1', FAIL), [], [at(Y25, 'm1', PASS), at(Y24, 'e1', FAIL), at(Y23, 'e0', FAIL)], Y27)
      expect(item(three, 's1').reasons[0]).toContain('راسب في 3 سنوات: 2023-2024 و2024-2025 و2026-2027')
    })

    it('الراسب بلا أي درجة في فصل كامل ينتظر القرار', () => {
      const p = plan(at(Y25, 's1', [ok, bad, zero, zero]))
      expect(short(item(p, 's1'))).toEqual(['fail', 'ask', ['stay']])
      expect(item(p, 's1').reasons).toEqual(['لم تُرصد له أي درجة في الفصل الثاني: تأكد من وضعه الإداري'])
    })

    it('من احتاج قراراً وهو مسجل في مرحلته: لا يُسأل عنه، ويبقى السبب ملاحظة', () => {
      const p = plan(at(Y25, 's1', FAIL), [student('t1', 'علي حسن كاظم', { stage: 1 })], [at(Y24, 'e1', FAIL)])
      expect(item(p, 's1')).toMatchObject({ state: 'registered', reasons: [] })
      expect(item(p, 's1').notes[0]).toContain('سنتين متتاليتين')
    })
  })

  it('سجله الأسبق يُعرف بالاسم في القسم إذا كان الوحيد وتسلسل مرحلته معقول؛ وإلا لا يُنسب إليه شيء', () => {
    const now = year(Y25, [[student('s1', 'علي حسن كاظم'), FAIL]])
    const twins = year(Y24, [
      [student('e1', 'علي حسن كاظم'), FAIL],
      [student('e2', 'علي حسن كاظم', { shift: 'evening' }), FAIL],
    ])
    expect(item(plan(now, [], [twins]), 's1')).toMatchObject({ state: 'stay', reasons: [] })
    expect(item(plan(now, [], [twins]), 's1').notes[0]).toContain('2024-2025')
    const higher = year(Y24, [[student('e1', 'علي حسن كاظم', { stage: 3 }), FAIL]])
    expect(item(plan(now, [], [higher]), 's1')).toMatchObject({ state: 'stay', reasons: [], notes: [] })
  })

  it('النتيجة من القوائم الرسمية نفسها، ويوقف الترحيلَ أي اختلاف مع إعادة الاحتساب المستقلة', () => {
    const from = year(Y25, [[student('s1', 'علي حسن كاظم'), FAIL]])
    const wrong = buildPromotionPlan({ from, earlier: [], target: { year: Y26, students: [] }, settings: { ...settings, max_failed_subjects: 3 }, departments })
    expect(wrong.differences.length).toBeGreaterThan(0)
  })

  it('المادة 8: الراسب في الدور الأول من 2026-2027 يبقى في مرحلته، وغيابه بلا عذر مثله', () => {
    const from = year(Y26, [
      [student('s1', 'علي حسن كاظم'), PASS],
      [student('s2', 'سعد جبار ناصر'), [[15, 20], [15, 20], [15, 20], ok]],
    ])
    from.grades = from.grades.map((g, i) => (i === 0 ? { ...g, final_theory: null, special: 'absent' as const } : g))
    const p = plan(from, [], [], Y27)
    expect([short(item(p, 's1')), short(item(p, 's2'))]).toEqual([
      ['fail', 'stay', ['stay']],
      ['fail', 'stay', ['stay']],
    ])
  })
})

describe('ما يُرسل إلى التنفيذ', () => {
  const from = year(Y25, [
    [student('s1', 'علي حسن كاظم'), PASS],
    [student('s2', 'سعد جبار ناصر'), FAIL],
    [student('s3', 'كرار ناجي فاضل', { status: 'postponed' }), null],
    [student('s4', 'ليث عادل حميد', { stage: 4 }), PASS],
  ])

  it('ما تحسمه القواعد مؤشر مسبقاً وللمستخدم إزالته؛ وما ينتظر القرار لا يُرسل قبل اختياره', () => {
    const p = plan(from)
    expect(all(p).map((x) => [x.student.id, defaultMove(x)])).toEqual([
      ['s1', 'next'],
      ['s2', 'stay'],
      ['s3', null],
      ['s4', null],
    ])
    expect(promotionRows(p, {}, new Set())).toEqual([
      { id: 's1', result: 'pass', move: 'next', reason: null },
      { id: 's2', result: 'fail', move: 'stay', reason: null },
    ])
    expect(promotionRows(p, {}, new Set(['s1'])).map((r) => r.id)).toEqual(['s2'])
    // القرار يحمل سببه إلى سجل العمليات
    expect(promotionRows(p, { s3: 'stay' }, new Set()).at(-1)).toEqual({ id: 's3', result: 'postponed', move: 'stay', reason: item(p, 's3').reasons.join('؛ ') })
    // اختيار لا يجوز لصاحبه (أو بقي من قائمة سابقة) لا يُرسل
    expect(promotionRows(p, { s3: 'next', s4: 'stay' }, new Set()).map((r) => r.id)).toEqual(['s1', 's2'])
  })

  it('سنة المصدر هي السابقة مباشرة، لا أقرب سنة موجودة', () => {
    expect(sourceYearOf([Y24, Y25, Y26], Y26)).toEqual(Y25)
    expect(sourceYearOf([Y24, Y26], Y26)).toBeUndefined()
    expect(sourceYearOf([Y24, Y25], Y24)).toBeUndefined()
    expect(targetYearOf([Y24, Y25, Y26], Y25)).toEqual(Y26)
    expect(targetYearOf([Y24, Y26], Y24)).toBeUndefined()
  })

  it('قبل التنفيذ: لكل صف جديد عدد المنتقلين إليه، ومن يعيد مرحلته فيه، ومن سُجل فيه من قبل', () => {
    const more = year(Y25, [
      [student('s1', 'علي حسن كاظم'), PASS],
      [student('s2', 'سعد جبار ناصر'), FAIL],
      [student('s3', 'كرار ناجي فاضل'), CARRY1],
      [student('s5', 'حسن فالح مهدي', { stage: 2 }), FAIL],
      [student('s6', 'زيد هاشم عبود', { department_id: 'd2' }), PASS],
    ])
    const target = [student('t9', 'نور الهدى ستار', { stage: 2, year_id: 'y26' })]
    const p = plan(more, target)
    expect(targetClasses(p, promotionRows(p, {}, new Set()), target).map((c) => [c.department.id, c.stage, c.shift, c.movers, c.repeaters, c.present])).toEqual([
      ['d1', 1, 'morning', 0, 1, 0],
      ['d1', 2, 'morning', 2, 1, 1],
      ['d2', 2, 'morning', 1, 0, 0],
    ])
    expect(countStates(all(p))).toMatchObject({ next: 3, stay: 2, ask: 0, registered: 0 })
  })
})
