import { ArrowLeft, MessageSquareWarning } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSession } from '../app/session'
import { displayName } from '../lib/format'
import { SHIFT_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'
import type { Subject, SubjectProgress } from '../lib/types'
import { ProgressBar, StatusBadge, cx } from './ui'

/**
 * مادة في قائمة مسطّرة (صفٌّ لا بطاقة): الاسم والقسم والمرحلة والدراسة والفصل والتدريسيون، والحالة،
 * وملاحظة اللجنة للقائمة المعادة، والإنجاز. المعلومات نفسها التي كانت في البطاقة.
 * يوضع داخل حاوية ذات خطوط فاصلة (Card مع divide-y).
 */
export function SubjectCard({ subject, progress }: { subject: Subject; progress?: SubjectProgress }) {
  const s = useSession()
  const dept = s.deptById(subject.department_id)
  const total = progress?.n_students ?? 0
  const done = progress?.n_complete ?? 0
  const ratio = total ? done / total : 0
  const teachers = subject.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean)
  return (
    <Link
      to={`/subjects/${subject.id}`}
      className={cx(
        'group grid gap-x-8 gap-y-3 px-4 py-3.5 transition-colors duration-[120ms] hover:bg-surface-2/60 md:grid-cols-[minmax(0,1fr)_13rem_15rem] md:items-center',
        subject.status === 'returned' && 'border-s-[3px] border-s-warning',
      )}
    >
      <div className="min-w-0">
        <h3 className="text-body font-semibold text-ink">{subject.name}</h3>
        <p className="mt-0.5 text-meta text-muted">
          {dept?.name} — {stageLabel(subject.stage)} — {SHIFT_LABEL[subject.shift]} — {TERM_LABEL[subject.term]}
        </p>
        <p className="mt-0.5 truncate text-caption text-muted">{teachers.join(' + ') || 'لم يُحدد تدريسي'}</p>
        {subject.status === 'returned' && subject.status_note && (
          <p className="mt-2 flex gap-2 text-meta text-ink">
            <MessageSquareWarning className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <b className="font-semibold">ملاحظة اللجنة:</b> {subject.status_note}
            </span>
          </p>
        )}
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between text-caption text-muted">
          <span>
            الإنجاز: <b className="font-semibold text-ink tabular-nums">{done}</b> من <span className="tabular-nums">{total}</span> طالب
          </span>
          <span className="tabular-nums">{Math.round(ratio * 100)}%</span>
        </div>
        <ProgressBar value={ratio} tone={ratio >= 1 ? 'success' : 'primary'} />
      </div>
      <div className="flex items-center justify-between gap-4 md:justify-end">
        <StatusBadge status={subject.status} />
        <span className="inline-flex items-center gap-1 text-meta font-medium whitespace-nowrap text-primary-text">
          فتح القائمة <ArrowLeft className="size-4 transition-transform duration-[120ms] group-hover:-translate-x-0.5" />
        </span>
      </div>
    </Link>
  )
}
