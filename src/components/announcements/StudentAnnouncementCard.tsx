import { BellRing, CalendarClock, CalendarDays, ChevronDown, Clock, Copy, CopyPlus, Megaphone, Pencil, Pin, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { LEVEL_LABEL, isActive } from '../../app/announcements'
import { useSession } from '../../app/session'
import { audienceText, scheduleSummary } from '../../lib/announcementForm'
import { counted, fmtDateTime } from '../../lib/format'
import { SHIFT_LONG, stageLabel } from '../../lib/labels'
import { dayText, shortDept, timeText, whenText } from '../../lib/schedule'
import type { Announcement, AnnouncementReach, ScheduleSession } from '../../lib/types'
import { LEVEL_STYLE } from '../AnnouncementCard'
import { Badge, Button, Card, IconButton, ProgressBar, StatusMark, cx } from '../ui'

const ICON = { general: Megaphone, event: CalendarClock, exams: CalendarDays }

/** إعلان في بوابة الطالب كما يراه من نشره: لمن، ومتى، وكم طالباً اطّلع عليه */
export function StudentAnnouncementCard({ a, reach, onEdit, onCopy, onRepeat, onRemove }: { a: Announcement; reach?: AnnouncementReach; onEdit?: () => void; onCopy: () => void; onRepeat?: () => void; onRemove?: () => void }) {
  const s = useSession()
  const [open, setOpen] = useState(false)
  const kind = a.kind ?? 'general'
  const Icon = ICON[kind]
  const later = !!a.publish_at && new Date(a.publish_at) > new Date()
  const ended = !later && !isActive(a)
  const event = kind === 'event' ? a.schedule?.[0] : null
  return (
    <Card className={cx('border-s-[3px]', LEVEL_STYLE[a.level].bar, ended && 'opacity-65')} data-announcement={a.id}>
      <div className="px-4 py-4">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <Icon className="mt-0.5 size-5 shrink-0 text-primary-text" aria-hidden />
          <div className="min-w-0 flex-1 basis-60">
            <div className="flex flex-wrap items-center gap-2">
              {a.pinned && <Pin className="size-4 text-gold-text" aria-label="مثبت" />}
              <h3 className="text-lead font-semibold text-ink">{a.title}</h3>
              {a.level !== 'info' && (
                <StatusMark tone={a.level === 'urgent' ? 'danger' : 'gold'} shape={a.level === 'urgent' ? 'triangle' : 'diamond'}>
                  {LEVEL_LABEL[a.level]}
                </StatusMark>
              )}
              {later && (
                <Badge tone="info" icon={<Clock className="size-3.5" />}>
                  يُنشر {fmtDateTime(a.publish_at)}
                </Badge>
              )}
              {ended && <Badge>منتهٍ</Badge>}
            </div>
            <p className="mt-0.5 text-meta text-muted">{audienceText(a, s.departments)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" icon={<Copy className="size-4" />} onClick={onCopy}>
              نسخ النص
            </Button>
            {onRepeat && (
              <IconButton label="إعلان جديد مثله" onClick={onRepeat}>
                <CopyPlus className="size-4" />
              </IconButton>
            )}
            {onEdit && (
              <IconButton label="تعديل" onClick={onEdit}>
                <Pencil className="size-4" />
              </IconButton>
            )}
            {onRemove && (
              <IconButton label="حذف" className="hover:bg-danger-soft! hover:text-danger!" onClick={onRemove}>
                <Trash2 className="size-4" />
              </IconButton>
            )}
          </div>
        </div>

        {event && (
          <p className="mt-2.5 text-body text-ink">
            {whenText(event, true)}
            {event.place && <span className="text-muted">، {event.place}</span>}
          </p>
        )}
        {kind === 'exams' && (
          <div className="mt-2.5">
            <button type="button" className="flex items-center gap-1 text-body text-ink hover:text-primary-text" aria-expanded={open} onClick={() => setOpen(!open)}>
              {scheduleSummary(a.schedule)}
              <ChevronDown className={cx('size-4 shrink-0 transition', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="mt-2 grid gap-3 lg:grid-cols-2">
                {(a.schedule ?? []).map((x, i) => (
                  <Day key={i} x={x} name={(id) => shortDept(s.deptById(id)?.name ?? '؟')} />
                ))}
              </div>
            )}
          </div>
        )}
        {a.body && <p className="mt-2 line-clamp-3 text-body whitespace-pre-line text-muted">{a.body.replace(/\n\s*\n/g, '\n')}</p>}
        {a.link_url && (
          <a className="mt-1.5 inline-block max-w-full truncate text-meta text-primary-text hover:underline" dir="ltr" href={a.link_url} target="_blank" rel="noreferrer">
            {a.link_url}
          </a>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-caption text-muted">
          {reach && !later && !reach.accounts && <span className="text-warning">لا يصل إلى أحد: لا حسابات في البوابة لطلبته</span>}
          {reach && !later && reach.accounts > 0 && (
            <span className="flex min-w-48 flex-1 items-center gap-2" data-seen={`${reach.seen}/${reach.accounts}`}>
              <Users className="size-4 shrink-0" aria-hidden />
              <span className="whitespace-nowrap">
                اطّلع عليه <b className="text-ink tabular-nums">{reach.seen}</b> من <span className="tabular-nums">{reach.accounts}</span>
              </span>
              <ProgressBar className="max-w-40 min-w-16 flex-1" value={reach.accounts ? reach.seen / reach.accounts : 0} />
            </span>
          )}
          {!!reach?.phones && (
            <span className="flex items-center gap-1.5" data-phones={reach.phones}>
              <BellRing className="size-4 shrink-0" aria-hidden /> أُرسل إشعاره إلى {counted(reach.phones, 'هاتف واحد', 'هاتفين', 'هواتف', 'هاتفاً')}
            </span>
          )}
          <span>{a.created_by_name ?? '—'}</span>
          <span className="tabular-nums">{fmtDateTime(a.revised_at ?? a.publish_at ?? a.created_at)}</span>
          {(a.revision ?? 1) > 1 && <span>نُبّه الطلبة إلى تعديله</span>}
          {a.expires_at && !ended && <span>حتى {fmtDateTime(a.expires_at).split('،')[0]}</span>}
        </div>
      </div>
    </Card>
  )
}

/** امتحانات يوم: كل مرحلة وأقسامها */
function Day({ x, name }: { x: ScheduleSession; name: (id: string) => string }) {
  const stages = [...new Set((x.rows ?? []).map((r) => r.stage))].sort((a, b) => a - b)
  return (
    <div className="rounded-md border border-line px-3 py-2.5">
      <p className="text-meta font-semibold text-ink">
        {dayText(x.d)}
        {x.t && <span className="font-normal text-muted">، {timeText(x.t)}</span>}
        {x.shift && <span className="font-normal text-muted">، {SHIFT_LONG[x.shift]}</span>}
        {x.off && <span className="text-warning">، أُجّل إلى إشعار آخر</span>}
      </p>
      <dl className="mt-1 space-y-1 text-meta">
        {stages.map((n) => (
          <div key={n}>
            <dt className="text-caption text-muted">{stageLabel(n)}</dt>
            {x.rows!
              .filter((r) => r.stage === n)
              .map((r, i) => (
                <dd key={i} className="text-ink">
                  <span className="text-muted">{name(r.dept)}:</span> {r.name}
                  {r.place && <span className="text-muted"> ({r.place})</span>}
                  {r.was && <span className="text-warning"> كان {whenText(r.was)}</span>}
                </dd>
              ))}
          </div>
        ))}
      </dl>
    </div>
  )
}
