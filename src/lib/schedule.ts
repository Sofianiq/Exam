// مواعيد الإعلانات: التاريخ والوقت نص كما كُتب، بتوقيت الكلية، فلا يتغيران بتوقيت الجهاز. دوال خالصة تستعملها الصفحة والمعاينة
import { counted } from './format'
import { SHIFT_LONG, stageLabel } from './labels'
import type { AnnouncementClass, Department, ExamRow, ScheduleSession, Shift, When } from './types'

export const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']
export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

const utc = (d: string) => new Date(`${d}T00:00:00Z`)
export const isDate = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(utc(d).getTime()) && utc(d).toISOString().slice(0, 10) === d
export const toDate = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
export const weekday = (d: string) => WEEKDAYS[utc(d).getUTCDay()]
/** اليوم والساعة في الكلية (بغداد) */
export function collegeNow(now = new Date()): { d: string; t: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { d: `${p.year}-${p.month}-${p.day}`, t: `${p.hour}:${p.minute}` }
}
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400_000)

/** «2 كانون الثاني»، ومع السنة إن طُلبت */
export const dateText = (d: string, year = false) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}${year ? ` ${d.slice(0, 4)}` : ''}`
/** «السبت 2 كانون الثاني» */
export const dayText = (d: string, year = false) => `${weekday(d)} ${dateText(d, year)}`
/** «9:00 صباحاً»، «12:30 ظهراً»، «3:00 مساءً» */
export function timeText(t: string): string {
  const h = Number(t.slice(0, 2))
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'صباحاً' : h < 15 ? 'ظهراً' : 'مساءً'}`
}
export const whenText = (w: When, year = false) => `${dayText(w.d, year)}${w.t ? `، ${timeText(w.t)}` : ''}`

/** «التخدير» لا «تقنيات التخدير»: كما تُكتب في الإعلانات */
export const shortDept = (name: string) => name.replace(/^تقنيات\s+/, '')

export const sortSessions = (list: ScheduleSession[]) =>
  [...list].sort((a, b) => a.d.localeCompare(b.d) || (a.t ?? '').localeCompare(b.t ?? '') || (a.shift ?? '').localeCompare(b.shift ?? ''))
export const examCount = (list: ScheduleSession[] | null | undefined) => (list ?? []).reduce((n, s) => n + (s.rows?.length ?? 0), 0)
export const examsText = (n: number) => counted(n, 'امتحان واحد', 'امتحانان', 'امتحانات', 'امتحاناً')

/** عنوان مقترح من الجدول نفسه: «امتحانات السبت 2 كانون الثاني»، أو «جدول الامتحانات: 2 – 14 كانون الثاني» */
export function scheduleTitle(list: ScheduleSession[]): string | null {
  const days = [...new Set(list.filter((s) => isDate(s.d) && s.rows?.length).map((s) => s.d))].sort()
  if (!days.length) return null
  const [a, b] = [days[0], days[days.length - 1]]
  if (a === b) return `امتحانات ${dayText(a)}`
  return `جدول الامتحانات: ${a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) : dateText(a)} – ${dateText(b)}`
}

/** يوم آخر موعد: بعده يختفي الإعلان من البوابة إن لم يُحدَّد غيره. وما أُجّل إلى إشعار آخر يبقى الإعلان من أجله */
export function lastDay(list: ScheduleSession[] | null | undefined): string | null {
  if (list?.some((s) => s.off)) return null
  return (list ?? []).reduce<string | null>((m, s) => (isDate(s.d) && (!m || s.d > m) ? s.d : m), null)
}

const keyOf = (r: ExamRow) => `${r.dept}|${r.stage}|${r.name}`
/**
 * الجدول المعدَّل مع الموعد السابق لكل امتحان تغيّر موعده، ليظهر للطالب «كان».
 * يُعرف الامتحان بقسمه ومرحلته ومادته ودراسته؛ وما تكرر منها في الجدول لا يُحكم بتغيّره.
 */
export function markMoved(prev: ScheduleSession[] | null | undefined, next: ScheduleSession[]): ScheduleSession[] {
  const index = (list: ScheduleSession[]) => {
    const m = new Map<string, { at: ScheduleSession; row: ExamRow; n: number }>()
    for (const at of list) for (const row of at.rows ?? []) {
      const k = `${keyOf(row)}|${at.shift ?? ''}`
      m.set(k, { at, row, n: (m.get(k)?.n ?? 0) + 1 })
    }
    return m
  }
  const [before, after] = [index(prev ?? []), index(next)]
  return next.map((s) => ({
    ...s,
    ...(s.rows && {
      rows: s.rows.map((r) => {
        const k = `${keyOf(r)}|${s.shift ?? ''}`
        const old = before.get(k)
        const { was, ...row } = r
        if (old?.n !== 1 || after.get(k)?.n !== 1) return row
        if (old.at.d === s.d && (old.at.t ?? null) === (s.t ?? null)) return old.row.was ? { ...row, was: old.row.was } : row
        return { ...row, was: { d: old.at.d, t: old.at.t ?? null } }
      }),
    }),
  }))
}
export const movedCount = (list: ScheduleSession[]) => list.reduce((n, s) => n + (s.rows ?? []).filter((r) => r.was).length, 0)

