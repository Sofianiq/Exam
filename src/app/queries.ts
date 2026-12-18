import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { backend, type SubjectFilter } from '../data'
import { courseworkComplete } from '../lib/coursework'
import type { ClassKey, Shift, Subject, SubjectProgress } from '../lib/types'

export const classKeyOf = (k: ClassKey): ClassKey => ({
  year_id: k.year_id,
  department_id: k.department_id,
  stage: k.stage,
  shift: k.shift,
})

/** يطابق المادة مع مرشح البحث (القسم، المرحلة، الدراسة، الفصل، التدريسي) */
export const matchesSubject = (x: Subject, f: SubjectFilter) =>
  (!f.department_id || x.department_id === f.department_id) &&
  (!f.stage || x.stage === f.stage) &&
  (!f.shift || x.shift === f.shift) &&
  (!f.term || x.term === f.term) &&
  (!f.teacher_id || x.teacher_ids.includes(f.teacher_id))

/**
 * مواد السنة الدراسية تُجلب مرة واحدة (حسب صلاحيات المستخدم) وتُرشَّح في الذاكرة،
 * فتتشارك كل الصفحات والتبويبات ذاكرة واحدة ويصبح التنقل بينها فورياً
 */
export const useSubjects = (f: SubjectFilter, enabled = true) => {
  const { department_id, stage, shift, term, teacher_id } = f
  const select = useMemo(
    () => (all: Subject[]) => all.filter((x) => matchesSubject(x, { year_id: f.year_id, department_id, stage, shift, term, teacher_id })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [department_id, stage, shift, term, teacher_id],
  )
  return useQuery({
    queryKey: ['subjects', { year_id: f.year_id }],
    queryFn: () => backend.listSubjects({ year_id: f.year_id }),
    enabled: enabled && !!f.year_id,
    select,
  })
}

export const useStudents = (k: ClassKey | null) =>
  useQuery({
    queryKey: ['students', k && classKeyOf(k)],
    queryFn: () => backend.listStudents(k!),
    enabled: !!k?.year_id,
  })

export const useGrades = (subjectIds: string[]) => {
  const ids = useMemo(() => [...subjectIds].sort(), [subjectIds.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  return useQuery({ queryKey: ['grades', ids], queryFn: () => backend.getGrades(ids), enabled: ids.length > 0 })
}

/**
 * عدد الطلبة المستمرين المكتمل سعيهم في كل مادة، محسوباً من سعي المواد نفسها.
 * للتدريسي: لا يقرأ جدول الدرجات فلا يحسب له تقرير الإنجاز شيئاً، فيُحسب من السعي الذي يصله
 */
export function useCourseworkDone(subjects: Subject[], enabled = true) {
  const yearId = subjects[0]?.year_id
  const gradesQ = useGrades(enabled ? subjects.map((x) => x.id) : [])
  const studentsQ = useQuery({
    queryKey: ['students', 'year', yearId],
    queryFn: () => backend.listYearStudents(yearId!),
    enabled: enabled && !!yearId,
  })
  return useMemo(() => {
    const done = new Map<string, number>()
    if (!gradesQ.data || !studentsQ.data) return done
    const active = new Set(studentsQ.data.filter((st) => st.status === 'active').map((st) => st.id))
    const byId = new Map(subjects.map((x) => [x.id, x]))
    for (const g of gradesQ.data) {
      const sub = byId.get(g.subject_id)
      if (sub && active.has(g.student_id) && courseworkComplete(sub, g)) done.set(g.subject_id, (done.get(g.subject_id) ?? 0) + 1)
    }
    return done
  }, [gradesQ.data, studentsQ.data, subjects])
}

export const useCurriculum = (departmentId: string | undefined) =>
  useQuery({ queryKey: ['curriculum', departmentId], queryFn: () => backend.listCurriculum(departmentId!), enabled: !!departmentId })

export const useProgress = (yearId: string) =>
  useQuery({ queryKey: ['progress', yearId], queryFn: () => backend.listProgress(yearId), enabled: !!yearId })

/** يحدّث كل البيانات المرتبطة بالدرجات والمواد بعد أي تعديل */
export function useInvalidate() {
  const qc = useQueryClient()
  return useCallback(
    (...keys: string[]) => {
      const list = keys.length ? keys : ['subjects', 'grades', 'progress', 'students', 'audit', 'subject']
      return Promise.all(list.map((k) => qc.invalidateQueries({ queryKey: [k] })))
    },
    [qc],
  )
}

export interface Completion {
  cells: number
  done: number
  ratio: number
}

export function completionOf(rows: SubjectProgress[]): Completion {
  const cells = rows.reduce((a, r) => a + r.n_students, 0)
  const done = rows.reduce((a, r) => a + r.n_complete, 0)
  return { cells, done, ratio: cells ? done / cells : 0 }
}

/** عدد الطلبة الفعلي (دون تكرار عبر المواد) */
export function studentCount(rows: SubjectProgress[]): number {
  const byClass = new Map<string, number>()
  for (const r of rows) {
    const k = `${r.department_id}|${r.stage}|${r.shift}`
    byClass.set(k, Math.max(byClass.get(k) ?? 0, r.n_students))
  }
  return [...byClass.values()].reduce((a, b) => a + b, 0)
}

export const parseShift = (s: string | undefined): Shift => (s === 'evening' ? 'evening' : 'morning')
