// قائمة إدخال درجات المواد المحمل بها: كل طالب «ناجح بالتحميل» من سنة سابقة ومادته، ودرجته السابقة،
// وما أُدخل له في سنة الامتحان وحالته (CLAUDE.md القسم 3-أ). دوال نقية تُختبر بمعزل عن الواجهة.
import type { RowResult } from '../lib/calc'
import { approvedCarried, carriedResult, hasRound2, latestApproved } from '../lib/carried'
import type { Department, Grade, Settings, Student, Subject, Term, YearCarried } from '../lib/types'
import { buildCarriedReport } from './carried'

/**
 * waiting: لم يُدخل شيء. partial: إدخال ناقص. entered: جاهز للاعتماد (الدور الأول أو الثاني).
 * round2: اعتُمد الدور الأول ولم يجتز، فينتظر الدور الثاني. passed / failed: النتيجة المعتمدة. cleared: اجتازها في سنة امتحان سابقة.
 */
export type CarriedState = 'waiting' | 'partial' | 'entered' | 'round2' | 'passed' | 'failed' | 'cleared'

export interface CarriedExamItem {
  key: string
  student: Student
  subject: Subject
  term: Term
  /** الدرجة السابقة: نتيجة سنة التحميل، أو آخر امتحان تحميل معتمد قبل هذه السنة */
  previous: { total: number | null; special: string | null; year: string | null }
  /** ما أُدخل في سنة الامتحان */
  row: YearCarried | null
  /** نتيجة ما أُدخل (ولو لم يُعتمد بعد) */
  result: RowResult | null
  state: CarriedState
  /** اجتازها في سنة امتحان أخرى */
  clearedYear: string | null
}

export function carriedState(row: YearCarried | null, result: RowResult | null): Exclude<CarriedState, 'cleared'> {
  if (!row || !result) return 'waiting'
  if (row.approved_round === 0) return result.complete ? 'entered' : 'partial'
  const settled = row.approved_round === 2 || !hasRound2(row)
  if (settled) return result.finalPassed ? 'passed' : row.approved_round === 2 ? 'failed' : 'round2'
  return result.r2Complete ? 'entered' : 'partial'
}

export function buildCarriedExams({
  subjects,
  students,
  grades,
  settings,
  departments,
  carried,
  examYear,
}: {
  subjects: Subject[]
  students: Student[]
  grades: Grade[]
  settings: Settings
  departments: Pick<Department, 'id' | 'sort'>[]
  /** كل امتحانات التحميل لهذه المواد، المعتمد وغيره، في كل السنوات */
  carried: YearCarried[]
  examYear: { id: string; label: string }
}): CarriedExamItem[] {
  const byKey = new Map<string, YearCarried[]>()
  for (const c of carried) {
    const k = `${c.subject_id}|${c.student_id}`
    byKey.set(k, [...(byKey.get(k) ?? []), c])
  }
  return buildCarriedReport(subjects, students, grades, settings, departments).students.flatMap(({ student, subjects: list }) =>
    list.map(({ subject, term, final, special }) => {
      const key = `${subject.id}|${student.id}`
      const rows = byKey.get(key) ?? []
      const row = rows.find((r) => r.exam_year_id === examYear.id) ?? null
      const result = row ? carriedResult(subject, row, settings) : null
      const others = rows.filter((r) => r.exam_year_id !== examYear.id)
      const settledIn = (r: YearCarried) => carriedResult(subject, approvedCarried(r), settings)
      const clearedYear = others.find((r) => r.approved_round > 0 && settledIn(r).finalPassed)?.exam_year ?? null
      const last = latestApproved(others.filter((r) => r.exam_year < examYear.label))
      const lastResult = last ? settledIn(last) : null
      return {
        key,
        student,
        subject,
        term,
        previous: last && lastResult ? { total: lastResult.finalTotal, special: lastResult.finalSpecial, year: last.exam_year } : { total: final, special, year: null },
        row,
        result,
        state: clearedYear && !row ? 'cleared' : carriedState(row, result),
        clearedYear,
      }
    }),
  )
}
