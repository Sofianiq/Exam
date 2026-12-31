import { describe, expect, it } from 'vitest'
import type { Grade, Settings, Student, Subject } from '../lib/types'
import { nameKey } from '../lib/parse'
import { runHealthCheck } from './health'

const settings = {
  pass_mark: 50,
  grade_scale: [
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  max_failed_subjects: 2,
  second_round_deduction: 0,
  second_round_cap: null,
} as unknown as Settings

const subject = (id: string, extra: Partial<Subject> = {}): Subject =>
  ({
    id,
    year_id: 'y',
    department_id: 'd1',
    stage: 1,
    shift: 'morning',
    term: 1,
    name: `مادة ${id}`,
    units: 3,
    teacher_ids: ['t'],
    coursework_max: 40,
    cw_practical_max: 0,
    practical_max: 0,
    final_max: 60,
    status: 'approved',
    r2_status: 'draft',
    ministerial: false,
    final_min: null,
    sort: 0,
    ...extra,
  }) as Subject

const student = (id: string, name: string, extra: Partial<Student> = {}): Student =>
  ({ id, full_name: name, status: 'active', year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning', seq: 1, notes: null, ...extra }) as Student

const grade = (subject_id: string, student_id: string, v: Partial<Grade>): Grade =>
  ({ subject_id, student_id, cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: '', updated_by: null, ...v }) as Grade

describe('data health check', () => {
  it('normalizes names like the database (عبد الله = عبدالله، أ = ا، ة = ه)', () => {
    expect(nameKey('أحمد عبد الله  فاطمة')).toBe(nameKey('احمد عبدالله فاطمه'))
  })

  it('reports nothing for clean data', () => {
    const r = runHealthCheck({
      subjects: [subject('a'), subject('b', { term: 2 })],
      students: [student('s1', 'علي حسن', { gender: 'male' }), student('s2', 'زينب علي', { gender: 'female' })],
      grades: ['a', 'b'].flatMap((x) => [grade(x, 's1', { cw_theory: 30, final_theory: 40 }), grade(x, 's2', { cw_theory: 20, final_theory: 40 })]),
      settings,
    })
    expect(r.issues).toEqual([])
    expect(r.checked).toEqual({ subjects: 2, students: 2, grades: 4 })
  })

  it('finds missing grades in approved lists, pending round 2 and duplicate students', () => {
    const r = runHealthCheck({
      subjects: [subject('a', { r2_status: 'approved' }), subject('b', { status: 'draft' })],
      students: [student('s1', 'علي حسن', { student_no: '100' }), student('s2', 'زينب علي'), student('s3', 'علي  حسن'), student('s4', 'منسحب', { status: 'withdrawn' }), student('s5', 'سارة', { student_no: '100', stage: 2 })],
      grades: [grade('a', 's1', { cw_theory: 10, final_theory: 20 }), grade('a', 's2', { cw_theory: 30, final_theory: 40 })],
      settings,
    })
    const kinds = r.issues.map((i) => i.kind)
    // قائمة معتمدة: الطالب الثالث بلا درجات (المنسحب لا يُحسب، والمادة غير المعتمدة لا تُفحص)
    const missing = r.issues.find((i) => i.kind === 'missing_grades')!
    expect(missing).toMatchObject({ level: 'error', names: ['علي  حسن'], link: '/subjects/a' })
    // الدور الثاني معتمد والطالب الأول راسب بلا درجة دور ثانٍ
    expect(r.issues.find((i) => i.kind === 'missing_r2')).toMatchObject({ level: 'warning', names: ['علي حسن'] })
    // الاسم نفسه مرتين في الصف، والرقم الجامعي نفسه لطالبين
    expect(r.issues.find((i) => i.kind === 'dup_name')).toMatchObject({ level: 'error', link: '/class/d1/1/morning?tab=students' })
    expect(r.issues.find((i) => i.kind === 'dup_no')?.names).toEqual(['علي حسن', 'سارة'])
    // صف المرحلة الثانية فيه طالب بلا مواد
    expect(kinds).toContain('class_no_subjects')
    // الأخطاء أولاً
    expect(r.issues[0].level).toBe('error')
    expect(r.counts.error).toBe(3)
  })

  it('flags subjects without units, ministerial subjects without a minimum, unassigned subjects and settlements that hide a failure', () => {
    const r = runHealthCheck({
      subjects: [subject('a', { units: null }), subject('b', { ministerial: true }), subject('c', { teacher_ids: [] }), subject('d', { ministerial: true, final_min: 30 }), subject('e', { teacher_ids: [], legacy: true })],
      students: [student('s1', 'علي حسن')],
      grades: [
        grade('a', 's1', { cw_theory: 30, final_theory: 40 }),
        grade('b', 's1', { cw_theory: 30, final_theory: 40 }),
        grade('c', 's1', { cw_theory: 30, final_theory: 40 }),
        // امتحان الدور الثاني 22 < 30 لكن الدرجة المثبتة 52 تُظهره ناجحاً
        grade('d', 's1', { cw_theory: 30, final_theory: 20, r2_final_theory: 22, final_override: 52 }),
        grade('e', 's1', { cw_theory: 30, final_theory: 40 }),
      ],
      settings,
    })
    const by = (k: string) => r.issues.filter((i) => i.kind === k)
    expect(by('no_units')).toHaveLength(1)
    expect(by('no_units')[0].level).toBe('warning')
    expect(by('ministerial_min')).toHaveLength(1)
    // المادة المرحّلة من النظام السابق لا تحتاج تدريسياً
    expect(by('no_teacher').map((i) => i.link)).toEqual(['/class/d1/1/morning?tab=subjects&term=1'])
    expect(by('override_below_min')[0]).toMatchObject({ level: 'warning', names: ['علي حسن'] })
  })

  const kindsOf = (r: ReturnType<typeof runHealthCheck>) => r.issues.map((i) => i.kind)
  const one = (subjects: Subject[], v: Partial<Grade>[], over: Partial<Settings> = {}, st: Partial<Student> = {}) =>
    runHealthCheck({ subjects, students: [student('s1', 'علي حسن', { gender: 'male', ...st })], grades: subjects.map((x, i) => grade(x.id, 's1', v[i] ?? v[0])), settings: { ...settings, ...over } })

  it('درجة مخزونة بكسر (قبل اعتماد الجبر) تُعرض لتُعاد كتابتها عدداً صحيحاً', () => {
    const old = one([subject('a')], [{ cw_theory: 19.5, final_theory: 30 }]).issues.find((i) => i.kind === 'fractional')!
    expect(old).toMatchObject({ level: 'warning', link: '/subjects/a', names: ['علي حسن'] })
    expect(old.detail).toContain('علي حسن (19.5)')
    // حتى إن اجتمع الكسران عدداً صحيحاً: المطلوب ألا تبقى درجة بكسر
    expect(kindsOf(one([subject('a')], [{ cw_theory: 19.5, final_theory: 30.5 }]))).toContain('fractional')
    expect(kindsOf(one([subject('a')], [{ cw_theory: 30, final_theory: 40 }]))).not.toContain('fractional')
  })

  it('T11 وT12: الغياب عن فصل كامل يُعرض للتأكد من الوضع الإداري، والمؤجل رسمياً لا يُفحص', () => {
    const subs = [subject('a'), subject('b'), subject('c', { term: 2 }), subject('d', { term: 2 })]
    const zero = { cw_theory: 0, final_theory: 0 }
    const ok = { cw_theory: 30, final_theory: 40 }
    const issue = one(subs, [ok, ok, { special: 'absent' }, zero]).issues.find((i) => i.kind === 'term_absent')!
    expect(issue).toMatchObject({ level: 'warning', names: ['علي حسن'], link: '/class/d1/1/morning?tab=master&term=2' })
    expect(one(subs, [zero, zero, zero, zero]).issues.filter((i) => i.kind === 'term_absent')).toHaveLength(2)
    expect(kindsOf(one(subs, [ok, ok, ok, zero]))).not.toContain('term_absent')
    expect(kindsOf(one(subs, [zero, zero, zero, zero], {}, { status: 'postponed' }))).not.toContain('term_absent')
  })

  it('إعدادات الاحتساب التي تخالف القواعد المعتمدة خطأ', () => {
    expect(one([subject('a')], [{ cw_theory: 30, final_theory: 40 }], { pass_mark: 45, max_failed_subjects: 3 }).issues.filter((i) => i.kind === 'rule_settings')).toHaveLength(2)
  })

  it('درجة أعلى من الحد بعد تغيير توزيع الدرجة، ومنها درجات الدور الثاني', () => {
    expect(one([subject('a', { final_max: 60 })], [{ cw_theory: 10, final_theory: 20, r2_final_theory: 65 }]).issues.find((i) => i.kind === 'out_of_range')).toMatchObject({ level: 'error' })
  })

  it('تعليمات 11 لسنة 2026: لا يُنتظر دور ثانٍ لراسب في الدور الأول، ودرجته المحفوظة فيه خطأ', () => {
    const rules = { round1_rules: { y: { half: true, absence: true } } }
    const subs = [subject('a', { r2_status: 'approved' }), subject('b', { term: 2 })]
    const v = [{ cw_theory: 10, final_theory: 20 }, { cw_theory: 20, special: 'absent' as const }]
    expect(kindsOf(one(subs, v))).toContain('missing_r2')
    expect(kindsOf(one(subs, v, rules))).not.toContain('missing_r2')
    expect(kindsOf(one(subs, [{ ...v[0], r2_final_theory: 50 }, v[1]]))).not.toContain('r2_barred')
    expect(one(subs, [{ ...v[0], r2_final_theory: 50 }, v[1]], rules).issues.find((i) => i.kind === 'r2_barred')).toMatchObject({ level: 'error', names: ['علي حسن'] })
    // المادة 9: لا يجوز تأجيل الدور الثاني
    const late = [{ cw_theory: 10, final_theory: 20, r2_special: 'postponed' as const }, { cw_theory: 30, final_theory: 40 }]
    expect(kindsOf(one(subs, late))).not.toContain('r2_postponed')
    expect(kindsOf(one(subs, late, rules))).toContain('r2_postponed')
  })

  it('تعليمات 11 لسنة 2026: السعي بين 30 و50، ولا امتحان من 100', () => {
    const rules = { round1_rules: { y: { half: true, absence: true } } }
    const level = (cw: number, over: Partial<Settings> = rules) => one([subject('a', { coursework_max: cw, final_max: 100 - cw })], [{ cw_theory: cw || null, final_theory: 100 - cw }], over).issues.find((i) => i.kind === 'cw_range')?.level
    expect([0, 20, 30, 40, 50, 60].map((x) => level(x))).toEqual(['error', 'warning', undefined, undefined, undefined, 'warning'])
    expect(level(0, {})).toBeUndefined()
  })

  it('T15: سجل باسم غير مكتمل، وطالب بلا جنس مسجل', () => {
    const r = one([subject('a')], [{ cw_theory: 30, final_theory: 40 }], {}, { full_name: '56', gender: null })
    expect(kindsOf(r)).toEqual(expect.arrayContaining(['short_name', 'no_gender']))
  })

  it('T27: شرط تقويمي على مادة غير وزارية، أو وزارية بشرط يخالف 30 من 60', () => {
    const v = [{ cw_theory: 30, final_theory: 40 }]
    expect(one([subject('a', { final_min: 30 })], v).issues.find((i) => i.kind === 'ministerial_min')).toMatchObject({ level: 'error' })
    expect(one([subject('a', { ministerial: true, final_min: 25 })], v).issues.find((i) => i.kind === 'ministerial_min')).toMatchObject({ level: 'warning' })
    expect(kindsOf(one([subject('a', { ministerial: true, final_min: 30 })], v))).not.toContain('ministerial_min')
  })

  it('T16: صف بمواد فصل واحد بينما للصفوف الأخرى مواد الفصلين', () => {
    const r = runHealthCheck({
      subjects: [subject('a'), subject('b', { term: 2 }), subject('c', { stage: 2 })],
      students: [student('s1', 'علي حسن', { gender: 'male' }), student('s2', 'زينب علي', { gender: 'female', stage: 2 })],
      grades: [],
      settings,
    })
    expect(r.issues.filter((i) => i.kind === 'single_term')).toMatchObject([{ stage: 2, title: 'صف بلا مواد في الفصل الثاني' }])
  })
  it('امتحان تحميل معتمد لطالب تغيّرت درجاته الأصلية فلم يعد ناجحاً بالتحميل', () => {
    const subs = [subject('a', { r2_status: 'approved' }), subject('b', { term: 2, r2_status: 'approved' })]
    const carried = { exam_year: '2026-2027', approved_round: 1, cw_theory: 30, final_theory: 40 } as Grade['carried']
    const run = (cw: number) =>
      runHealthCheck({
        subjects: subs,
        students: [student('s1', 'علي حسن', { gender: 'male' })],
        grades: [{ ...grade('a', 's1', { cw_theory: cw, final_theory: 20, r2_final_theory: 20 }), carried }, grade('b', 's1', { cw_theory: 30, final_theory: 40 })],
        settings,
      })
    expect(kindsOf(run(10))).not.toContain('carried_orphan')
    expect(run(35).issues.find((i) => i.kind === 'carried_orphan')).toMatchObject({ level: 'error', names: ['علي حسن'], link: '/student/s1' })
  })
})
