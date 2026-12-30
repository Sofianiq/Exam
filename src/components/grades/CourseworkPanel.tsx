import { BadgeCheck, Check, CheckCircle2, Lock, LockOpen, Send, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { fmtDateTime, ofStudents } from '../../lib/format'
import { CW_STATUS_LABEL } from '../../lib/labels'
import type { Subject, SubjectStatus } from '../../lib/types'
import { Button, ProgressBar, STATUS_SHAPE, STATUS_TONE, StatusMark, cx } from '../ui'

/** حالة السعي: حبّة بلون الحالة وشكلها (نفس مفردات حالة القائمة) */
export function CourseworkBadge({ status, prefix }: { status: SubjectStatus; prefix?: string }) {
  return (
    <StatusMark tone={STATUS_TONE[status]} shape={STATUS_SHAPE[status]}>
      {prefix}
      {CW_STATUS_LABEL[status]}
    </StatusMark>
  )
}

type StepState = 'done' | 'current' | 'todo'

/** مراحل السعي: إدخال ← رفع إلى اللجنة ← تدقيق اللجنة واعتماده */
function Steps({ status, complete }: { status: SubjectStatus; complete: boolean }) {
  const editing = status === 'draft' || status === 'returned'
  const steps: { label: string; state: StepState }[] = [
    { label: 'إدخال السعي', state: editing ? (complete ? 'done' : 'current') : 'done' },
    { label: 'الرفع إلى اللجنة الامتحانية', state: editing ? (complete ? 'current' : 'todo') : 'done' },
    { label: 'تدقيق اللجنة واعتماده', state: status === 'approved' ? 'done' : status === 'submitted' ? 'current' : 'todo' },
  ]
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-line bg-surface-2/50 px-5 py-3" aria-label="مراحل السعي">
      {steps.map((st, i) => (
        <li key={st.label} className="flex items-center gap-2" data-step={st.state}>
          {i > 0 && <span aria-hidden className={cx('h-px w-6 sm:w-10', st.state === 'todo' ? 'bg-line-strong' : 'bg-success')} />}
          <span
            className={cx(
              'grid size-6 shrink-0 place-items-center rounded-full text-caption font-semibold tabular-nums',
              st.state === 'done' && 'bg-success text-on-success',
              st.state === 'current' && 'bg-primary-soft text-primary-text ring-2 ring-primary',
              st.state === 'todo' && 'bg-surface-3 text-muted',
            )}
          >
            {st.state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
          </span>
          <span className={cx('text-meta', st.state === 'todo' ? 'text-muted' : 'font-medium text-ink')}>{st.label}</span>
          {st.state === 'done' && <span className="sr-only">(مكتملة)</span>}
        </li>
      ))}
    </ol>
  )
}

/** ختم الاكتمال: دائرة خضراء كبيرة بعلامة صح (يظهر للتدريسي بعد رفع السعي، ومزدوجاً بعد اعتماده) */
function Seal({ approved }: { approved: boolean }) {
  return (
    <span className="relative grid size-14 shrink-0 place-items-center rounded-full bg-success-soft ring-4 ring-success/15" aria-hidden>
      {approved ? <BadgeCheck className="size-8 text-success" /> : <CheckCircle2 className="size-8 text-success" />}
    </span>
  )
}

interface TeacherProps {
  subject: Subject
  complete: number
  count: number
  canSubmit: boolean
  /** سبب منع التعديل غير الرفع والاعتماد (مثل غلق الإدخال) */
  blockedBy: string | null
  acting: boolean
  onSubmit: () => void
}

/** لوحة السعي للتدريسي: المراحل، وزر الرفع، وعلامة الاكتمال بعد الرفع */
export function CourseworkTeacherPanel({ subject, complete, count, canSubmit, blockedBy, acting, onSubmit }: TeacherProps) {
  const st = subject.cw_status
  const editing = st === 'draft' || st === 'returned'
  const all = count > 0 && complete >= count
  return (
    <section className="card mb-4 overflow-hidden" data-cw-panel={st}>
      <Steps status={st} complete={all} />
      {editing ? (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5 py-4">
          <div className="min-w-56 flex-1">
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-meta text-muted">
              <span>
                أُدخل سعي <b className="font-semibold text-ink tabular-nums">{complete}</b> من <span className="tabular-nums">{ofStudents(count)}</span>
              </span>
              {all && (
                <span className="inline-flex items-center gap-1 font-medium text-success">
                  <Check className="size-4" strokeWidth={3} /> اكتمل الإدخال
                </span>
              )}
            </div>
            <ProgressBar value={count ? complete / count : 0} tone={all ? 'success' : 'primary'} />
            <p className="mt-2 flex items-center gap-1.5 text-caption text-muted">
              <Lock className="size-3.5 shrink-0" />
              {blockedBy ?? 'بعد الرفع يُقفل السعي ولا يمكن تعديله إلا إذا أعاد مدير النظام فتحه.'}
            </p>
          </div>
          {canSubmit && (
            <Button variant="primary" icon={<Send className="size-4" />} loading={acting} onClick={onSubmit} data-cw-submit>
              رفع السعي إلى اللجنة الامتحانية
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4 px-5 py-5" data-cw-done>
          <Seal approved={st === 'approved'} />
          <div className="min-w-0 flex-1">
            <h2 className="text-title font-semibold text-ink">
              {st === 'approved' ? 'اعتمدت اللجنة الامتحانية السعي' : 'اكتمل: رُفع السعي إلى اللجنة الامتحانية'}
            </h2>
            <p className="mt-1 text-body text-muted">
              {st === 'approved' ? (
                <>
                  {subject.cw_reviewed_at && <span className="tabular-nums">{fmtDateTime(subject.cw_reviewed_at)} — </span>}
                  شكراً لجهودك، وأصبح السعي جاهزاً للنشر للطلبة في تطبيق الطالب.
                </>
              ) : (
                <>
                  {subject.cw_submitted_at && <span className="tabular-nums">{fmtDateTime(subject.cw_submitted_at)} — </span>}
                  شكراً لجهودك القيّمة في هذه المادة، والسعي الآن بانتظار تدقيق اللجنة واعتماده.
                </>
              )}
            </p>
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2.5 py-0.5 text-caption font-medium text-muted">
              <Lock className="size-3.5" /> مقفل: لا يُعدَّل إلا بإذن مدير النظام
            </p>
          </div>
        </div>
      )}
    </section>
  )
}

interface StaffProps {
  subject: Subject
  complete: number
  count: number
  submittedBy: string | null
  actions: { submit: boolean; approve: boolean; reopen: boolean }
  acting: boolean
  onSubmit: () => void
  onApprove: () => void
  onReopen: () => void
  /** معلومات إضافية تُعرض في الشريط (اختياري) */
  extra?: ReactNode
}

/** شريط السعي لأعضاء اللجنة: حالته ومن رفعه ومتى واكتماله، مع الاعتماد وإعادة الفتح (لمدير النظام) */
export function CourseworkStaffBar({ subject, complete, count, submittedBy, actions, acting, onSubmit, onApprove, onReopen, extra }: StaffProps) {
  const st = subject.cw_status
  return (
    <div className="card mb-4 overflow-hidden" data-cw-bar={st}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta text-muted">
          <span className="font-semibold text-ink">السعي الفصلي</span>
          <CourseworkBadge status={st} />
          {st === 'submitted' && (
            <span>
              رفعه {submittedBy || 'التدريسي'}
              {subject.cw_submitted_at && <span className="tabular-nums"> — {fmtDateTime(subject.cw_submitted_at)}</span>}
            </span>
          )}
          {st === 'approved' && subject.cw_reviewed_at && <span className="tabular-nums">اعتُمد في {fmtDateTime(subject.cw_reviewed_at)}</span>}
          {(st === 'draft' || st === 'returned') && <span>لم يرفعه التدريسي إلى اللجنة بعد</span>}
          <span className="text-faint">·</span>
          <span>
            مكتمل <b className="font-semibold text-ink tabular-nums">{complete}</b> من <span className="tabular-nums">{count}</span>
          </span>
          {extra}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {actions.submit && (
            <Button size="sm" icon={<Send className="size-4" />} loading={acting} onClick={onSubmit}>
              رفع السعي إلى اللجنة
            </Button>
          )}
          {actions.approve && (
            <Button variant="success" size="sm" icon={<CheckCircle2 className="size-4" />} loading={acting} onClick={onApprove} data-cw-approve>
              اعتماد السعي
            </Button>
          )}
          {actions.reopen && (
            <Button size="sm" icon={<LockOpen className="size-4" />} loading={acting} onClick={onReopen} data-cw-reopen>
              إعادة فتح السعي للتدريسي
            </Button>
          )}
        </div>
      </div>
      {st === 'returned' && subject.cw_note && (
        <p className="flex items-start gap-2 border-t border-line bg-warning-soft/50 px-4 py-2 text-meta text-ink">
          <Undo2 className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <b className="font-semibold">أعاد مدير النظام فتح السعي:</b> {subject.cw_note}
          </span>
        </p>
      )}
    </div>
  )
}
