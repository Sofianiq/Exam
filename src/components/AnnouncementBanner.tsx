import { X } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { isActive, useAnnouncements, useSeenAnnouncements, isForStaff } from '../app/announcements'
import { useSession } from '../app/session'
import { Shape, cx } from './ui'

/**
 * الشريط الوحيد أعلى الصفحات: أحدث إعلان مهم أو عاجل لم يقرأه المستخدم (المنطق كما كان).
 * بقية الإعلانات في مركز الإشعارات؛ فلا يظهر أكثر من شريط واحد في الوقت نفسه.
 */
export function AnnouncementBanner() {
  const s = useSession()
  const loc = useLocation()
  const q = useAnnouncements()
  const { seen, markSeen } = useSeenAnnouncements(s.profile.id)
  if (loc.pathname === '/announcements') return null
  // العاجل أولاً ثم المهم، والأحدث أولاً
  const rank = { urgent: 0, important: 1, info: 2 } as const
  const unread = (q.data ?? [])
    .filter((a) => isActive(a) && isForStaff(a) && a.level !== 'info' && !seen.has(a.id))
    .sort((x, y) => rank[x.level] - rank[y.level] || y.created_at.localeCompare(x.created_at))
  const a = unread[0]
  if (!a) return null
  const urgent = a.level === 'urgent'
  return (
    <div role="status" data-announcement-banner className={cx('no-print border-b px-4 py-2 sm:px-6 lg:px-8', urgent ? 'border-danger/30 bg-danger-soft' : 'border-line bg-surface-2')}>
      <div className="mx-auto flex max-w-[1500px] items-center gap-3 text-meta">
        <span className={cx('flex shrink-0 items-center gap-1.5 font-semibold', urgent ? 'text-danger' : 'text-gold-text')}>
          <Shape kind={urgent ? 'triangle' : 'diamond'} size={9} className={urgent ? 'text-danger' : 'text-gold'} />
          {urgent ? 'إعلان عاجل:' : 'إعلان مهم:'}
        </span>
        <div className="min-w-0 flex-1 truncate">
          <span className="font-medium text-ink">{a.title}</span>
          {a.body && <span className="ms-2 hidden text-muted md:inline">— {a.body.length > 110 ? `${a.body.slice(0, 110)}…` : a.body}</span>}
        </div>
        {unread.length > 1 && (
          <span dir="ltr" title="إعلانات أخرى غير مقروءة" className="hidden shrink-0 text-caption text-muted tabular-nums sm:inline">
            +{unread.length - 1}
          </span>
        )}
        <Link to="/announcements?for=staff" className="inline-flex shrink-0 items-center font-medium text-primary-text hover:underline max-sm:min-h-11">
          عرض
        </Link>
        <button className="inline-flex shrink-0 items-center justify-center rounded-md p-1 text-muted hover:bg-surface-3 hover:text-ink max-sm:size-11" aria-label="إخفاء الإعلان" onClick={() => markSeen([a.id])}>
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}
