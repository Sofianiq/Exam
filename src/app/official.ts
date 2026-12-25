// القوائم الرسمية للطلبة (ناجح / ناجح بالتحميل / راسب) وفق CLAUDE.md الأقسام 3 و5 و12.
// الحالة تأتي من محرك النتائج وحده (buildClassResults)، وما هنا ترتيب وصياغة فقط.
// ما تعيده الدوال نصوص جاهزة للعرض: تطبعها الصفحة كما هي، ثم يقرأها المدقّق المستقل (officialVerify.ts) من الصفحة نفسها.
import type { ResultStatus } from '../lib/calc'
import { fmtNum } from '../lib/format'
import { SHIFT_LONG, SPECIAL_LABEL, stageLabel } from '../lib/labels'
import { collapseSpaces } from '../lib/parse'
import type { Department, Grade, Settings, Shift, Student, Subject, Term } from '../lib/types'
import { buildClassResults, noMarks, officialGrade, type StudentResultRow } from './results'
import { stripCarried } from '../lib/carried'

export type ListKind = 'pass' | 'carry' | 'fail'
export const LIST_KINDS: ListKind[] = ['pass', 'carry', 'fail']

export const LIST_NAME: Record<ListKind, string> = { pass: 'الناجحون', carry: 'المحملون', fail: 'الراسبون' }
export const LIST_TITLE: Record<ListKind, string> = {
  pass: 'قائمة بأسماء الطلبة الناجحين',
  carry: 'قائمة بأسماء الطلبة الناجحين بالتحميل',
  fail: 'قائمة بأسماء الطلبة الراسبين',
}

const TERM_TEXT: Record<Term, string> = { 1: 'الأول', 2: 'الثاني' }

export interface OfficialLine {
  term: string
  subject: string
  grade: string
  /** سبب لا تكفي الدرجة لبيانه: شرط المادة الوزارية، أو الغياب بلا عذر عن الدور الأول */
  reason: string
}

export interface OfficialStudent {
  id: string
  name: string
  gender: string
  /** للناجحين: التقدير ودور النجاح */
  label: string
  round: string
  /** للمحملين والراسبين: المواد غير المجتازة وعددها */
  lines: OfficialLine[]
  count: string
}

export interface OfficialGroup {
  key: string
  department: Department
  stage: number
  shift: Shift
  /** نصوص رأس القائمة */
  dept: string
  stageText: string
  shiftText: string
  lists: Record<ListKind, OfficialStudent[]>
  /** طلبة نتائجهم غير نهائية: وجود واحد منهم يمنع الإصدار */
  open: { id: string; name: string; status: ResultStatus }[]
}

export interface OfficialInput {
  subjects: Subject[]
  students: Student[]
  grades: Grade[]
  settings: Settings
  departments: Department[]
}

/** نطاق القوائم: قسم ومرحلة ودراسة محددة، أو كلها */
export interface OfficialScope {
  department_id: string | null
  stage: number | null
  shift: Shift | null
}

export const inOfficialScope = (scope: OfficialScope) => (x: { department_id: string; stage: number; shift: Shift }) =>
  (scope.department_id == null || x.department_id === scope.department_id) && (scope.stage == null || x.stage === scope.stage) && (scope.shift == null || x.shift === scope.shift)

export const officialKey = (x: { department_id: string; stage: number; shift: Shift }) => `${x.department_id}|${x.stage}|${x.shift}`

/** المعدود «مادة»: مادة واحدة، مادتان، 3 مواد، 11 مادة */
export const subjectsText = (n: number) => (n === 1 ? 'مادة واحدة' : n === 2 ? 'مادتان' : n <= 10 ? `${n} مواد` : `${n} مادة`)

const genderText = (g: Student['gender']) => (g === 'male' ? 'ذكر' : g === 'female' ? 'أنثى' : '')

/** مفتاح الترتيب الهجائي فقط (أ/إ/آ ← ا، ة ← ه، ى ← ي)، والاسم يُعرض كما هو */
export const sortKey = (name: string) =>
  collapseSpaces(name.normalize('NFC'))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
const collator = new Intl.Collator('ar')
export const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => collator.compare(sortKey(a.name), sortKey(b.name)) || a.id.localeCompare(b.id)

const LIST_OF: Partial<Record<ResultStatus, ListKind>> = { pass: 'pass', pass_r2: 'pass', pass_carry: 'carry', fail: 'fail' }

