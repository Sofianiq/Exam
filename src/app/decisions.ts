// قوائم درجات القرار (CLAUDE.md القسم 3-ج): من يمكن أن يستفيد وكيف تتغير نتيجته، وما ينتظر المصادقة، وما اعتُمد، ومن لا يشمله ولماذا.
// قواعد القرار في lib/decisions.ts، والنتيجة من محرك النتائج وحده (buildStudentReport). دوال نقية تُختبر بمعزل عن الواجهة.
import type { StudentSummary } from '../lib/calc'
import { stripCarried } from '../lib/carried'
import { capOf, distribute, grantError, ifBarred, leftFor, needText, subjectNeed, usedOf, withGrants, withoutGrants, type SubjectNeed } from '../lib/decisions'
import { fmtNum } from '../lib/format'
import { barredFromRound2 } from '../lib/round1'
import type { DecisionGrant, Department, Grade, GrantInput, MarkDecision, Settings, Student, Subject } from '../lib/types'
import { byName } from './official'
import { buildStudentReport } from './results'

/** أثر القرار في نتيجة الطالب، من الأهم */
export type Benefit = 'pass' | 'carry' | 'round2' | 'fewer' | 'open'
export const BENEFITS: Benefit[] = ['pass', 'carry', 'round2', 'fewer', 'open']
export const BENEFIT_LABEL: Record<Benefit, string> = {
  pass: 'يصبح ناجحاً',
  carry: 'يعبر بالتحميل',
  round2: 'يحق له الدور الثاني',
  fewer: 'تقل مواده غير المجتازة',
  open: 'سنته لم تكتمل',
}

/** النتيجة بكلمة واحدة، كما في قائمة القرار المطبوعة */
export const resultWord = (s: Pick<StudentSummary, 'status'>) =>
  ({ pass: 'ناجح', pass_r2: 'ناجح', pass_carry: 'ناجح بالتحميل', carry: 'مكمل', fail: 'راسب', incomplete: 'لم تكتمل', none: 'لم تكتمل' })[s.status]

export function benefitOf(from: StudentSummary, to: StudentSummary): Benefit {
  const passed = (s: StudentSummary) => s.status === 'pass' || s.status === 'pass_r2'
  if (to.status === 'incomplete' || to.status === 'none') return 'open'
  if (passed(to) && !passed(from)) return 'pass'
  if (to.status === 'pass_carry' && from.status !== 'pass_carry') return 'carry'
  if (to.status === 'carry' && from.status === 'fail') return 'round2'
  return 'fewer'
}

export interface DecisionLine {
  subject: Subject
  before: number
  marks: number
  after: number
  grant?: DecisionGrant
  /** تغيّر ما يمنع اعتمادها بعد إعداد القائمة */
  problem?: string | null
}

export interface DecisionRow {
  student: Student
  lines: DecisionLine[]
  /** درجات هذه الأسطر */
  used: number
  /** ما استخدمه من الحد نفسه في أسطر أخرى (قرار يُجمع معه، أو مواد اعتُمدت من قبل) */
  usedBefore: number
  cap: number
  from: StudentSummary
  to: StudentSummary
  benefit: Benefit
  /** بقية المواد التي يمكن إيصالها إلى 50 ولم يسعها الحد، وما لا يشمله القرار من مواده غير المجتازة */
  rest: { subject: Subject; need: SubjectNeed; text: string }[]
}

export interface DecisionBoard {
  candidates: DecisionRow[]
  proposed: DecisionRow[]
  approved: DecisionRow[]
  /** لم يجتازوا مادة أو أكثر ولا يستفيدون من القرار، مع سبب كل مادة */
  excluded: Omit<DecisionRow, 'lines' | 'used' | 'to' | 'benefit'>[]
}

export interface BoardInput {
  decision: MarkDecision
  decisions: MarkDecision[]
  grants: DecisionGrant[]
  subjects: Subject[]
  students: Student[]
  grades: Grade[]
  settings: Settings
  departments: Pick<Department, 'id' | 'sort'>[]
}

const classOf = (x: { department_id: string; stage: number; shift: string }) => `${x.department_id}|${x.stage}|${x.shift}`
/** ما لا يُذكر بين المواد غير المشمولة: المجتازة (ولو بقرار)، وما لم تُعتمد قائمته بعد */
const SILENT = new Set(['passed', 'granted', 'unapproved'])
const lacking = (before: number, need: number): SubjectNeed => ({ before, need, block: null, special: null, exam: null })

