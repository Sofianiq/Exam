// التحقق الإلزامي قبل إصدار القوائم الرسمية (CLAUDE.md القسم 7).
//
// هذه الوحدة تعيد احتساب حالة كل طالب من الدرجات الخام بشيفرة مستقلة تماماً، ثم تقارنها بما ظهر في الصفحات المطبوعة.
// تكرار منطق القواعد هنا مقصود ومطلوب (القسم 7 البند 1): لا تستورد هذه الوحدة شيئاً من lib/calc.ts ولا من بناء القوائم،
// ولا يستعملها أي تقرير لاحتساب نتيجة؛ وظيفتها اكتشاف الاختلاف فقط. الحساب بالأعداد الصحيحة (أجزاء المئة).
import type { AcademicYear, Department, Grade, Settings, Student, Subject } from '../lib/types'
import type { ListKind, Printed, PrintedGroup, PrintedStudent } from './official'

// القواعد كما هي في CLAUDE.md (القسمان 2 و3)، لا كما في إعدادات النظام: اختلاف الإعدادات عنها يجب أن يُكتشف
const PASS = 50_00
const MINISTERIAL_EXAM = 30_00
const MAX_CARRY = 2
const LAST_CARRY_STAGE = 3
/** أول سنة تسري عليها المادة 8 من تعليمات 11 لسنة 2026 (القسم 3-ب) */
const ARTICLE_8_FROM = 2026

export interface VerifyInput {
  subjects: Subject[]
  /** كل طلبة النطاق (المستمرون وغيرهم) */
  students: Student[]
  grades: Grade[]
  settings: Settings
  departments: Department[]
  /** السنوات واستثناءاتها الوزارية: منها يُعرف هل تسري المادة 8 على الصف */
  years: AcademicYear[]
}

export interface VerifyNote {
  title: string
  detail: string
  link?: string
}

export interface VerifyReport {
  students: number
  pass: number
  carry: number
  fail: number
  excluded: { postponed: string[]; withdrawn: string[] }
  /** الغائبون عن فصل كامل أو عن الفصلين */
  absent: string[]
  /** نتائج غير محسومة أو بيانات ناقصة: تمنع الإصدار حتى تُستكمل */
  blockers: VerifyNote[]
  /** اختلاف بين المطبوع وإعادة الاحتساب: يجب أن يكون صفراً */
  differences: string[]
  /** حالات صحيحة احتساباً لكنها تحتاج نظر اللجنة قبل الإصدار */
  confirm: VerifyNote[]
}

/** أجزاء المئة: 49.5 ← 4950 */
const cents = (v: number | null | undefined): number | null => (v == null ? null : Math.round(v * 100))
/** جبر الكسور بالأعداد الصحيحة: نصف درجة فأكثر إلى الأعلى (4950 ← 5000، و4949 ← 4900) */
const whole = (c: number) => Math.floor((c + 50) / 100) * 100
const clean = (s: string) => s.replace(/[\s\u00a0\u200e\u200f\u2066-\u2069]+/g, ' ').trim()
const asText = (c: number) => (c % 100 === 0 ? String(c / 100) : String(Number((c / 100).toFixed(2))))
const classOf = (x: { department_id: string; stage: number; shift: string }) => `${x.department_id}|${x.stage}|${x.shift}`

export interface Outcome {
  /** open: غير محسومة */
  state: 'pass' | 'fail' | 'open'
  why?: 'unapproved' | 'missing' | 'round2' | 'postponed'
  /** الدرجة النهائية بأجزاء المئة، أو null عند الغياب والحرمان */
  total: number | null
  word: string
  exam: number | null
  /** رسب في الدور الأول فدخل الدور الثاني */
  second: boolean
  /** نتيجة الدور الأول وحده: اجتاز، لم يجتز، غائب بلا عذر، مؤجل بعذر، أو درجة مثبتة بقرار */
  first: 'ok' | 'failed' | 'absent' | 'excused' | 'fixed' | null
  firstTotal: number | null
  firstExam: number | null
  /** لا درجة له في المادة إطلاقاً (للدور الأول) */
  firstBlank: boolean
  /** نجح بدرجة مثبتة يدوياً رغم أن الامتحان التقويمي أقل من الحد */
  fixedBelowExam: boolean
  /** لا درجة ولا حضور: كل ما سُجل فارغ أو صفر */
  blank: boolean
}

