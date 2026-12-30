import { ArrowLeft, BookMarked, ChevronLeft, GraduationCap, Moon, Sun } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { completionOf, studentCount, useProgress } from '../app/queries'
import { useSession } from '../app/session'
import { LoadError, failedQueries } from '../components/LoadError'
import { Card, LoadingBlock, PageHeader, ProgressBar, STATUS_SHAPE, Shape, StatusMark, buttonClass } from '../components/ui'
import { studentsText, subjectsText, yearLabel } from '../lib/format'
import { SHIFT_LABEL, stageLabel } from '../lib/labels'
import { canSeeDepartment, entryOpenFor } from '../lib/perm'
import type { Shift } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function DepartmentsPage() {
  const s = useSession()
  const progressQ = useProgress(s.yearId)
  const rows = progressQ.data ?? []
  const visible = s.departments.filter((d) => canSeeDepartment(s.profile, d.id))
  if (!visible.length && s.departments.length) return <NotFoundPage /> // التدريسي: صفحته «موادي الدراسية»
  return (
    <div>
      <PageHeader title="الأقسام العلمية" subtitle={`${s.settings.college_name} — السنة الدراسية ${yearLabel(s.year?.label)}`} />
      {progressQ.isLoading ? (
        <LoadingBlock />
      ) : failedQueries(progressQ).length ? (
        <LoadError queries={failedQueries(progressQ)} title="تعذر تحميل بيانات الأقسام" />
      ) : (
        /* جدول مسطّر بدل بطاقات متكررة: المعلومات نفسها (الدراسة، الإدخال، المواد، الطلبة، المعتمدة، الإنجاز) */
        <Card className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>القسم</th>
                <th className="text-center!">المواد</th>
                <th className="hidden text-center! sm:table-cell">الطلبة</th>
                <th className="hidden text-center! sm:table-cell">معتمدة</th>
                <th className="w-48">إنجاز إدخال الدرجات</th>
                <th className="w-32" />
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => {
                const dr = rows.filter((r) => r.department_id === d.id)
                const c = completionOf(dr)
                return (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/departments/${d.id}`} className="text-body font-semibold text-ink hover:text-primary-text hover:underline">
                        قسم {d.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Sun className="size-4 text-faint" /> صباحي
                        </span>
                        {d.has_evening && (
                          <span className="inline-flex items-center gap-1">
                            <Moon className="size-4 text-faint" /> مسائي
                          </span>
                        )}
                        {!entryOpenFor(s.settings, d) && (
                          <StatusMark tone="danger" shape="cross">
                            الإدخال مغلق
                          </StatusMark>
                        )}
                      </div>
                    </td>
                    <td className="text-center tabular-nums">{dr.length}</td>
                    <td className="hidden text-center tabular-nums sm:table-cell">{studentCount(dr)}</td>
                    <td className="hidden text-center tabular-nums sm:table-cell">{dr.filter((r) => r.status === 'approved').length}</td>
                    <td>
                      <div className="flex items-center gap-3">
                        <ProgressBar value={c.ratio} tone={c.ratio >= 1 ? 'success' : 'primary'} />
                        <span className="w-10 text-end text-meta font-medium tabular-nums">{Math.round(c.ratio * 100)}%</span>
                      </div>
                    </td>
                    <td className="text-end">
                      <Link to={`/departments/${d.id}`} className="inline-flex items-center gap-1 text-meta font-medium whitespace-nowrap text-primary-text hover:underline">
                        عرض المراحل <ArrowLeft className="size-4" />
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

export function DepartmentPage() {
  const { deptId } = useParams()
  const s = useSession()
  const dept = s.deptById(deptId)
  const progressQ = useProgress(s.yearId)
  if (!dept || !canSeeDepartment(s.profile, dept.id)) return <NotFoundPage />
  const rows = (progressQ.data ?? []).filter((r) => r.department_id === dept.id)
  const shifts: Shift[] = dept.has_evening ? ['morning', 'evening'] : ['morning']
  const stages = Array.from({ length: dept.stages }, (_, i) => i + 1)

  return (
    <div>
      <PageHeader
        crumbs={
          <>
            <Link to="/departments" className="hover:text-ink">
              الأقسام
            </Link>
            <ChevronLeft className="size-4" />
            <span>{dept.name}</span>
          </>
        }
        title={`قسم ${dept.name}`}
        subtitle={`اختر المرحلة ونوع الدراسة لإدارة المواد والطلبة والدرجات — ${yearLabel(s.year?.label)}`}
        actions={
          <>
            {!entryOpenFor(s.settings, dept) && (
              <StatusMark tone="danger" shape="cross">
                إدخال الدرجات مغلق لهذا القسم
              </StatusMark>
            )}
            <Link to={`/departments/${dept.id}/plan`} className={buttonClass('secondary', 'md')}>
              <BookMarked /> الخطة الدراسية
            </Link>
          </>
        }
      />
      {progressQ.isLoading ? (
        <LoadingBlock />
      ) : failedQueries(progressQ).length ? (
        <LoadError queries={failedQueries(progressQ)} title="تعذر تحميل بيانات القسم" />
      ) : (
        <div className="space-y-6">
          {stages.map((stage) => (
            <section key={stage}>
              <h2 className="mb-3 flex items-baseline gap-3 border-t border-line-strong pt-3 text-lead font-semibold text-ink">
                <span className="font-display text-title font-semibold text-gold-text tabular-nums">{stage}</span>
                {stageLabel(stage)}
              </h2>
              <Card className="divide-y divide-line">
                {shifts.map((shift) => {
                  const cr = rows.filter((r) => r.stage === stage && r.shift === shift)
                  const c = completionOf(cr)
                  const t1 = cr.filter((r) => r.term === 1).length
                  const t2 = cr.filter((r) => r.term === 2).length
                  const students = studentCount(cr)
                  const n = (st: string) => cr.filter((r) => r.status === st).length
                  return (
                    <Link
                      key={shift}
                      to={`/class/${dept.id}/${stage}/${shift}`}
                      className="group grid gap-x-8 gap-y-2 px-4 py-3.5 transition-colors duration-[120ms] hover:bg-surface-2/60 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="flex items-center gap-2 text-body font-semibold text-ink">
                            {shift === 'morning' ? <Sun className="size-4 text-gold" /> : <Moon className="size-4 text-info" />}
                            الدراسة {SHIFT_LABEL[shift] === 'صباحي' ? 'الصباحية' : 'المسائية'}
                          </span>
                          <span className="flex items-center gap-1 text-meta text-muted">
                            <GraduationCap className="size-4 text-faint" /> {students ? studentsText(students) : 'لا طلبة'}
                          </span>
                        </div>
                        {cr.length === 0 ? (
                          <p className="mt-1 text-meta text-muted">لم تُضف مواد بعد — اضغط لإضافة المواد والطلبة</p>
                        ) : (
                          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
                            <span>
                              الفصل الأول: <b className="font-semibold text-ink tabular-nums">{subjectsText(t1)}</b>
                            </span>
                            <span>
                              الفصل الثاني: <b className="font-semibold text-ink tabular-nums">{subjectsText(t2)}</b>
                            </span>
                            {n('submitted') > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Shape kind={STATUS_SHAPE.submitted} size={9} className="text-info" /> {n('submitted')} بانتظار التدقيق
                              </span>
                            )}
                            {n('returned') > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Shape kind={STATUS_SHAPE.returned} size={9} className="text-warning" /> {n('returned')} معادة
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1">
                              <Shape kind={STATUS_SHAPE.approved} size={9} className="text-success" /> {n('approved')} معتمدة
                            </span>
                          </p>
                        )}
                      </div>
                      {cr.length > 0 ? (
                        <div className="flex items-center gap-3">
                          <ProgressBar value={c.ratio} tone={c.ratio >= 1 ? 'success' : 'primary'} />
                          <span className="w-10 text-end text-meta font-medium tabular-nums">{Math.round(c.ratio * 100)}%</span>
                        </div>
                      ) : (
                        <span />
                      )}
                      <span className="inline-flex items-center gap-1 text-meta font-medium whitespace-nowrap text-primary-text">
                        فتح <ArrowLeft className="size-4 transition-transform duration-[120ms] group-hover:-translate-x-0.5" />
                      </span>
                    </Link>
                  )
                })}
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