/** ما يحتاجه حساب كل طالب: مواده ودرجاته، بلا امتحانات التحميل اللاحقة. barred = لا دور ثانياً له، والقرار للدور الثاني */
export function studentData({ subjects, students, grades, decision, settings }: Pick<BoardInput, 'subjects' | 'students' | 'grades' | 'decision' | 'settings'>) {
  const barred = decision.round === 2 ? barredFromRound2(subjects, students, grades, settings) : null
  const byClass = new Map<string, Subject[]>()
  for (const x of [...subjects].sort((a, b) => a.term - b.term || a.sort - b.sort)) if (x.year_id === decision.year_id) byClass.set(classOf(x), [...(byClass.get(classOf(x)) ?? []), x])
  const byStudent = new Map<string, Grade[]>()
  for (const g of stripCarried(grades)) {
    const list = byStudent.get(g.student_id)
    if (list) list.push(g)
    else byStudent.set(g.student_id, [g])
  }
  return students
    .filter((st) => st.year_id === decision.year_id && st.status === 'active' && (!decision.stages || decision.stages.includes(st.stage)))
    .map((student) => ({ student, subjects: byClass.get(classOf(student)) ?? [], grades: byStudent.get(student.id) ?? [], barred: !!barred?.has(student.id) }))
}
type StudentData = ReturnType<typeof studentData>[number]

/** مواد الطالب التي ينقصها شيء لتبلغ 50 في دور القرار، وما لا يشمله منها وسببه */
function needsOf(d: StudentData, decision: MarkDecision, settings: Settings) {
  const open: { subject: Subject; before: number; need: number }[] = []
  const blocked: { subject: Subject; need: SubjectNeed }[] = []
  for (const subject of d.subjects) {
    const need = ifBarred(subjectNeed(subject, d.grades.find((g) => g.subject_id === subject.id), decision, settings), d.barred)
    if (need.need != null) open.push({ subject, before: need.before!, need: need.need })
    else blocked.push({ subject, need })
  }
  return { open, blocked }
}

/** نتيجة الطالب السنوية من القوائم المعتمدة وحدها */
const resultOf = (d: StudentData, grades: Grade[], settings: Settings) => buildStudentReport(d.subjects, grades, d.student.id, settings, true).annual

/** ما اختارته اللجنة لطالب بدل التوزيع المقترح: معرّفات المواد */
export type Picks = ReadonlyMap<string, ReadonlySet<string>>