const WORDS = { absent: 'غائب', banned: 'محروم', postponed: 'مؤجل' } as const

export function outcomeOf(sub: Subject, g: Grade | undefined, settings: Settings): Outcome {
  const out: Outcome = { state: 'open', total: null, word: '', exam: null, second: false, first: null, firstTotal: null, firstExam: null, firstBlank: false, fixedBelowExam: false, blank: false }
  if (sub.status !== 'approved') return { ...out, why: 'unapproved' }
  if (!g) return { ...out, why: 'missing' }
  const second = sub.r2_status === 'approved'
  const add = (parts: [number, number | null | undefined][]) => {
    let sum = 0
    for (const [max, v] of parts) {
      if (!(max > 0)) continue
      if (v == null) return null
      sum += cents(v)!
    }
    return sum
  }
  const enough = (total: number, exam: number) => total >= PASS && (!sub.ministerial || exam >= MINISTERIAL_EXAM)
  const cw = add([
    [sub.coursework_max - sub.cw_practical_max, g.cw_theory],
    [sub.cw_practical_max, g.cw_practical],
  ])
  const exam1 = add([
    [sub.practical_max, g.final_practical],
    [sub.final_max, g.final_theory],
  ])
  const raw1 = g.special || cw == null || exam1 == null ? null : whole(cw + exam1 + (cents(g.decision) ?? 0))
  const failed1 = g.special ? true : raw1 == null ? null : !enough(raw1, exam1!)
  const entered = (failed1 === true && second) || false
  out.first = g.final_override != null ? 'fixed' : g.special === 'absent' ? 'absent' : g.special === 'postponed' ? 'excused' : failed1 == null ? null : failed1 ? 'failed' : 'ok'
  out.firstTotal = raw1
  out.firstExam = exam1
  const r2sat = second && (g.r2_final_practical != null || g.r2_final_theory != null)
  const exam2 = r2sat
    ? add([
        [sub.practical_max, g.r2_final_practical],
        [sub.final_max, g.r2_final_theory],
      ])
    : null
  const marks = [g.cw_theory, g.cw_practical, g.final_practical, g.final_theory, g.decision, ...(second ? [g.r2_final_practical, g.r2_final_theory, g.r2_decision] : [])]
  const blankMarks = marks.every((v) => !v)
  out.firstBlank = blankMarks && (g.special === 'absent' || (!g.special && raw1 === 0))

  if (g.final_override != null) {
    const total = whole(cents(g.final_override)!)
    const exam = entered && exam2 != null ? exam2 : exam1
    const belowExam = sub.ministerial && exam != null && exam < MINISTERIAL_EXAM
    const ok = total >= PASS
    // الراسبة المثبتة لم تُحسم بالامتحان، فلا يُذكر سبباً
    return { ...out, state: ok ? 'pass' : 'fail', total, exam: ok ? exam : null, second: failed1 === true, fixedBelowExam: ok && belowExam, blank: blankMarks && total === 0 }
  }
  if (failed1 == null) return { ...out, why: 'missing' }
  if (!failed1) return { ...out, state: 'pass', total: raw1, exam: exam1 }

  // لم يجتز الدور الأول: الحكم للدور الثاني
  if (!second) return { ...out, why: 'round2', second: true }
  if (g.r2_special === 'postponed') return { ...out, why: 'postponed', second: true }
  if (g.r2_special) return { ...out, state: 'fail', word: WORDS[g.r2_special], second: true, blank: blankMarks && g.r2_special === 'absent' }
  if (cw == null || exam2 == null) return { ...out, why: 'round2', second: true }
  let total = whole(cw + exam2 + (cents(g.r2_decision) ?? 0))
  const ok = enough(total, exam2)
  if (g.special !== 'postponed') {
    const cut = cents(sub.r2_deduction ?? settings.second_round_deduction ?? 0)!
    if (ok && cut > 0) total = Math.max(PASS, whole(total - cut))
    if (settings.second_round_cap != null) total = Math.min(total, cents(settings.second_round_cap)!)
  }
  return { ...out, state: ok ? 'pass' : 'fail', total, exam: exam2, second: true, blank: blankMarks && total === 0 }
}

