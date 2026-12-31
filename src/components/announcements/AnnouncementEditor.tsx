import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CalendarDays, Eye, Megaphone } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { AUDIENCE_LABEL, LEVEL_LABEL } from '../../app/announcements'
import { useSubjects } from '../../app/queries'
import { useSession } from '../../app/session'
import { backend } from '../../data'
import { audienceOf, autoLastDay, cleanSessions, inputOf, movedIn, alertsByDefault, type AnnouncementForm } from '../../lib/announcementForm'
import type { ParseIssue } from '../../lib/examText'
import { studentsText } from '../../lib/format'
import { SHIFT_LABEL, stageLabel, stageShort } from '../../lib/labels'
import { isSuper } from '../../lib/perm'
import { collegeNow, dayText, examsText, scheduleTitle, shortDept } from '../../lib/schedule'
import type { Announcement, AnnouncementAudience, AnnouncementInput, AnnouncementKind, AnnouncementLevel, Shift } from '../../lib/types'
import { errorText, useConfirm, useToast } from '../feedback'
import { usePushOverview } from '../PushCard'
import { Button, Callout, Checkbox, Field, Input, Modal, Segmented, Select, Textarea, cx } from '../ui'
import { ExamSchedule } from './ExamSchedule'
import { PortalPreview, type PreviewClass } from './PortalPreview'

const KINDS: { value: AnnouncementKind; label: string; hint: string; icon: ReactNode }[] = [
  { value: 'general', label: 'إعلان', hint: 'خبر أو تعليمات', icon: <Megaphone className="size-5" /> },
  { value: 'exams', label: 'جدول امتحانات', hint: 'كل طالب يرى امتحانه', icon: <CalendarDays className="size-5" /> },
  { value: 'event', label: 'موعد', hint: 'محاضرة، ندوة، آخر يوم', icon: <CalendarClock className="size-5" /> },
]

interface Props {
  start: AnnouncementForm
  /** الإعلان المعدَّل كما هو محفوظ */
  prev: Announcement | null
  startIssues?: ParseIssue[]
  /** بقية الإعلانات: للتنبيه إلى جدول منشور للصف نفسه في اليوم نفسه */
  others: Announcement[]
  /** قاعدة بيانات أقدم من الإصدار 21: النموذج السابق وحده */
  outdated: boolean
  /** سطر إضافي قبل الأزرار (مسح رسالة البوابة بعد النشر) */
  extra?: ReactNode
  onClose: () => void
  onSaved: (scheduled: boolean) => void
}