const covers = (s: ScheduleSession, c: Pick<AnnouncementClass, 'shift'>) => !s.shift || s.shift === c.shift
/** صفوف لها طلبة ولم يُذكر لها امتحان في الجدول. تُعرض للمراجعة: قد تكون مقصودة */
export const classesWithout = <T extends Pick<AnnouncementClass, 'department_id' | 'stage' | 'shift'>>(list: ScheduleSession[], classes: T[]): T[] =>
  classes.filter((c) => !list.some((s) => covers(s, c) && s.rows?.some((r) => r.dept === c.department_id && r.stage === c.stage)))

/** امتحانان للصف نفسه في يوم واحد */
export function sameDay(list: ScheduleSession[]): { dept: string; stage: number; d: string; names: string[]; sameTime: boolean }[] {
  const m = new Map<string, { dept: string; stage: number; d: string; at: { name: string; t: string; shift: Shift | null }[] }>()
  for (const s of list)
    for (const r of s.rows ?? []) {
      if (!r.dept || !r.stage || !isDate(s.d) || s.off) continue
      const k = `${s.d}|${r.dept}|${r.stage}`
      const x = m.get(k) ?? { dept: r.dept, stage: r.stage, d: s.d, at: [] }
      x.at.push({ name: r.name, t: s.t ?? '', shift: s.shift ?? null })
      m.set(k, x)
    }
  return [...m.values()].flatMap(({ at, ...x }) => {
    // الصباحي والمسائي صفّان: امتحان لكل منهما ليس تكراراً
    const hit = at.filter((a, i) => at.some((b, j) => i !== j && (!a.shift || !b.shift || a.shift === b.shift)))
    return hit.length ? [{ ...x, names: hit.map((a) => a.name), sameTime: hit.some((a, i) => hit.some((b, j) => i !== j && a.t === b.t)) }] : []
  })
}

/** سطر لكل امتحان، كما يكتبه سجل العمليات في قاعدة البيانات (announcement_lines): يُعرف منه ما تغيّر */
export const scheduleLines = (list: ScheduleSession[] | null | undefined, departments: Pick<Department, 'id' | 'name'>[]): string[] =>
  (list ?? []).flatMap((s) =>
    (s.rows ?? [null]).map((r) =>
      [
        [s.d, s.t].filter(Boolean).join(' '),
        s.shift && { morning: 'صباحي', evening: 'مسائي' }[s.shift],
        r && departments.find((d) => d.id === r.dept)?.name,
        r && `المرحلة ${r.stage}`,
        r?.name,
        r?.place ?? s.place,
        s.off && 'مؤجل إلى إشعار آخر',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  )

/** الجدول نصاً بالشكل المعتاد في مجموعات الطلبة: اليوم والوقت، ثم المراحل من الأعلى، ثم «القسم: المادة» */
export function scheduleText(list: ScheduleSession[], departments: Pick<Department, 'id' | 'name'>[]): string {
  const name = new Map(departments.map((d) => [d.id, shortDept(d.name)]))
  const order = new Map(departments.map((d, i) => [d.id, i]))
  return sortSessions(list)
    .map((s) => {
      const head = [`${weekday(s.d)} ${Number(s.d.slice(8))}/${Number(s.d.slice(5, 7))}/${s.d.slice(0, 4)}`, s.t && `الساعة ${timeText(s.t)}`, s.shift && SHIFT_LONG[s.shift], s.place && `المكان: ${s.place}`, s.off && 'أُجّلت إلى إشعار آخر'].filter(Boolean)
      const rows = s.rows ?? []
      const stages = [...new Set(rows.map((r) => r.stage))].sort((a, b) => b - a)
      const blocks = stages.map((stage) =>
        [
          stageLabel(stage),
          ...rows
            .filter((r) => r.stage === stage)
            .sort((a, b) => (order.get(a.dept) ?? 99) - (order.get(b.dept) ?? 99))
            .map((r) => `• ${name.get(r.dept) ?? '؟'}: ${r.name}${r.place ? ` (${r.place})` : ''}`),
        ].join('\n'),
      )
      return [head.join('\n'), ...blocks].join('\n\n')
    })
    .join('\n\n')
}