/** قسمة مقرّبة (ROUND_HALF_UP) بالأعداد الصحيحة: الناتج بأجزاء المئة */
const divide = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b))

const bandOf = (average: number, settings: Settings) =>
  [...settings.grade_scale].sort((a, b) => b.min - a.min).find((x) => average >= x.min * 100)?.label ?? ''

interface Expected {
  st: Student
  list: ListKind
  label: string
  round: string
  lines: { term: string; subject: string; grade: string; reason: string }[]
  /** عدد المواد في الفصل الغائب عنه كله (0 = لم يغب عنه) */
  absentTerms: { term: string; n: number }[]
  count: number
}

const TERMS = { 1: 'الأول', 2: 'الثاني' } as const
const LIST_WORD: Record<ListKind, string> = { pass: 'الناجحين', carry: 'المحملين', fail: 'الراسبين' }
/** ترتيب عرض الموانع: ما يحل غيره أولاً (الإعدادات، ثم المواد، ثم الدرجات، ثم بيانات الطلبة) */
const ORDER = ['settings', 'none', 'term', 'unapproved', 'missing', 'fixed', 'round2', 'postponed', 'nameless', 'gender']
const rank = (key: string) => ORDER.indexOf(key.split('|')[0])
const alphabetical = (s: string) =>
  clean(s.normalize('NFC'))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')

