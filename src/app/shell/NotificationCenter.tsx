import { Bell, DatabaseBackup } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, Shape, cx } from '../../components/ui'
import { fmtDateTime, studentsText } from '../../lib/format'
import { canEditSettings, canReview, canViewAll } from '../../lib/perm'
import { LEVEL_LABEL, isActive, isForStaff, useAnnouncements, useSeenAnnouncements } from '../announcements'
import { BACKUP_EVERY_DAYS, backupAgeDays, backupAgeText, backupDue } from '../backup'
import { useSession } from '../session'
import { useBackupDownload, useLastBackup } from '../useBackup'
import { Popover } from './popover'

/**
 * مركز الإشعارات (الجرس): الإعلانات غير المقروءة، وتذكير النسخة الاحتياطية لمن يملك الإعدادات،
 * وما ينتظر إجراءً (قوائم التدقيق ودرجات القرار وطلبات إعادة النظر). العدد على الجرس = الإعلانات غير المقروءة + تذكير النسخة.
 * لا بيانات جديدة: كلها من الاستعلامات نفسها التي تستعملها القائمة ولوحة المتابعة.
 */
export function NotificationCenter({ pendingReview, newAppeals, waitingDecision }: { pendingReview: number; newAppeals: number; waitingDecision: number }) {
  const s = useSession()
  const { profile } = s
  const annQ = useAnnouncements()
  const { seen, markSeen } = useSeenAnnouncements(profile.id)
  const rank = { urgent: 0, important: 1, info: 2 } as const
  const unread = (annQ.data ?? [])
    .filter((a) => isActive(a) && isForStaff(a) && !seen.has(a.id))
    .sort((x, y) => rank[x.level] - rank[y.level] || y.created_at.localeCompare(x.created_at))
  const settings = canEditSettings(profile)
  const lastQ = useLastBackup(settings)
  const due = settings && !lastQ.isLoading && !lastQ.error && backupDue(lastQ.data?.at)
  const { busy, download } = useBackupDownload()
  const tasks = [
    canReview(profile) && pendingReview > 0 && { to: '/review', text: `قوائم بانتظار التدقيق: ${pendingReview}` },
    waitingDecision > 0 && { to: '/decisions', text: `درجات قرار بانتظار الاعتماد: ${studentsText(waitingDecision)}` },
    canViewAll(profile) && newAppeals > 0 && { to: '/appeals', text: `طلبات إعادة النظر الجديدة: ${newAppeals}` },
  ].filter((x): x is { to: string; text: string } => !!x)
  const count = unread.length + (due ? 1 : 0)
  const age = backupAgeDays(lastQ.data?.at)

  return (
    <Popover
      className="w-[22rem] max-sm:fixed max-sm:inset-x-3 max-sm:top-[3.75rem] max-sm:w-auto"
      button={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={count ? `الإشعارات: ${count} غير مقروء` : 'الإشعارات'}
          title="الإشعارات"
          className="relative inline-flex size-9 items-center justify-center rounded-md text-muted transition-colors duration-[120ms] ease-out-quick hover:bg-surface-2 hover:text-ink max-sm:size-11"
        >
          <Bell className="size-5" />
          {count > 0 && (
            <span className="absolute -top-0.5 -end-0.5 min-w-4.5 rounded-sm bg-primary px-1 text-center text-caption leading-4.5 font-medium text-on-primary tabular-nums">
              {count}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div className="max-h-[70vh] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <h2 className="text-meta font-semibold text-ink">الإشعارات</h2>
            {unread.length > 0 && (
              <button type="button" className="text-caption font-medium text-primary-text hover:underline" onClick={() => markSeen(unread.map((a) => a.id))}>
                تعليم الإعلانات كمقروءة
              </button>
            )}
          </div>

          {due && (
            <div className="border-b border-line px-4 py-3" data-backup-notice>
              <div className="flex items-start gap-2.5">
                <DatabaseBackup className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <div className="text-meta font-medium text-ink">{age == null ? 'لم تُنزَّل أي نسخة احتياطية بعد' : `آخر نسخة احتياطية ${backupAgeText(age)}`}</div>
                  <p className="mt-0.5 text-caption text-muted">قاعدة البيانات المجانية لا تحتفظ بنسخ تلقائية؛ نزّل نسخة كل {BACKUP_EVERY_DAYS} أيام واحفظها في مكان آمن.</p>
                  <Button size="sm" variant="secondary" className="mt-2" loading={busy} icon={<DatabaseBackup />} onClick={() => void download()}>
                    تنزيل نسخة الآن
                  </Button>
                </div>
              </div>
            </div>
          )}

          {unread.length > 0 && (
            <ul className="divide-y divide-line">
              {unread.map((a) => (
                <li key={a.id}>
                  <Link to="/announcements?for=staff" onClick={close} className="block px-4 py-2.5 transition-colors duration-[120ms] hover:bg-surface-2">
                    <div className="flex items-center gap-2 text-caption text-muted">
                      <Shape kind={a.level === 'info' ? 'ring' : 'diamond'} size={8} className={cx(a.level === 'urgent' ? 'text-danger' : a.level === 'important' ? 'text-gold' : 'text-draft')} />
                      <span>إعلان {LEVEL_LABEL[a.level]}</span>
                      <span className="ms-auto tabular-nums">{fmtDateTime(a.created_at)}</span>
                    </div>
                    <div className="mt-0.5 truncate text-meta font-medium text-ink">{a.title}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {tasks.length > 0 && (
            <div className="border-t border-line px-4 py-2.5">
              <div className="mb-1 text-caption font-medium text-faint">بانتظار إجراء</div>
              <ul className="space-y-1">
                {tasks.map((t) => (
                  <li key={t.to}>
                    <Link to={t.to} onClick={close} className="text-meta text-primary-text hover:underline">
                      {t.text}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!due && unread.length === 0 && tasks.length === 0 && <p className="px-4 py-6 text-center text-meta text-muted">لا إشعارات جديدة.</p>}

          <div className="border-t border-line px-4 py-2 text-caption">
            <Link to="/announcements?for=staff" onClick={close} className="font-medium text-primary-text hover:underline">
              كل الإعلانات
            </Link>
          </div>
        </div>
      )}
    </Popover>
  )
}
