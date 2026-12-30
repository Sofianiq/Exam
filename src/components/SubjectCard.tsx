import { ArrowLeft, Check, MessageSquareWarning } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSession } from '../app/session'
import { displayName, fmtDateTime, ofStudents } from '../lib/format'
import { SHIFT_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'
import type { Subject, SubjectProgress } from '../lib/types'
import { CourseworkBadge } from './grades/CourseworkPanel'
import { ProgressBar, StatusBadge, cx } from './ui'

/**
 * مادة في قائمة مسطّرة (صفٌّ لا بطاقة): الاسم والقسم والمرحلة والدراسة والفصل والتدريسيون، والحالة،
 * وملاحظة اللجنة للقائمة المعادة، والإنجاز. المعلومات نفسها التي كانت في البطاقة.
 * يوضع داخل حاوية ذات خطوط فاصلة (Card مع divide-y).
 *
 * coursework: عرض التدريسي — مهمته السعي فقط، فتظهر حالة السعي وعدد من أُدخل سعيهم،
 * وعلامة اكتمال بعد رفعه إلى اللجنة، وملاحظة مدير النظام إن أعاد فتحه
 */
export function SubjectCard({ subject, progress, coursework }: { subject: Subject; progress?: SubjectProgress; coursework?: { done: number } }) {
  const s = useSession()
  const dept = s.deptById(subject.department_id)
  const total = progress?.n_students ?? 0
  const done = coursework ? coursework.done : (progress?.n_complete ?? 0)
  const ratio = total ? Math.min(1, done / total) : 0
  const teachers = subject.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean)
  const cw = coursework ? subject.cw_status : null
  const returned = coursework ? cw === 'returned' : subject.status === 'returned'
  const note = coursework ? subject.cw_note : subject.status_note
  const sent = cw === 'submitted' || cw === 'approved'
  return (
    <Link
      to={`/subjects/${subject.id}`}
      data-subject-cw={cw ?? undefined}
      className={cx(
        'group grid gap-x-8 gap-y-3 px-4 py-3.5 transition-colors duration-[120ms] hover:bg-surface-2/60 md:grid-cols-[minmax(0,1fr)_13rem_15rem] md:items-center',
        returned && 'border-s-[3px] border-s-warning',
      )}
    >
      <div className="min-w-0">
        <h3 className="text-body font-semibold text-ink">{subject.name}</h3>
        <p className="mt-0.5 text-meta text-muted">
          {dept?.name} — {stageLabel(subject.stage)} — {SHIFT_LABEL[subject.shift]} — {TERM_LABEL[subject.term]}
        </p>
        <p className="mt-0.5 truncate text-caption text-muted">{teachers.join(' + ') || 'لم يُحدد تدريسي'}</p>
        {returned && note && (
          <p className="mt-2 flex gap-2 text-meta text-ink">
            <MessageSquareWarning className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <b className="font-semibold">{coursework ? 'ملاحظة مدير النظام:' : 'ملاحظة اللجنة:'}</b> {note}
            </span>
          </p>
        )}
      </div>
      {sent ? (
        <div className="flex items-center gap-2.5 text-meta" data-cw-complete>
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-success text-on-success" aria-hidden>
            <Check className="size-4" strokeWidth={3} />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-success">{cw === 'approved' ? 'اعتمدته اللجنة' : 'اكتمل ورُفع إلى اللجنة'}</span>
            {(cw === 'approved' ? subject.cw_reviewed_at : subject.cw_submitted_at) && (
              <span className="block text-caption text-muted tabular-nums">{fmtDateTime((cw === 'approved' ? subject.cw_reviewed_at : subject.cw_submitted_at)!)}</span>
            )}
          </span>
        </div>
      ) : (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-caption text-muted">
            <span>
              {coursework ? 'السعي' : 'الإنجاز'}: <b className="font-semibold text-ink tabular-nums">{done}</b> من <span className="tabular-nums">{ofStudents(total)}</span>
            </span>
            <span className="tabular-nums">{Math.round(ratio * 100)}%</span>
          </div>
          <ProgressBar value={ratio} tone={ratio >= 1 ? 'success' : 'primary'} />
        </div>
      )}
      <div className="flex items-center justify-between gap-4 md:justify-end">
        {cw ? <CourseworkBadge status={cw} /> : <StatusBadge status={subject.status} />}
        <span className="inline-flex items-center gap-1 text-meta font-medium whitespace-nowrap text-primary-text">
          {coursework && !sent ? 'إدخال السعي' : 'فتح القائمة'} <ArrowLeft className="size-4 transition-transform duration-[120ms] group-hover:-translate-x-0.5" />
        </span>
      </div>
    </Link>
  )
}