export function verifyOfficial({ subjects, students, grades, settings, departments, years }: VerifyInput, printed: Printed): VerifyReport {
  const differences: string[] = []
  const blockers = new Map<string, { title: string; items: string[]; link?: string }>()
  const confirm: VerifyNote[] = []
  const block = (key: string, title: string, item: string, link?: string) => {
    const b = blockers.get(key) ?? { title, items: [], link }
    if (item && !b.items.includes(item)) b.items.push(item)
    blockers.set(key, b)
  }
  const deptName = new Map(departments.map((d) => [d.id, d.name]))
  const yearOf = new Map(years.map((y) => [y.id, y]))
  const where = (x: { department_id: string; stage: number; shift: string }) =>
    `${deptName.get(x.department_id) ?? ''} — المرحلة ${['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة'][x.stage - 1] ?? x.stage} — ${x.shift === 'morning' ? 'صباحي' : 'مسائي'}`
  const classLink = (x: { department_id: string; stage: number; shift: string }, tab: string) => `/class/${x.department_id}/${x.stage}/${x.shift}?tab=${tab}`

  if (settings.pass_mark * 100 !== PASS) block('settings', 'إعدادات الاحتساب تخالف القواعد المعتمدة', `درجة النجاح في الإعدادات ${settings.pass_mark} والقاعدة ${PASS / 100}`, '/settings')
  if (settings.max_failed_subjects !== MAX_CARRY) block('settings', 'إعدادات الاحتساب تخالف القواعد المعتمدة', `حد مواد التحميل في الإعدادات ${settings.max_failed_subjects} والقاعدة ${MAX_CARRY}`, '/settings')

  const subsByClass = new Map<string, Subject[]>()
  for (const x of subjects) subsByClass.set(classOf(x), [...(subsByClass.get(classOf(x)) ?? []), x])
  const gradeOf = new Map(grades.map((g) => [`${g.subject_id}/${g.student_id}`, g]))

  const expected = new Map<string, Expected>()
  const included = students.filter((st) => st.status === 'active')
  const absent: string[] = []
  const unknownMinisterial = new Map<string, { name: string; n: number }>()

  for (const st of included) {
    const subs = (subsByClass.get(classOf(st)) ?? []).slice().sort((a, b) => a.term - b.term || a.sort - b.sort || a.name.localeCompare(b.name, 'ar'))
    const k = classOf(st)
    const name = clean(st.full_name)
    if (!/\p{L}/u.test(name)) block('nameless', 'سجلات بلا اسم', `${name || '(فارغ)'} — ${where(st)}`, classLink(st, 'students'))
    if (st.gender !== 'male' && st.gender !== 'female') block(`gender|${k}`, `طلبة بلا جنس مسجل — ${where(st)}`, name, classLink(st, 'students'))
    if (!subs.length) {
      block(`none|${k}`, `لا مواد مسجلة — ${where(st)}`, name, classLink(st, 'subjects'))
      continue
    }
    const t1 = subs.some((x) => x.term === 1)
    const t2 = subs.some((x) => x.term === 2)
    if (!t1 || !t2) {
      block(`term|${k}`, `لا مواد مسجلة ${t1 ? 'للفصل الثاني' : 'للفصل الأول'} — ${where(st)}`, '', classLink(st, 'subjects'))
      continue
    }
    const all = subs.map((sub) => ({ sub, r: outcomeOf(sub, gradeOf.get(`${sub.id}/${st.id}`), settings) }))
    // المادة 8 (القسم 3-ب): الغائب بلا عذر عن الدور الأول، ومن لم يجتز أكثر من نصف المواد، راسبان ولا دور ثانياً لهما
    const year = yearOf.get(st.year_id)
    if (year && Number(year.label.slice(0, 4)) >= ARTICLE_8_FROM && all.every((x) => x.r.first)) {
      const away = all.filter((x) => x.r.first === 'absent')
      const lost = all.filter((x) => x.r.first === 'failed' || x.r.first === 'absent')
      const barredByAbsence = away.length > 0 && !year.allow_r2_absent
      if (barredByAbsence || (2 * lost.length > all.length + (all.length % 2) && !year.allow_r2_over_half)) {
        const down = all.filter((x) => x.r.first === 'failed' || x.r.first === 'absent' || x.r.first === 'excused')
        const terms = ([1, 2] as const).flatMap((t) => {
          const inTerm = all.filter((x) => x.sub.term === t)
          return inTerm.length > 1 && inTerm.every((x) => x.r.firstBlank) ? [{ term: TERMS[t], n: inTerm.length }] : []
        })
        if (terms.length) absent.push(`${name} (${terms.length === 2 ? 'الفصلان' : `الفصل ${terms[0].term}`} — ${where(st)})`)
        expected.set(st.id, {
          st,
          list: 'fail',
          label: '',
          round: '',
          lines: down.map(({ sub, r }) => ({
            term: TERMS[sub.term],
            subject: clean(sub.name),
            grade: r.first === 'absent' ? WORDS.absent : r.first === 'excused' ? WORDS.postponed : r.firstTotal == null ? WORDS.banned : asText(r.firstTotal),
            reason:
              r.first === 'absent' && barredByAbsence
                ? 'غياب بلا عذر عن الدور الأول'
                : r.first === 'failed' && sub.ministerial && r.firstExam != null && r.firstTotal != null && r.firstExam < MINISTERIAL_EXAM
                  ? `الامتحان التقويمي ${asText(r.firstExam)} أقل من ${MINISTERIAL_EXAM / 100}`
                  : '',
          })),
          absentTerms: terms,
          count: down.length,
        })
        continue
      }
    }
    let open = false
    for (const { sub, r } of all) {
      const label = clean(sub.name)
      if (r.fixedBelowExam) block(`fixed|${sub.id}`, `درجة مثبتة يدوياً لمادة وزارية امتحانها أقل من ${MINISTERIAL_EXAM / 100} (قرار معلّق) — ${label} — ${where(st)}`, name, `/subjects/${sub.id}`)
      if (sub.legacy && !sub.ministerial && r.state === 'pass' && r.exam != null && r.exam < MINISTERIAL_EXAM && sub.practical_max + sub.final_max === 60) {
        const u = unknownMinisterial.get(sub.id) ?? { name: `${label} (${where(st)})`, n: 0 }
        u.n++
        unknownMinisterial.set(sub.id, u)
      }
      if (r.state !== 'open') continue
      open = true
      if (r.why === 'unapproved') block(`unapproved|${k}`, `قوائم غير معتمدة — ${where(st)}`, label, classLink(st, 'subjects'))
      else if (r.why === 'missing') block(`missing|${sub.id}`, `درجات غير مُدخلة — ${label} — ${where(st)}`, name, `/subjects/${sub.id}`)
      else if (r.why === 'postponed') block(`postponed|${sub.id}`, `مؤجل في الدور الثاني، ولا يجوز تأجيله (سجّله غائباً أو أدخل درجته) — ${label} — ${where(st)}`, name, `/subjects/${sub.id}`)
      else block(`round2|${sub.id}`, `بانتظار نتيجة الدور الثاني — ${label} — ${where(st)}`, name, `/subjects/${sub.id}`)
    }
    if (open) continue

    const failed = all.filter((x) => x.r.state === 'fail')
    const list: ListKind = failed.length === 0 ? 'pass' : failed.length <= MAX_CARRY && st.stage <= LAST_CARRY_STAGE ? 'carry' : 'fail'
    const absentTerms = ([1, 2] as const).flatMap((t) => {
      const inTerm = all.filter((x) => x.sub.term === t)
      return inTerm.length > 1 && inTerm.every((x) => x.r.blank) ? [{ term: TERMS[t], n: inTerm.length }] : []
    })
    if (absentTerms.length) absent.push(`${name} (${absentTerms.length === 2 ? 'الفصلان' : `الفصل ${absentTerms[0].term}`} — ${where(st)})`)

    // المعدل السنوي: Σ(الدرجة × الوحدات) ÷ Σ الوحدات لمواد الفصلين معاً، بمنزلتين (CLAUDE.md القسم 6)
    let label = ''
    if (list === 'pass') {
      const units = (x: Subject) => (x.units && x.units > 0 ? x.units : 1)
      label = bandOf(
        divide(
          all.reduce((a, x) => a + x.r.total! * units(x.sub), 0),
          all.reduce((a, x) => a + units(x.sub), 0),
        ),
        settings,
      )
    }
    expected.set(st.id, {
      st,
      list,
      label,
      round: list !== 'pass' ? '' : all.some((x) => x.r.second) ? 'الثاني' : 'الأول',
      lines: failed.map(({ sub, r }) => ({
        term: TERMS[sub.term],
        subject: clean(sub.name),
        grade: r.word || (r.total == null ? '' : asText(r.total)),
        reason: sub.ministerial && r.exam != null && !r.word && r.exam < MINISTERIAL_EXAM ? `الامتحان التقويمي ${asText(r.exam)} أقل من ${MINISTERIAL_EXAM / 100}` : '',
      })),
      absentTerms: list === 'fail' ? absentTerms : [],
      count: failed.length,
    })
  }

  const open = new Map<string, number>()
  for (const st of included) if (!expected.has(st.id)) open.set(classOf(st), (open.get(classOf(st)) ?? 0) + 1)
  compare(expected, open, printed, differences, where)

  // ----- حالات يؤكدها المستخدم -----
  if (absent.length)
    confirm.push({ title: `غائبون عن فصل كامل دون تأجيل مسجل (${absent.length})`, detail: `عُدّت موادهم غير مجتازة. تأكد من وضعهم الإداري: ${absent.join('، ')}` })
  const names = (s: Student['status']) => students.filter((x) => x.status === s).map((x) => clean(x.full_name))
  const excluded = { postponed: names('postponed'), withdrawn: names('withdrawn') }
  if (excluded.postponed.length + excluded.withdrawn.length)
    confirm.push({
      title: `مستبعدون من القوائم (${excluded.postponed.length + excluded.withdrawn.length})`,
      detail: [excluded.postponed.length && `مؤجل: ${excluded.postponed.join('، ')}`, excluded.withdrawn.length && `منسحب أو منتقل: ${excluded.withdrawn.join('، ')}`].filter(Boolean).join('. '),
    })
  if (unknownMinisterial.size)
    confirm.push({
      title: 'مواد مرحّلة لم يُحدَّد إن كانت وزارية',
      detail: `نجح فيها طلبة بامتحان أقل من ${MINISTERIAL_EXAM / 100}. إن كان بينها مادة وزارية فأشّرها في إعدادات المادة: ${[...unknownMinisterial.values()].map((u) => `${u.name}: ${u.n}`).join('، ')}`,
    })
  const twins = new Map<string, string[]>()
  for (const st of included) {
    const key = `${classOf(st)}|${alphabetical(st.full_name).replace(/ /g, '')}`
    twins.set(key, [...(twins.get(key) ?? []), clean(st.full_name)])
  }
  const repeated = [...twins.values()].filter((x) => x.length > 1).map((x) => x[0])
  if (repeated.length) confirm.push({ title: `أسماء مكررة في الصف نفسه (${repeated.length})`, detail: `تأكد أنهم طلبة مختلفون: ${repeated.join('، ')}` })

  const count = (k: ListKind) => [...expected.values()].filter((x) => x.list === k).length
  return {
    students: included.length,
    pass: count('pass'),
    carry: count('carry'),
    fail: count('fail'),
    excluded,
    absent,
    blockers: [...blockers]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([, b]) => ({ title: b.title, detail: b.items.length > 8 ? `${b.items.slice(0, 8).join('، ')} و${b.items.length - 8} آخرون` : b.items.join('، '), link: b.link })),
    differences,
    confirm,
  }
}

