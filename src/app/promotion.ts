// ترحيل الطلبة إلى السنة الجديدة (CLAUDE.md القسم 3-د): خطة تُعرض للمراجعة، ولا يُضاف أحد قبل أن ينفّذها المستخدم.
// النتيجة من القوائم الرسمية وحدها (buildOfficialGroups)، وما هنا قرار الوجهة ومطابقة السجلات.
// وتعيد قاعدة البيانات احتساب نتيجة كل طالب لحظة التنفيذ (promote_students في supabase/schema.sql).
import type { AnnualOutcome } from '../lib/calc'
import { officialGrade } from '../lib/carried'
import { OUTCOME_LABEL, SHIFT_LABEL, SHIFT_LONG, stageLabel, stageShort, STUDENT_STATUS_LABEL } from '../lib/labels'
import { firstTermPassed } from '../lib/kept'
import { nameKey } from '../lib/parse'
import type { AcademicYear, Department, Grade, PromotionRow, Settings, Shift, Student, Subject } from '../lib/types'
import { absentTerms, buildOfficialGroups, LIST_KINDS, officialKey, toPrinted } from './official'
import { verifyOfficial } from './officialVerify'
import { buildClassResults } from './results'

export interface PromotionYear {
  year: AcademicYear
  subjects: Subject[]
  students: Student[]
  grades: Grade[]
}

export interface PromotionInput {
  /** السنة المنتهية */
  from: PromotionYear
  /** ما قبلها: للرسوب المتكرر والمواد المحملة الباقية */
  earlier: PromotionYear[]
  target: { year: AcademicYear; students: Student[] }
  settings: Settings
  departments: Department[]
}

export type Move = PromotionRow['move']
/** open: لم تُحسم نتيجته */
export type PlanOutcome = AnnualOutcome | 'open' | 'postponed' | 'withdrawn'
/**
 * next ينتقل، stay يبقى في مرحلته، ask ينتظر قرار المستخدم، done أنهى مراحله، open لم تُحسم نتيجته، withdrawn منسحب،
 * registered مسجل في السنة الجديدة، conflict مسجل فيها في مرحلة تخالف نتيجته.
 */
export type PlanState = 'next' | 'stay' | 'ask' | 'done' | 'open' | 'withdrawn' | 'registered' | 'conflict'

export interface PlanItem {
  student: Student
  outcome: PlanOutcome
  state: PlanState
  /** ما يجوز له: يُختار منه لمن ينتظر القرار */
  moves: Move[]
  /** لماذا ينتظر القرار، أو ما وجه التعارض */
  reasons: string[]
  /** ما يحسن معرفته ولا يغيّر الحكم */
  notes: string[]
  /** سجلات في السنة الجديدة باسمه أو باسم قريب، ولم يثبت أنها له */
  similar: Student[]
  /** سجله في السنة الجديدة */
  record: Student | null
  /** أُضيف بالترحيل من هذا السجل (فيُتراجع عنه) */
  promoted: boolean
}

export interface PlanClass {
  key: string
  department: Department
  stage: number
  shift: Shift
  items: PlanItem[]
}

export interface PromotionPlan {
  classes: PlanClass[]
  /** مسجلون في السنة الجديدة بلا سجل في السنة المنتهية، من المرحلة الثانية فما فوق: قد يكون بينهم من كُتب اسمه بشكل آخر */
  unmatched: Student[]
  /** اختلاف بين نتيجة القوائم وإعادة الاحتساب المستقلة (CLAUDE.md القسم 7): يوقف الترحيل */
  differences: string[]
}

const startOf = (y: Pick<AcademicYear, 'label'>) => Number(y.label.slice(0, 4))

/** السنة المنتهية: السابقة للسنة الجديدة مباشرة، لا أقرب سنة موجودة */
export const sourceYearOf = (years: AcademicYear[], target: AcademicYear | undefined) => (target ? years.find((y) => startOf(y) === startOf(target) - 1) : undefined)

/** السنة التالية لها، إن أُضيفت */
export const targetYearOf = (years: AcademicYear[], from: AcademicYear | undefined) => (from ? years.find((y) => startOf(y) === startOf(from) + 1) : undefined)

