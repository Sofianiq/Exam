// نموذج الإعلان: ما يكتبه الناشر، وما يُحفظ منه، ومن يصله. دوال خالصة يستعملها المحرر والمعاينة والقائمة
import { SHIFT_LONG, stageLabel, stageShort } from './labels'
import { counted } from './format'
import { collegeNow, dayText, examCount, examsText, isDate, lastDay, markMoved, movedCount, scheduleText, scheduleTitle, shortDept, sortSessions, timeText, whenText } from './schedule'
import type { Announcement, AnnouncementAudience, AnnouncementClass, AnnouncementInput, AnnouncementKind, AnnouncementLevel, Department, ScheduleSession, Shift } from './types'

export interface AnnouncementForm {
  id?: string
  audience: AnnouncementAudience
  kind: AnnouncementKind
  /** فارغ في جدول الامتحانات: العنوان من تواريخه */
  title: string
  body: string
  level: AnnouncementLevel
  pinned: boolean
  department_id: string | null
  /** فارغة = كل المراحل */
  stages: number[]
  shift: Shift | ''
  link_url: string
  link_label: string
  sessions: ScheduleSession[]
  event: { d: string; t: string; place: string }
  publish: 'now' | 'later'
  /** «2027-01-01T08:00» بتوقيت الكلية */
  publish_at: string
  /** auto: بعد آخر موعد. وللإعلان العام none: يبقى حتى يُحذف */
  expires: 'auto' | 'none' | 'date'
  expires_on: string
  /** تنبيه الطلبة إلى التعديل. null = ما يناسب التعديل نفسه */
  alert: boolean | null
  /** إرساله إلى هواتف الطلبة. null = نعم متى كانت الإشعارات مربوطة */
  push: boolean | null
}

export const blankForm = (o: Pick<AnnouncementForm, 'audience' | 'department_id'> & Partial<AnnouncementForm>): AnnouncementForm => ({
  kind: 'general', title: '', body: '', level: 'info', pinned: false, stages: [], shift: '', link_url: '', link_label: '', sessions: [], event: { d: '', t: '', place: '' },
  publish: 'now', publish_at: '', expires: 'auto', expires_on: '', alert: null, push: null, ...o,
})

// بغداد بلا توقيت صيفي: ثلاث ساعات دائماً
const toIso = (local: string) => new Date(`${local}+03:00`).toISOString()
const endOf = (d: string) => toIso(`${d}T23:59:59`)
const toLocal = (iso: string) => {
  const { d, t } = collegeNow(new Date(iso))
  return { d, at: `${d}T${t}` }
}

/** ظهر للطلبة: ما لم يُنشر بعد لا يُنبَّه إلى تعديله، ولا يُذكر موعد سابق لامتحاناته */
const isOut = (a: Announcement | null, now: Date) => !!a && (!a.publish_at || new Date(a.publish_at) <= now)

/** الجلسات التي فيها امتحانات، مرتبة وبلا فراغات زائدة */
export const cleanSessions = (list: ScheduleSession[]): ScheduleSession[] =>
  sortSessions(
    list.flatMap((s) => {
      const rows = (s.rows ?? []).flatMap((r) => {
        const name = r.name.replace(/\s+/g, ' ').trim()
        return name ? [{ ...r, name, ...(r.place != null && { place: r.place.trim() || null }) }] : []
      })
      return rows.length ? [{ ...s, rows }] : []
    }),
  )
const scheduleOf = (f: AnnouncementForm): ScheduleSession[] | null =>
  f.audience !== 'students' || f.kind === 'general' ? null : f.kind === 'exams' ? cleanSessions(f.sessions) : f.event.d ? [{ d: f.event.d, t: f.event.t || null, place: f.event.place.trim() || null }] : []

/** يوم اختفاء الإعلان تلقائياً: آخر مواعيده. null = لا يختفي */
export const autoLastDay = (f: AnnouncementForm) => lastDay(scheduleOf(f)?.filter((s) => isDate(s.d)))

