import type { Grade, Settings, Student, Subject, Term } from '../lib/types'
import { buildClassResults } from './results'

/**
 * الطلبة المحمّلون: الطالب «ناجح بالتحميل» ومواده المحمّلة (الراسب فيها بعد الدور الثاني) مع فصل كل مادة.
 * تُعتمد النتيجة السنوية حين تكتمل؛ وقبل اكتمالها (الفصل الثاني لم يُرصد بعد) تُعتمد نتيجة الفصل المكتمل.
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
    const annual = buildClassResults(subs, list, classGrades, settings)
    const terms = ([1, 2] as Term[]).map((t) => ({ t, res: buildClassResults(subs.filter((s) => s.term === t), list, classGrades, settings) }))
    annual.rows.forEach((row) => {
      const pick = (res: typeof annual, i: number) =>
        res.subjects.flatMap((subject, j) => {
          const r = res.rows[i].results[j]
          if (!(r.complete || r.overridden) || r.finalPassed !== false) return []
          return [{ subject, term: subject.term, final: r.finalTotal, special: r.finalSpecial ? r.finalSpecial : null }]
        })
      const i = annual.rows.indexOf(row)
      if (row.summary.status === 'pass_carry') {
        const present = [...new Set(subs.map((s) => s.term))]
        out.push({ student: row.student, subjects: pick(annual, i), basis: present.length > 1 ? 'annual' : present[0], average: row.summary.average })
        return
      }
      // السنة غير مكتملة بعد: نتيجة الفصل المكتمل «ناجح بالتحميل»
      if (row.summary.status === 'incomplete' || row.summary.status === 'none') {
        const carried = terms.filter(({ res }) => res.subjects.length && res.rows[i].summary.status === 'pass_carry')
        if (carried.length)
          out.push({
            student: row.student,
            subjects: carried.flatMap(({ res }) => pick(res, i)),
            basis: carried.length === 1 ? carried[0].t : 'annual',
            average: carried[carried.length - 1].res.rows[i].summary.average,
          })
      }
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