export function buildDecisionBoard(input: BoardInput, picks?: Picks): DecisionBoard {
  const { decision: d, decisions, grants, settings, departments } = input
  const order = new Map(departments.map((x) => [x.id, x.sort]))
  const cap = capOf(d, decisions)
  const board: DecisionBoard = { candidates: [], proposed: [], approved: [], excluded: [] }
  const byStudent = new Map<string, DecisionGrant[]>()
  for (const g of grants) byStudent.set(g.student_id, [...(byStudent.get(g.student_id) ?? []), g])

  for (const data of studentData(input)) {
    const { student, grades } = data
    const own = byStudent.get(student.id) ?? []
    const mine = own.filter((g) => g.decision_id === d.id)
    const { open, blocked } = needsOf(data, d, settings)
    const left = leftFor(d, decisions, own, student.id)
    // مادة مقترحة بقرار (هذا أو غيره) تنتظر المصادقة فلا تُرشَّح ثانية
    const waiting = new Set(own.filter((g) => !g.approved_at && g.round === d.round).map((g) => g.subject_id))
    const free = open.filter((x) => !waiting.has(x.subject.id))
    const now = mine.length || free.length || blocked.some((x) => !SILENT.has(x.need.block!)) ? resultOf(data, grades, settings) : null
    if (!now) continue
    const subjectOf = (id: string) => data.subjects.find((s) => s.id === id)

    const rowOf = (lines: DecisionLine[], from: StudentSummary, to: StudentSummary, rest: DecisionRow['rest']): DecisionRow => {
      const used = lines.reduce((a, x) => a + x.marks, 0)
      const subjectsOfRow = new Set(lines.map((x) => x.subject.id))
      return {
        student,
        lines,
        used,
        usedBefore: d.basis === 'student' ? usedOf(d, decisions, own.filter((g) => !(g.decision_id === d.id && subjectsOfRow.has(g.subject_id))), student.id) : 0,
        cap,
        from,
        to,
        benefit: benefitOf(from, to),
        rest,
      }
    }
    const restOf = (taken: Set<string>, remains: number): DecisionRow['rest'] => [
      ...free.filter((x) => !taken.has(x.subject.id)).map((x) => ({ subject: x.subject, need: lacking(x.before, x.need), text: needText(lacking(x.before, x.need), x.subject, remains) })),
      ...blocked.filter((x) => !SILENT.has(x.need.block!) && !taken.has(x.subject.id)).map((x) => ({ subject: x.subject, need: x.need, text: needText(x.need, x.subject, remains) })),
    ]

    for (const state of ['proposed', 'approved'] as const) {
      const list = mine.filter((g) => !!g.approved_at === (state === 'approved') && subjectOf(g.subject_id))
      if (!list.length) continue
      const lines = list
        .map<DecisionLine>((g) => {
          const subject = subjectOf(g.subject_id)!
          const grade = grades.find((x) => x.subject_id === g.subject_id)
          const problem =
            state === 'approved'
              ? data.barred
                ? 'راسب في الدور الأول ولا دور ثانياً له'
                : approvedProblem(d, g, subject, grade, settings)
              : grantError({ decision: d, all: decisions, grants: own.filter((x) => x !== g), subject, student, grade, item: g, settings, barred: data.barred })?.replace(`${student.full_name} — ${subject.name}: `, '')
          return { subject, before: g.before, marks: g.marks, after: g.after, grant: g, problem }
        })
        .sort((a, b) => a.subject.term - b.subject.term || a.subject.sort - b.subject.sort)
      const taken = new Set(lines.map((x) => x.subject.id))
      const from = state === 'approved' ? resultOf(data, withoutGrants(grades, list), settings) : now
      const to = state === 'approved' ? now : resultOf(data, withGrants(grades, lines.filter((x) => !x.problem).map((x) => x.grant!)), settings)
      board[state].push(rowOf(lines, from, to, restOf(taken, left)))
    }

    const picked = picks?.get(student.id)
    const chosen = picked ? distribute(free.filter((x) => picked.has(x.subject.id)), left, d.basis) : distribute(free, left, d.basis)
    const lines = chosen
      .map<DecisionLine>((x) => ({ subject: x.subject, before: x.before, marks: x.need, after: settings.pass_mark }))
      .sort((a, b) => a.subject.term - b.subject.term || a.subject.sort - b.subject.sort)
    if (lines.length) {
      const items = lines.map((x) => ({ subject_id: x.subject.id, student_id: student.id, marks: x.marks, before: x.before, round: d.round }))
      const pending = own.filter((g) => !g.approved_at)
      const row = rowOf(lines, now, resultOf(data, withGrants(grades, [...pending, ...items]), settings), restOf(new Set(lines.map((x) => x.subject.id)), left - (d.basis === 'student' ? lines.reduce((a, x) => a + x.marks, 0) : 0)))
      // الكتاب يشترط تغيّر النتيجة: لا يكفي أن يقل عدد المواد، ولا يُحكم قبل اكتمال السنة
      if (!d.only_change || (row.benefit !== 'fewer' && row.benefit !== 'open')) {
        board.candidates.push(row)
        continue
      }
      const why = row.benefit === 'open' ? 'نتيجته السنوية لم تكتمل' : 'لا تتغير نتيجته'
      board.excluded.push({ student, usedBefore: row.usedBefore, cap, from: now, rest: [...row.lines.map((x) => ({ subject: x.subject, need: lacking(x.before, x.marks), text: why })), ...row.rest] })
      continue
    }
    if (mine.length) continue
    const rest = restOf(new Set(waiting), left)
    if (rest.length) board.excluded.push({ student, usedBefore: d.basis === 'student' ? usedOf(d, decisions, own, student.id) : 0, cap, from: now, rest })
  }

  const sort = <T extends { student: Student }>(list: T[]) =>
    list.sort(
      (a, b) =>
        (order.get(a.student.department_id) ?? 0) - (order.get(b.student.department_id) ?? 0) ||
        a.student.stage - b.student.stage ||
        (a.student.shift === b.student.shift ? 0 : a.student.shift === 'morning' ? -1 : 1) ||
        byName({ name: a.student.full_name, id: a.student.id }, { name: b.student.full_name, id: b.student.id }),
    )
  sort(board.candidates)
  sort(board.proposed)
  sort(board.approved)
  sort(board.excluded)
  return board
}

