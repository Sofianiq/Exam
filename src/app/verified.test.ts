import { beforeEach, describe, expect, it } from 'vitest'
import { slipModel, type ResultScope } from '../components/ResultSlip'
import { DemoBackend } from '../data/demoBackend'
import { DEMO_PASSWORD, type DemoDB } from '../data/demoSeed'
import { withRound1Rules } from '../lib/calc'
import type { Grade, StudentStatus, VerifiedResult } from '../lib/types'
import { withoutMarks, type MarkedSubject } from '../lib/verified'
import { buildStudentReport, buildVerifiedReport } from './results'
import { verifiedView } from './verified'

const settings: VerifiedResult['settings'] = {
  university_name: 'جامعة السراج الأهلية',
  college_name: 'كلية التقنيات الصحية والطبية',
  pass_mark: 50,
  grade_scale: [
    { min: 90, label: 'امتياز' },
    { min: 80, label: 'جيد جداً' },
    { min: 70, label: 'جيد' },
    { min: 60, label: 'متوسط' },
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  max_failed_subjects: 2,
}

const subject = (name: string, term: 1 | 2, extra: Partial<MarkedSubject> = {}): MarkedSubject => ({
  name,
  term,
  units: 3,
  ministerial: false,
  approved: true,
  special: null,
  total: 85,
  passed: true,
  r2_approved: false,
  r2_special: null,
  r2_total: null,
  r2_passed: null,
  ...extra,
})
/** لم يجتزها في الدور الأول ولا الثاني */
const failed = { total: 40, passed: false, r2_approved: true, r2_total: 42, r2_passed: false }
const open = { approved: false, total: null, passed: null }

const verified = (subjects: MarkedSubject[], status: StudentStatus = 'active', year = '2025-2026'): VerifiedResult =>
  withoutMarks({
    code: 'ABCDABCDABCDABCD',
    student: { full_name: 'طالب', stage: 2, shift: 'morning', status, seq: 1 },
    department: { name: 'قسم', head_name: null },
    year,
    settings,
    subjects,
  })
const notes = (v: VerifiedResult) => verifiedView(v).terms.map((t) => t.rows.map((r) => r.note))

describe('صفحة التحقق: النتيجة التي في أعلى الصفحة', () => {
  it('السنوية متى حُسمت، ونتيجة كل فصل باسمها', () => {
    const x = verifiedView(verified([subject('أ', 1), subject('ب', 1), subject('ج', 2)]))
    expect(x).toMatchObject({ scope: 0, title: 'النتيجة النهائية', open: 0, total: 3, sealed: true, notes: [] })
    expect(x.head).toMatchObject({ statusText: 'ناجح', overallLabel: 'جيد جداً', failed: [] })
    expect(x.terms.map((t) => [t.term, t.result?.statusText, t.result?.overallLabel])).toEqual([
      [1, 'ناجح', 'جيد جداً'],
      [2, 'ناجح', 'جيد جداً'],
    ])
  })

  it('مادتان في فصل ومادة في الآخر ← راسب في أعلى الصفحة، وإن كان كل فصل وحده «ناجح بالتحميل»', () => {
    const v = verified([subject('أ', 1, failed), subject('ب', 1, failed), subject('ج', 1), subject('د', 2, failed), subject('هـ', 2)])
    const x = verifiedView(v)
    expect(x).toMatchObject({ scope: 0, title: 'النتيجة النهائية', sealed: true })
    expect(x.head).toMatchObject({ status: 'fail', statusText: 'راسب', failedTitle: 'المواد الراسب فيها', failed: ['أ', 'ب', 'د'], overallLabel: null })
    expect(x.terms.map((t) => t.result?.statusText)).toEqual(['ناجح بالتحميل', 'ناجح بالتحميل'])
    // المادة بحكم النتيجة النهائية: لا تُوصف «محملة» لمن يعيد السنة
    expect(notes(v)).toEqual([['راسب', 'راسب', 'ناجح'], ['راسب', 'ناجح']])
  })

  it('السنوية لم تكتمل ← الفصل الذي حُسمت نتيجته، مع ملاحظة أنه فصل واحد، وبلا ختم', () => {
    const x = verifiedView(verified([subject('أ', 1), subject('ب', 1, { total: 45, passed: false }), subject('ج', 2, open), subject('د', 2, open)]))
    expect(x).toMatchObject({ scope: 1, title: 'نتيجة الفصل الأول', open: 2, total: 4, sealed: false })
    expect(x.head).toMatchObject({ statusText: 'مكمل', failedTitle: 'المواد المكمل فيها', failed: ['ب'] })
    expect(x.notes).toEqual(['تُؤدّى المواد المذكورة في امتحان الدور الثاني.', 'هذه نتيجة فصل واحد؛ والنتيجة النهائية تُحتسب من مواد الفصلين معاً.'])
    expect(x.terms[1].rows.every((r) => r.open)).toBe(true)
    expect(x.terms[1].result?.status).toBe('none')
  })

  it('الفصل الثاني وحده محسوم ← نتيجته هي التي في الأعلى', () => {
    expect(verifiedView(verified([subject('أ', 1, open), subject('ب', 2)]))).toMatchObject({ scope: 2, title: 'نتيجة الفصل الثاني', sealed: false })
  })

  it('طالب له مواد فصل واحد: نتيجة فصله، ولا تُنسب إلى السنة (T16)', () => {
    const x = verifiedView(verified([subject('أ', 1), subject('ب', 1)]))
    expect(x).toMatchObject({ scope: 1, title: 'نتيجة الفصل الأول', open: 0, sealed: true })
    expect(x.notes).toEqual(['هذه نتيجة فصل واحد؛ والنتيجة النهائية تُحتسب من مواد الفصلين معاً.'])
  })

  it('لا نتيجة محسومة في أي فصل ← «غير مكتملة» بلا ختم ولا ملاحظات مكررة', () => {
    const x = verifiedView(verified([subject('أ', 1), subject('ب', 1, open), subject('ج', 2, open)]))
    expect(x).toMatchObject({ scope: 0, title: 'النتيجة السنوية', open: 2, sealed: false, notes: [] })
    expect(x.head).toMatchObject({ status: 'incomplete', overallLabel: null, failed: [] })
    const none = verifiedView(verified([subject('أ', 1, open), subject('ب', 2, open)]))
    expect(none).toMatchObject({ scope: 0, open: 2, total: 2, sealed: false })
    expect(none.head.status).toBe('none')
  })

  it('كل القوائم معتمدة ودرجة الطالب في مادة لم تُدخل ← بانتظار الاعتماد، ولا يُختم ما لم يُحسم', () => {
    const x = verifiedView(verified([subject('أ', 1), subject('ب', 2, { total: null, passed: null })]))
    expect(x).toMatchObject({ scope: 1, open: 1, sealed: false })
    expect(x.terms[1].rows[0].open).toBe(true)
    // طالب أُضيف بعد اعتماد القوائم: لا درجة له في أي مادة
    const added = verifiedView(verified([subject('أ', 1, { total: null, passed: null }), subject('ب', 2, { total: null, passed: null })]))
    expect(added).toMatchObject({ open: 2, total: 2, sealed: false })
  })

  it('المنسحب والمؤجل: حالة القيد لا نتيجة، بلا ختم ولا نتائج فصول', () => {
    const list = [subject('أ', 1, failed), subject('ب', 1), subject('ج', 2)]
    for (const [status, text] of [
      ['withdrawn', 'منسحب'],
      ['postponed', 'مؤجل'],
    ] as const) {
      const x = verifiedView(verified(list, status))
      expect(x).toMatchObject({ scope: 0, title: 'حالة الطالب', sealed: false, notes: [] })
      expect(x.head).toMatchObject({ statusText: text, failed: [], overallLabel: null })
      expect(x.terms.map((t) => t.result)).toEqual([null, null])
    }
  })

  it('الراسب في الدور الأول يُذكر سببه كما في الورقة (T40)', () => {
    const x = verifiedView(verified([subject('أ', 1, { special: 'absent', total: null, passed: null }), subject('ب', 1), subject('ج', 2), subject('د', 2)], 'active', '2026-2027'))
    expect(x.head).toMatchObject({ statusText: 'راسب', failed: ['أ'] })
    expect(x.notes).toEqual(['راسب في الدور الأول ولا يدخل الدور الثاني: غياب بلا عذر (المادة 8 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026).'])
  })

  it('نتيجة كل مادة بكلمات الورقة المطبوعة', () => {
    // المكمل، والمؤجل بعذر، والناجح بقرار
    expect(notes(verified([subject('أ', 1, { total: 45, passed: false }), subject('ب', 1, { total: null, passed: null, special: 'postponed' }), subject('ج', 2, { total: 50, by_decision: true })]))).toEqual([
      ['مكمل', 'مؤجل'],
      ['ناجح بقرار'],
    ])
    // المحمل بمادة، والناجح في الدور الثاني
    expect(notes(verified([subject('أ', 1, failed), subject('ب', 2, { ...failed, r2_total: 55, r2_passed: true })]))).toEqual([['محملة'], ['ناجح (د2)']])
    // من اجتاز ما كان محملاً به
    const x = verifiedView(
      verified([subject('أ', 1, { ...failed, carried: { year: '2026-2027', special: null, total: 65, passed: true, r2_approved: false, r2_special: null, r2_total: null, r2_passed: null } }), subject('ب', 2)]),
    )
    expect(x.head).toMatchObject({ statusText: 'ناجح (كان محملاً)', cleared: { names: ['أ'], year: '2026-2027' } })
    expect(x.terms[0].rows[0].note).toBe('ناجح (تحميل)')
  })

  it('من نجح بدرجات قرار ← «ناجح بقرار» في أعلى الصفحة (القسم 3-ج البند 12)', () => {
    expect(verifiedView(verified([subject('أ', 1, { total: 50, by_decision: true }), subject('ب', 2)])).head.statusText).toBe('ناجح بقرار')
    // ولو كانت الدرجة النهائية مثبتة، كما في سجلات النظام السابق
    expect(verifiedView(verified([subject('أ', 1, { total: 47, passed: false, override: 50, by_decision: true }), subject('ب', 2)])).head.statusText).toBe('ناجح بقرار')
  })
})

describe('المعيد في صفحة التحقق (القسم 3-هـ)', () => {
  const kept = { total: null, passed: null, override: 67, kept: '2025-2026' }

  it('المادة المستوفاة بتقديرها، ومن اجتاز ما أعاده ناجح', () => {
    const v = verified([subject('أ', 1, kept), subject('ب', 1), subject('ج', 2, kept)], 'active', '2026-2027')
    expect(v.subjects.map((x) => [x.kept, x.fixed?.label ?? null])).toEqual([['2025-2026', 'متوسط'], [null, null], ['2025-2026', 'متوسط']])
    expect(JSON.stringify(v.subjects)).not.toMatch(/67/)
    expect(notes(v)).toEqual([['مستوفاة', 'ناجح'], ['مستوفاة']])
    expect(verifiedView(v)).toMatchObject({ scope: 0, open: 0, sealed: true, head: { statusText: 'ناجح', failed: [] } })
  })

  it('ما لم تُعتمد قائمته لا يظهر، وإن كان الطالب مستوفياً لها', () => {
    const x = verifiedView(verified([subject('أ', 1, { ...kept, approved: false }), subject('ب', 2)], 'active', '2026-2027'))
    expect(x).toMatchObject({ scope: 2, open: 1, sealed: false })
    expect(x.terms[0].rows[0].open).toBe(true)
  })
})

describe('لا تصل إلى الصفحة درجة، بل تقديرها (المادة 17 من تعليمات 11 لسنة 2026)', () => {
  it('ما يصل إلى المتصفح لا رقم فيه يدل على درجة، ولو كُتب في بيانات قاعدة أقدم', () => {
    const v = verified([
      subject('أ', 1, { total: 87 }),
      subject('ب', 1, { ...failed, total: 41, r2_total: 43, carried: { year: '2026-2027', special: null, total: 67, passed: true, r2_approved: false, r2_special: null, r2_total: null, r2_passed: null } }),
      subject('ج', 2, { total: 47, passed: false, override: 53, by_decision: true }),
    ])
    const { settings: _rules, ...sent } = v
    expect(JSON.stringify(sent)).not.toMatch(/87|41|43|67|47|53|total|override/)
    expect(v.subjects.map((x) => [x.label, x.r2_label, x.fixed, x.carried?.label ?? null])).toEqual([
      ['جيد جداً', null, null, null],
      ['ضعيف', 'ضعيف', null, 'متوسط'],
      ['ضعيف', null, { label: 'مقبول', passed: true }, null],
    ])
  })

  it('تقدير المعدل موزون بالوحدات، لكل فصل وللسنة، ومما حلّ محله امتحان التحميل', () => {
    // 60 بعشرين وحدة و80 بأربع = 63.33 (T32)، لا 70 متوسط الفصلين
    const v = verified([subject('أ', 1, { units: 20, total: 60 }), subject('ب', 2, { units: 4, total: 80 })])
    expect(v.averages).toEqual({ 0: 'متوسط', 1: 'متوسط', 2: 'جيد جداً' })
    // 79.99 جيد لا جيد جداً: لا يُجبر المعدل قبل التقدير
    expect(verified([subject('أ', 1, { units: 99, total: 80 }), subject('ب', 1, { units: 1, total: 79 })]).averages).toEqual({ 1: 'جيد' })
    // المادة المحمل بها بدرجتها الجديدة، وما لم يُعتمد لا يدخل (وصفحة التحقق لا تذكر تقديراً للسنة قبل أن تُحسم)
    const passed = { year: '2026-2027', special: null, total: 90, passed: true, r2_approved: false, r2_special: null, r2_total: null, r2_passed: null }
    expect(verified([subject('أ', 1, { ...failed, carried: passed }), subject('ب', 2, open)]).averages).toEqual({ 0: 'امتياز', 1: 'امتياز' })
  })
})

describe('صفحة التحقق تطابق الورقة المطبوعة', () => {
  let b: DemoBackend
  beforeEach(() => {
    b = new DemoBackend()
    b.resetDemo()
  })

  /** يقارن كل طالب في كل نطاق، ويعيد عدد ما قارنه وحالات أعلى الصفحة التي مرّت */
  async function compareAll() {
    await b.signIn('dean', DEMO_PASSWORD)
    const years = await b.listYears()
    const set = withRound1Rules(await b.getSettings(), years)
    const seen = new Set<string>()
    let compared = 0
    for (const y of years) {
      const subjects = await b.listSubjects({ year_id: y.id })
      const grades = await b.getGrades(subjects.map((s) => s.id))
      for (const st of await b.listYearStudents(y.id)) {
        const v = (await b.verifyResult(st.verify_code))!
        const own = subjects.filter((s) => s.department_id === st.department_id && s.stage === st.stage && s.shift === st.shift)
        if (v.withheld || !own.length) continue
        const paper = buildStudentReport(own, grades, st.id, set, true)
        const page = buildVerifiedReport(v)
        for (const scope of [0, 1, 2] as ResultScope[]) {
          if (scope && !own.some((s) => s.term === scope)) continue
          expect(slipModel(st, page, scope), `${st.full_name} ${y.label} ${scope}`).toEqual(slipModel(st, paper, scope))
          compared++
        }
        seen.add(verifiedView(v).head.statusText)
      }
    }
    return { compared, seen: [...seen] }
  }

  it('لكل طالب في البيانات التجريبية، ولكل نطاق: النص نفسه كلمةً بكلمة', async () => {
    const { compared, seen } = await compareAll()
    expect(compared).toBeGreaterThan(300)
    // البيانات تشمل الحالات كلها، فالمطابقة ليست على الناجحين وحدهم
    expect(seen).toEqual(expect.arrayContaining(['ناجح', 'ناجح بالتحميل', 'مكمل', 'راسب', 'ناجح (كان محملاً)']))
  })

  it('وفي الحالات النادرة: درجة مثبتة مع قرار أو بدونه، ومحروم، ومؤجل أدى الدور الثاني، وغائب عنه', async () => {
    const rare: Partial<Grade>[] = [
      { final_override: 64, decision: 3 },
      { final_override: 40 },
      { special: 'banned' },
      { special: 'postponed', r2_final_theory: 40, r2_final_practical: 10 },
      { special: 'banned', r2_special: 'absent' },
      { decision: 5 },
      { cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, final_override: 71, kept_year: '2024-2025' },
    ]
    ;(b as unknown as { db: DemoDB }).db.grades.forEach((g, i) => i % 9 === 0 && Object.assign(g, rare[(i / 9) % rare.length]))
    expect((await compareAll()).seen).toEqual(expect.arrayContaining(['ناجح بقرار', 'مكمل', 'راسب']))
  })
})
