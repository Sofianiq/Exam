import { CheckCircle2, ClipboardCheck, Eye } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useInvalidate, useProgress, useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { useConfirm, useToast } from '../components/feedback'
import { CourseworkBadge } from '../components/grades/CourseworkPanel'
import { LoadError, failedQueries } from '../components/LoadError'
import { Button, Card, EmptyState, LoadingBlock, PageHeader, ProgressBar, Segmented, Select, StatusBadge, buttonClass } from '../components/ui'
import { backend } from '../data'
import { displayName, fmtDateTime, studentsText } from '../lib/format'
import { CW_STATUS_LABEL, SHIFT_LABEL, STATUS_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { canReview } from '../lib/perm'
import type { Round, SubjectStatus } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function ReviewPage() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const [status, setStatus] = useState<SubjectStatus | 'all'>('submitted')
  const [dept, setDept] = useState('')
  const [term, setTerm] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  // السعي مسار مستقل: يرفعه التدريسي وتعتمده اللجنة قبل نشره للطلبة
  const [picked, setRound] = useState<Round | 'cw' | null>(null)
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const progressQ = useProgress(s.yearId)
  const pmap = useMemo(() => new Map(progressQ.data?.map((p) => [p.subject_id, p])), [progressQ.data])
  if (!canReview(s.profile)) return <NotFoundPage />

  // ما ينتظر اللجنة في كل مسار؛ وتُفتح الصفحة على أول مسار فيه قوائم تنتظر
  const inDept = (subjectsQ.data ?? []).filter((x) => !dept || x.department_id === dept)
  const waiting: Record<Round | 'cw', number> = {
    cw: inDept.filter((x) => x.coursework_max > 0 && x.cw_status === 'submitted').length,
    1: inDept.filter((x) => x.status === 'submitted').length,
    2: inDept.filter((x) => x.status === 'approved' && x.r2_status === 'submitted').length,
  }
  const round = picked ?? (waiting[1] ? 1 : waiting.cw ? 'cw' : waiting[2] ? 2 : 1)
  const tab = (v: Round | 'cw', label: string) => ({ value: v, label: waiting[v] ? `${label} (${waiting[v]})` : label })
  // في الدور الثاني: المواد المعتمدة في الدور الأول والتي فيها طلبة مكملون فقط، وفي السعي: المواد التي فيها سعي
  const all = (subjectsQ.data ?? []).filter((x) =>
    round === 1 ? true : round === 'cw' ? x.coursework_max > 0 : x.status === 'approved' && (pmap.get(x.id)?.n_r2_needed ?? 0) > 0,
  )
  const st = (x: (typeof all)[number]) => (round === 1 ? x.status : round === 'cw' ? x.cw_status : x.r2_status)
  const count = (v: SubjectStatus) => all.filter((x) => st(x) === v && (!dept || x.department_id === dept)).length
  const list = all
    .filter((x) => (status === 'all' || st(x) === status) && (!dept || x.department_id === dept) && (!term || x.term === term))
    .sort((a, b) => (round === 'cw' ? (a.cw_submitted_at ?? '').localeCompare(b.cw_submitted_at ?? '') : (a.submitted_at ?? '').localeCompare(b.submitted_at ?? '')))

  const approve = async (id: string, name: string, incomplete: number) => {
    const cw = round === 'cw'
    const ok = await confirm({
      title: cw ? 'اعتماد السعي' : 'اعتماد القائمة',
      message:
        incomplete > 0 ? (
          <span className="text-warning">
            تنبيه: يوجد {studentsText(incomplete)} {cw ? 'لم يُدخل سعيهم' : 'بدرجات ناقصة'} في «{name}». هل تريد الاعتماد؟
          </span>
        ) : cw ? (
          <>اعتماد سعي «{name}»؟ بعد الاعتماد يمكن نشره للطلبة في تطبيق الطالب.</>
        ) : (
          <>اعتماد قائمة درجات «{name}»؟</>
        ),
      confirmText: cw ? 'اعتماد السعي' : 'اعتماد',
    })
    if (!ok) return
    setBusy(id)
    try {
      if (cw) await backend.setCourseworkStatus(id, 'approved')
      else await backend.setSubjectStatus(id, 'approved', null, round)
      toast.success(cw ? 'تم اعتماد السعي' : 'تم اعتماد القائمة')
      void invalidate()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <PageHeader title="التدقيق والاعتماد" subtitle="السعي المرفوع من التدريسيين والقوائم المرسلة بانتظار تدقيق اللجنة الامتحانية" />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-5 [&>*]:max-w-full [&>[role=tablist]]:overflow-x-auto">
          <Segmented<Round | 'cw'>
            value={round}
            onChange={setRound}
            options={[tab('cw', 'السعي'), tab(1, 'الدور الأول'), tab(2, 'الدور الثاني')]}
          />
          <Segmented<SubjectStatus | 'all'>
            value={status}
            onChange={setStatus}
            options={
              round === 'cw'
                ? [
                    { value: 'submitted', label: `${CW_STATUS_LABEL.submitted} (${count('submitted')})` },
                    { value: 'returned', label: `${CW_STATUS_LABEL.returned} (${count('returned')})` },
                    { value: 'approved', label: `${CW_STATUS_LABEL.approved} (${count('approved')})` },
                    { value: 'draft', label: `${CW_STATUS_LABEL.draft} (${count('draft')})` },
                    { value: 'all', label: 'الكل' },
                  ]
                : [
                    { value: 'submitted', label: `${STATUS_LABEL.submitted} (${count('submitted')})` },
                    { value: 'returned', label: `معادة (${count('returned')})` },
                    { value: 'approved', label: `معتمدة (${count('approved')})` },
                    { value: 'draft', label: `مسودات (${count('draft')})` },
                    { value: 'all', label: 'الكل' },
                  ]
            }
          />
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="w-auto">
            <option value="">كل الأقسام</option>
            {s.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <Select value={term} onChange={(e) => setTerm(Number(e.target.value))} className="w-auto">
            <option value={0}>كلا الفصلين</option>
            <option value={1}>{TERM_LABEL[1]}</option>
            <option value={2}>{TERM_LABEL[2]}</option>
          </Select>
        </div>
        {/* لا اعتماد قبل معرفة من لم تُدخل درجاته: فلا تُعرض القوائم إن تعذر تحميل الاكتمال */}
        {subjectsQ.isLoading || progressQ.isLoading ? (
          <LoadingBlock />
        ) : failedQueries(subjectsQ, progressQ).length ? (
          <LoadError queries={failedQueries(subjectsQ, progressQ)} title="تعذر تحميل القوائم" />
        ) : list.length === 0 ? (
          <EmptyState icon={<ClipboardCheck />} title={round === 'cw' ? 'لا يوجد سعي في هذا التصنيف' : 'لا توجد قوائم في هذا التصنيف'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>المادة</th>
                  <th>القسم</th>
                  <th>المرحلة / الدراسة / الفصل</th>
                  <th>التدريسي</th>
                  <th>{round === 'cw' ? 'تاريخ الرفع' : 'تاريخ الإرسال'}</th>
                  <th className="min-w-32">الاكتمال</th>
                  <th>الحالة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((x) => {
                  const p = pmap.get(x.id)
                  const total = round === 2 ? (p?.n_r2_needed ?? 0) : (p?.n_students ?? 0)
                  const done = round === 2 ? (p?.n_r2_done ?? 0) : round === 'cw' ? (p?.n_cw_complete ?? 0) : (p?.n_complete ?? 0)
                  const ratio = total ? done / total : 0
                  return (
                    <tr key={x.id}>
                      <td className="font-medium text-ink">{x.name}</td>
                      <td>{s.deptById(x.department_id)?.name}</td>
                      <td className="whitespace-nowrap">
                        {stageShort(x.stage)} / {SHIFT_LABEL[x.shift]} / {TERM_LABEL[x.term]}
                      </td>
                      <td>{x.teacher_ids.map((id) => displayName(s.profileById(id))).join(' + ') || '—'}</td>
                      <td className="text-meta tabular-nums text-muted">{fmtDateTime(round === 1 ? x.submitted_at : round === 'cw' ? x.cw_submitted_at : x.r2_submitted_at)}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <ProgressBar value={ratio} tone={ratio >= 1 ? 'success' : 'primary'} />
                          <span className="text-meta tabular-nums text-muted">
                            {done}/{total}
                          </span>
                        </div>
                      </td>
                      <td>{round === 'cw' ? <CourseworkBadge status={st(x)} /> : <StatusBadge status={st(x)} />}</td>
                      <td>
                        <div className="flex justify-end gap-2">
                          <Link to={`/subjects/${x.id}${round === 2 ? '?round=2' : ''}`} className={buttonClass('secondary', 'sm')}>
                            <Eye /> تدقيق
                          </Link>
                          {st(x) === 'submitted' && (
                            <Button size="sm" variant="success" icon={<CheckCircle2 />} loading={busy === x.id} onClick={() => void approve(x.id, x.name, total - done)}>
                              {round === 'cw' ? 'اعتماد السعي' : 'اعتماد'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
