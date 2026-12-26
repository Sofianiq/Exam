import { useMemo } from 'react'
import { RANKED_STATUSES, computeRow, finalStats, gradeLabel, lowestLabel, rankDescending, round1Rules, summarizeStudent, type Round1Bar, type RowResult, type SheetStats, type StudentSummary } from '../lib/calc'
import { approvedCarried, carriedResult, officialGrade } from '../lib/carried'
import type { ClassKey, Grade, Settings, Student, Subject, Term, VerifiedResult, VerifiedSubject } from '../lib/types'
import { failedQueries, useGrades, useStudents, useSubjects } from './queries'

export { officialGrade } from '../lib/carried'

/** التقدير العام يُذكر للنتيجة الناجحة فقط؛ غير المكتملة والمكمل والراسب لا تقدير عاماً لها */
export const overallGrade = (s: Pick<StudentSummary, 'status' | 'averageLabel'> | null | undefined) =>
  s && (s.status === 'pass' || s.status === 'pass_r2' || s.status === 'pass_carry') ? s.averageLabel : null

export interface StudentResultRow {
  student: Student
  /** نتيجة كل مادة بنفس ترتيب المواد */
  results: RowResult[]
  grades: (Grade | undefined)[]
  summary: StudentSummary
  /** النتيجة عند نهاية السنة، إن حُدّثت بعدها درجة مادة محمل بها */
  before?: StudentSummary
  rank: number | null
}

/** نتيجة الطالب عند نهاية السنة: أساس التسلسل والأعداد، وتبقى كما هي بعد امتحان تحميل لاحق */
export const atYearEnd = (r: Pick<StudentResultRow, 'summary' | 'before'>): StudentSummary => r.before ?? r.summary

export interface ClassResults {
  subjects: Subject[]
  rows: StudentResultRow[]
  subjectStats: SheetStats[]
}

/**
 * لم تُرصد للطالب أي درجة في المادة: كل ما سُجل له فارغ أو صفر، ونتيجتها النهائية صفر أو غياب.
 * (المحروم له سببه، ومن له سعي حضر الفصل: كلاهما ليس غائباً عن المادة كلها)
 */
export function noMarks(r: RowResult, g: Grade | undefined): boolean {
  if (!g || !(r.complete || r.overridden)) return false
  const marks = [g.cw_theory, g.cw_practical, g.final_practical, g.final_theory, g.r2_final_practical, g.r2_final_theory, g.decision, g.r2_decision]
  return marks.every((v) => !v) && (r.finalTotal === 0 || r.finalSpecial === 'absent')
}

/**
 * النتيجة السارية للمادة: امتحان التحميل المعتمد يحل محل درجةٍ لم يجتزها الطالب، وتبقى النتيجة السابقة في result.carried.
 * (CLAUDE.md القسم 3-أ البند 2)
 */
export function effectiveRow(subject: Subject, grade: Grade | undefined, settings: Settings): { grade: Grade | undefined; result: RowResult } {
  const before = computeRow(subject, grade, settings)
  const c = grade?.carried
  if (!grade || !c || c.approved_round === 0 || before.finalPassed !== false) return { grade, result: before }
  const values = approvedCarried(c)
  return { grade: { ...grade, ...values }, result: { ...carriedResult(subject, values, settings), carried: { year: c.exam_year, before } } }
}

const sortSubjects = (a: Subject, b: Subject) => a.term - b.term || a.sort - b.sort || a.name.localeCompare(b.name, 'ar')

/**
 * يبني نتائج صف كامل لمجموعة مواد (فصل أو سنة) — دالة نقية قابلة للاختبار.
 * لنتيجة فصل واحد تُمرَّر معها مواد السنة كلها (yearSubjects) ليُعرف الراسب في الدور الأول (CLAUDE.md القسمان 3-ب و4).
 */
