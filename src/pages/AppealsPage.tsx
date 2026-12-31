import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Clock3, DoorClosed, DoorOpen, ExternalLink, Inbox, MessageSquareReply, Search, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { APPEAL_TONE, appealCounts, appealScopeText, filterAppeals, isOpenAppeal, type AppealFilter } from '../app/appeals'
import { useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { errorText, useToast } from '../components/feedback'
import { usePushNews, usePushNow } from '../components/PushCard'
import { Button, Callout, Card, CardHeader, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader, Segmented, Select, StatCard, Textarea, StatusMark, type ShapeKind } from '../components/ui'
import { backend } from '../data'
import { fmtDateTime } from '../lib/format'
import { APPEAL_STATUS_LABEL, SHIFT_LABEL, stageShort } from '../lib/labels'
import { canViewAll } from '../lib/perm'
import type { AppealStatus, GradeAppeal } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/**
 * طلبات إعادة النظر في الدرجات التي يقدّمها الطلبة من بوابة الطالب.
 * اللجنة الامتحانية (ومن يرى كل الأقسام) تفتح باب التقديم وتغلقه وترد على الطلبات؛ رئيس القسم يطّلع على طلبات قسمه فقط.
 */

/** شكل حالة الطلب مع لونها: جديد معيّن، قيد المراجعة نصف دائرة، مقبول دائرة، مرفوض × */
const APPEAL_SHAPE: Record<AppealStatus, ShapeKind> = { pending: 'diamond', reviewing: 'half', accepted: 'dot', rejected: 'cross' }
export function AppealsPage() {
  const s = useSession()
  const qc = useQueryClient()
  const reviewer = canViewAll(s.profile)
  const isHead = s.profile.role === 'head'
  const [status, setStatus] = useState<AppealFilter>('open')
  const [dept, setDept] = useState('')
  const [q, setQ] = useState('')
  const [answering, setAnswering] = useState<GradeAppeal | null>(null)

  const listQ = useQuery({ queryKey: ['appeals', s.yearId], queryFn: () => backend.listAppeals(s.yearId), enabled: !!s.yearId && (reviewer || isHead) })
  const all = useMemo(() => listQ.data ?? [], [listQ.data])
  const counts = useMemo(() => appealCounts(dept ? all.filter((a) => a.student.department_id === dept) : all), [all, dept])
  const shown = useMemo(() => filterAppeals(all, { status, dept, q }), [all, status, dept, q])
  const subjectsQ = useSubjects({ year_id: s.yearId }, reviewer || isHead)

  if (!reviewer && !isHead) return <NotFoundPage />

  /** قائمة درجات المادة المعنية (للوصول السريع عند التدقيق) — بالمطابقة على الاسم والصف والفصل */
  const subjectLink = (a: GradeAppeal) => {
    const m = (subjectsQ.data ?? []).find(
      (x) => x.name === a.subject_name && x.department_id === a.student.department_id && x.stage === a.student.stage && x.shift === a.student.shift && (a.term === 0 || x.term === a.term),
    )
    return m ? `/subjects/${m.id}` : null
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="طلبات إعادة النظر"
        subtitle="اعتراضات الطلبة على درجاتهم المقدَّمة من بوابة الطالب. يرى الطالب حالة طلبه ورد اللجنة في حسابه."
        actions={
          reviewer && (
            <Select aria-label="القسم" className="w-auto min-w-44" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">كل الأقسام</option>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          )
        }
      />

      <WindowCard canEdit={reviewer} />

      {listQ.error ? (
        <Callout tone="danger">{errorText(listQ.error)}</Callout>
      ) : listQ.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="طلبات جديدة" value={counts.pending} icon={<Inbox className="size-5" />} tone={counts.pending ? 'gold' : 'neutral'} />
            <StatCard label="قيد المراجعة" value={counts.reviewing} icon={<Clock3 className="size-5" />} tone="info" />
            <StatCard label="مقبولة" value={counts.accepted} icon={<CheckCircle2 className="size-5" />} tone="success" />
            <StatCard label="مرفوضة" value={counts.rejected} icon={<XCircle className="size-5" />} tone="danger" />
          </div>

          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <Segmented<AppealFilter>
                size="sm"
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'open', label: `المفتوحة (${counts.open})` },
                  { value: 'pending', label: `جديدة (${counts.pending})` },
                  { value: 'reviewing', label: `قيد المراجعة (${counts.reviewing})` },
                  { value: 'accepted', label: `مقبولة (${counts.accepted})` },
                  { value: 'rejected', label: `مرفوضة (${counts.rejected})` },
                  { value: 'all', label: `الكل (${counts.all})` },
                ]}
              />
              <div className="relative ms-auto w-full sm:w-64">
                <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
                <Input className="ps-9" placeholder="بحث باسم الطالب أو المادة" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث باسم الطالب أو المادة" />
              </div>
            </div>
            {shown.length === 0 ? (
              <EmptyState icon={<Inbox className="size-5" />} title={all.length ? 'لا توجد طلبات بهذا التصنيف' : 'لم يقدّم الطلبة أي طلب بعد'}>
                {!all.length && 'تظهر هنا الطلبات بعد فتح باب التقديم ونشر النتائج في بوابة الطالب.'}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {shown.map((a) => {
                  const link = subjectLink(a)
                  return (
                    <li key={a.id} data-appeal={a.status} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link to={`/student/${a.student.id}`} className="font-semibold text-ink hover:text-primary-text hover:underline">
                              {a.student.full_name}
                            </Link>
                            <StatusMark tone={APPEAL_TONE[a.status]} shape={APPEAL_SHAPE[a.status]}>{APPEAL_STATUS_LABEL[a.status]}</StatusMark>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {s.deptById(a.student.department_id)?.name} — المرحلة {stageShort(a.student.stage)} — {SHIFT_LABEL[a.student.shift]} · قُدّم {fmtDateTime(a.created_at)}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {link && (
                            <Link to={link} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary-text hover:bg-primary-soft">
                              <ExternalLink className="size-4" />
                              قائمة درجات المادة
                            </Link>
                          )}
                          {reviewer && (
                            <Button size="sm" variant={isOpenAppeal(a) ? 'primary' : 'secondary'} icon={<MessageSquareReply className="size-4" />} onClick={() => setAnswering(a)}>
                              {isOpenAppeal(a) ? 'الرد' : 'تعديل الرد'}
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <div className="rounded-xl bg-surface-2 px-4 py-3">
                          <p className="text-xs font-semibold text-muted">
                            {a.subject_name} · {appealScopeText(a)}
                          </p>
                          <p className="mt-1 whitespace-pre-line text-sm text-ink">{a.reason}</p>
                        </div>
                        <div className="rounded-xl border border-dashed border-line px-4 py-3">
                          <p className="text-xs font-semibold text-muted">رد اللجنة</p>
                          {a.response ? <p className="mt-1 whitespace-pre-line text-sm text-ink">{a.response}</p> : <p className="mt-1 text-sm text-faint">لم يُرد بعد</p>}
                          {a.handled_by_name && (
                            <p className="mt-1.5 text-xs text-faint">
                              {a.handled_by_name}
                              {a.handled_at ? ` · ${fmtDateTime(a.handled_at)}` : a.updated_at ? ` · ${fmtDateTime(a.updated_at)}` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </>
      )}

      {answering && (
        <RespondDialog
          appeal={answering}
          onClose={() => setAnswering(null)}
          onDone={() => {
            setAnswering(null)
            void qc.invalidateQueries({ queryKey: ['appeals'] })
          }}
        />
      )}
    </div>
  )
}

/** باب تقديم الطلبات في البوابة: مفتوح أو مغلق مع ملاحظة تظهر للطلبة */
function WindowCard({ canEdit }: { canEdit: boolean }) {
  const s = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['portal', s.yearId], queryFn: () => backend.portalOverview(s.yearId), enabled: !!s.yearId })
  const open = !!q.data?.settings.appeals_open
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const noteValue = note ?? q.data?.settings.appeals_note ?? ''
  const portalOff = q.data && !q.data.settings.enabled

  const save = async (next: boolean) => {
    setBusy(true)
    try {
      await backend.setAppealsOpen(next, noteValue)
      await qc.invalidateQueries({ queryKey: ['portal'] })
      setNote(null)
      toast.success(next ? (open ? 'حُفظت الملاحظة' : 'فُتح باب طلبات إعادة النظر في بوابة الطالب') : 'أُغلق باب طلبات إعادة النظر')
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        icon={open ? <DoorOpen className="size-5" /> : <DoorClosed className="size-5" />}
        title={
          <span className="flex items-center gap-2">
            باب التقديم في بوابة الطالب
            {q.data && <StatusMark tone={open ? 'success' : 'neutral'} shape={open ? 'square' : 'ring'}>{open ? 'مفتوح' : 'مغلق'}</StatusMark>}
          </span>
        }
        subtitle={
          open
            ? 'يستطيع الطالب تقديم طلب على أي مادة منشورة له (طلب مفتوح واحد لكل مادة، و10 طلبات يومياً كحد أعلى).'
            : 'لا يظهر زر «طلب إعادة النظر» للطلبة. افتحه بعد إعلان النتائج للمدة التي تقررها اللجنة.'
        }
        actions={
          canEdit && q.data ? (
            <Button variant={open ? 'secondary' : 'primary'} loading={busy} data-appeals-toggle onClick={() => void save(!open)}>
              {open ? 'إغلاق باب التقديم' : 'فتح باب التقديم'}
            </Button>
          ) : undefined
        }
      />
      {canEdit && q.data && (
        <div className="flex flex-wrap items-end gap-3 px-5 py-4">
          <Field label="ملاحظة للطلبة (اختيارية)" hint="مثلاً: تُقبل الطلبات حتى نهاية الأسبوع." className="min-w-64 flex-1">
            <Input value={noteValue} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {open && note !== null && note !== (q.data.settings.appeals_note ?? '') && (
            <Button loading={busy} onClick={() => void save(true)}>
              حفظ الملاحظة
            </Button>
          )}
        </div>
      )}
      {portalOff && (
        <div className="px-5 pb-4">
          <Callout tone="warning">بوابة الطالب موقوفة حالياً من صفحة «بوابة الطلبة»، فلن يصل الطلبة إلى باب التقديم حتى تُفعَّل.</Callout>
        </div>
      )}
    </Card>
  )
}

const RESPONSES: { value: Exclude<AppealStatus, 'pending'>; label: string }[] = [
  { value: 'reviewing', label: 'قيد المراجعة' },
  { value: 'accepted', label: 'قبول' },
  { value: 'rejected', label: 'رفض' },
]

function RespondDialog({ appeal, onClose, onDone }: { appeal: GradeAppeal; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const push = usePushNews()
  const pushNow = usePushNow()
  const [status, setStatus] = useState<Exclude<AppealStatus, 'pending'>>(appeal.status === 'pending' ? 'reviewing' : appeal.status)
  const [text, setText] = useState(appeal.response ?? '')
  const [busy, setBusy] = useState(false)
  const final = status !== 'reviewing'
  const missing = final && !text.trim()

  const submit = async () => {
    setBusy(true)
    try {
      await backend.respondAppeal(appeal.id, status, text.trim() || null)
      if (push?.ready) void pushNow('حُفظ الرد')
      toast.success(status === 'reviewing' ? 'حُدّثت حالة الطلب' : status === 'accepted' ? 'قُبل الطلب وأُرسل الرد إلى الطالب' : 'رُفض الطلب وأُرسل الرد إلى الطالب')
      onDone()
    } catch (e) {
      toast.error(e)
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`الرد على طلب ${appeal.student.full_name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button variant="primary" loading={busy} disabled={missing} onClick={() => void submit()}>
            حفظ الرد
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-surface-2 px-4 py-3 text-sm">
          <p className="text-xs font-semibold text-muted">
            {appeal.subject_name} · {appealScopeText(appeal)}
          </p>
          <p className="mt-1 whitespace-pre-line text-ink">{appeal.reason}</p>
        </div>
        <Field label="القرار">
          <Segmented value={status} onChange={setStatus} options={RESPONSES} />
        </Field>
        <Field label={final ? 'رد اللجنة (يظهر للطالب)' : 'ملاحظة للطالب (اختيارية)'} error={missing ? 'اكتب رد اللجنة قبل القبول أو الرفض' : null}>
          <Textarea rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={final ? 'مثلاً: رُوجعت ورقة الإجابة وعُدّلت الدرجة…' : 'مثلاً: أُحيل الطلب إلى مدرّس المادة.'} />
        </Field>
        {push?.opened && status !== appeal.status && <p className="text-caption text-muted">يصل إلى هاتف الطالب أن {final ? 'الرد وصل، بلا ذكر القبول أو الرفض' : 'الطلب قيد المراجعة'}، إن كان قد فعّل الإشعارات.</p>}
        {status === 'accepted' && (
          <Callout tone="info">
            قبول الطلب لا يغيّر الدرجة تلقائياً: عدّل الدرجة من قائمة درجات المادة واعتمدها، ثم أعد نشر النتيجة من صفحة «بوابة الطلبة» حتى تظهر للطالب.
          </Callout>
        )}
      </div>
    </Modal>
  )
}