export function formOf(a: Announcement, now = new Date()): AnnouncementForm {
  const e = a.kind === 'event' ? a.schedule?.[0] : null
  // عنوان كُتب تلقائياً من التواريخ يبقى تلقائياً: لا يبقى «السبت» لجدول صار الاثنين
  const title = a.kind === 'exams' && a.title === scheduleTitle(a.schedule ?? []) ? '' : a.title
  const f = blankForm({
    id: a.id, audience: a.audience, kind: a.kind ?? 'general', title, body: a.body, level: a.level, pinned: a.pinned, department_id: a.department_id, stages: a.stages ?? [], shift: a.shift ?? '',
    link_url: a.link_url ?? '', link_label: a.link_label ?? '', sessions: a.kind === 'exams' ? (a.schedule ?? []) : [], event: { d: e?.d ?? '', t: e?.t ?? '', place: e?.place ?? '' },
  })
  if (!isOut(a, now)) Object.assign(f, { publish: 'later', publish_at: toLocal(a.publish_at!).at, push: a.push ?? null })
  const auto = autoLastDay(f)
  if ((auto ? endOf(auto) : null) !== (a.expires_at ? new Date(a.expires_at).toISOString() : null)) Object.assign(f, a.expires_at ? { expires: 'date', expires_on: toLocal(a.expires_at).d } : { expires: 'none' })
  return f
}

/** تعديل يغيّر على الطالب شيئاً: موعد أو امتحان، أو صار عاجلاً. وتصحيح النص لا ينبّه أحداً ما لم يُطلب */
export function alertsByDefault(f: AnnouncementForm, prev: Announcement): boolean {
  if (f.level === 'urgent' && prev.level !== 'urgent') return true
  const shape = (l: ScheduleSession[] | null | undefined) => JSON.stringify((l ?? []).map((s) => [s.d, s.t ?? null, s.shift ?? null, !!s.off, s.place ?? null, (s.rows ?? []).map((r) => [r.dept, r.stage, r.name, r.place ?? null].join('|')).sort()]))
  return shape(scheduleOf(f)) !== shape(sortSessions(prev.schedule ?? []))
}

