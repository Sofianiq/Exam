import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { AppError, SCHEMA_VERSION, backend, type SubjectFilter } from '../data'
import { courseworkComplete } from '../lib/coursework'
import type { ClassKey, Grade, GradeRowInput, Shift, Subject, SubjectProgress } from '../lib/types'

export interface QueryLike {
  isError: boolean
  data: unknown
  error: unknown
  refetch: () => unknown
}

/**
 * الاستعلامات التي فشل تحميلها ولا بيانات سابقة لها. فشل التحميل ليس «لا توجد بيانات»:
 * تعرض الصفحات رسالة الخطأ (LoadError) بدل قائمة فارغة تُوهم بأن الطلبة أو الدرجات غير موجودة.
 */
export const failedQueries = (...queries: QueryLike[]) => queries.filter((q) => q.isError && q.data === undefined)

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

/** امتحانات التحميل في هذه المواد (المعتمد وغيره). null = قاعدة بيانات أقدم من الإصدار 13 لا تعرفها بعد */
export const useCarriedExams = (subjectIds: string[]) => {
  const ids = useMemo(() => [...subjectIds].sort(), [subjectIds.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  return useQuery({
    queryKey: ['carried', ids],
    queryFn: () =>
      backend.listCarried(ids).catch((e) => {
        if (e instanceof AppError && e.outdated) return null
        throw e
      }),
    enabled: ids.length > 0,
  })
}

/** قرارات السنة ودرجاتها (المقترحة والمعتمدة). null = قاعدة بيانات أقدم من الإصدار 15 لا تعرفها بعد */
export const useDecisions = (yearId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ['decisions', yearId],
    queryFn: () =>
      backend.listDecisions(yearId!).catch((e) => {
        if (e instanceof AppError && e.outdated) return null
        throw e
      }),
    enabled: enabled && !!yearId,
  })

const EMPTY_GRADE = {
  cw_theory: null,
  cw_practical: null,
  final_practical: null,
  final_theory: null,
  special: null,
  note: null,
  r2_final_practical: null,
  r2_final_theory: null,
  r2_special: null,
}

/** يطبّق ما حُفظ على قائمة درجات: الحقول المُرسلة وحدها، ويضيف سجل من لم يكن له سجل */
export function applySaved(grades: Grade[], subjectId: string, rows: GradeRowInput[], at: string): Grade[] {
  const byStudent = new Map(rows.map((r) => [r.student_id, r]))
  const out = grades.map((g) => {
    const r = g.subject_id === subjectId ? byStudent.get(g.student_id) : undefined
    if (!r) return g
    byStudent.delete(g.student_id)
    return { ...g, ...r, updated_at: at }
  })
  for (const r of byStudent.values()) out.push({ ...EMPTY_GRADE, ...r, subject_id: subjectId, updated_at: at, updated_by: null })
  return out
}

/** يكتب الدرجات المحفوظة في كل قوائم الدرجات المخزنة في الذاكرة التي تشمل المادة */
export function patchSavedGrades(qc: QueryClient, subjectId: string, rows: GradeRowInput[], at: string) {
  for (const q of qc.getQueryCache().findAll({ queryKey: ['grades'] })) {
    const ids = q.queryKey[1]
    if (Array.isArray(ids) && ids.includes(subjectId)) qc.setQueryData<Grade[]>(q.queryKey, (old) => (old ? applySaved(old, subjectId, rows, at) : old))
  }
}

/** إصدار قاعدة البيانات أقدم مما تحتاجه الواجهة، أو ميزة منها (needs): لم يُشغَّل ملف schema.sql الأحدث بعد (لمن يدير النظام) */
export function useSchemaOutdated(enabled: boolean, needs = SCHEMA_VERSION): boolean {
  const q = useQuery({ queryKey: ['schema-version'], queryFn: () => backend.schemaVersion(), enabled, staleTime: 30 * 60_000 })
  return q.data !== undefined && q.data < needs
}

/** كل طلبة السنة الدراسية (للإحصاءات والفحص والقوائم): مفتاح واحد لكل الصفحات، ويتحدّث مع أي تعديل على الطلبة */
export const useYearStudents = (yearId: string | undefined, enabled = true) =>
  useQuery({ queryKey: ['students', 'year', yearId], queryFn: () => backend.listYearStudents(yearId!), enabled: enabled && !!yearId })

/**
 * عدد الطلبة المستمرين المكتمل سعيهم في كل مادة، محسوباً من سعي المواد نفسها.
 * للتدريسي: لا يقرأ جدول الدرجات فلا يحسب له تقرير الإنجاز شيئاً، فيُحسب من السعي الذي يصله
 */
export function useCourseworkDone(subjects: Subject[], enabled = true) {
  const yearId = subjects[0]?.year_id
  const gradesQ = useGrades(enabled ? subjects.map((x) => x.id) : [])
  const studentsQ = useYearStudents(yearId, enabled)
  return useMemo(() => {
    const done = new Map<string, number>()
    if (!gradesQ.data || !studentsQ.data) return done
    const active = new Set(studentsQ.data.filter((st) => st.status === 'active').map((st) => st.id))
    const byId = new Map(subjects.map((x) => [x.id, x]))
    for (const g of gradesQ.data) {
      const sub = byId.get(g.subject_id)
      if (sub && active.has(g.student_id) && !g.kept_year && courseworkComplete(sub, g)) done.set(g.subject_id, (done.get(g.subject_id) ?? 0) + 1)
    }
    return done
  }, [gradesQ.data, studentsQ.data, subjects])
}

export const useCurriculum = (departmentId: string | undefined) =>
  useQuery({ queryKey: ['curriculum', departmentId], queryFn: () => backend.listCurriculum(departmentId!), enabled: !!departmentId })

export const useProgress = (yearId: string) =>
  useQuery({ queryKey: ['progress', yearId], queryFn: () => backend.listProgress(yearId), enabled: !!yearId })

/** المعيدون الذين تنتظر موادهم المستوفاة تثبيتاً أو مراجعة (CLAUDE.md القسم 3-هـ)؛ يتحدّث مع تقرير الإنجاز */
export const useRepeaterAlerts = (yearId: string, enabled = true) =>
  useQuery({ queryKey: ['progress', 'repeaters', yearId], queryFn: () => backend.repeaterAlerts(yearId), enabled: enabled && !!yearId })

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
    // ومعهم من هو مستوفٍ للمادة: لا يُعدّ من طلبتها وهو من طلبة الصف
    byClass.set(k, Math.max(byClass.get(k) ?? 0, r.n_students + (r.n_kept ?? 0)))
  }
  return [...byClass.values()].reduce((a, b) => a + b, 0)
}

export const parseShift = (s: string | undefined): Shift => (s === 'evening' ? 'evening' : 'morning')
