import { CalendarPlus, ClipboardPaste, PauseCircle, Trash2 } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { ownExams, parseExams, type ParseIssue } from '../../lib/examText'
import { SHIFT_LONG, stageLabel, stageShort } from '../../lib/labels'
import { classesWithout, collegeNow, dayText, daysBetween, examCount, examsText, isDate, sameDay, shortDept, toDate, weekday } from '../../lib/schedule'
import type { AnnouncementClass, Department, ExamRow, ScheduleSession, Shift } from '../../lib/types'
import { Button, Callout, Checkbox, Field, IconButton, Input, Select, Textarea, cx } from '../ui'

const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`)
  // الجمعة عطلة
  do x.setUTCDate(x.getUTCDate() + 1)
  while (x.getUTCDay() === 5)
  return toDate(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate())
}
/** إضافة أيام إلى الجدول: اليوم والوقت نفسهما جلسة واحدة، والامتحان المكرر مرة واحدة */
const merge = (a: ScheduleSession[], b: ScheduleSession[]): ScheduleSession[] =>
  b.reduce<ScheduleSession[]>((out, s) => {
    const i = out.findIndex((x) => x.d === s.d && (x.t ?? '') === (s.t ?? '') && (x.shift ?? '') === (s.shift ?? ''))
    if (i < 0) return [...out, s]
    const have = out[i].rows ?? []
    const rows = [...have, ...(s.rows ?? []).filter((r) => !have.some((h) => h.dept === r.dept && h.stage === r.stage && h.name === r.name))]
    return out.map((x, j) => (j === i ? { ...x, rows } : x))
  }, a)

interface Props {
  sessions: ScheduleSession[]
  onChange: (s: ScheduleSession[]) => void
  /** ما في النص من عنوان وتعليمات */
  onParsed: (r: { title: string | null; rest: string[] }) => void
  /** نص مُمرَّر من رسالة البوابة: يُقرأ عند الفتح */
  issues: ParseIssue[]
  onIssues: (i: ParseIssue[]) => void
  departments: Department[]
  /** مقرر القسم: امتحانات قسمه وحده */
  only: string | null
  classes: AnnouncementClass[]
  /** أسماء مواد الصف في السنة الحالية، تُقترح أثناء الكتابة */
  subjects: (dept: string, stage: number) => string[]
}

/** جدول الامتحانات: يُلصق كما يُكتب في المجموعات أو من Word وExcel، ثم يُراجع هنا يوماً يوماً */
export function ExamSchedule({ sessions, onChange, onParsed, issues, onIssues, departments, only, classes, subjects }: Props) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(!sessions.length)
  const [failed, setFailed] = useState(false)
  const [places, setPlaces] = useState(() => sessions.some((s) => s.rows?.some((r) => r.place)))
  const [read, setRead] = useState<{ sessions: ScheduleSession[]; issues: ParseIssue[] } | null>(null)
  const today = collegeNow().d

  // الصفوف التي لها طلبة، وما ورد في الجدول من غيرها
  const grid = useMemo(() => {
    const keys = new Set(classes.map((c) => `${c.stage}|${c.department_id}`))
    for (const s of sessions) for (const r of s.rows ?? []) if (r.dept && r.stage) keys.add(`${r.stage}|${r.dept}`)
    const stages = [...new Set([...keys].map((k) => Number(k.split('|')[0])))].sort((a, b) => a - b)
    return stages.map((stage) => ({ stage, depts: departments.filter((d) => keys.has(`${stage}|${d.id}`)) }))
  }, [classes, sessions, departments])

  const put = (list: ScheduleSession[], found: ParseIssue[]) => {
    onChange(list)
    onIssues(found)
    if (list.some((s) => s.rows?.some((r) => r.place))) setPlaces(true)
    setText('')
    setRead(null)
    setOpen(false)
  }
  const parse = (raw: string) => {
    const r = ownExams(parseExams(raw, departments, today), only)
    setFailed(!r.sessions.length)
    if (!r.sessions.length) return false
    onParsed(r)
    if (sessions.some((s) => s.rows?.length)) setRead({ sessions: r.sessions, issues: r.issues })
    else put(r.sessions, r.issues)
    return true
  }
  const edit = (i: number, p: Partial<ScheduleSession>) => onChange(sessions.map((s, j) => (j === i ? { ...s, ...p } : s)))
  const add = () => {
    const last = sessions[sessions.length - 1]
    onChange([...sessions, { d: last && isDate(last.d) ? nextDay(last.d) : '', t: last?.t ?? '09:00', shift: last?.shift ?? null, rows: [] }])
  }

  const count = examCount(sessions.map((s) => ({ ...s, rows: s.rows?.filter((r) => r.name.trim()) })))
  const without = count ? classesWithout(sessions, classes) : []
  const twice = sameDay(sessions)
  const dept = (id: string) => shortDept(departments.find((d) => d.id === id)?.name ?? '')

  return (
    <div className="space-y-4" data-exam-schedule>
      {open ? (
        <div className="rounded-md border border-dashed border-line-strong bg-bg p-4">
          <Field label="الصق الجدول" hint="كما تكتبه في المجموعات، أو جدولاً منسوخاً من Word أو Excel. يُقرأ إلى أيام وأقسام ومراحل، وتراجعه قبل النشر.">
            <Textarea
              rows={6}
              value={text}
              data-paste
              placeholder={'السبت 2/1/2027\nالساعة 9:00 صباحاً\n\nالمرحلة الثالثة\n• التخدير: …\n• الأشعة والسونار: …'}
              onChange={(e) => (setText(e.target.value), setFailed(false))}
              onPaste={(e) => {
                const raw = e.clipboardData.getData('text/plain')
                if (!text.trim() && raw.trim() && parse(raw)) e.preventDefault()
              }}
            />
          </Field>
          {failed && <p className="mt-1 text-caption text-danger">لم يُعثر على امتحانات في النص. يلزم تاريخ، ومرحلة، ثم «القسم: المادة» في كل سطر.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" size="sm" icon={<ClipboardPaste className="size-4" />} disabled={!text.trim()} onClick={() => parse(text)}>
              قراءة الجدول
            </Button>
            {sessions.length > 0 ? (
              <Button size="sm" onClick={() => setOpen(false)}>
                إغلاق
              </Button>
            ) : (
              <Button size="sm" onClick={() => (add(), setOpen(false))}>
                كتابة الجدول يدوياً
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-semibold text-ink" data-exam-count={count}>
            {examsText(count)}
          </span>
          <Checkbox checked={places} onChange={setPlaces} label="كتابة القاعات" />
          <Button size="sm" className="ms-auto" icon={<ClipboardPaste className="size-4" />} onClick={() => setOpen(true)}>
            لصق جدول آخر
          </Button>
        </div>
      )}

      {read && (
        <Callout tone="info" title={`قُرئ ${examsText(examCount(read.sessions))} من النص`}>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={() => put(merge(sessions, read.sessions), read.issues)}>
              إضافته إلى الجدول
            </Button>
            <Button size="sm" onClick={() => put(read.sessions, read.issues)}>
              استبدال الجدول به
            </Button>
          </div>
        </Callout>
      )}

      {issues.length > 0 && (
        <Callout tone="warning" title="يحتاج إلى مراجعتك">
          <ul className="list-disc space-y-0.5 ps-4" data-issues>
            {issues.map((x) => (
              <li key={x.text}>{x.text}</li>
            ))}
          </ul>
        </Callout>
      )}

      {sessions.map((s, i) => (
        <SessionCard key={i} s={s} grid={grid} places={places} departments={departments} subjects={subjects} today={today} onEdit={(p) => edit(i, p)} onRemove={() => onChange(sessions.filter((_, j) => j !== i))} />
      ))}
      {!open && (
        <Button size="sm" icon={<CalendarPlus className="size-4" />} onClick={add}>
          إضافة يوم
        </Button>
      )}

      {twice.length > 0 && (
        <Callout tone="warning" title="امتحانان لصف واحد في يوم واحد">
          {twice.map((x) => `${dept(x.dept)}، ${stageLabel(x.stage)}، ${dayText(x.d)}: ${x.names.join(' و')}`).join(' — ')}
        </Callout>
      )}
      {without.length > 0 && (
        <p className="text-caption text-muted" data-without>
          لم يُذكر لها امتحان: {without.map((c) => `${dept(c.department_id)} ${stageShort(c.stage)}${classes.some((x) => x.department_id === c.department_id && x.stage === c.stage && x.shift !== c.shift) ? ` ${c.shift === 'morning' ? 'صباحي' : 'مسائي'}` : ''}`).join('، ')}
        </p>
      )}
    </div>
  )
}

function SessionCard({
  s,
  grid,
  places,
  departments,
  subjects,
  today,
  onEdit,
  onRemove,
}: {
  s: ScheduleSession
  grid: { stage: number; depts: Department[] }[]
  places: boolean
  departments: Department[]
  subjects: Props['subjects']
  today: string
  onEdit: (p: Partial<ScheduleSession>) => void
  onRemove: () => void
}) {
  const uid = useId()
  const rows = s.rows ?? []
  const set = (i: number, p: Partial<ExamRow>) => onEdit({ rows: rows.map((r, j) => (j === i ? { ...r, ...p } : r)) })
  const loose = rows.flatMap((r, i) => (!r.dept || !r.stage ? [i] : []))
  const past = isDate(s.d) && s.d < today
  return (
    <section className={cx('rounded-md border border-line bg-surface', s.off && 'border-s-[3px] border-s-warning')} data-session={s.d || 'none'}>
      <div className="flex flex-wrap items-end gap-3 border-b border-line bg-surface-2 px-4 py-3">
        <Field label="التاريخ">
          <Input type="date" dir="ltr" className="w-40" value={s.d} aria-invalid={!isDate(s.d) || undefined} onChange={(e) => onEdit({ d: e.target.value })} />
        </Field>
        <Field label="الساعة">
          <Input type="time" dir="ltr" className="w-32" value={s.t ?? ''} onChange={(e) => onEdit({ t: e.target.value || null })} />
        </Field>
        <Field label="الدراسة">
          <Select className="w-36" value={s.shift ?? ''} onChange={(e) => onEdit({ shift: (e.target.value || null) as Shift | null })}>
            <option value="">الكل</option>
            <option value="morning">{SHIFT_LONG.morning}</option>
            <option value="evening">{SHIFT_LONG.evening}</option>
          </Select>
        </Field>
        <div className="ms-auto flex items-center gap-1 self-center">
          <Button size="sm" variant={s.off ? 'primary' : 'secondary'} icon={<PauseCircle className="size-4" />} aria-pressed={!!s.off} onClick={() => onEdit({ off: !s.off || undefined })}>
            {s.off ? 'مؤجل إلى إشعار آخر' : 'تأجيل'}
          </Button>
          <IconButton label="حذف اليوم من الجدول" className="hover:bg-danger-soft! hover:text-danger!" onClick={onRemove}>
            <Trash2 className="size-4" />
          </IconButton>
        </div>
        <p className={cx('w-full text-caption', past || !isDate(s.d) ? 'text-warning' : 'text-muted')} data-day>
          {isDate(s.d) ? `${dayText(s.d, true)}${past ? '، مضى' : daysBetween(today, s.d) === 0 ? '، اليوم' : weekday(s.d) === 'الجمعة' ? '، عطلة' : ''}` : 'حدد التاريخ'}
        </p>
      </div>

      {loose.length > 0 && (
        <ul className="space-y-2 border-b border-line bg-warning-soft px-4 py-3" data-loose>
          {loose.map((i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <Input className="min-w-40 flex-1" aria-label="المادة" value={rows[i].name} onChange={(e) => set(i, { name: e.target.value })} />
              <Select className="w-44" aria-label="القسم" value={rows[i].dept} onChange={(e) => set(i, { dept: e.target.value })}>
                <option value="">حدد القسم</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {shortDept(d.name)}
                  </option>
                ))}
              </Select>
              <Select className="w-36" aria-label="المرحلة" value={rows[i].stage || ''} onChange={(e) => set(i, { stage: Number(e.target.value) })}>
                <option value="">حدد المرحلة</option>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {stageLabel(n)}
                  </option>
                ))}
              </Select>
              <IconButton label="حذف السطر" onClick={() => onEdit({ rows: rows.filter((_, j) => j !== i) })}>
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-x-4 gap-y-4 p-4 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
        {grid.map(({ stage, depts }) => (
          <fieldset key={stage} className="min-w-0">
            <legend className="mb-1.5 text-meta font-semibold text-ink">{stageLabel(stage)}</legend>
            <div className="space-y-2">
              {depts.map((d) => {
                const at = rows.flatMap((r, i) => (r.dept === d.id && r.stage === stage ? [i] : []))
                const list = `${uid}-${stage}-${d.id}`
                return (
                  <div key={d.id}>
                    <span className="mb-0.5 block text-caption text-muted">{shortDept(d.name)}</span>
                    {(at.length ? at : [-1]).map((i, k) => (
                      <div key={k} className={cx('flex gap-1', k > 0 && 'mt-1')}>
                        <Input
                          className="min-w-0 flex-1 px-2.5!"
                          aria-label={`${shortDept(d.name)}، ${stageLabel(stage)}`}
                          list={list}
                          value={i < 0 ? '' : rows[i].name}
                          onChange={(e) => (i < 0 ? onEdit({ rows: [...rows, { dept: d.id, stage, name: e.target.value }] }) : set(i, { name: e.target.value }))}
                        />
                        {places && (
                          <Input className="w-20 px-2!" aria-label={`قاعة ${shortDept(d.name)}، ${stageLabel(stage)}`} placeholder="القاعة" disabled={i < 0} value={i < 0 ? '' : (rows[i].place ?? '')} onChange={(e) => set(i, { place: e.target.value || null })} />
                        )}
                      </div>
                    ))}
                    <datalist id={list}>
                      {subjects(d.id, stage).map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </div>
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  )
}
