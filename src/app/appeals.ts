import { TERM_LABEL } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import type { AppealStatus, GradeAppeal, Term } from '../lib/types'

export type AppealFilter = 'open' | AppealStatus | 'all'

export const APPEAL_KIND_LABEL: Record<GradeAppeal['kind'], string> = {
  coursework: 'درجة السعي',
  results: 'النتيجة النهائية',
}

export const APPEAL_TONE: Record<AppealStatus, 'gold' | 'info' | 'success' | 'danger'> = {
  pending: 'gold',
  reviewing: 'info',
  accepted: 'success',
  rejected: 'danger',
}

/** الطلب مفتوح ما لم تصدر اللجنة قراراً نهائياً (قبول أو رفض) */
export const isOpenAppeal = (a: Pick<GradeAppeal, 'status'>) => a.status === 'pending' || a.status === 'reviewing'

/** «الفصل الأول — درجة السعي» أو «النتيجة السنوية» */
export function appealScopeText(a: Pick<GradeAppeal, 'term' | 'kind'>): string {
  if (a.term === 0) return 'النتيجة السنوية'
  return `${TERM_LABEL[a.term as Term]} — ${APPEAL_KIND_LABEL[a.kind]}`
}

export function appealCounts(list: Pick<GradeAppeal, 'status'>[]) {
  const c = { pending: 0, reviewing: 0, accepted: 0, rejected: 0, open: 0, all: list.length }
  for (const a of list) {
    c[a.status]++
    if (isOpenAppeal(a)) c.open++
  }
  return c
}

/**
 * تصفية الطلبات حسب الحالة والقسم ونص البحث (اسم الطالب أو المادة أو الرقم الامتحاني)،
 * مع ترتيب الطلبات المفتوحة أولاً (الأقدم فالأحدث حتى لا يتأخر طلب)، ثم المغلقة من الأحدث.
 */
export function filterAppeals(list: GradeAppeal[], f: { status: AppealFilter; dept?: string; q?: string }): GradeAppeal[] {
  const q = normalizeArabic(f.q ?? '').trim()
  const out = list.filter((a) => {
    if (f.status === 'open' ? !isOpenAppeal(a) : f.status !== 'all' && a.status !== f.status) return false
    if (f.dept && a.student.department_id !== f.dept) return false
    if (!q) return true
    return [a.student.full_name, a.subject_name, a.student.student_no ?? ''].some((x) => normalizeArabic(x).includes(q))
  })
  return out.sort((x, y) => {
    const ox = isOpenAppeal(x)
    const oy = isOpenAppeal(y)
    if (ox !== oy) return ox ? -1 : 1
    return ox ? x.created_at.localeCompare(y.created_at) : y.created_at.localeCompare(x.created_at)
  })
}
