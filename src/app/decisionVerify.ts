// التحقق قبل طباعة قائمة درجات القرار (CLAUDE.md القسم 7 البند 7): تُعاد كل درجة ونتيجة من الدرجات الخام وتُقارن بما ظهر في الصفحات.
// تكرار القواعد هنا مقصود: لا تستورد هذه الوحدة شيئاً من lib/calc.ts ولا من lib/decisions.ts ولا من بناء القوائم.
import type { AcademicYear, DecisionGrant, Grade, MarkDecision, Settings, Student, Subject } from '../lib/types'
import { outcomeOf } from './officialVerify'

export interface PrintedDecisionLine {
  subject: string
  term: string
  before: string
  marks: string
  after: string
}
export interface PrintedDecisionStudent {
  id: string
  no: string
  name: string
  lines: PrintedDecisionLine[]
  used: string
  from: string
  to: string
}
export interface PrintedDecisionGroup {
  key: string
  students: string
  subjects: string
  marks: string
  rows: PrintedDecisionStudent[]
}
export interface PrintedDecision {
  groups: PrintedDecisionGroup[]
  summary: { key: string; students: string; subjects: string; marks: string; effects: string[] }[]
}

export interface DecisionVerifyInput {
  decision: MarkDecision
  decisions: MarkDecision[]
  grants: DecisionGrant[]
  /** ما في الصفحات: المقترح أو المعتمد، ضمن النطاق المعروض */
  state: 'proposed' | 'approved'
  inScope: (x: { department_id: string; stage: number; shift: string }) => boolean
  subjects: Subject[]
  students: Student[]
  grades: Grade[]
  settings: Settings
  years: AcademicYear[]
}

const PASS = 50
const MINISTERIAL_EXAM = 30
const clean = (s: string) => s.replace(/[\s\u00a0\u200e\u200f\u2066-\u2069]+/g, ' ').trim()
const classOf = (x: { department_id: string; stage: number; shift: string }) => `${x.department_id}|${x.stage}|${x.shift}`
const whole = (x: number) => Math.floor(x + 0.5 + 1e-9)

/** المجموع بلا أي قرار، من الدرجات الخام؛ null إن نقص جزء أو كانت له حالة خاصة */
function bareTotal(s: Subject, g: Grade | undefined, round: 1 | 2): { total: number; exam: number } | null {
  if (!g || (round === 1 ? g.special : g.r2_special)) return null
  const parts: [number, number | null | undefined][] = [
    [s.coursework_max - s.cw_practical_max, g.cw_theory],
    [s.cw_practical_max, g.cw_practical],
  ]
  const exam: [number, number | null | undefined][] = [
    [s.practical_max, round === 1 ? g.final_practical : g.r2_final_practical],
    [s.final_max, round === 1 ? g.final_theory : g.r2_final_theory],
  ]
  if ([...parts, ...exam].some(([max, v]) => max > 0 && v == null)) return null
  const sum = (l: typeof parts) => l.reduce((a, [max, v]) => a + (max > 0 ? v! : 0), 0)
  return { total: whole(sum(parts) + sum(exam)), exam: sum(exam) }
}

/** راسب في الدور الأول ولا دور ثانياً له (القسم 3-ب)، باحتساب مستقل */
function lostRound1(all: ReturnType<typeof outcomeOf>[], year: AcademicYear | undefined): boolean {
  if (!year || Number(year.label.slice(0, 4)) < 2026) return false
  const away = all.some((r) => r.first === 'absent')
  const lost = all.filter((r) => r.first === 'absent' || r.first === 'failed').length
  return (away && !year.allow_r2_absent) || (2 * lost > all.length + (all.length % 2) && !year.allow_r2_over_half)
}

/** النتيجة السنوية بكلمة واحدة، باحتساب مستقل */
function wordOf(subs: Subject[], grades: Map<string, Grade>, settings: Settings, year: AcademicYear | undefined, stage: number): string {
  if (!subs.some((x) => x.term === 1) || !subs.some((x) => x.term === 2)) return 'لم تكتمل'
  const all = subs.map((s) => outcomeOf(s, grades.get(s.id), settings))
  if (all.some((r) => r.state === 'open' && (r.why === 'unapproved' || r.why === 'missing'))) return 'لم تكتمل'
  if (lostRound1(all, year)) return 'راسب'
  const failed = all.filter((r) => r.state === 'fail').length
  if (all.some((r) => r.state === 'open')) return stage <= 3 && failed > 2 ? 'راسب' : 'مكمل'
  return failed === 0 ? 'ناجح' : failed <= 2 && stage <= 3 ? 'ناجح بالتحميل' : 'راسب'
}

