import { computeRow, type CalcSettings, type Round1Bar } from '../lib/calc'
import { sameClass } from '../lib/round1'
import type { Grade, Profile, Student, Subject, SubjectProgress } from '../lib/types'

/**
 * متابعة الدور الثاني: كل مادة فيها طلبة غير ناجحين في الدور الأول (راسبون أو غائبون أو محرومون أو مؤجلون)
 * مع حالة إدخال درجاتهم. دالة نقية تُختبر بمعزل عن الواجهة.
 */

export type Round2State =
  /** الدور الأول لم يُعتمد بعد: لا يُفتح إدخال الدور الثاني */
  | 'waiting_r1'
  /** لم تُدخل كل الدرجات بعد */
  | 'todo'
  /** أُدخلت كل الدرجات ولم تُرسل القائمة */
  | 'ready'
  | 'submitted'
  | 'returned'
  | 'approved'

export interface Round2Row {
  subject: Subject
  needed: number
  done: number
  state: Round2State
}

export const ROUND2_STATE_LABEL: Record<Round2State, string> = {
  waiting_r1: 'بانتظار اعتماد الدور الأول',
  todo: 'الإدخال جارٍ',
  ready: 'أُدخلت — لم تُرسل',
  submitted: 'بانتظار التدقيق',
  returned: 'معادة للتعديل',
  approved: 'معتمدة',
}

/** ترتيب العرض: ما يحتاج عملاً أولاً */
const ORDER: Round2State[] = ['returned', 'todo', 'ready', 'submitted', 'waiting_r1', 'approved']

export function round2State(subject: Pick<Subject, 'status' | 'r2_status'>, needed: number, done: number): Round2State {
  if (subject.status !== 'approved') return 'waiting_r1'
  if (subject.r2_status === 'approved') return 'approved'
  if (subject.r2_status === 'submitted') return 'submitted'
  if (subject.r2_status === 'returned') return 'returned'
  return done >= needed ? 'ready' : 'todo'
}

/** المواد التي يراها المستخدم في صفحة الدور الثاني: التدريسي مواده، ومقرر القسم قسمه، والبقية الكل */
export function visibleForRound2(p: Pick<Profile, 'id' | 'role' | 'department_id'> & { extra_department_ids?: string[] | null }, subject: Pick<Subject, 'teacher_ids' | 'department_id'>) {
  if (p.role === 'teacher') return subject.teacher_ids.includes(p.id)
  if (p.role === 'head') return subject.department_id === p.department_id || !!p.extra_department_ids?.includes(subject.department_id)
  return true
}

export function round2Rows(subjects: Subject[], progress: SubjectProgress[]): Round2Row[] {
  const pmap = new Map(progress.map((p) => [p.subject_id, p]))
  const rows: Round2Row[] = []
  for (const subject of subjects) {
    const p = pmap.get(subject.id)
    const needed = p?.n_r2_needed ?? 0
    if (needed <= 0) continue
    const done = Math.min(needed, p?.n_r2_done ?? 0)
    rows.push({ subject, needed, done, state: round2State(subject, needed, done) })
  }
  return rows.sort(
    (a, b) =>
      ORDER.indexOf(a.state) - ORDER.indexOf(b.state) ||
      a.subject.department_id.localeCompare(b.subject.department_id) ||
      a.subject.stage - b.subject.stage ||
      a.subject.shift.localeCompare(b.subject.shift) ||
      a.subject.term - b.subject.term ||
      a.subject.sort - b.subject.sort,
  )
}

export function round2Summary(rows: Round2Row[]) {
  const open = rows.filter((r) => r.state !== 'waiting_r1')
  return {
    subjects: rows.length,
    students: open.reduce((a, r) => a + r.needed, 0),
    entered: open.reduce((a, r) => a + r.done, 0),
    pendingEntry: rows.filter((r) => r.state === 'todo' || r.state === 'returned').length,
    awaitingReview: rows.filter((r) => r.state === 'submitted').length,
    approved: rows.filter((r) => r.state === 'approved').length,
    waitingR1: rows.filter((r) => r.state === 'waiting_r1').length,
  }
}

/**
 * طلبة الدور الثاني في مادة (لقائمة الحضور): الطلبة المستمرون الذين اكتملت درجاتهم في الدور الأول
 * ولم ينجحوا (راسب، محروم، مؤجل…)، مرتبين حسب تسلسلهم في الصف، عدا من لا يحق لهم الدور الثاني (barred).
 */
export function round2Roster(subject: Subject, students: Student[], grades: Grade[], settings: CalcSettings, barred?: Map<string, Round1Bar>): Student[] {
  const gmap = new Map(grades.filter((g) => g.subject_id === subject.id).map((g) => [g.student_id, g]))
  return students
    .filter((st) => st.status === 'active' && sameClass(st, subject) && !barred?.has(st.id))
    .filter((st) => {
      const r = computeRow(subject, gmap.get(st.id), settings)
      return r.complete && r.needsR2
    })
    .sort((a, b) => a.seq - b.seq || a.full_name.localeCompare(b.full_name, 'ar'))
}
