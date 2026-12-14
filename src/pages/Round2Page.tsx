import { ArrowLeft, CheckCircle2, ClipboardCheck, Hourglass, PencilLine, RotateCcw, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProgress, useSubjects } from '../app/queries'
import { ROUND2_STATE_LABEL, round2Rows, round2Summary, visibleForRound2, type Round2State } from '../app/round2'
import { useSession } from '../app/session'
import { errorText } from '../components/feedback'
import { Badge, Button, Callout, Card, EmptyState, Input, LoadingBlock, PageHeader, ProgressBar, Segmented, Select, StatCard, cx } from '../components/ui'
import { displayName, yearLabel } from '../lib/format'
import { normalizeArabic } from '../lib/parse'
import { SHIFT_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { gradeEditBlockR2 } from '../lib/perm'

const STATE_TONE: Record<Round2State, 'neutral' | 'warning' | 'info' | 'success' | 'danger' | 'gold'> = {
  waiting_r1: 'neutral',
  todo: 'warning',
  ready: 'gold',
  submitted: 'info',
  returned: 'danger',
  approved: 'success',
}

type Filter = 'all' | 'action' | 'submitted' | 'approved' | 'waiting'
const matches = (f: Filter, st: Round2State) =>
  f === 'all' ||
  (f === 'action' && (st === 'todo' || st === 'returned' || st === 'ready')) ||
  (f === 'submitted' && st === 'submitted') ||
  (f === 'approved' && st === 'approved') ||
  (f === 'waiting' && st === 'waiting_r1')

/**
 * صفحة الدور الثاني: مكان واحد لكل مواد الدور الثاني بدل البحث عنها داخل كل مادة.
 * تعرض لكل مادة عدد طلبة الدور الثاني وما أُدخل من درجاتهم وحالة القائمة، مع زر يفتح إدخال درجاتها مباشرة.
 */
export function Round2Page() {
  const s = useSession()
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const progressQ = useProgress(s.yearId)
  const seeAll = s.profile.role !== 'teacher' && s.profile.role !== 'head'
  const [dept, setDept] = useState('')
  const [term, setTerm] = useState<0 | 1 | 2>(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  const rows = useMemo(
    () => round2Rows((subjectsQ.data ?? []).filter((x) => visibleForRound2(s.profile, x)), progressQ.data ?? []),
    [subjectsQ.data, progressQ.data, s.profile],
  )
  const scoped = rows.filter((r) => (!dept || r.subject.department_id === dept) && (!term || r.subject.term === term))
  const sum = round2Summary(scoped)
  const t = normalizeArabic(q)
  const shown = scoped.filter((r) => matches(filter, r.state) && (!t || normalizeArabic(r.subject.name).includes(t)))
  const loading = subjectsQ.isLoading || progressQ.isLoading
  const error = subjectsQ.error ?? progressQ.error

  return (
    <div className="space-y-6">
      <PageHeader
        title="الدور الثاني"
        subtitle={`كل مواد الدور الثاني في مكان واحد — السنة الدراسية ${yearLabel(s.year?.label)}. السعي ثابت، ويُدخل الامتحان النهائي فقط للطلبة غير الناجحين في الدور الأول.`}
        actions={
          <>
            {seeAll && (
              <Select aria-label="القسم" className="w-auto min-w-48" value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">كل الأقسام</option>
                {s.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
            <Segmented<0 | 1 | 2>
              value={term}
              onChange={setTerm}
              options={[
                { value: 0, label: 'الفصلان' },
                { value: 1, label: TERM_LABEL[1] },
                { value: 2, label: TERM_LABEL[2] },
              ]}
            />
          </>
        }
      />

      {error ? (
        <Callout tone="danger">{errorText(error)}</Callout>
      ) : loading ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState icon={<CheckCircle2 className="size-6 text-success" />} title="لا يوجد دور ثانٍ حالياً">
            لا توجد {s.profile.role === 'teacher' ? 'في موادك ' : ''}مواد فيها طلبة غير ناجحين في الدور الأول.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="مواد فيها دور ثانٍ" value={sum.subjects} hint={sum.waitingR1 ? `${sum.waitingR1} بانتظار اعتماد الدور الأول` : undefined} icon={<RotateCcw className="size-5" />} />
            <StatCard
              label="طلبة الدور الثاني"
              value={sum.students}
              hint={`في كل المواد — أُدخلت درجات ${sum.entered} منهم`}
              icon={<Users className="size-5" />}
              tone="gold"
            />
            <StatCard label="قوائم تنتظر الإدخال" value={sum.pendingEntry} icon={<PencilLine className="size-5" />} tone={sum.pendingEntry ? 'warning' : 'success'} />
            <StatCard label="بانتظار التدقيق / معتمدة" value={`${sum.awaitingReview} / ${sum.approved}`} icon={<ClipboardCheck className="size-5" />} tone="info" />
          </div>

          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <Segmented<Filter>
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `الكل (${scoped.length})` },
                  { value: 'action', label: `تحتاج إدخالاً أو إرسالاً (${scoped.filter((r) => matches('action', r.state)).length})` },
                  { value: 'submitted', label: `بانتظار التدقيق (${sum.awaitingReview})` },
                  { value: 'approved', label: `معتمدة (${sum.approved})` },
                  ...(sum.waitingR1 ? [{ value: 'waiting' as Filter, label: `بانتظار الدور الأول (${sum.waitingR1})` }] : []),
                ]}
              />
              <div className="relative ms-auto w-full sm:w-64">
                <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
                <Input className="ps-9" placeholder="بحث باسم المادة" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث باسم المادة" />
              </div>
            </div>
            {shown.length === 0 ? (
              <EmptyState icon={<Hourglass className="size-6" />} title="لا توجد مواد بهذا التصنيف" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-surface-2 text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2.5 text-start font-semibold">المادة</th>
                      <th className="px-3 py-2.5 text-start font-semibold">الصف</th>
                      <th className="px-3 py-2.5 text-start font-semibold">التدريسي</th>
                      <th className="px-3 py-2.5 font-semibold">طلبة الدور الثاني</th>
                      <th className="w-44 px-3 py-2.5 font-semibold">الإدخال</th>
                      <th className="px-3 py-2.5 font-semibold">حالة القائمة</th>
                      <th className="px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shown.map((r) => {
                      const deptRow = s.deptById(r.subject.department_id)
                      const canEdit = gradeEditBlockR2(s.profile, r.subject, s.settings, deptRow) == null
                      const open = r.state !== 'waiting_r1'
                      return (
                        <tr key={r.subject.id} data-round2={r.state} className="hover:bg-surface-2/60">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-ink">{r.subject.name}</div>
                            <div className="text-xs text-muted">{TERM_LABEL[r.subject.term]}</div>
                          </td>
                          <td className="px-3 py-3 text-muted">
                            {seeAll && <div className="text-ink">{deptRow?.name}</div>}
                            <div className="whitespace-nowrap">
                              المرحلة {stageShort(r.subject.stage)} — {SHIFT_LABEL[r.subject.shift]}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-muted">{r.subject.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean).join(' + ') || '—'}</td>
                          <td className="px-3 py-3 text-center font-bold tabular-nums">{r.needed}</td>
                          <td className="px-3 py-3">
                            <div className="mb-1 text-center text-xs tabular-nums text-muted">
                              {open ? `${r.done} من ${r.needed}` : '—'}
                            </div>
                            <ProgressBar value={open ? r.done / r.needed : 0} tone={r.done >= r.needed ? 'success' : 'gold'} />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <Badge tone={STATE_TONE[r.state]}>{ROUND2_STATE_LABEL[r.state]}</Badge>
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Link to={open ? `/subjects/${r.subject.id}?round=2` : `/subjects/${r.subject.id}`}>
                              <Button size="sm" variant={open && canEdit && r.state !== 'approved' ? 'primary' : 'secondary'} icon={<ArrowLeft className="size-4" />}>
                                {!open ? 'الدور الأول' : canEdit && r.state !== 'approved' && r.state !== 'submitted' ? 'إدخال الدرجات' : 'عرض'}
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className={cx('text-xs text-muted')}>
            تظهر هنا المواد التي فيها طلبة راسبون أو غائبون أو محرومون أو مؤجلون في الدور الأول. يُفتح إدخال الدور الثاني لكل مادة بعد اعتماد نتائج دورها الأول.
          </p>
        </>
      )}
    </div>
  )
}
