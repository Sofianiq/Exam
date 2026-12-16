import { CalendarClock, Pin } from 'lucide-react'
import { AUDIENCE_LABEL, LEVEL_LABEL, isActive } from '../app/announcements'
import { useSession } from '../app/session'
import { fmtDate, fmtDateTime } from '../lib/format'
import type { Announcement, AnnouncementLevel } from '../lib/types'
import { Badge, Card, StatusMark, cx } from './ui'

// بطاقة الإعلان مستقلة عن صفحة الإعلانات حتى تبقى الصفحة في ملف يُحمَّل عند فتحها فقط
// المستوى: خط بداية بلونه + وسم بشكله (المعلومات نفسها: المثبّت، المستوى، المنتهي، الكاتب، الوقت، القسم، الجمهور، تاريخ الانتهاء)
export const LEVEL_STYLE: Record<AnnouncementLevel, { bar: string; tone: 'info' | 'gold' | 'danger' }> = {
  info: { bar: 'border-s-line-strong', tone: 'info' },
  important: { bar: 'border-s-gold', tone: 'gold' },
  urgent: { bar: 'border-s-danger', tone: 'danger' },
}

export function AnnouncementCard({ a, actions, compact }: { a: Announcement; actions?: React.ReactNode; compact?: boolean }) {
  const s = useSession()
  const st = LEVEL_STYLE[a.level]
  const active = isActive(a)
  return (
    <Card className={cx('border-s-[3px]', st.bar, !active && 'opacity-60')}>
      <div className={cx('px-4', compact ? 'py-3' : 'py-4')}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {a.pinned && <Pin className="size-4 text-gold-text" aria-label="مثبت" />}
            <h3 className={cx('font-semibold text-ink', compact ? 'text-body' : 'text-lead')}>{a.title}</h3>
            {a.level !== 'info' && (
              <StatusMark tone={a.level === 'urgent' ? 'danger' : 'gold'} shape={a.level === 'urgent' ? 'triangle' : 'diamond'}>
                {LEVEL_LABEL[a.level]}
              </StatusMark>
            )}
            {!active && <Badge>منتهٍ</Badge>}
          </div>
          {actions}
        </div>
        {a.body && <p className={cx('mt-1.5 whitespace-pre-line text-muted', compact ? 'line-clamp-2 text-meta' : 'text-body')}>{a.body}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted">
          <span>{a.created_by_name ?? '—'}</span>
          <span className="tabular-nums">{fmtDateTime(a.created_at)}</span>
          <span>{a.department_id ? `قسم ${s.deptById(a.department_id)?.name ?? ''}` : 'كل الأقسام'}</span>
          {!compact && <span>{AUDIENCE_LABEL[a.audience]}</span>}
          {a.expires_at && (
            <span className="flex items-center gap-1">
              <CalendarClock className="size-4" />
              حتى {fmtDate(a.expires_at)}
            </span>
          )}
        </div>
      </div>
    </Card>
  )
}