/** محرر الإعلان: ما يُكتب في جهة، وما يراه الطالب في الجهة الأخرى */
export function AnnouncementEditor({ start, prev, startIssues = [], others, outdated, extra, onClose, onSaved }: Props) {
  const s = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [f, setF] = useState(start)
  const [issues, setIssues] = useState(startIssues)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [preview, setPreview] = useState<'home' | 'open'>('home')
  const [showPhone, setShowPhone] = useState(false)
  const [picked, setPicked] = useState('')
  const sup = isSuper(s.profile)
  const set = (p: Partial<AnnouncementForm>) => (setF((x) => ({ ...x, ...p })), setErrors([]))
  const students = f.audience === 'students'
  const full = students && !outdated
  const kind = full ? f.kind : 'general'

  const classesQ = useQuery({ queryKey: ['announcement-audience'], queryFn: () => backend.announcementAudience(), enabled: full, staleTime: 5 * 60_000 })
  const everyone = useMemo(() => classesQ.data ?? [], [classesQ.data])
  // صفوف السنة الحالية؛ وما ليس فيه إلا طلبة سنوات سابقة لا امتحان له
  const classes = useMemo(() => everyone.filter((c) => c.accounts + c.missing > 0), [everyone])
  const subjectsQ = useSubjects({ year_id: s.settings.current_year_id ?? s.yearId }, kind === 'exams')
  const subjects = useCallback((dept: string, stage: number) => [...new Set((subjectsQ.data ?? []).filter((x) => x.department_id === dept && x.stage === stage).map((x) => x.name))], [subjectsQ.data])
  const stages = useMemo(() => [...new Set(classes.map((c) => c.stage))].sort((a, b) => a - b), [classes])
  const hasEvening = classes.some((c) => c.shift === 'evening')

  const audience = full && classesQ.data ? audienceOf({ ...f, kind }, everyone) : null
  const sessions = useMemo(() => cleanSessions(f.sessions), [f.sessions])
  const autoTitle = kind === 'exams' ? scheduleTitle(sessions) : null
  const auto = autoLastDay(f)
  const moved = movedIn(f, prev)
  const alert = !!prev && (f.alert ?? alertsByDefault(f, prev))
  const live = !!prev && (!prev.publish_at || new Date(prev.publish_at) <= new Date())
  // إشعار الهاتف مع كل جديد: إعلان، أو تعديل يُنبَّه إليه
  const pushQ = usePushOverview(full)
  const canPush = full && !!pushQ.data?.ready && (!live || alert)
  const push = f.push ?? true

  // جدول آخر منشور فيه امتحان للصف نفسه في اليوم نفسه: يُعدَّل ولا يُنشر ثانٍ
  const clash = kind === 'exams' && others.find((a) => a.kind === 'exams' && a.schedule?.some((x) => sessions.some((y) => x.d === y.d && x.rows?.some((r) => y.rows!.some((q) => q.dept === r.dept && q.stage === r.stage)))))

  // المعاينة بعين صف من صفوف الجدول
  const views = classes.filter((c) => (!f.department_id || c.department_id === f.department_id) && (kind !== 'exams' || sessions.some((x) => (!x.shift || x.shift === c.shift) && x.rows!.some((r) => r.dept === c.department_id && r.stage === c.stage))))
  const keyOf = (c: { department_id: string; stage: number; shift: Shift }) => `${c.department_id}|${c.stage}|${c.shift}`
  const view = views.find((c) => keyOf(c) === picked) ?? views[0]
  const cls: PreviewClass | null = view ? { dept: view.department_id, stage: view.stage, shift: view.shift } : null
  const shown = useMemo<AnnouncementInput>(() => {
    const r = inputOf({ ...f, kind, title: f.title.trim() || autoTitle || 'عنوان الإعلان', publish: 'now', expires: 'none', event: { ...f.event, d: f.event.d || collegeNow().d }, link_url: /\.\w/.test(f.link_url) ? f.link_url : '' }, prev)
    return 'input' in r ? r.input : { title: f.title, body: f.body, level: f.level, audience: 'students', department_id: f.department_id, pinned: false, expires_at: null, kind, schedule: sessions.filter((x) => x.d) }
  }, [f, kind, autoTitle, prev, sessions])

  const save = async () => {
    const r = inputOf({ ...f, kind }, prev)
    if ('errors' in r) return setErrors(r.errors)
    const { title, body, level, department_id, audience: who, pinned, expires_at, id } = r.input
    setBusy(true)
    try {
      await backend.saveAnnouncement(outdated ? { ...(id && { id }), title, body, level, department_id, audience: who, pinned, expires_at } : { ...r.input, ...(canPush && { push }) })
      const later = f.publish === 'later'
      toast.success(later ? 'جُدول الإعلان، ويظهر في وقته' : prev ? 'تم تحديث الإعلان' : 'تم نشر الإعلان')
      if (canPush && push && !later)
        void backend
          .pushRun()
          .catch((e) => toast.error(`نُشر الإعلان، ولم يُرسل إشعار الهاتف الآن. ${errorText(e)}`))
          .then(() => qc.invalidateQueries({ queryKey: ['announcement-reach'] }))
      onSaved(later)
      onClose()
    } catch (e) {
      setErrors([errorText(e)])
    } finally {
      setBusy(false)
    }
  }
  const close = async () => {
    if (JSON.stringify(f) !== JSON.stringify(start) && !(await confirm({ title: 'إغلاق دون حفظ', message: 'ما كتبته في الإعلان لم يُحفظ.', confirmText: 'إغلاق دون حفظ', danger: true }))) return
    onClose()
  }

  const levelField = (
    <Field label="الأهمية" hint={students ? 'العاجل أول ما يراه الطالب حتى يفتحه' : 'المهم والعاجل يظهران في شريط أعلى الصفحات'}>
      <Segmented<AnnouncementLevel> value={f.level} onChange={(level) => set({ level })} options={(['info', 'important', 'urgent'] as const).map((v) => ({ value: v, label: LEVEL_LABEL[v] }))} />
    </Field>
  )

  return (
    <Modal
      open
      onClose={() => void close()}
      size={full ? '2xl' : 'lg'}
      title={prev ? 'تعديل الإعلان' : 'إعلان جديد'}
      footer={
        <>
          {full && (
            <Button className="me-auto lg:hidden" icon={<Eye className="size-4" />} aria-pressed={showPhone} onClick={() => setShowPhone(!showPhone)}>
              {showPhone ? 'متابعة الكتابة' : 'معاينة'}
            </Button>
          )}
          <Button onClick={() => void close()}>إلغاء</Button>
          <Button variant="primary" loading={busy} icon={<Megaphone className="size-4" />} onClick={() => void save()}>
            {f.publish === 'later' ? 'جدولة النشر' : prev ? 'حفظ' : 'نشر الإعلان'}
          </Button>
        </>
      }
    >
      <div className={cx(full && 'gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_330px]')}>
        {/* بلا إرسال بمفتاح Enter: في الجدول خانات كثيرة، وضغطة فيها لا تنشر الإعلان */}
        <div className={cx('min-w-0 space-y-5', showPhone && 'max-lg:hidden')}>
          {!prev && (
            <Field label="لمن الإعلان؟">
              <Segmented<'students' | 'staff'>
                value={students ? 'students' : 'staff'}
                onChange={(v) => set({ audience: v === 'students' ? 'students' : 'all' })}
                options={[
                  { value: 'students', label: 'الطلبة، في بوابة الطالب' },
                  { value: 'staff', label: 'مستخدمو النظام' },
                ]}
              />
            </Field>
          )}
          {students && outdated && <Callout tone="warning">جدول الامتحانات والمواعيد والنشر في وقت محدد تعمل بعد تشغيل ملف قاعدة البيانات الأحدث (الإصدار 21).</Callout>}

          {full && (
            <div role="radiogroup" aria-label="نوع الإعلان" className="grid gap-2 sm:grid-cols-3">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  role="radio"
                  aria-checked={f.kind === k.value}
                  // الجدول تحدد صفوفه أقسامه؛ ومقرر القسم لقسمه
                  onClick={() => set({ kind: k.value, ...(k.value === 'exams' && sup && { department_id: null }) })}
                  className={cx(
                    'flex items-center gap-3 rounded-md border px-3.5 py-2.5 text-start transition-colors duration-[120ms]',
                    f.kind === k.value ? 'border-primary bg-primary-soft text-primary-text ring-1 ring-primary' : 'border-line-strong bg-surface text-ink hover:bg-surface-2',
                  )}
                >
                  {k.icon}
                  <span>
                    <span className="block font-semibold">{k.label}</span>
                    <span className={cx('block text-caption', f.kind === k.value ? 'text-primary-text' : 'text-muted')}>{k.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {kind === 'exams' && (
            <ExamSchedule
              sessions={f.sessions}
              onChange={(sessions) => set({ sessions })}
              onParsed={(r) => set({ ...(!f.title && r.title && { title: r.title }), ...(!f.body.trim() && r.rest.length && { body: r.rest.join('\n') }) })}
              issues={issues}
              onIssues={setIssues}
              departments={s.departments}
              only={f.department_id}
              classes={classes.filter((c) => !f.department_id || c.department_id === f.department_id)}
              subjects={subjects}
            />
          )}
          {clash && (
            <Callout tone="warning" title="للصف نفسه امتحان منشور في اليوم نفسه">
              في إعلان «{clash.title}». الأفضل تعديله بدل نشر جدول ثانٍ، حتى لا يرى الطالب موعدين.
            </Callout>
          )}

          <Field label={autoTitle ? 'العنوان (اختياري)' : 'العنوان'} hint={autoTitle && !f.title.trim() ? `يُكتب تلقائياً: ${autoTitle}` : undefined}>
            <Input value={f.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} placeholder={autoTitle ?? (students ? 'مثال: استلام هويات الطلبة' : 'مثال: موعد تسليم درجات السعي الفصلي')} />
          </Field>
          {kind === 'event' && (
            <div className="grid gap-4 sm:grid-cols-[10rem_8rem_1fr]">
              <Field label="التاريخ" hint={f.event.d ? dayText(f.event.d) : undefined}>
                <Input type="date" dir="ltr" value={f.event.d} onChange={(e) => set({ event: { ...f.event, d: e.target.value } })} />
              </Field>
              <Field label="الساعة">
                <Input type="time" dir="ltr" value={f.event.t} onChange={(e) => set({ event: { ...f.event, t: e.target.value } })} />
              </Field>
              <Field label="المكان (اختياري)">
                <Input value={f.event.place} maxLength={80} onChange={(e) => set({ event: { ...f.event, place: e.target.value } })} />
              </Field>
            </div>
          )}
          <Field label={kind === 'exams' ? 'تعليمات (اختياري)' : 'نص الإعلان'} hint={students ? 'السطر الذي يبدأ بنقطة • أو رقم يظهر قائمة، والسطر القصير قبلها عنواناً' : undefined}>
            <Textarea rows={kind === 'exams' ? 3 : 5} value={f.body} onChange={(e) => set({ body: e.target.value })} />
          </Field>
          {full && kind !== 'exams' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="رابط (اختياري)">
                <Input dir="ltr" inputMode="url" placeholder="https://" value={f.link_url} onChange={(e) => set({ link_url: e.target.value })} />
              </Field>
              <Field label="اسم الرابط">
                <Input maxLength={60} placeholder="مثال: استمارة التسجيل" disabled={!f.link_url.trim()} value={f.link_label} onChange={(e) => set({ link_label: e.target.value })} />
              </Field>
            </div>
          )}

          <section className="space-y-4 border-t border-line pt-4">
            <div className="grid gap-4 empty:hidden sm:grid-cols-2">
              {!(kind === 'exams' && sup) && (
              <Field label={students ? 'القسم' : 'الجهة'}>
                {sup ? (
                  <Select value={f.department_id ?? ''} onChange={(e) => set({ department_id: e.target.value || null })}>
                    <option value="">{students ? 'كل الأقسام' : 'كل الأقسام (إعلان عام للكلية)'}</option>
                    {s.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        قسم {d.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <div className="field flex h-[38px] items-center">قسم {s.deptById(f.department_id)?.name}</div>
                )}
              </Field>
              )}
              {!students && (
                <Field label="يظهر لـ">
                  <Select value={f.audience} onChange={(e) => set({ audience: e.target.value as AnnouncementAudience })}>
                    {(['all', 'teachers', 'heads'] as const).map((v) => (
                      <option key={v} value={v}>
                        {AUDIENCE_LABEL[v]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {full && kind !== 'exams' && hasEvening && (
                <Field label="الدراسة">
                  <Segmented<Shift | ''> value={f.shift} onChange={(shift) => set({ shift })} options={[{ value: '', label: 'الكل' }, { value: 'morning', label: SHIFT_LABEL.morning }, { value: 'evening', label: SHIFT_LABEL.evening }]} />
                </Field>
              )}
            </div>
            {full && kind !== 'exams' && stages.length > 1 && (
              <Field label="المراحل">
                <div className="flex flex-wrap gap-2" role="group" aria-label="المراحل">
                  {stages.map((n) => {
                    const on = f.stages.includes(n)
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set({ stages: on ? f.stages.filter((x) => x !== n) : [...f.stages, n].sort() })}
                        className={cx('rounded-md border px-3 py-1.5 text-meta font-medium transition-colors duration-[120ms] max-sm:min-h-11', on ? 'border-primary bg-primary text-on-primary' : 'border-line-strong bg-surface text-muted hover:bg-surface-2')}
                      >
                        {stageShort(n)}
                      </button>
                    )
                  })}
                  <span className="self-center text-caption text-muted">{f.stages.length ? '' : 'بلا اختيار: كل المراحل'}</span>
                </div>
              </Field>
            )}
            {audience && (
              <p className="text-meta text-muted" data-reach={audience.reach}>
                {audience.reach === 0 && audience.missing === 0 && audience.former === 0 ? (
                  kind === 'exams' ? 'يظهر هنا عدد من يصلهم بعد كتابة الجدول.' : 'لا طلبة في هذا الاختيار.'
                ) : (
                  <>
                    {audience.reach ? (
                      <>
                        يصل إلى <b className="text-ink">{studentsText(audience.reach)}</b>
                      </>
                    ) : (
                      <b className="text-warning">لا يصل إلى أحد بعد</b>
                    )}
                    {!!audience.exams && audience.exams !== audience.reach && <>، منهم {audience.exams} لهم امتحان في الجدول</>}
                    {audience.missing > 0 && <>. وبلا حساب في البوابة: {studentsText(audience.missing)}</>}
                    {audience.former > 0 && <>. ولم يُسجَّلوا في السنة الحالية: {studentsText(audience.former)}</>}.
                  </>
                )}
              </p>
            )}
            {levelField}
          </section>

          <section className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
            {full && !live && (
              <Field label="النشر">
                <div className="flex flex-wrap items-center gap-2">
                  <Segmented<'now' | 'later'> value={f.publish} onChange={(publish) => set({ publish })} options={[{ value: 'now', label: 'الآن' }, { value: 'later', label: 'في وقت محدد' }]} />
                  {f.publish === 'later' && <Input type="datetime-local" dir="ltr" className="w-56" aria-label="وقت النشر" value={f.publish_at} onChange={(e) => set({ publish_at: e.target.value })} />}
                </div>
              </Field>
            )}
            <Field label="ينتهي عرضه">
              <div className="flex flex-wrap items-center gap-2">
                <Select className="w-auto! max-w-full" aria-label="انتهاء العرض" value={f.expires === 'auto' && kind === 'general' ? 'none' : f.expires} onChange={(e) => set({ expires: e.target.value as AnnouncementForm['expires'] })}>
                  {kind !== 'general' && <option value="auto">{auto ? `تلقائياً بعد ${dayText(auto)}` : 'تلقائياً بعد آخر موعد'}</option>}
                  <option value="none">لا ينتهي حتى يُحذف</option>
                  <option value="date">في تاريخ محدد</option>
                </Select>
                {f.expires === 'date' && <Input type="date" dir="ltr" className="w-40" aria-label="تاريخ الانتهاء" value={f.expires_on} onChange={(e) => set({ expires_on: e.target.value })} />}
              </div>
            </Field>
          </section>
          <div className="flex flex-col items-start gap-2">
            <Checkbox checked={f.pinned} onChange={(pinned) => set({ pinned })} label="تثبيت في أعلى القائمة" />
            {full && live && (
              <Checkbox checked={alert} onChange={(v) => set({ alert: v })} label={`تنبيه الطلبة إلى التعديل: يعود جديداً عند من قرأه${moved ? `، ويظهر الموعد السابق لـ ${examsText(moved)}` : ''}`} />
            )}
            {canPush && <Checkbox checked={push} onChange={(v) => set({ push: v })} label={pushQ.data!.opened ? 'إشعار على هواتف الطلبة الذين فعّلوا الإشعارات' : 'إشعار على هاتف التجربة وحده (لم تُفتح لكل الطلبة)'} />}
            {extra}
          </div>
          {errors.length > 0 && (
            <Callout tone="danger">
              {errors.map((e) => (
                <p key={e} className="text-ink">
                  {e}
                </p>
              ))}
            </Callout>
          )}
        </div>

        {full && (
          <aside className={cx('space-y-3 lg:sticky lg:top-0 lg:self-start', !showPhone && 'max-lg:hidden')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-meta font-semibold text-ink">كما يراه الطالب</h3>
              <Segmented<'home' | 'open'> size="sm" value={preview} onChange={setPreview} options={[{ value: 'home', label: 'الرئيسية' }, { value: 'open', label: 'عند فتحه' }]} />
            </div>
            <PortalPreview a={shown} cls={cls} open={preview === 'open'} edited={live && alert} />
            {kind === 'exams' && views.length > 1 && (
              <Select aria-label="المعاينة لصف" value={view ? keyOf(view) : ''} onChange={(e) => setPicked(e.target.value)}>
                {views.map((c) => (
                  <option key={keyOf(c)} value={keyOf(c)}>
                    {shortDept(s.deptById(c.department_id)?.name ?? '')}، {stageLabel(c.stage)}، {SHIFT_LABEL[c.shift]}
                  </option>
                ))}
              </Select>
            )}
          </aside>
        )}
      </div>
    </Modal>
  )
}