/** يقارن ما قُرئ من الصفحات بالمتوقع: الأسماء والحالات والمواد والأعداد والمجاميع والترتيب */
function compare(expected: Map<string, Expected>, open: Map<string, number>, printed: Printed, differences: string[], where: (x: Student) => string) {
  const seen = new Map<string, { g: PrintedGroup; x: PrintedStudent }[]>()
  for (const g of printed.groups) for (const x of g.students) seen.set(x.id, [...(seen.get(x.id) ?? []), { g, x }])

  for (const [id, e] of expected) {
    const name = clean(e.st.full_name)
    const hits = seen.get(id) ?? []
    if (hits.length !== 1) {
      differences.push(hits.length ? `${name}: ظهر ${hits.length} مرات في القوائم` : `${name}: لم يظهر في أي قائمة (${where(e.st)})`)
      continue
    }
    const { g, x } = hits[0]
    if (g.list !== e.list) {
      differences.push(`${name}: ظهر في قائمة ${LIST_WORD[g.list]} والصحيح قائمة ${LIST_WORD[e.list]}`)
      continue
    }
    const check = (what: string, got: string, want: string) => {
      if (clean(got) !== clean(want)) differences.push(`${name}: ${what} «${clean(got) || 'فارغ'}» والصحيح «${clean(want) || 'فارغ'}»`)
    }
    if (g.key !== classOf(e.st)) differences.push(`${name}: ظهر في صف غير صفه`)
    check('الاسم', x.name, name)
    check('الجنس', x.gender, e.st.gender === 'male' ? 'ذكر' : e.st.gender === 'female' ? 'أنثى' : '')
    if (e.list === 'pass') {
      check('التقدير', x.label, e.label)
      check('دور النجاح', x.round, e.round)
      continue
    }
    check('عدد المواد', x.count, String(e.count))
    let listed = 0
    const rest = x.lines.filter((l) => {
      const m = /^جميع مواد الفصل \((.+)\) – لم تُرصد (?:له|لها|له\/لها) أي درجة$/.exec(clean(l.subject))
      if (!m) return true
      const t = e.absentTerms.find((a) => a.term === clean(l.term))
      const n = m[1] === 'مادتان' ? 2 : Number.parseInt(m[1], 10)
      if (!t || t.n !== n) differences.push(`${name}: سطر الغياب عن الفصل ${clean(l.term)} (${m[1]}) لا يطابق الدرجات`)
      listed += n
      return false
    })
    if (x.lines.length - rest.length !== e.absentTerms.length) differences.push(`${name}: أسطر الغياب عن فصل كامل لا تطابق الدرجات`)
    const wanted = e.lines.filter((l) => !e.absentTerms.some((a) => a.term === l.term))
    const text = (l: { term: string; subject: string; grade: string; reason: string }) => clean(`${l.subject} (الفصل ${l.term}): ${l.grade}${l.reason ? ` — ${l.reason}` : ''}`)
    const got = rest.map(text)
    const want = wanted.map(text)
    for (const t of want) if (!got.includes(t)) differences.push(`${name}: مادة غير مجتازة لم تُدرج أو أُدرجت بقيمة مختلفة: ${t}`)
    for (const t of got) if (!want.includes(t)) differences.push(`${name}: أُدرجت مادة لا تطابق الدرجات: ${t}`)
    if (listed + rest.length !== e.count) differences.push(`${name}: عدد المواد المدرجة ${listed + rest.length} والصحيح ${e.count}`)
  }
  for (const [id, hits] of seen) if (!expected.has(id)) differences.push(`${clean(hits[0].x.name)}: ظهر في القوائم ونتيجته غير محسومة أو هو مستبعد`)

  // رأس كل قائمة = عدد صفوفها، والتسلسل متصل، والترتيب هجائي
  const collator = new Intl.Collator('ar')
  for (const g of printed.groups) {
    const title = `رأس قائمة ${LIST_WORD[g.list]} (${clean(g.dept)} — ${clean(g.stage)} — ${clean(g.shift)})`
    const n = (t: string) => g.students.filter((x) => clean(x.gender) === t).length
    if (Number(g.total) !== g.students.length) differences.push(`${title}: العدد ${g.total} والصفوف ${g.students.length}`)
    if (Number(g.male) !== n('ذكر') || Number(g.female) !== n('أنثى')) differences.push(`${title}: الذكور ${g.male} والإناث ${g.female}، والصفوف ${n('ذكر')} و${n('أنثى')}`)
    if (g.students.some((x, i) => x.no !== String(i + 1))) differences.push(`${title}: التسلسل غير متصل`)
    for (let i = 1; i < g.students.length; i++)
      if (collator.compare(alphabetical(g.students[i - 1].name), alphabetical(g.students[i].name)) > 0) {
        differences.push(`${title}: الأسماء غير مرتبة هجائياً عند «${clean(g.students[i].name)}»`)
        break
      }
  }
  // خلاصة الأعداد = الأسماء في القوائم، والمجموع = مجموع الصفوف، والنسبة من الأعداد
  const totals = { students: 0, pass: 0, carry: 0, fail: 0 }
  const rate = (ok: number, n: number) => (n ? `${Math.floor((2000 * ok + n) / (2 * n) / 10)}.${Math.floor((2000 * ok + n) / (2 * n)) % 10}%` : '—')
  const rows = printed.summary.filter((r) => r.key !== 'total')
  for (const r of rows) {
    const listed = (k: ListKind) => printed.groups.filter((g) => g.key === r.key && g.list === k).reduce((a, g) => a + g.students.length, 0)
    const [pass, carry, fail] = [listed('pass'), listed('carry'), listed('fail')]
    if (Number(r.pass) !== pass || Number(r.carry) !== carry || Number(r.fail) !== fail) differences.push(`خلاصة النتائج: صف لا يطابق عدد الأسماء في القوائم (${r.pass}/${r.carry}/${r.fail} والقوائم ${pass}/${carry}/${fail})`)
    const unsettled = open.get(r.key) ?? 0
    if (Number(r.students) !== pass + carry + fail + unsettled)
      differences.push(`خلاصة النتائج: ناجح + محمل + راسب${unsettled ? ' + غير محسوم' : ''} = ${pass + carry + fail + unsettled} ولا يساوي عدد الطلبة ${r.students}`)
    if (r.rate !== rate(pass + carry, Number(r.students))) differences.push(`خلاصة النتائج: نسبة النجاح ${r.rate} والصحيح ${rate(pass + carry, Number(r.students))}`)
    totals.students += Number(r.students)
    totals.pass += pass
    totals.carry += carry
    totals.fail += fail
  }
  const t = printed.summary.find((r) => r.key === 'total')
  if (!t || Number(t.students) !== totals.students || Number(t.pass) !== totals.pass || Number(t.carry) !== totals.carry || Number(t.fail) !== totals.fail) differences.push('خلاصة النتائج: صف المجموع لا يساوي مجموع الصفوف')
  else if (t.rate !== rate(totals.pass + totals.carry, totals.students)) differences.push(`خلاصة النتائج: نسبة النجاح الكلية ${t.rate} والصحيح ${rate(totals.pass + totals.carry, totals.students)}`)
  if (printed.groups.some((g) => !rows.some((r) => r.key === g.key))) differences.push('خلاصة النتائج: صف دراسي له قائمة ولا يظهر في الخلاصة')
}