/** ما قبل السنة المنتهية، الأحدث أولاً */
export const earlierYearsOf = (years: AcademicYear[], from: AcademicYear) => years.filter((y) => startOf(y) < startOf(from)).sort((a, b) => startOf(b) - startOf(a))

// ---------------------------------------------------------------------
// مطابقة سجلات الطالب بين السنوات
// ---------------------------------------------------------------------

const numberOf = (s: Student) => s.student_no?.trim() || null
/** رقمان جامعيان مختلفان: ليسا الطالب نفسه */
const otherNumber = (a: Student, b: Student) => !!numberOf(a) && !!numberOf(b) && numberOf(a) !== numberOf(b)
const sameName = (a: Student, b: Student) => nameKey(a.full_name) === nameKey(b.full_name)

/** أقل عدد من الحروف يُضاف أو يُحذف أو يُبدَّل ليصير أحدهما الآخر */
function letters(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** اسمان متقاربان قد يكونان للطالب نفسه: أحدهما ينقصه اسم مما في الآخر، أو يختلفان بحرفين على الأكثر */
export function nearName(a: string, b: string): boolean {
  const [x, y] = [nameKey(a), nameKey(b)]
  if (x.replace(/ /g, '') === y.replace(/ /g, '')) return true
  const [short, long] = [x.split(' '), y.split(' ')].sort((p, q) => p.length - q.length)
  if (short.length < 2) return false
  if (short.length < long.length) {
    // الاسم الأول نفسه، وبقية كلمات الأقصر بترتيبها ضمن كلمات الأطول
    let i = 0
    for (const w of long) if (w === short[i]) i++
    return short[0] === long[0] && i === short.length
  }
  let total = 0
  for (let i = 0; i < short.length; i++) {
    if (short[i] === long[i]) continue
    const n = letters(short[i], long[i])
    total += n
    // كلمة قصيرة تغيّر حرفان منها كلمة أخرى (كاظم وكريم)
    if (total > 2 || n > (Math.max(short[i].length, long[i].length) > 4 ? 2 : 1)) return false
  }
  return true
}

const group = <T>(list: T[], key: (x: T) => string | null): Map<string, T[]> => {
  const out = new Map<string, T[]>()
  for (const x of list) {
    const k = key(x)
    if (k != null) out.set(k, [...(out.get(k) ?? []), x])
  }
  return out
}

/**
 * يقابل طلبة سنة بسجلاتهم في سنة أخرى، وكل سجل لطالب واحد: برابط الترحيل، ثم حساب البوابة، ثم الرقم الجامعي،
 * ثم الاسم نفسه في القسم نفسه إن كان وحيداً ومرحلته محتملة. ومن تكرر اسمه يُؤخذ له السجل المتوقع إن دلّ عليه وحده.
 */
function pairRecords(
  students: Student[],
  others: Student[],
  rule: { linked: (s: Student, o: Student) => boolean; possible: (s: Student, o: Student) => boolean; expected?: (s: Student, o: Student) => boolean },
): { pairs: Map<string, Student>; unclear: Set<string> } {
  const pairs = new Map<string, Student>()
  const used = new Set<string>()
  const take = (s: Student, o: Student) => {
    pairs.set(s.id, o)
    used.add(o.id)
  }
  const pass = (find: (s: Student) => Student[]) => {
    for (const s of students) {
      if (pairs.has(s.id)) continue
      const found = find(s).filter((o) => !used.has(o.id))
      if (found.length === 1) take(s, found[0])
    }
  }
  const byLink = group(others, (o) => o.promoted_from ?? null)
  const byId = new Map(others.map((o) => [o.id, o]))
  pass((s) => [...(byLink.get(s.id) ?? []), ...(s.promoted_from && byId.has(s.promoted_from) ? [byId.get(s.promoted_from)!] : [])].filter((o) => rule.linked(s, o)))
  const byAccount = group(others, (o) => o.portal_account_id ?? null)
  pass((s) => (s.portal_account_id ? (byAccount.get(s.portal_account_id) ?? []) : []))
  const byNumber = group(others, numberOf)
  pass((s) => (numberOf(s) ? (byNumber.get(numberOf(s)!) ?? []) : []))

  const nameIn = (x: Student) => `${x.department_id}|${nameKey(x.full_name)}`
  const left = group(
    others.filter((o) => !used.has(o.id)),
    nameIn,
  )
  const seekers = group(
    students.filter((s) => !pairs.has(s.id) && left.has(nameIn(s))),
    nameIn,
  )
  const unclear = new Set<string>()
  for (const [key, list] of seekers) {
    const match = (test: (s: Student, o: Student) => boolean) => {
      const open = list.filter((s) => !pairs.has(s.id))
      const free = left.get(key)!.filter((o) => !used.has(o.id))
      const fits = (s: Student, o: Student) => !otherNumber(s, o) && test(s, o)
      for (const s of open) {
        const mine = free.filter((o) => fits(s, o))
        if (mine.length === 1 && open.filter((x) => fits(x, mine[0])).length === 1) take(s, mine[0])
        else if (mine.length) unclear.add(s.id)
      }
    }
    if (rule.expected) match(rule.expected)
    match(rule.possible)
    for (const s of list) if (pairs.has(s.id)) unclear.delete(s.id)
  }
  return { pairs, unclear }
}

// ---------------------------------------------------------------------
// ما قبل السنة المنتهية: الرسوب المتكرر، والمواد المحملة الباقية
// ---------------------------------------------------------------------

interface History {
  /** سنوات رسوبه قبل السنة المنتهية، الأقدم أولاً */
  failed: string[]
  /** آخر سنة درسها قبلها (التأجيل ليس دراسة) كان راسباً فيها */
  failedLast: boolean
  /** مواد تحميل من سنة أسبق لم يجتزها بعد: «المادة (السنة)» */
  owed: string[]
  /** سنوات تكرر فيها اسمه، فلم يُعرف سجله */
  unclear: string[]
}

/** نتيجة كل طالب في سنة كما في القوائم الرسمية، ومواد المحمل التي لم يجتزها حتى الآن */
function outcomesOf(y: PromotionYear, settings: Settings, departments: Department[]) {
  const input = { subjects: y.subjects, students: y.students, grades: y.grades, settings, departments }
  const groups = buildOfficialGroups(input)
  const results = new Map<string, AnnualOutcome>()
  const owed = new Map<string, string[]>()
  const byId = new Map(y.students.map((s) => [s.id, s]))
  for (const g of groups) {
    for (const kind of LIST_KINDS) for (const x of g.lists[kind]) results.set(x.id, kind)
    if (!g.lists.carry.length) continue
    const subjects = y.subjects.filter((x) => officialKey(x) === g.key)
    const subjectById = new Map(subjects.map((x) => [x.id, x]))
    const carried = g.lists.carry.map((x) => byId.get(x.id)!)
    const ids = new Set(carried.map((s) => s.id))
    // هنا تدخل امتحانات التحميل المعتمدة: ما اجتازه منها لم يعد باقياً عليه
    const grades = y.grades.flatMap((x) => (ids.has(x.student_id) && subjectById.has(x.subject_id) ? (officialGrade(subjectById.get(x.subject_id)!, x) ?? []) : []))
    for (const row of buildClassResults(subjects, carried, grades, settings, 'annual').rows) owed.set(row.student.id, row.summary.finalFailed)
  }
  return { groups, results, owed, input }
}

function historyOf(students: Student[], from: AcademicYear, earlier: PromotionYear[], settings: Settings, departments: Department[]): Map<string, History> {
  const out = new Map(students.map((s) => [s.id, { failed: [], failedLast: false, owed: [], unclear: [] } as History]))
  // آخر سجل معروف لكل طالب، ومعه ما عُرف من رقمه وحسابه: به يُبحث في السنة التي قبلها
  let known = students.map((s) => ({ ...s, own: s.id, start: startOf(from) }))
  const studied = new Set<string>()
  for (const y of [...earlier].sort((a, b) => startOf(b.year) - startOf(a.year))) {
    const start = startOf(y.year)
    const past = outcomesOf(y, settings, departments)
    const startById = new Map(known.map((k) => [k.id, k.start]))
    const { pairs, unclear } = pairRecords(known, y.students, {
      linked: (s, o) => s.promoted_from === o.id,
      // لا يتقدم الطالب أكثر من مرحلة في السنة ولا يتراجع
      possible: (s, o) => s.stage >= o.stage && s.stage - o.stage <= startById.get(s.id)! - start,
    })
    known = known.map((k) => {
      const h = out.get(k.own)!
      if (unclear.has(k.id)) h.unclear.unshift(y.year.label)
      const o = pairs.get(k.id)
      if (!o) return k
      const result = o.status === 'active' ? past.results.get(o.id) : undefined
      if (result === 'fail') h.failed.unshift(y.year.label)
      if (o.status === 'active' && !studied.has(k.own)) {
        studied.add(k.own)
        h.failedLast = result === 'fail'
      }
      h.owed.unshift(...(past.owed.get(o.id) ?? []).map((name) => `${name} (${y.year.label})`))
      return { ...o, student_no: numberOf(o) ?? k.student_no, portal_account_id: o.portal_account_id ?? k.portal_account_id, own: k.own, start }
    })
  }
  return out
}

// ---------------------------------------------------------------------
// الخطة
// ---------------------------------------------------------------------

const listText = (x: string[]) => x.join(' و')
const placeOf = (s: Student) => `${stageLabel(s.stage)}، ${SHIFT_LABEL[s.shift]}`
const OPEN_TEXT: Partial<Record<string, string>> = { none: 'لا درجات معتمدة له', carry: 'ينتظر نتيجة الدور الثاني' }

/** درجة مثبتة ناجحة لمادة وزارية لم يبلغ امتحانها الحد: قرار معلّق في القواعد (القسم 10)، فلا تُعدّ النتيجة محسومة */
function pendingFixed(subject: Subject, g: Grade, settings: Settings): boolean {
  // المستوفاة من سنة سابقة استُوفي شرطها في سنتها
  if (g.final_override == null || g.final_override < settings.pass_mark || subject.final_min == null || g.kept_year) return false
  const second = g.r2_final_practical != null || g.r2_final_theory != null
  return (second ? (g.r2_final_practical ?? 0) + (g.r2_final_theory ?? 0) : (g.final_practical ?? 0) + (g.final_theory ?? 0)) < subject.final_min
}

export function buildPromotionPlan({ from, earlier, target, settings, departments }: PromotionInput): PromotionPlan {
  const { groups, results, input } = outcomesOf(from, settings, departments)
  const { differences } = verifyOfficial({ ...input, years: [from.year] }, toPrinted(groups))
  const history = historyOf(from.students, from.year, earlier, settings, departments)
  const officialOf = new Map(groups.flatMap((g) => LIST_KINDS.flatMap((k) => g.lists[k].map((x) => [x.id, x] as const))))
  const openOf = new Map(groups.flatMap((g) => g.open.map((x) => [x.id, OPEN_TEXT[x.status] ?? 'نتيجته غير مكتملة'] as const)))
  const subjectById = new Map(from.subjects.map((x) => [x.id, x]))
  const withSubjects = new Set(from.subjects.map(officialKey))
  for (const g of from.grades) {
    const subject = subjectById.get(g.subject_id)
    if (!subject || !results.has(g.student_id) || !pendingFixed(subject, g, settings)) continue
    results.delete(g.student_id)
    openOf.set(g.student_id, `درجة مثبتة لمادة وزارية امتحانها أقل من ${subject.final_min}، وحكمها معلّق: ${subject.name}`)
  }
  const deptById = new Map(departments.map((d) => [d.id, d]))

  /** ما تقوله القواعد لو لم يكن مسجلاً في السنة الجديدة */
  const judge = (st: Student, dept: Department): Pick<PlanItem, 'outcome' | 'state' | 'moves' | 'reasons' | 'notes'> => {
    const ask = (outcome: PlanOutcome, moves: Move[], reasons: string[], notes: string[] = []) => ({ outcome, state: 'ask' as const, moves, reasons, notes })
    const h = history.get(st.id)!
    const notes = [
      ...(st.result_withheld ? ['نتيجته محجوبة'] : []),
      ...(h.unclear.length ? [`اسمه مكرر في ${listText(h.unclear)}، فلم يُعرف سجله فيها`] : []),
    ]
    if (st.status === 'withdrawn') return { outcome: 'withdrawn', state: 'withdrawn', moves: [], reasons: [], notes }
    if (st.status === 'postponed') {
      // تأجيله للفصل الثاني وحده (CLAUDE.md القسم 3-و): تُثبَّت له درجات الأول بعد تسجيله
      const mine = new Map(from.grades.filter((g) => g.student_id === st.id).map((g) => [g.subject_id, g]))
      const first = firstTermPassed(from.subjects.filter((x) => officialKey(x) === officialKey(st)), (id) => mine.get(id), settings)
      return ask('postponed', ['stay'], [`مؤجل في ${from.year.label}: يُسجَّل في مرحلته إن عاد إلى الدراسة`], [...(first ? ['اجتاز مواد الفصل الأول كلها: تبقى له درجاتها، ويؤدي الفصل الثاني (المادة 22)'] : []), ...notes])
    }
    const outcome = results.get(st.id)
    if (!outcome) {
      const why = withSubjects.has(officialKey(st)) ? (openOf.get(st.id) ?? 'نتيجته غير مكتملة') : 'لا مواد مسجلة لصفه'
      return { outcome: 'open', state: 'open', moves: [], reasons: [], notes: [why, ...notes] }
    }
    if (outcome === 'fail') {
      const reasons: string[] = []
      const failed = [...h.failed, from.year.label]
      const article = '(المادة 18: ترقين القيد)'
      if (failed.length >= 3) reasons.push(`راسب في ${failed.length} سنوات: ${listText(failed)} ${article}`)
      else if (h.failedLast) {
        const next = Number(failed[0].slice(0, 4)) + 1 === startOf(from.year)
        reasons.push(`راسب في ${next ? 'سنتين متتاليتين' : 'آخر سنتين درسهما'}: ${listText(failed)} ${article}`)
      }
      const away = absentTerms(officialOf.get(st.id)!)
      if (away.length) {
        const whom = st.gender === 'male' ? 'له' : st.gender === 'female' ? 'لها' : 'له/لها'
        reasons.push(`لم تُرصد ${whom} أي درجة في ${away.length === 2 ? 'الفصلين' : `الفصل ${away[0]}`}: تأكد من وضعه الإداري`)
      }
      return reasons.length ? ask(outcome, ['stay'], reasons, notes) : { outcome, state: 'stay', moves: ['stay'], reasons, notes }
    }
    // ناجح أو ناجح بالتحميل
    const owed = h.owed.length ? `بقيت عليه من سنة أسبق: ${h.owed.join('، ')}` : ''
    if (st.stage >= dept.stages) {
      if (outcome === 'carry') return ask(outcome, ['stay'], [`محمل في المرحلة الأخيرة من القسم (${stageShort(dept.stages)})، ولا قاعدة لذلك`, ...(owed ? [owed] : [])], notes)
      return owed ? ask(outcome, ['stay'], [`أنهى المرحلة الأخيرة، و${owed}`], notes) : { outcome, state: 'done', moves: [], reasons: [], notes }
    }
    const total = h.owed.length + (outcome === 'carry' ? Number(officialOf.get(st.id)!.count) : 0)
    if (owed && total > (settings.max_failed_subjects ?? 2)) return ask(outcome, ['next', 'stay'], [`${owed}. ومع ما لم يجتزه في ${from.year.label} يصبح المجموع ${total} مواد، وحد التحميل مادتان`], notes)
    return { outcome, state: 'next', moves: ['next'], reasons: [], notes: owed ? [...notes, owed] : notes }
  }

  const people = from.students.filter((st) => deptById.has(st.department_id))
  const judged = new Map(people.map((st) => [st.id, judge(st, deptById.get(st.department_id)!)]))
  const stageAfter = (st: Student, m: Move) => (m === 'next' ? st.stage + 1 : st.stage)

  const { pairs } = pairRecords(people, target.students, {
    linked: (s, o) => o.promoted_from === s.id,
    expected: (s, o) => o.shift === s.shift && judged.get(s.id)!.moves.some((m) => o.stage === stageAfter(s, m)),
    possible: (s, o) => o.stage === s.stage || o.stage === s.stage + 1,
  })
  const matched = new Set([...pairs.values()].map((o) => o.id))
  // من رُحّل من سجل آخر معروف صاحبه، ولو كان ذلك السجل خارج ما يراه المستخدم
  const free = target.students.filter((o) => !matched.has(o.id) && !o.promoted_from)
  const freeByName = group(free, (o) => nameKey(o.full_name))
  const freeByDept = group(free, (o) => o.department_id)
  // لا يقبل الصف الواحد اسمين متطابقين تماماً: من سُجل فيه، ومن قد ينتقل إليه مع من يعيد مرحلته فيه
  const placeAfter = (st: Student, m: Move) => `${officialKey({ ...st, stage: stageAfter(st, m) })}|${st.full_name}`
  const taken = new Map<string, number>()
  for (const key of [...target.students.map((o) => `${officialKey(o)}|${o.full_name}`), ...people.flatMap((st) => (pairs.has(st.id) ? [] : judged.get(st.id)!.moves.map((m) => placeAfter(st, m))))]) {
    taken.set(key, (taken.get(key) ?? 0) + 1)
  }

  const item = (st: Student): PlanItem => {
    const rule = judged.get(st.id)!
    const record = pairs.get(st.id) ?? null
    if (!record) {
      const base = { ...rule, student: st, record, promoted: false }
      if (!rule.moves.length) return { ...base, similar: [] }
      const same = (freeByName.get(nameKey(st.full_name)) ?? []).filter((o) => !otherNumber(st, o))
      const near = (freeByDept.get(st.department_id) ?? []).filter(
        (o) => (o.stage === st.stage || o.stage === st.stage + 1) && !otherNumber(st, o) && !sameName(st, o) && nearName(st.full_name, o.full_name),
      )
      const reasons = [
        ...same.map((o) => `في السنة الجديدة الاسم نفسه ${o.department_id === st.department_id ? '' : `في قسم ${deptById.get(o.department_id)?.name ?? 'آخر'} `}(${placeOf(o)})`),
        ...near.map((o) => `في السنة الجديدة اسم قريب: «${o.full_name}» (${placeOf(o)})`),
      ]
      const moves = rule.moves.filter((m) => taken.get(placeAfter(st, m)) === 1)
      if (moves.length < rule.moves.length) reasons.push('في صفه الجديد طالب آخر بالاسم نفسه: ميّز الاسم أولاً بإضافة اسم الجد أو اللقب')
      if (!reasons.length) return { ...base, similar: [] }
      return { ...base, state: 'ask', moves, reasons: [...rule.reasons, ...reasons], similar: [...same, ...near] }
    }

    // سُجل فحُسم أمره: يبقى سبب السؤال ملاحظة
    const notes = [...(rule.outcome === 'postponed' ? [`مؤجل في ${from.year.label}`] : rule.reasons), ...rule.notes]
    if (record.shift !== st.shift) notes.push(`مسجل في ${SHIFT_LONG[record.shift]}`)
    if (record.status !== 'active') notes.push(`حالته في السنة الجديدة: ${STUDENT_STATUS_LABEL[record.status]}`)
    const base = { student: st, outcome: rule.outcome, moves: [], similar: [], record, promoted: record.promoted_from === st.id }
    if (rule.outcome === 'open') return { ...base, state: 'registered', reasons: [], notes: ['مسجل قبل أن تُحسم نتيجته', ...notes] }
    // قسم آخر: لا تُقاس مرحلته بنتيجته في قسمه السابق
    if (record.department_id !== st.department_id) return { ...base, state: 'registered', reasons: [], notes: [...notes, `مسجل في قسم ${deptById.get(record.department_id)?.name ?? 'آخر'}`] }
    if (rule.moves.some((m) => stageAfter(st, m) === record.stage)) return { ...base, state: 'registered', reasons: [], notes }
    const said = rule.state === 'done' || (rule.outcome === 'pass' && st.stage >= deptById.get(st.department_id)!.stages) ? 'أنهى المرحلة الأخيرة' : OUTCOME_LABEL[rule.outcome]
    const where = record.stage === st.stage && rule.moves.includes('next') ? `مسجل في ${stageLabel(record.stage)} نفسها` : `مسجل في ${stageLabel(record.stage)}`
    return { ...base, state: 'conflict', reasons: [`${said} في ${from.year.label}، و${where}`], notes }
  }

  const order = new Map([...departments].sort((a, b) => a.sort - b.sort).map((d, i) => [d.id, i]))
  const classes = [...group(people, officialKey)].map(([key, list]): PlanClass => {
    const { department_id, stage, shift } = list[0]
    return { key, department: deptById.get(department_id)!, stage, shift, items: [...list].sort((a, b) => a.seq - b.seq).map(item) }
  })
  classes.sort(
    (a, b) => order.get(a.department.id)! - order.get(b.department.id)! || a.stage - b.stage || (a.shift === b.shift ? 0 : a.shift === 'morning' ? -1 : 1),
  )
  return { classes, unmatched: free.filter((o) => o.stage > 1), differences }
}

/** ما تحسمه القواعد: يُؤشَّر مسبقاً. ومن ينتظر القرار لا يُختار له شيء */
export const defaultMove = (x: Pick<PlanItem, 'state'>): Move | null => (x.state === 'next' || x.state === 'stay' ? x.state : null)

/** ما اختاره المستخدم بصيغة التنفيذ: المؤشرون، ومن قرر لهم. واختيار لا يجوز لصاحبه لا يُرسل */
export function promotionRows(plan: Pick<PromotionPlan, 'classes'>, choices: Record<string, Move | undefined>, unticked: ReadonlySet<string>): PromotionRow[] {
  return plan.classes.flatMap((c) =>
    c.items.flatMap((x): PromotionRow[] => {
      const move = x.state === 'ask' ? choices[x.student.id] : unticked.has(x.student.id) ? null : defaultMove(x)
      if (!move || !x.moves.includes(move) || x.outcome === 'open' || x.outcome === 'withdrawn') return []
      return [{ id: x.student.id, result: x.outcome, move, reason: x.state === 'ask' ? x.reasons.join('؛ ') : null }]
    }),
  )
}

export interface TargetClass {
  department: Department
  stage: number
  shift: Shift
  /** منتقلون إليه من المرحلة السابقة */
  movers: number
  /** يعيدون مرحلته */
  repeaters: number
  /** مسجلون فيه من قبل */
  present: number
}

const byClass = (a: TargetClass, b: TargetClass) =>
  a.department.sort - b.department.sort || a.stage - b.stage || (a.shift === b.shift ? 0 : a.shift === 'morning' ? -1 : 1)

/** ما سيُضاف إلى كل صف في السنة الجديدة، للتأكيد قبل التنفيذ */
export function targetClasses(plan: Pick<PromotionPlan, 'classes'>, rows: PromotionRow[], present: Student[]): TargetClass[] {
  const moves = new Map(rows.map((r) => [r.id, r.move]))
  const out = new Map<string, TargetClass>()
  for (const c of plan.classes) {
    for (const { student: st } of c.items) {
      const move = moves.get(st.id)
      if (!move) continue
      const stage = move === 'next' ? c.stage + 1 : c.stage
      const key = officialKey({ ...st, stage })
      const x = out.get(key) ?? { department: c.department, stage, shift: c.shift, movers: 0, repeaters: 0, present: present.filter((o) => officialKey(o) === key).length }
      x[move === 'next' ? 'movers' : 'repeaters']++
      out.set(key, x)
    }
  }
  return [...out.values()].sort(byClass)
}

export function countStates(items: Pick<PlanItem, 'state'>[]): Record<PlanState, number> {
  const out: Record<PlanState, number> = { next: 0, stay: 0, ask: 0, done: 0, open: 0, withdrawn: 0, registered: 0, conflict: 0 }
  for (const x of items) out[x.state]++
  return out
}
