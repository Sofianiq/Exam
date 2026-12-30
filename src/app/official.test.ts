import { describe, expect, it } from 'vitest'
import { withRound1Rules } from '../lib/calc'
import type { AcademicYear, Department, Grade, Settings, SpecialCode, Student, Subject } from '../lib/types'
import { buildOfficialGroups, paginate, subjectsText, summaryRows, toPrinted, type Printed } from './official'
import { verifyOfficial } from './officialVerify'

const settings = {
  pass_mark: 50,
  max_failed_subjects: 2,
  second_round_deduction: 0,
  second_round_cap: null,
  grade_scale: [
    { min: 90, label: 'امتياز' },
    { min: 80, label: 'جيد جداً' },
    { min: 70, label: 'جيد' },
    { min: 60, label: 'متوسط' },
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
} as unknown as Settings
const departments = [
  { id: 'd1', name: 'تقنيات التخدير', sort: 1, stages: 4, has_evening: true },
  { id: 'd2', name: 'تقنيات الأشعة', sort: 2, stages: 4, has_evening: false },
] as Department[]

const subject = (id: string, term: 1 | 2, extra: Partial<Subject> = {}): Subject =>
  ({
    id,
    year_id: 'y',
    department_id: 'd1',
    stage: 1,
    shift: 'morning',
    term,
    name: `مادة ${id}`,
    units: 3,
    teacher_ids: ['t'],
    coursework_max: 40,
    cw_practical_max: 0,
    practical_max: 0,
    final_max: 60,
    status: 'approved',
    r2_status: 'approved',
    ministerial: false,
    final_min: null,
    sort: 0,
    ...extra,
  }) as Subject
const student = (id: string, name: string, extra: Partial<Student> = {}): Student =>
  ({ id, full_name: name, status: 'active', year_id: 'y', department_id: 'd1', stage: 1, shift: 'morning', seq: 1, notes: null, verify_code: id, gender: 'male', ...extra }) as Student
const grade = (subject_id: string, student_id: string, v: Partial<Grade>): Grade =>
  ({ subject_id, student_id, cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: '', updated_by: null, ...v }) as Grade

/** سعي + امتحان (وامتحان دور ثانٍ) */
type G = [number | null, number | null, (number | null)?]
const ok: G = [30, 40]
const bad: G = [15, 20, 25]
const subs = [subject('a', 1), subject('b', 1), subject('c', 2), subject('d', 2)]
const marks = (id: string, rows: G[], list = subs) => rows.map(([cw, fin, r2], i) => grade(list[i].id, id, { cw_theory: cw, final_theory: fin, r2_final_theory: r2 ?? null }))

const run = (students: Student[], grades: Grade[], subjects = subs, over: Partial<Settings> = {}, year: Partial<AcademicYear> = {}) => {
  const years: AcademicYear[] = [{ id: 'y', label: '2025-2026', ...year }]
  const input = { subjects, students, grades, settings: withRound1Rules({ ...settings, ...over }, years), departments, years }
  const groups = buildOfficialGroups(input)
  const printed = toPrinted(groups)
  return { groups, printed, report: verifyOfficial(input, printed), verify: (p: Printed) => verifyOfficial(input, p) }
}

describe('القوائم الرسمية (CLAUDE.md الأقسام 3 و5 و12)', () => {
  const students = [
    student('s1', 'وليد خالد'),
    student('s2', 'أحمد علي'),
    student('s3', 'إبراهيم حسن'),
    student('s4', 'زينب كاظم', { gender: 'female' }),
    student('s5', 'فاطمة جواد', { gender: 'female' }),
    student('s6', 'هدى سالم', { gender: 'female' }),
  ]
  const grades = [
    ...marks('s1', [ok, ok, ok, ok]),
    ...marks('s2', [ok, [15, 20, 40], ok, ok]), // نجح بعد الدور الثاني
    ...marks('s3', [bad, ok, bad, ok]), // محمل بمادتين
    ...marks('s4', [bad, ok, ok, ok]), // محمل بمادة
    ...marks('s5', [bad, bad, bad, ok]), // راسب (3)
    ...marks('s6', [ok, ok, [0, 0, 0], [0, 0, 0]]), // غائبة عن الفصل الثاني كله: مادتان فقط ← محملة
  ]

  it('يوزع الطلبة على القوائم الثلاث هجائياً مع دور النجاح والمواد غير المجتازة', () => {
    const { groups, report } = run(students, grades)
    const g = groups[0]
    expect(g.lists.pass.map((x) => [x.name, x.round, x.label])).toEqual([
      ['أحمد علي', 'الثاني', 'متوسط'],
      ['وليد خالد', 'الأول', 'جيد'],
    ])
    expect(g.lists.carry.map((x) => [x.name, x.count])).toEqual([
      ['إبراهيم حسن', '2'],
      ['زينب كاظم', '1'],
      ['هدى سالم', '2'],
    ])
    expect(g.lists.carry[0].lines).toEqual([
      { term: 'الأول', subject: 'مادة a', grade: '40', reason: '' },
      { term: 'الثاني', subject: 'مادة c', grade: '40', reason: '' },
    ])
    expect(g.lists.fail.map((x) => [x.name, x.count, x.lines.length])).toEqual([['فاطمة جواد', '3', 3]])
    expect(summaryRows(groups).at(-1)).toEqual({ key: 'total', students: '6', pass: '2', carry: '3', fail: '1', rate: '83.3%' })
    expect(report).toMatchObject({ students: 6, pass: 2, carry: 3, fail: 1, blockers: [], differences: [] })
    expect(report.absent).toHaveLength(1)
  })

  it('T11 وT12: الغائب عن فصل كامل راسب بسطر واحد لكل فصل، ويُعرض للتأكد', () => {
    const list = [subject('a', 1), subject('b', 1), subject('c', 1), subject('d', 2), subject('e', 2), subject('f', 2)]
    const zero: G = [0, 0, 0]
    const { groups, report } = run(
      [student('s1', 'سارة علي', { gender: 'female' }), student('s2', 'حسين كريم')],
      [...marks('s1', [ok, ok, ok, zero, zero, zero], list), ...marks('s2', [zero, zero, zero, zero, zero, zero], list)],
      list,
    )
    expect(groups[0].lists.fail.map((x) => [x.name, x.count, x.lines.map((l) => `${l.term}: ${l.subject}`)])).toEqual([
      ['حسين كريم', '6', ['الأول: جميع مواد الفصل (3 مواد) – لم تُرصد له أي درجة', 'الثاني: جميع مواد الفصل (3 مواد) – لم تُرصد له أي درجة']],
      ['سارة علي', '3', ['الثاني: جميع مواد الفصل (3 مواد) – لم تُرصد لها أي درجة']],
    ])
    expect(report.differences).toEqual([])
    expect(report.absent).toHaveLength(2)
    expect(report.confirm[0].title).toContain('غائبون عن فصل كامل')
  })

  it('T13 وT14: المؤجل والمنسحب لا يظهران في أي قائمة ويُذكران مع السبب', () => {
    const { groups, report } = run([student('s1', 'علي حسن'), student('s2', 'منى سعد', { status: 'postponed' }), student('s3', 'نور فاضل', { status: 'withdrawn' })], marks('s1', [ok, ok, ok, ok]))
    expect(groups[0].lists.pass).toHaveLength(1)
    expect(report).toMatchObject({ students: 1, excluded: { postponed: ['منى سعد'], withdrawn: ['نور فاضل'] }, differences: [], blockers: [] })
  })

  it('T15: سجل بلا اسم، وطالب بلا جنس مسجل: يمنعان الإصدار ولا يُملآن', () => {
    const { report } = run([student('s1', '56', { gender: null })], marks('s1', [ok, ok, ok, ok]))
    expect(report.blockers.map((b) => b.title)).toEqual(expect.arrayContaining(['سجلات بلا اسم', expect.stringContaining('بلا جنس مسجل')]))
  })

  it('T16: مواد فصل واحد فقط ← لا تُحتسب النتيجة ويتوقف الإصدار', () => {
    const { groups, report } = run([student('s1', 'علي حسن')], marks('s1', [ok, ok]), subs.slice(0, 2))
    expect(groups[0].open).toHaveLength(1)
    expect(toPrinted(groups).groups).toEqual([])
    expect(report.blockers[0].title).toContain('لا مواد مسجلة للفصل الثاني')
    expect(report.differences).toEqual([])
  })

  it('T17: درجة غير مُدخلة، أو قائمة غير معتمدة، أو مكمل ينتظر الدور الثاني: يتوقف الإصدار', () => {
    const st = [student('s1', 'علي حسن')]
    const title = (r: ReturnType<typeof run>) => r.report.blockers[0].title
    expect(title(run(st, marks('s1', [ok, ok, ok, [30, null]])))).toContain('درجات غير مُدخلة')
    expect(title(run(st, marks('s1', [ok, ok, ok, ok]), [subs[0], subs[1], subs[2], subject('d', 2, { status: 'submitted' })]))).toContain('قوائم غير معتمدة')
    expect(title(run(st, marks('s1', [ok, ok, ok, [15, 20]])))).toContain('بانتظار نتيجة الدور الثاني')
    // ثبت رسوبه في 3 مواد وما زالت الرابعة تنتظر: لا تُطبع قائمة مواد ناقصة
    const partial = run(st, marks('s1', [bad, bad, bad, [15, 20]]))
    expect(partial.groups[0].open).toHaveLength(1)
    expect(partial.report.differences).toEqual([])
  })

  it('T18: المجموع الكسري يُجبر لأقرب عدد صحيح، والاحتسابان متفقان', () => {
    const { groups, report } = run([student('s1', 'علي حسن'), student('s2', 'سعد جبار')], [...marks('s1', [ok, ok, ok, [19.5, 30]]), ...marks('s2', [ok, ok, ok, [19.4, 30, 29.5]])])
    expect(groups[0].lists.pass.map((x) => x.name)).toEqual(['علي حسن'])
    // 48.9 في الدور الثاني ← 49 غير مجتازة
    expect(groups[0].lists.carry[0].lines[0].grade).toBe('49')
    expect(report).toMatchObject({ blockers: [], differences: [] })
  })

  it('T21 إلى T25: المادة الوزارية تُذكر بدرجتها وسبب عدم الاجتياز', () => {
    const list = [subject('a', 1, { ministerial: true, final_min: 30 }), subs[1], subs[2], subs[3]]
    const { groups, report } = run([student('s1', 'علي حسن'), student('s2', 'سعد جبار')], [...marks('s1', [[30, 25, 25], ok, ok, ok], list), ...marks('s2', [[20, 30], [30, 25], ok, ok], list)], list)
    expect(groups[0].lists.carry[0].lines).toEqual([{ term: 'الأول', subject: 'مادة a', grade: '55', reason: 'الامتحان التقويمي 25 أقل من 30' }])
    expect(groups[0].lists.pass.map((x) => x.name)).toEqual(['سعد جبار'])
    expect(report.differences).toEqual([])
  })

  it('T29: طالب المرحلة الرابعة غير المجتاز لمادة بعد الدور الثاني في قائمة الراسبين', () => {
    const list = subs.map((x) => ({ ...x, stage: 4 }))
    const { groups, report } = run([student('s1', 'علي حسن', { stage: 4 })], marks('s1', [bad, ok, ok, ok]), list)
    expect(groups[0].lists.fail.map((x) => [x.name, x.count])).toEqual([['علي حسن', '1']])
    expect(report).toMatchObject({ fail: 1, blockers: [], differences: [] })
  })

  describe('المادة 8 من تعليمات 11 لسنة 2026 (القسم 3-ب)', () => {
    const six = [subject('a', 1), subject('b', 1), subject('c', 1), subject('d', 2), subject('e', 2), subject('f', 2, { ministerial: true, final_min: 30 })]
    const lost: G = [15, 20]
    const NEW = { label: '2026-2027' }
    const st = [student('s1', 'أحمد علي'), student('s2', 'بلال سعد'), student('s3', 'جعفر كريم'), student('s4', 'دعاء حسن', { gender: 'female' }), student('s5', 'هدى سالم', { gender: 'female' })]
    const g = [
      ...marks('s1', [ok, ok, ok, ok, ok, ok], six).map((x, i) => (i === 1 ? { ...x, final_theory: null, special: 'absent' as const } : x)),
      ...marks('s2', [lost, lost, lost, lost, ok, ok], six), // 4 من 6: أكثر من النصف
      ...marks('s3', [bad, ok, [15, 20, 40], ok, ok, [30, 25, 35]], six), // 3 من 6: النصف، ثم بقيت مادة
      ...marks('s4', [ok, ok, ok, ok, ok, ok], six).map((x, i) => (i === 0 ? { ...x, final_theory: null, special: 'postponed' as const, r2_final_theory: 40 } : x)),
      ...marks('s5', [ok, ok, ok, [null, null], [null, null], [null, null]], six).map((x, i) => (i > 2 ? { ...x, special: 'absent' as const } : x)),
    ]

    it('T38 وT40: الراسبون في الدور الأول في قائمة الراسبين مع السبب، والمدقّق يوافق', () => {
      const { groups, report } = run(st, g, six, {}, NEW)
      expect(groups[0].lists.fail.map((x) => [x.name, x.count, x.lines.map((l) => [l.subject, l.grade, l.reason])])).toEqual([
        ['أحمد علي', '1', [['مادة b', 'غائب', 'غياب بلا عذر عن الدور الأول']]],
        ['بلال سعد', '4', [['مادة a', '35', ''], ['مادة b', '35', ''], ['مادة c', '35', ''], ['مادة d', '35', '']]],
        ['هدى سالم', '3', [['جميع مواد الفصل (3 مواد) – لم تُرصد لها أي درجة', '—', '']]],
      ])
      expect(groups[0].lists.carry.map((x) => x.name)).toEqual(['جعفر كريم'])
      expect(groups[0].lists.pass.map((x) => [x.name, x.round])).toEqual([['دعاء حسن', 'الثاني']])
      expect(report).toMatchObject({ pass: 1, carry: 1, fail: 3, blockers: [], differences: [] })
      expect(report.absent).toHaveLength(1)
    })

    it('T42 وT43: لا يُحكم بها في 2025-2026، ولا مع استثناء وزاري للسنة', () => {
      const names = (r: ReturnType<typeof run>) => r.groups[0].open.map((x) => x.name)
      expect(names(run(st, g, six))).toEqual(['أحمد علي', 'بلال سعد', 'هدى سالم'])
      expect(names(run(st, g, six, {}, { ...NEW, allow_r2_absent: true, allow_r2_over_half: true }))).toEqual(['أحمد علي', 'بلال سعد', 'هدى سالم'])
      expect(names(run(st, g, six, {}, { ...NEW, allow_r2_over_half: true }))).toEqual(['بلال سعد'])
    })

    it('المحرك والمدقّق المستقل يتفقان على 600 طالب بنتائج عشوائية في السنة الجديدة', () => {
      let seed = 3
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
      const seven = [...six, subject('g', 2, { units: 2 })]
      const people = Array.from({ length: 600 }, (_, i) => student(`r${i}`, `طالب ${String.fromCharCode(1575 + (i % 20))} رقم ${i}`, { stage: 1 }))
      const rows = people.flatMap((p) => {
        const weak = rnd() < 0.5 ? 0.6 : 0.15
        return seven.map((x) => {
          const special = rnd() < 0.04 ? (['absent', 'banned', 'postponed'] as SpecialCode[])[Math.floor(rnd() * 3)] : null
          const poor = rnd() < weak
          return grade(x.id, p.id, {
            cw_theory: Math.round(rnd() * 40),
            final_theory: special ? null : Math.round(poor ? rnd() * 25 : 25 + rnd() * 35),
            special,
            r2_final_theory: rnd() < 0.85 ? Math.round(rnd() * 60) : null,
            r2_special: rnd() < 0.05 ? 'absent' : null,
          })
        })
      }).map((x) => (x.r2_special ? { ...x, r2_final_theory: null } : x))
      for (const year of [NEW, { label: '2025-2026' }, { ...NEW, allow_r2_absent: true }]) {
        const { groups, report } = run(people, rows, seven, { second_round_deduction: 10 }, year)
        expect(report.differences).toEqual([])
        expect(report.pass + report.carry + report.fail + groups[0].open.length).toBe(600)
        expect(report.fail).toBeGreaterThan(50)
      }
    })
  })

  it('إعدادات تخالف القواعد تُكتشف: حد التحميل 3 يُظهر الراسب محملاً', () => {
    const { report } = run([student('s1', 'علي حسن')], marks('s1', [bad, bad, bad, ok]), subs, { max_failed_subjects: 3 })
    expect(report.blockers[0].title).toContain('تخالف القواعد المعتمدة')
    expect(report.differences[0]).toContain('ظهر في قائمة المحملين والصحيح قائمة الراسبين')
  })

  it('خصم الدور الثاني وسقفه ودرجات القرار والدرجة المثبتة تتطابق في الاحتسابين', () => {
    const st = [student('s1', 'علي حسن'), student('s2', 'سعد جبار'), student('s3', 'كرار ناجي'), student('s4', 'ليث عادل')]
    const g = [
      ...marks('s1', [[15, 20, 55], ok, ok, ok]), // 70 − 10 = 60
      ...marks('s2', [[15, 20, 38], ok, ok, ok]), // 53 − 10 ← 50
      ...marks('s3', [[20, 26], ok, ok, ok]).map((x, i) => (i ? x : { ...x, decision: 4 })),
      ...marks('s4', [[15, 20, 30], ok, ok, ok]).map((x, i) => (i ? x : { ...x, final_override: 50 })),
    ]
    for (const over of [{ second_round_deduction: 10 }, { second_round_deduction: 10, second_round_cap: 55 }]) {
      const { report } = run(st, g, subs, over)
      expect(report).toMatchObject({ pass: 4, differences: [], blockers: [] })
    }
  })

  it('الدرجة المثبتة الراسبة لمادة وزارية: بلا سبب الامتحان، وتتطابق في الاحتسابين', () => {
    const list = [subject('a', 1, { ministerial: true, final_min: 30 }), subject('b', 1), subject('c', 2), subject('d', 2)]
    for (const parts of [{}, { final_theory: null }]) {
      const g = marks('s1', [[20, 10], ok, ok, ok], list).map((x, i) => (i ? x : { ...x, ...parts, final_override: 38 }))
      const { groups, report } = run([student('s1', 'علي حسن')], g, list)
      expect(groups[0].lists.carry[0].lines).toEqual([{ term: 'الأول', subject: 'مادة a', grade: '38', reason: '' }])
      expect(report.differences).toEqual([])
    }
  })

  it('T32: التقدير من المعدل الموزون بوحدات الفصلين معاً، لا متوسط الفصلين', () => {
    // الفصل الأول وحداته أكثر ومعدله أقل: 68 موزوناً على الكل، و72 بمتوسط الفصلين
    const list = [subject('a', 1, { units: 10 }), subject('b', 1, { units: 10 }), subject('c', 2, { units: 2 }), subject('d', 2, { units: 2 })]
    const { groups, report } = run([student('s1', 'علي حسن')], marks('s1', [[30, 36], [30, 36], [30, 48], [30, 48]], list), list)
    expect(groups[0].lists.pass[0].label).toBe('متوسط')
    expect(report.differences).toEqual([])
  })
})

describe('المدقّق المستقل يكتشف كل طفرة متعمدة (CLAUDE.md القسم 7 البند 7)', () => {
  const students = [student('s1', 'وليد خالد'), student('s2', 'أحمد علي'), student('s3', 'إبراهيم حسن'), student('s4', 'زينب كاظم', { gender: 'female' }), student('s5', 'فاطمة جواد', { gender: 'female' })]
  const grades = [...marks('s1', [ok, ok, ok, ok]), ...marks('s2', [ok, ok, ok, ok]), ...marks('s3', [bad, ok, bad, ok]), ...marks('s4', [bad, ok, ok, ok]), ...marks('s5', [bad, bad, bad, ok])]
  const { printed, verify } = run(students, grades)
  const list = (p: Printed, k: string) => p.groups.find((g) => g.list === k)!
  const mutations: Record<string, (p: Printed) => void> = {
    'درجة مادة': (p) => (list(p, 'carry').students[0].lines[0].grade = '41'),
    'فصل مادة': (p) => (list(p, 'carry').students[0].lines[0].term = 'الثاني'),
    'اسم مادة': (p) => (list(p, 'fail').students[0].lines[1].subject = 'مادة أخرى'),
    'مادة محذوفة': (p) => list(p, 'fail').students[0].lines.pop(),
    'عدد المواد': (p) => (list(p, 'fail').students[0].count = '2'),
    'اسم طالب': (p) => (list(p, 'pass').students[0].name = 'أحمد عليا'),
    الجنس: (p) => (list(p, 'carry').students[1].gender = 'ذكر'),
    التقدير: (p) => (list(p, 'pass').students[0].label = 'امتياز'),
    'دور النجاح': (p) => (list(p, 'pass').students[0].round = 'الثاني'),
    'طالب محذوف': (p) => list(p, 'pass').students.pop(),
    'طالب مكرر': (p) => list(p, 'pass').students.push({ ...list(p, 'pass').students[0], no: '3' }),
    'طالب في قائمة خاطئة': (p) => list(p, 'pass').students.push({ ...list(p, 'fail').students.pop()!, no: '3' }),
    'عدد رأس القائمة': (p) => (list(p, 'pass').total = '3'),
    'عدد الذكور': (p) => (list(p, 'carry').male = '2'),
    التسلسل: (p) => (list(p, 'pass').students[1].no = '3'),
    الترتيب: (p) => {
      const g = list(p, 'pass')
      g.students = [
        { ...g.students[1], no: '1' },
        { ...g.students[0], no: '2' },
      ]
    },
    'رقم في الخلاصة': (p) => (p.summary[0].pass = '3'),
    'عدد الطلبة في الخلاصة': (p) => (p.summary[0].students = '6'),
    'مجموع الخلاصة': (p) => (p.summary[1].carry = '1'),
    'نسبة النجاح': (p) => (p.summary[1].rate = '80.1%'),
  }
  it('المخرج الصحيح بلا اختلافات', () => expect(verify(printed).differences).toEqual([]))
  it.each(Object.keys(mutations))('يكتشف تغيير: %s', (k) => {
    const copy = structuredClone(printed)
    mutations[k](copy)
    expect(verify(copy).differences.length).toBeGreaterThan(0)
  })
})

describe('تقسيم القوائم على الصفحات', () => {
  it('لا رأس قائمة يتيم أسفل الصفحة، ولا طالب مفقود أو مكرر، و«تابع» في الصفحة التالية', () => {
    const pages = paginate(
      [
        { key: 'x', head: 20, rows: Array(12).fill(10) },
        { key: 'y', head: 20, rows: [10] },
        { key: 'z', head: 20, rows: Array(3).fill(10) },
      ],
      100,
      5,
    )
    expect(pages).toEqual([
      [{ key: 'x', from: 0, to: 8, cont: false }],
      [
        { key: 'x', from: 8, to: 12, cont: true },
        { key: 'y', from: 0, to: 1, cont: false },
      ],
      [{ key: 'z', from: 0, to: 3, cont: false }],
    ])
  })
  it('سجل أطول من المتبقي ينتقل كاملاً إلى الصفحة التالية', () => {
    expect(paginate([{ key: 'x', head: 10, rows: [40, 40, 40] }], 100, 5)).toEqual([[{ key: 'x', from: 0, to: 2, cont: false }], [{ key: 'x', from: 2, to: 3, cont: true }]])
    expect(paginate([], 100, 5)).toEqual([[]])
  })
  it('صيغة عدد المواد', () => expect([1, 2, 3, 10, 11].map(subjectsText)).toEqual(['مادة واحدة', 'مادتان', '3 مواد', '10 مواد', '11 مادة']))
})