/** أسطر المواد غير المجتازة؛ والغائب عن فصل كامل يُذكر بسطر واحد للفصل (CLAUDE.md القسم 5) */
function failedLines(row: StudentResultRow, subjects: Subject[], list: ListKind): OfficialLine[] {
  const out: OfficialLine[] = []
  for (const term of [1, 2] as Term[]) {
    const idx = subjects.flatMap((x, i) => (x.term === term ? [i] : []))
    if (list === 'fail' && idx.length > 1 && idx.every((i) => noMarks(row.results[i], row.grades[i]))) {
      const whom = row.student.gender === 'male' ? 'له' : row.student.gender === 'female' ? 'لها' : 'له/لها'
      out.push({ term: TERM_TEXT[term], subject: `جميع مواد الفصل (${subjectsText(idx.length)}) – لم تُرصد ${whom} أي درجة`, grade: '—', reason: '' })
      continue
    }
    for (const i of idx) {
      const r = row.results[i]
      // الراسب في الدور الأول: الحكم لدرجات الدور الأول وحدها
      const second = r.finalRound === 2 && !row.summary.bar
      if (row.summary.bar ? !(r.complete && r.needsR2 && !r.overridden) : r.finalPassed !== false) continue
      const total = row.summary.bar ? r.total : r.finalTotal
      const special = row.summary.bar ? r.special : r.finalSpecial
      const exam = second ? r.r2FinalSum : r.finalSum
      const min = subjects[i].final_min
      out.push({
        term: TERM_TEXT[term],
        subject: collapseSpaces(subjects[i].name),
        grade: special ? SPECIAL_LABEL[special] : fmtNum(total),
        reason:
          row.summary.bar === 'absence' && r.special === 'absent' && !r.overridden
            ? 'غياب بلا عذر عن الدور الأول'
            : min != null && exam != null && !special && !r.overridden && exam < min
              ? `الامتحان التقويمي ${fmtNum(exam)} أقل من ${fmtNum(min)}`
              : '',
      })
    }
  }
  return out
}

/** يبني القوائم الثلاث لكل صف: القسم ← المرحلة ← الدراسة (الصباحية ثم المسائية)، والأسماء هجائياً */
export function buildOfficialGroups({ subjects, students, grades, settings, departments }: OfficialInput): OfficialGroup[] {
  const subjectById = new Map(subjects.map((x) => [x.id, x]))
  const gradesBySubject = new Map<string, Grade[]>()
  // القوائم المرفوعة إلى الوزارة لا تغيّرها امتحانات التحميل اللاحقة (CLAUDE.md القسم 3-أ البند 4)
  for (const g of stripCarried(grades)) {
    const sub = subjectById.get(g.subject_id)
    const o = sub && officialGrade(sub, g)
    if (o) gradesBySubject.set(g.subject_id, [...(gradesBySubject.get(g.subject_id) ?? []), o])
  }
  const classes = new Map<string, Student[]>()
  for (const st of students) if (st.status === 'active') classes.set(officialKey(st), [...(classes.get(officialKey(st)) ?? []), st])

  const order = new Map([...departments].sort((a, b) => a.sort - b.sort).map((d, i) => [d.id, i]))
  const groups: OfficialGroup[] = []
  for (const [key, list] of classes) {
    const { department_id, stage, shift } = list[0]
    const department = departments.find((d) => d.id === department_id)
    if (!department) continue
    const subs = subjects.filter((x) => officialKey(x) === key)
    const res = buildClassResults(subs, list, subs.flatMap((x) => gradesBySubject.get(x.id) ?? []), settings, 'annual')
    const g: OfficialGroup = {
      key,
      department,
      stage,
      shift,
      dept: `قسم ${department.name}`,
      stageText: stageLabel(stage),
      shiftText: SHIFT_LONG[shift],
      lists: { pass: [], carry: [], fail: [] },
      open: [],
    }
    for (const row of res.rows) {
      const st = row.student
      const name = collapseSpaces(st.full_name)
      const kind = LIST_OF[row.summary.status]
      // لا يُدرج في أي قائمة: من نتيجته غير محسومة، والراسب الذي ما زالت له مواد تنتظر دورها الثاني (مواده لم تكتمل)،
      // والمؤجل في الدور الثاني أيضاً (لا يجوز تأجيله: المادة 9 من تعليمات 11 لسنة 2026)
      if (!kind || (!row.summary.bar && (row.summary.pendingR2.length > 0 || row.results.some((r) => r.finalSpecial === 'postponed')))) {
        g.open.push({ id: st.id, name, status: kind ? 'incomplete' : row.summary.status })
        continue
      }
      g.lists[kind].push({
        id: st.id,
        name,
        gender: genderText(st.gender),
        label: kind === 'pass' ? (row.summary.averageLabel ?? '') : '',
        round: kind === 'pass' ? (row.summary.status === 'pass' ? 'الأول' : 'الثاني') : '',
        lines: kind === 'pass' ? [] : failedLines(row, res.subjects, kind),
        count: kind === 'pass' ? '' : String(row.summary.finalFailed.length),
      })
    }
    for (const k of LIST_KINDS) g.lists[k].sort(byName)
    groups.push(g)
  }
  return groups.sort(
    (a, b) => (order.get(a.department.id) ?? 0) - (order.get(b.department.id) ?? 0) || a.stage - b.stage || (a.shift === b.shift ? 0 : a.shift === 'morning' ? -1 : 1),
  )
}