/** درجة معتمدة لم تعد كما اعتُمدت (تغيّر توزيع المادة أو أُعيدت قائمتها) */
export function approvedProblem(d: Pick<MarkDecision, 'round' | 'scope'>, g: DecisionGrant, subject: Subject, grade: Grade | undefined, settings: Settings): string | null {
  const now = grade && (g.round === 2 ? grade.r2_decision : grade.decision)
  if ((now ?? 0) !== g.marks) return `درجة القرار المسجلة ${fmtNum(now ?? 0)} لا ${g.marks}`
  const bare = subjectNeed(subject, withoutGrants([grade!], [g])[0], { round: d.round, scope: 'all' }, settings)
  // القائمة أُعيدت للتعديل: درجتها قائمة، وتظهر من جديد بعد اعتمادها
  if (bare.block === 'unapproved' || bare.block === 'waiting_r2') return null
  if (bare.need !== g.marks) return bare.block ? needText(bare, subject, g.marks) : `الدرجة قبل القرار ${fmtNum(bare.before)} لا ${g.before}`
  return null
}

/** ما يُرسل للحفظ من أسطر المرشحين */
export const grantItems = (rows: DecisionRow[]): GrantInput[] => rows.flatMap((r) => r.lines.map((x) => ({ subject_id: x.subject.id, student_id: r.student.id, marks: x.marks, before: x.before })))

export interface DecisionStats {
  students: number
  subjects: number
  marks: number
  byBenefit: Record<Benefit, number>
  /** لكل صف: القسم ← المرحلة ← الدراسة */
  classes: { key: string; student: Student; students: number; subjects: number; marks: number; byBenefit: Record<Benefit, number> }[]
  /** كم طالباً استخدم كل عدد من الدرجات */
  byMarks: { marks: number; students: number }[]
  /** المواد الأكثر استفادة */
  topSubjects: { name: string; student: Student; students: number; marks: number }[]
}

const zero = (): Record<Benefit, number> => ({ pass: 0, carry: 0, round2: 0, fewer: 0, open: 0 })

export function decisionStats(rows: DecisionRow[]): DecisionStats {
  const out: DecisionStats = { students: rows.length, subjects: 0, marks: 0, byBenefit: zero(), classes: [], byMarks: [], topSubjects: [] }
  const classes = new Map<string, DecisionStats['classes'][number]>()
  const marks = new Map<number, number>()
  const subjects = new Map<string, DecisionStats['topSubjects'][number]>()
  for (const r of rows) {
    out.subjects += r.lines.length
    out.marks += r.used
    out.byBenefit[r.benefit]++
    marks.set(r.used, (marks.get(r.used) ?? 0) + 1)
    const key = classOf(r.student)
    const c = classes.get(key) ?? { key, student: r.student, students: 0, subjects: 0, marks: 0, byBenefit: zero() }
    c.students++
    c.subjects += r.lines.length
    c.marks += r.used
    c.byBenefit[r.benefit]++
    classes.set(key, c)
    for (const x of r.lines) {
      const t = subjects.get(x.subject.id) ?? { name: x.subject.name, student: r.student, students: 0, marks: 0 }
      t.students++
      t.marks += x.marks
      subjects.set(x.subject.id, t)
    }
  }
  out.classes = [...classes.values()]
  out.byMarks = [...marks].map(([m, students]) => ({ marks: m, students })).sort((a, b) => a.marks - b.marks)
  out.topSubjects = [...subjects.values()].sort((a, b) => b.students - a.students || b.marks - a.marks || a.name.localeCompare(b.name, 'ar'))
  return out
}

export interface Impact {
  marks: number
  students: number
  subjects: number
  used: number
}

/** كم طالباً ومادة ينجحهما كل حد من 1 إلى max؟ (قبل تثبيت درجات القرار). لا يُحتسب فيه شرط تغيّر النتيجة */
export function impactByMarks(input: BoardInput, max: number): Impact[] {
  const { decision: d, decisions, grants, settings } = input
  const others = decisions.filter((x) => x.id !== d.id)
  const needs = studentData(input).flatMap((data) => {
    const own = grants.filter((g) => g.student_id === data.student.id)
    const taken = new Set(own.filter((g) => g.round === d.round).map((g) => g.subject_id))
    const open = needsOf(data, d, settings).open.filter((x) => !taken.has(x.subject.id))
    return open.length ? [{ id: data.student.id, open, own }] : []
  })
  return Array.from({ length: max }, (_, i) => {
    const at = { ...d, marks: i + 1 }
    const all = [...others, at]
    const out: Impact = { marks: i + 1, students: 0, subjects: 0, used: 0 }
    for (const x of needs) {
      const got = distribute(x.open, leftFor(at, all, x.own, x.id), d.basis)
      if (!got.length) continue
      out.students++
      out.subjects += got.length
      out.used += got.reduce((a, y) => a + y.need, 0)
    }
    return out
  })
}
