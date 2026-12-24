import type { Grade, Settings, Student, Subject, Term } from '../lib/types'
import { buildClassResults } from './results'

/**
 * الطلبة المحمّلون: الطالب «ناجح بالتحميل» ومواده المحمّلة (غير المجتازة بعد الدور الثاني) مع فصل كل مادة.
 * تُعتمد النتيجة السنوية (الفصلان معاً) فقط: نتيجة الفصل الواحد لا تحدد حالة الطالب في القوائم (CLAUDE.md القسم 4).
 */

export interface CarriedSubject {
  subject: Subject
  term: Term
  /** الدرجة النهائية للمادة (فارغة للغائب أو المحروم) */
  final: number | null
  /** غائب، محروم، مؤجل */
  special: string | null
}

export interface CarriedStudent {
  student: Student
  subjects: CarriedSubject[]
  /** من أين أُخذ التحميل: النتيجة السنوية أو نتيجة فصل (قبل اكتمال السنة) */
  basis: 'annual' | Term
  average: number | null
}

export interface CarriedReport {
  students: CarriedStudent[]
  /** المواد الأكثر تحميلاً */
  bySubject: { name: string; term: Term; stage: number; count: number }[]
}

const classKey = (x: { department_id: string; stage: number; shift: string }) => `${x.department_id}|${x.stage}|${x.shift}`

export function buildCarriedReport(subjects: Subject[], students: Student[], grades: Grade[], settings: Settings): CarriedReport {
  const subsByClass = new Map<string, Subject[]>()
  for (const s of subjects) subsByClass.set(classKey(s), [...(subsByClass.get(classKey(s)) ?? []), s])
  const studentsByClass = new Map<string, Student[]>()
  for (const st of students) if (st.status === 'active') studentsByClass.set(classKey(st), [...(studentsByClass.get(classKey(st)) ?? []), st])
  const gradesBySubject = new Map<string, Grade[]>()
  for (const g of grades) gradesBySubject.set(g.subject_id, [...(gradesBySubject.get(g.subject_id) ?? []), g])

  const out: CarriedStudent[] = []
  for (const [k, subs] of subsByClass) {
    const list = studentsByClass.get(k)
    if (!list?.length) continue
    const classGrades = subs.flatMap((s) => gradesBySubject.get(s.id) ?? [])
    // لا نتيجة سنوية قبل وجود مواد الفصلين معاً
    if (!subs.some((s) => s.term === 1) || !subs.some((s) => s.term === 2)) continue
    const annual = buildClassResults(subs, list, classGrades, settings, 'annual')
    annual.rows.forEach((row, i) => {
      const pick = (res: typeof annual, i: number) =>
        res.subjects.flatMap((subject, j) => {
          const r = res.rows[i].results[j]
          if (!(r.complete || r.overridden) || r.finalPassed !== false) return []
          return [{ subject, term: subject.term, final: r.finalTotal, special: r.finalSpecial ? r.finalSpecial : null }]
        })
      if (row.summary.status === 'pass_carry') out.push({ student: row.student, subjects: pick(annual, i), basis: 'annual', average: row.summary.average })
    })
  }
  out.sort(
    (a, b) =>
      a.student.department_id.localeCompare(b.student.department_id) ||
      a.student.stage - b.student.stage ||
      a.student.shift.localeCompare(b.student.shift) ||
      a.student.full_name.localeCompare(b.student.full_name, 'ar'),
  )
  const count = new Map<string, { name: string; term: Term; stage: number; count: number }>()
  for (const c of out)
    for (const x of c.subjects) {
      const key = `${x.subject.stage}|${x.term}|${x.subject.name}`
      const cur = count.get(key) ?? { name: x.subject.name, term: x.term, stage: x.subject.stage, count: 0 }
      cur.count++
      count.set(key, cur)
    }
  return { students: out, bySubject: [...count.values()].sort((a, b) => b.count - a.count || a.stage - b.stage) }
}