export function buildClassResults(subjects: Subject[], students: Student[], grades: Grade[], settings: Settings, wanted?: 'term' | 'annual', yearSubjects: Subject[] = subjects): ClassResults {
  const subs = [...subjects].sort(sortSubjects)
  const gmap = new Map<string, Grade>()
  for (const g of grades) gmap.set(`${g.subject_id}|${g.student_id}`, g)
  const meta = subs.map((x) => ({ name: x.name, units: x.units, term: x.term, year_id: x.year_id }))
  // النتيجة السنوية = مواد الفصلين معاً. يحددها المستدعي، وإلا تُستنتج من وجود مواد الفصلين
  const scope = wanted ?? (new Set(subs.map((x) => x.term)).size > 1 ? 'annual' : 'term')
  const others = scope === 'term' && settings.round1_rules?.[subs[0]?.year_id] ? yearSubjects.filter((x) => !subs.some((s) => s.id === x.id)) : []
  const rows: StudentResultRow[] = students.map((st) => {
    const effective = subs.map((sub) => effectiveRow(sub, gmap.get(`${sub.id}|${st.id}`), settings))
    const results = effective.map((x) => x.result)
    const otherResults = others.map((sub) => effectiveRow(sub, gmap.get(`${sub.id}|${st.id}`), settings).result)
    const yearBar = others.length ? summarizeStudent([...subs, ...others], [...results, ...otherResults], settings, 'annual', st.stage).bar : null
    const summarize = (list: RowResult[]) => summarizeStudent(meta, list, settings, scope, st.stage, yearBar)
    return {
      student: st,
      grades: effective.map((x) => x.grade),
      results,
      summary: summarize(results),
      before: results.some((r) => r.carried) ? summarize(results.map((r) => r.carried?.before ?? r)) : undefined,
      rank: null,
    }
  })
  const active = rows.filter((r) => r.student.status === 'active')
  // التسلسل للناجحين فقط (ناجح، ناجح بعد الدور الثاني، ناجح بالتحميل) كما في النظام السابق، وبنتيجة نهاية السنة:
  // امتحان تحميل لاحق لا يغيّر ترتيب بقية الطلبة
  const ranks = rankDescending(active.map((r) => atYearEnd(r)).map((x) => (RANKED_STATUSES.includes(x.status) ? x.average : null)))
  active.forEach((r, i) => (r.rank = ranks[i]))
  // إحصاء المادة كذلك: لا تغيّره امتحانات التحميل اللاحقة (CLAUDE.md القسم 3-أ البند 4)
  const subjectStats = subs.map((_, j) => finalStats(active.map((r) => r.results[j].carried?.before ?? r.results[j])))
  return { subjects: subs, rows, subjectStats }
}

/** نتائج صف لفصل محدد (1 أو 2) أو للسنة كاملة (0) */
export function useClassResults(classKey: ClassKey, term: Term | 0, settings: Settings) {
  // مواد الصف ودرجاته للفصلين معاً تُجلب مرة واحدة؛ التبديل بين الفصول يتم في الذاكرة دون انتظار
  const subjectsQ = useSubjects({ ...classKey })
  const studentsQ = useStudents(classKey)
  const all = useMemo(() => subjectsQ.data ?? [], [subjectsQ.data])
  const subjects = useMemo(() => (term ? all.filter((x) => x.term === term) : all), [all, term])
  const gradesQ = useGrades(all.map((x) => x.id))
  const data = useMemo(
    () => buildClassResults(subjects, studentsQ.data ?? [], gradesQ.data ?? [], settings, term === 0 ? 'annual' : 'term', all),
    [subjects, all, studentsQ.data, gradesQ.data, settings, term],
  )
  return {
    ...data,
    loading: subjectsQ.isLoading || studentsQ.isLoading || (subjects.length > 0 && gradesQ.isLoading),
    /** استعلامات تعذر تحميلها: لا تُعرض نتائج ناقصة كأنها كاملة */
    failed: failedQueries(subjectsQ, studentsQ, gradesQ),
    grades: gradesQ.data ?? [],
  }
}

export interface ReportItem {
  subject: Subject
  grade: Grade | undefined
  result: RowResult
}

export interface ReportSection {
  term: Term
  items: ReportItem[]
  summary: StudentSummary
}

export interface StudentReport {
  sections: ReportSection[]
  annual: StudentSummary
}

/** تقرير طالب واحد: كل فصل على حدة + النتيجة السنوية. official = المعتمد فقط (للنتيجة الرسمية المطبوعة) */
export function buildStudentReport(subjects: Subject[], grades: Grade[], studentId: string, settings: Settings, official = false): StudentReport {
  const gmap = new Map(grades.filter((g) => g.student_id === studentId).map((g) => [g.subject_id, g]))
  const items: ReportItem[] = [...subjects].sort(sortSubjects).map((subject) => {
    return { subject, ...effectiveRow(subject, official ? officialGrade(subject, gmap.get(subject.id)) : gmap.get(subject.id), settings) }
  })
  const summarize = (list: ReportItem[], scope: 'term' | 'annual', yearBar?: Round1Bar | null) =>
    summarizeStudent(
      list.map((x) => x.subject),
      list.map((x) => x.result),
      settings,
      scope,
      subjects[0]?.stage,
      yearBar,
    )
  const annual = summarize(items, 'annual')
  const sections = ([1, 2] as Term[])
    .map((term) => {
      const list = items.filter((x) => x.subject.term === term)
      return { term, items: list, summary: summarize(list, 'term', annual.bar) }
    })
    .filter((s) => s.items.length > 0)
  return { sections, annual }
}