const LINK = /^https?:\/\/[^\s/.]+\.[^\s<>"]+$/i
/** ما يُحفظ، أو ما يمنع النشر. prev: الإعلان المعدَّل كما هو محفوظ */
export function inputOf(f: AnnouncementForm, prev: Announcement | null, now = new Date()): { input: AnnouncementInput } | { errors: string[] } {
  const errors: string[] = []
  const students = f.audience === 'students'
  const kind = students ? f.kind : 'general'
  let schedule = scheduleOf(f)
  const title = f.title.replace(/\s+/g, ' ').trim() || (kind === 'exams' && schedule ? (scheduleTitle(schedule) ?? '') : '')

  if (kind === 'exams') {
    if (!schedule?.length) errors.push('أضف إلى الجدول امتحاناً واحداً على الأقل')
    if (schedule?.some((s) => !isDate(s.d))) errors.push('حدد تاريخ كل يوم في الجدول')
    const loose = (schedule ?? []).flatMap((s) => s.rows!.filter((r) => !r.dept || !r.stage).map((r) => r.name))
    if (loose.length) errors.push(`حدد القسم والمرحلة: ${loose.join('، ')}`)
  }
  if (kind === 'event' && !isDate(schedule?.[0]?.d)) errors.push('حدد تاريخ الموعد')
  if (!title && !errors.length) errors.push('اكتب عنوان الإعلان')

  let link = f.link_url.trim()
  if (link && !/^[a-z][a-z\d+.-]*:/i.test(link)) link = `https://${link}`
  if (link && !LINK.test(link)) errors.push('الرابط غير صالح')

  let publish_at = prev && isOut(prev, now) ? (prev.publish_at ?? null) : null
  if (f.publish === 'later') {
    if (!f.publish_at) errors.push('حدد وقت النشر')
    else if (new Date(toIso(`${f.publish_at}:00`)) <= now) errors.push('وقت النشر مضى: اختر وقتاً لاحقاً أو «الآن»')
    else publish_at = toIso(`${f.publish_at}:00`)
  }
  const from = publish_at && new Date(publish_at) > now ? new Date(publish_at) : now
  const last = f.expires === 'date' ? f.expires_on : f.expires === 'auto' ? autoLastDay(f) : null
  const expires_at = last && isDate(last) ? endOf(last) : null
  if (f.expires === 'date' && !expires_at) errors.push('حدد تاريخ انتهاء العرض')
  if (expires_at && new Date(expires_at) <= from && !errors.length)
    errors.push(f.expires === 'date' ? 'تاريخ انتهاء العرض قبل وقت النشر' : kind === 'event' ? 'مضى تاريخ الموعد: لن يظهر للطلبة' : 'مضت مواعيد الجدول كلها: لن يظهر للطلبة')
  if (errors.length) return { errors }

  const out = isOut(prev, now)
  if (kind === 'exams') schedule = out ? markMoved(prev!.schedule, schedule!) : schedule!.map((s) => ({ ...s, rows: s.rows!.map(({ was: _, ...r }) => r) }))
  const alert = out && (f.alert ?? alertsByDefault(f, prev!))
  return {
    input: {
      ...(f.id && { id: f.id }), title, body: f.body.trim(), level: f.level, audience: f.audience, department_id: f.department_id, pinned: f.pinned, kind,
      stages: students && kind !== 'exams' && f.stages.length ? [...f.stages].sort() : null, shift: (students && kind !== 'exams' && f.shift) || null,
      link_url: link || null, link_label: (link && f.link_label.trim()) || null, schedule: schedule?.length ? schedule : null, publish_at, expires_at,
      ...(alert && { revision: (prev!.revision ?? 1) + 1 }),
    },
  }
}
/** كم امتحاناً تغيّر موعده في هذا التعديل */
export const movedIn = (f: AnnouncementForm, prev: Announcement | null, now = new Date()) =>
  prev && f.kind === 'exams' && isOut(prev, now) ? movedCount(markMoved(prev.schedule, cleanSessions(f.sessions))) - movedCount(markMoved(prev.schedule, prev.schedule ?? [])) : 0

// ---------- من يصله ----------
type Targets = Pick<AnnouncementForm, 'kind' | 'department_id' | 'sessions'> & { stages: number[] | null; shift: Shift | '' | null }
/**
 * طلبة لهم حساب في البوابة يصلهم الإعلان، ومن لا يصلهم: بلا حساب (missing)، أو لم يُسجَّلوا في السنة الحالية (former)؛
 * ومن لهم امتحان في الجدول
 */
export function audienceOf(f: Targets, classes: AnnouncementClass[]): { reach: number; missing: number; former: number; exams: number | null } {
  const rows = cleanSessions(f.sessions).flatMap((s) => s.rows!.map((r) => ({ ...r, shift: s.shift ?? null })))
  const mine = classes.filter(
    (c) =>
      (!f.department_id || c.department_id === f.department_id) &&
      (f.kind === 'exams' ? rows.some((r) => r.dept === c.department_id) : (!f.stages?.length || f.stages.includes(c.stage)) && (!f.shift || f.shift === c.shift)),
  )
  const sum = (l: AnnouncementClass[], k: 'accounts' | 'missing' | 'former') => l.reduce((n, c) => n + c[k], 0)
  // إعلان عام بلا مرحلة ولا دراسة يصل إلى كل من له حساب
  const open = f.kind !== 'exams' && !f.stages?.length && !f.shift
  return {
    reach: sum(mine, 'accounts') + (open ? sum(mine, 'former') : 0),
    former: open ? 0 : sum(mine, 'former'),
    missing: sum(mine, 'missing'),
    exams: f.kind === 'exams' ? sum(mine.filter((c) => rows.some((r) => r.dept === c.department_id && r.stage === c.stage && (!r.shift || r.shift === c.shift))), 'accounts') : null,
  }
}

const listOf = (words: string[]) => words.map((w, i) => (i ? ` و${w}` : w)).join('')
export const stagesText = (stages: number[]) => (!stages.length ? 'كل المراحل' : stages.length === 1 ? stageLabel(stages[0]) : `${stages.length === 2 ? 'المرحلتان' : 'المراحل'} ${listOf(stages.map(stageShort))}`)

type Shown = Pick<AnnouncementInput, 'kind' | 'department_id' | 'stages' | 'shift' | 'schedule'>
type Names = Pick<Department, 'id' | 'name'>[]
export function audienceText(a: Shown, departments: Names): string {
  const name = (id: string | null) => shortDept(departments.find((d) => d.id === id)?.name ?? '؟')
  if (a.kind === 'exams') {
    const rows = (a.schedule ?? []).flatMap((s) => s.rows ?? [])
    const depts = departments.filter((d) => rows.some((r) => r.dept === d.id))
    const stages = [...new Set(rows.map((r) => r.stage))].filter(Boolean).sort((x, y) => x - y)
    return [depts.length === departments.length && depts.length > 1 ? 'كل الأقسام' : depts.length > 3 ? `${depts.length} أقسام` : depts.map((d) => shortDept(d.name)).join('، '), stagesText(stages)].join(' · ')
  }
  if (!a.department_id && !a.stages?.length && !a.shift) return 'كل الأقسام والمراحل'
  return [a.department_id ? name(a.department_id) : 'كل الأقسام', stagesText(a.stages ?? []), a.shift && SHIFT_LONG[a.shift]].filter(Boolean).join(' · ')
}

/** «24 امتحاناً في 3 أيام، من السبت 2 كانون الثاني إلى الخميس 7 كانون الثاني» */
export function scheduleSummary(list: ScheduleSession[] | null | undefined): string {
  const l = (list ?? []).filter((s) => isDate(s.d))
  if (!l.length) return ''
  const days = [...new Set(l.map((s) => s.d))].sort()
  const times = new Set(l.map((s) => s.t ?? ''))
  const off = l.filter((s) => s.off).length
  const when = days.length > 1 ? ` في ${counted(days.length, 'يوم', 'يومين', 'أيام', 'يوماً')}، من ${dayText(days[0])} إلى ${dayText(days[days.length - 1])}` : `، ${dayText(days[0])}${times.size === 1 && l[0].t ? `، ${timeText(l[0].t)}` : ''}`
  return `${examsText(examCount(l))}${when}${off === l.length ? '، أُجّل إلى إشعار آخر' : off ? `، منها ${counted(off, 'موعد مؤجل', 'موعدان مؤجلان', 'مواعيد مؤجلة', 'موعداً مؤجلاً')}` : ''}`
}

/** الإعلان نصاً لنشره في مجموعات الطلبة: بالشكل الذي تكتبه اللجنة، ومعه رابط البوابة */
export function announcementText(a: Pick<AnnouncementInput, 'title' | 'body' | 'kind' | 'schedule' | 'link_url'>, departments: Names, portalUrl: string | null): string {
  const e = a.kind === 'event' ? a.schedule?.[0] : null
  return [
    a.title,
    e && [whenText(e, true), e.place && `المكان: ${e.place}`].filter(Boolean).join('\n'),
    a.kind === 'exams' && scheduleText(a.schedule ?? [], departments),
    a.body.trim(),
    a.link_url,
    a.kind === 'exams' && portalUrl && `يرى كل طالب امتحانه في بوابة الطالب:\n${portalUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