// ---------------------------------------------------------------------
// ما يظهر في الصفحات المطبوعة (يُقرأ من الصفحة نفسها ثم يُدقَّق ويُصدَّر)
// ---------------------------------------------------------------------

export interface PrintedStudent {
  id: string
  no: string
  name: string
  gender: string
  label: string
  round: string
  lines: OfficialLine[]
  count: string
}

export interface PrintedGroup {
  list: ListKind
  key: string
  dept: string
  stage: string
  shift: string
  total: string
  male: string
  female: string
  students: PrintedStudent[]
}

export interface PrintedSummaryRow {
  /** مفتاح الصف، أو total للمجموع */
  key: string
  students: string
  pass: string
  carry: string
  fail: string
  rate: string
}

export interface Printed {
  groups: PrintedGroup[]
  summary: PrintedSummaryRow[]
}

const countGender = (list: OfficialStudent[], text: string) => String(list.filter((x) => x.gender === text).length)

/** رأس القائمة: العدد والذكور والإناث */
export const groupHead = (g: OfficialGroup, list: ListKind) => ({
  dept: g.dept,
  stage: g.stageText,
  shift: g.shiftText,
  total: String(g.lists[list].length),
  male: countGender(g.lists[list], 'ذكر'),
  female: countGender(g.lists[list], 'أنثى'),
})

/** نسبة النجاح لمنزلة عشرية واحدة (ROUND_HALF_UP) من الأعداد مباشرة */
const rateText = (ok: number, n: number) => {
  if (!n) return '—'
  const tenths = Math.floor((2000 * ok + n) / (2 * n))
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`
}

export function summaryRows(groups: OfficialGroup[]): PrintedSummaryRow[] {
  const row = (key: string, list: OfficialGroup[]): PrintedSummaryRow => {
    const n = (k: ListKind) => list.reduce((a, g) => a + g.lists[k].length, 0)
    const students = n('pass') + n('carry') + n('fail') + list.reduce((a, g) => a + g.open.length, 0)
    return { key, students: String(students), pass: String(n('pass')), carry: String(n('carry')), fail: String(n('fail')), rate: rateText(n('pass') + n('carry'), students) }
  }
  return [...groups.map((g) => row(g.key, [g])), row('total', groups)]
}

/** ما يُفترض أن تعرضه الصفحات (للاختبارات؛ الصفحة نفسها تُقرأ بـ readPrinted) */
export function toPrinted(groups: OfficialGroup[]): Printed {
  return {
    groups: LIST_KINDS.flatMap((list) =>
      groups
        .filter((g) => g.lists[list].length > 0)
        .map((g) => ({ list, key: g.key, ...groupHead(g, list), students: g.lists[list].map((x, i) => ({ ...x, no: String(i + 1) })) })),
    ),
    summary: summaryRows(groups),
  }
}

// ---------------------------------------------------------------------
// تقسيم القوائم على الصفحات
// ---------------------------------------------------------------------

export interface PagePart {
  key: string
  from: number
  to: number
  /** جزء تالٍ من قائمة بدأت في صفحة سابقة: «(تابع)» */
  cont: boolean
}

/**
 * يوزّع المجموعات على صفحات بارتفاع متاح ثابت: لا يُقسم سجل الطالب بين صفحتين،
 * ولا يبقى رأس قائمة في أسفل صفحة دون طالبين بعده على الأقل (أو كل ما في القائمة).
 */
export function paginate(groups: { key: string; head: number; rows: number[] }[], avail: number, gap: number): PagePart[][] {
  const pages: PagePart[][] = [[]]
  let y = 0
  for (const g of groups) {
    let i = 0
    while (i < g.rows.length) {
      const page = pages[pages.length - 1]
      const lead = (page.length ? gap : 0) + g.head
      if (page.length && y + lead + g.rows[i] + (g.rows[i + 1] ?? 0) > avail) {
        pages.push([])
        y = 0
        continue
      }
      y += lead
      const from = i
      while (i < g.rows.length && (i === from || y + g.rows[i] <= avail)) y += g.rows[i++]
      page.push({ key: g.key, from, to: i, cont: from > 0 })
      if (i < g.rows.length) {
        pages.push([])
        y = 0
      }
    }
  }
  return pages
}