/** نتيجة مادة في صفحة التحقق: امتحان التحميل المعتمد يحل محل نتيجةٍ لم يجتزها الطالب (كما في effectiveRow) */
export function rowFromVerified(x: VerifiedSubject, settings: VerifiedResult['settings']): RowResult {
  const before = verifiedRow(x, settings)
  if (!x.carried || before.finalPassed !== false) return before
  return { ...verifiedRow({ ...x, ...x.carried, override: null, by_decision: false, r2_by_decision: false }, settings), carried: { year: x.carried.year, before } }
}

/** يحوّل نتيجة مادة معتمدة (من صفحة التحقق) إلى صيغة RowResult ليُحسب التقدير والحالة بنفس قواعد النظام */
function verifiedRow(x: VerifiedSubject, settings: VerifiedResult['settings']): RowResult {
  const pass = settings.pass_mark
  const labelOf = (t: number | null, ok: boolean | null) =>
    t == null ? null : ok === false && t >= pass ? lowestLabel(settings.grade_scale) : gradeLabel(t, settings.grade_scale)
  const complete = x.approved && (x.special != null || x.total != null)
  const passed = x.special != null ? false : x.total != null ? x.passed : null
  const needsR2 = complete && (x.special != null || x.passed === false)
  const r2Complete = x.r2_approved && (x.r2_special != null || x.r2_total != null)
  const useR2 = needsR2 && r2Complete
  const override = x.approved ? (x.override ?? null) : null
  const finalTotal = override ?? (useR2 ? x.r2_total : x.total)
  const finalSpecial = override != null ? null : useR2 ? x.r2_special : x.special
  const finalPassed =
    override != null ? override >= pass : finalTotal != null ? (useR2 ? x.r2_passed : x.passed) : finalSpecial != null ? false : null
  // كما في computeRow: ولو كانت الدرجة مثبتة (بيانات النظام السابق)، فتقول الصفحة ما تقوله الورقة
  const byDecision = finalPassed === true && (useR2 ? !!x.r2_by_decision : !!x.by_decision)
  return {
    coursework: null,
    finalSum: null,
    total: x.total,
    complete,
    missing: [],
    special: x.special,
    label: labelOf(x.total, passed),
    passed,
    belowFinalMin: x.total != null && x.total >= pass && x.passed === false,
    needsR2,
    r2FinalSum: null,
    r2Total: x.r2_total,
    r2Special: x.r2_special,
    r2Complete,
    finalTotal,
    finalRound: useR2 ? 2 : 1,
    finalSpecial,
    finalLabel: labelOf(finalTotal, finalPassed),
    finalPassed,
    finalBelowMin: finalTotal != null && finalTotal >= pass && finalPassed === false,
    decision: null,
    beforeDecision: null,
    byDecision,
    r2Raw: x.r2_total,
    overridden: override != null,
  }
}

export interface VerifiedSection {
  term: Term
  items: { subject: VerifiedSubject; result: RowResult }[]
  summary: StudentSummary
}

/** نتيجة التحقق: كل فصل على حدة + النتيجة السنوية (المواد غير المعتمدة تجعل النتيجة غير مكتملة) */
export function buildVerifiedReport(v: VerifiedResult): { sections: VerifiedSection[]; annual: StudentSummary } {
  const items = v.subjects.map((subject) => ({ subject, result: rowFromVerified(subject, v.settings) }))
  // أحكام الدور الأول لسنة النتيجة (القسم 3-ب)
  const rules = v.year ? round1Rules({ id: 'v', label: v.year, ...v.year_exceptions }) : null
  const settings: VerifiedResult['settings'] & Pick<Settings, 'round1_rules'> = { ...v.settings, round1_rules: rules ? { v: rules } : undefined }
  const summarize = (list: typeof items, scope: 'term' | 'annual', yearBar?: Round1Bar | null) =>
    summarizeStudent(
      list.map((x) => ({ name: x.subject.name, units: x.subject.units, term: x.subject.term, year_id: 'v' })),
      list.map((x) => x.result),
      settings,
      scope,
      v.student.stage,
      yearBar,
    )
  const annual = summarize(items, 'annual')
  const sections = ([1, 2] as Term[])
    .map((term) => {
      const list = items.filter((x) => x.subject.term === term)
      return { term, items: list, summary: summarize(list, 'term', annual.bar) }
    })
    .filter((s) => s.items.length > 0)
  return { sections, annual }
}