/** ما اختلف بين المطبوع وإعادة الاحتساب؛ يجب أن يكون فارغاً */
export function verifyDecision(v: DecisionVerifyInput, printed: PrintedDecision): string[] {
  const out: string[] = []
  const { decision: d } = v
  const field = d.round === 1 ? 'decision' : 'r2_decision'
  const subjectById = new Map(v.subjects.map((x) => [x.id, x]))
  const studentById = new Map(v.students.map((x) => [x.id, x]))
  const gradesOf = new Map<string, Grade[]>()
  for (const g of v.grades) gradesOf.set(g.student_id, [...(gradesOf.get(g.student_id) ?? []), g])
  const mine = v.grants.filter((g) => {
    const st = studentById.get(g.student_id)
    return g.decision_id === d.id && !!g.approved_at === (v.state === 'approved') && st && v.inScope(st)
  })
  // الحد مع ما أُشّر جمعه من قرارات سابقة
  const chain: MarkDecision[] = []
  for (let at: MarkDecision | undefined = d; at && !chain.includes(at); at = v.decisions.find((x) => x.id === at!.adds_to)) chain.push(at)
  const cap = chain.reduce((a, x) => a + x.marks, 0)

  const seen = new Map<string, { group: PrintedDecisionGroup; row: PrintedDecisionStudent }[]>()
  for (const group of printed.groups) for (const row of group.rows) seen.set(row.id, [...(seen.get(row.id) ?? []), { group, row }])
  const wanted = new Map<string, DecisionGrant[]>()
  for (const g of mine) wanted.set(g.student_id, [...(wanted.get(g.student_id) ?? []), g])

  for (const [id, grants] of wanted) {
    const st = studentById.get(id)!
    const name = clean(st.full_name)
    const hits = seen.get(id) ?? []
    if (hits.length !== 1) {
      out.push(`${name}: ${hits.length ? `ظهر ${hits.length} مرات` : 'لم يظهر في القائمة'}`)
      continue
    }
    const { group, row } = hits[0]
    const check = (what: string, got: string, want: string) => clean(got) !== want && out.push(`${name}: ${what} «${clean(got)}» والصحيح «${want}»`)
    check('الاسم', row.name, name)
    if (group.key !== classOf(st)) out.push(`${name}: ظهر في صف غير صفه`)
    const raw = new Map((gradesOf.get(id) ?? []).map((g) => [g.subject_id, g]))
    const got = row.lines.map((l) => clean(`${l.subject}|${l.term}|${l.before}|${l.marks}|${l.after}`))
    if (row.lines.length !== grants.length) out.push(`${name}: عدد المواد ${row.lines.length} والصحيح ${grants.length}`)
    for (const g of grants) {
      const s = subjectById.get(g.subject_id)
      if (!s) {
        out.push(`${name}: مادة غير موجودة`)
        continue
      }
      const label = clean(s.name)
      const bare = bareTotal(s, raw.get(s.id), d.round)
      if (!bare) {
        out.push(`${name} — ${label}: لا درجة لها في الدور ${d.round === 1 ? 'الأول' : 'الثاني'}`)
        continue
      }
      if (s.status !== 'approved' || (d.round === 2 && s.r2_status !== 'approved')) out.push(`${name} — ${label}: قائمتها غير معتمدة`)
      if (bare.total >= PASS) out.push(`${name} — ${label}: مجتازة بلا قرار (${bare.total})`)
      if (bare.total + g.marks !== PASS) out.push(`${name} — ${label}: ${bare.total} + ${g.marks} لا يساوي ${PASS}`)
      if ((s.ministerial || s.final_min != null) && bare.exam < MINISTERIAL_EXAM) out.push(`${name} — ${label}: الامتحان التقويمي ${bare.exam} أقل من ${MINISTERIAL_EXAM}`)
      if (d.basis === 'subject' && g.marks > cap) out.push(`${name} — ${label}: ${g.marks} أكثر من الحد ${cap}`)
      const written = raw.get(s.id)?.[field] ?? 0
      if (written !== (v.state === 'approved' ? g.marks : 0)) out.push(`${name} — ${label}: درجة القرار في السجل ${written}`)
      const line = clean(`${label}|${s.term === 1 ? 'الأول' : 'الثاني'}|${bare.total}|${g.marks}|${PASS}`)
      if (!got.includes(line)) out.push(`${name} — ${label}: السطر المطبوع لا يطابق ${bare.total} + ${g.marks} = ${PASS}`)
    }
    const total = (d.basis === 'subject' ? grants : v.grants.filter((g) => g.student_id === id && chain.some((x) => x.id === g.decision_id))).reduce((a, g) => a + g.marks, 0)
    check('المستخدم', row.used, String(total))
    if (d.basis === 'student' && total > cap) out.push(`${name}: استخدم ${total} والحد ${cap}`)
    // النتيجة قبل القرار وبعده
    const subs = v.subjects.filter((x) => x.year_id === d.year_id && classOf(x) === classOf(st))
    const turned = new Map([...raw].map(([k, g]) => [k, grants.some((x) => x.subject_id === k) ? { ...g, [field]: v.state === 'approved' ? null : grants.find((x) => x.subject_id === k)!.marks } : g]))
    const year = v.years.find((y) => y.id === d.year_id)
    const [now, other] = [wordOf(subs, raw, v.settings, year, st.stage), wordOf(subs, turned, v.settings, year, st.stage)]
    check('النتيجة قبل القرار', row.from, v.state === 'approved' ? other : now)
    check('النتيجة بعد القرار', row.to, v.state === 'approved' ? now : other)
    if (d.round === 2 && lostRound1(subs.map((s) => outcomeOf(s, raw.get(s.id), v.settings)), year)) out.push(`${name}: راسب في الدور الأول ولا دور ثانياً له، فلا يشمله قرار الدور الثاني`)
    // شرط الكتاب يُفحص قبل الاعتماد؛ وبعده قد تتغير النتيجة بمواد أخرى
    if (d.only_change && v.state === 'proposed' && now === other) out.push(`${name}: يشترط الكتاب تغيّر النتيجة، ولا تتغير نتيجته`)
  }
  for (const [id, hits] of seen) if (!wanted.has(id)) out.push(`${clean(hits[0].row.name)}: ظهر وليست له درجات في هذه القائمة`)

  // الأعداد: رأس كل صف = أسطره، والخلاصة = الرؤوس، والمجموع = مجموع الصفوف
  const sum = (rows: PrintedDecisionStudent[]) => ({
    students: rows.length,
    subjects: rows.reduce((a, r) => a + r.lines.length, 0),
    marks: rows.reduce((a, r) => a + r.lines.reduce((b, l) => b + Number(l.marks), 0), 0),
  })
  const differs = (x: { students: string; subjects: string; marks: string }, w: ReturnType<typeof sum>) => Number(x.students) !== w.students || Number(x.subjects) !== w.subjects || Number(x.marks) !== w.marks
  for (const g of printed.groups) {
    if (differs(g, sum(g.rows))) out.push(`رأس القائمة ${g.key}: الأعداد لا تساوي أسطره`)
    if (g.rows.some((r, i) => r.no !== String(i + 1))) out.push(`رأس القائمة ${g.key}: التسلسل غير متصل`)
  }
  for (const r of printed.summary) {
    const rows = r.key === 'total' ? printed.groups.flatMap((g) => g.rows) : printed.groups.filter((g) => g.key === r.key).flatMap((g) => g.rows)
    if (differs(r, sum(rows))) out.push('الخلاصة: صف لا يطابق القوائم')
    if (r.effects.length && r.effects.reduce((a, x) => a + Number(x), 0) !== rows.length) out.push('الخلاصة: مجموع أعمدة الأثر لا يساوي عدد الطلبة')
  }
  if (printed.summary.filter((r) => r.key !== 'total').length !== printed.groups.length || (printed.groups.length > 0 && !printed.summary.some((r) => r.key === 'total'))) out.push('الخلاصة ناقصة')
  return out
}
