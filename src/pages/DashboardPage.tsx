import { useQuery } from '@tanstack/react-query'
import { BookCheck, CheckCircle2, DatabaseBackup, DatabaseZap, Lock, LockOpen, Undo2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isActive, useAnnouncements } from '../app/announcements'
import { BACKUP_EVERY_DAYS, backupAgeDays, backupAgeText, backupDue } from '../app/backup'
import { useBackupDownload, useLastBackup } from '../app/useBackup'
import { completionOf, studentCount, useCourseworkDone, useProgress, useRepeaterAlerts, useSchemaOutdated, useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { SubjectCard } from '../components/SubjectCard'
import { AnnouncementCard } from '../components/AnnouncementCard'
import { LoadError, failedQueries } from '../components/LoadError'
import { Button, Callout, EmptyState, LoadingBlock, PageHeader, ProgressBar, STATUS_SHAPE, STATUS_TONE, StatusBar, StatusMark, buttonClass, cx } from '../components/ui'
import { backend } from '../data'
import { counted, fmtDateTime, fmtPct, ofStudents, subjectsText, yearLabel } from '../lib/format'
import { ACTION_LABEL, CW_STATUS_LABEL, ROLE_LABEL, SHIFT_LABEL, STATUS_LABEL, stageShort } from '../lib/labels'
import { canEditSettings, canReview, canSeeAudit, canToggleEntry, canViewAll, entryOpenFor, gradesHiddenFor } from '../lib/perm'
import type { Subject, SubjectProgress, SubjectStatus } from '../lib/types'

/*
 * لوحة المتابعة بلغة «السجلّ». البيانات والاستعلامات والشروط كما كانت؛ تغيّر العرض فقط:
 * - رأس الصفحة: «لوحة المتابعة» مع الدور والسنة (الاسم في الشريط العلوي) بدل التحية.
 * - بطاقات الأرقام: حزام ملخص واحد (نسبة الإنجاز، والحقائق، وشريط حالة القوائم) بالأرقام نفسها.
 * - تذكير النسخة الاحتياطية: بندٌ في «يتطلب انتباهك» بنصه وزرّيه.
 */

export function DashboardPage() {
  const s = useSession()
  if (s.profile.role === 'teacher') return <TeacherDashboard />
  return <OverviewDashboard />
}

/**
 * لوحة في الصفحة: بطاقة لها رأس (عنوان ووصف وفعل) والمحتوى داخلها، فتنفصل كل لوحة عن الورق بوضوح.
 * plain: رأس بلا إطار، لمحتوى هو بطاقات أصلاً (الإعلانات).
 */
function Section({
  title,
  subtitle,
  action,
  children,
  className,
  plain,
}: {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  plain?: boolean
}) {
  const head = (
    <div className={cx('flex flex-wrap items-center justify-between gap-2', plain ? 'mb-3' : 'border-b border-line px-5 py-3.5')}>
      <div className="min-w-0">
        <h2 className="text-lead font-semibold text-ink">{title}</h2>
        {subtitle && <p className="text-meta text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
  if (plain)
    return (
      <section className={className}>
        {head}
        {children}
      </section>
    )
  return (
    <section className={cx('card min-w-0 overflow-hidden', className)}>
      {head}
      {children}
    </section>
  )
}

const linkClass = 'text-meta font-medium text-primary-text hover:underline'

/** آخر الإعلانات النافذة (حتى 3) — في عمود جانبي بدل صف بطاقات أعلى اللوحة */
function LatestAnnouncements() {
  const q = useAnnouncements()
  const list = (q.data ?? []).filter(isActive).slice(0, 3)
  if (list.length === 0) return null
  return (
    <Section
      plain
      title="الإعلانات"
      action={
        <Link to="/announcements" className={linkClass}>
          كل الإعلانات
        </Link>
      }
    >
      <div className="space-y-3">
        {list.map((a) => (
          <AnnouncementCard key={a.id} a={a} compact />
        ))}
      </div>
    </Section>
  )
}

const SNOOZE = (userId: string) => `exam.backup.snooze.${userId}`

/**
 * تذكير النسخة الاحتياطية الأسبوعية لمدير النظام والعميد: قاعدة البيانات المجانية لا تحتفظ بنسخ تلقائية،
 * فيظهر إذا مضى أسبوع على آخر نسخة (أو لم تُنزَّل أي نسخة)، مع تنزيل بنقرة واحدة أو تأجيل ليوم.
 * يظهر بنداً في «يتطلب انتباهك» (المنطق والنصوص كما كانت في البطاقة).
 */
function BackupReminder() {
  const s = useSession()
  const lastQ = useLastBackup()
  const { busy, download } = useBackupDownload()
  const [snoozed, setSnoozed] = useState(() => {
    try {
      return Number(localStorage.getItem(SNOOZE(s.profile.id)) ?? 0) > Date.now()
    } catch {
      return false
    }
  })
  if (lastQ.isLoading || lastQ.error || snoozed || !backupDue(lastQ.data?.at)) return null
  const age = backupAgeDays(lastQ.data?.at)
  const later = () => {
    setSnoozed(true)
    try {
      localStorage.setItem(SNOOZE(s.profile.id), String(Date.now() + 86_400_000))
    } catch {
      /* التخزين معطل: يُخفى التذكير لهذه الزيارة فقط */
    }
  }
  return (
    <li className="border-s-[3px] border-s-warning bg-warning-soft/60 px-5 py-3.5" data-backup-reminder>
      <div className="flex items-start gap-2.5">
        <DatabaseBackup className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <div className="text-body font-medium text-ink">{age == null ? 'لم تُنزَّل أي نسخة احتياطية بعد' : `آخر نسخة احتياطية ${backupAgeText(age)}`}</div>
          <p className="text-meta text-muted">قاعدة البيانات المجانية لا تحتفظ بنسخ تلقائية؛ نزّل نسخة كل {BACKUP_EVERY_DAYS} أيام واحفظها في مكان آمن خارج الجهاز.</p>
          <div className="mt-2 flex gap-2">
            <Button variant="primary" size="sm" loading={busy} icon={<DatabaseBackup />} onClick={() => void download()}>
              تنزيل نسخة الآن
            </Button>
            <Button variant="ghost" size="sm" onClick={later}>
              لاحقاً
            </Button>
          </div>
        </div>
      </div>
    </li>
  )
}

/** عنوان الصفحة: «لوحة المتابعة» والدور والسنة (الاسم ظاهر في الشريط العلوي) */
function DashboardHeader() {
  const s = useSession()
  return <PageHeader title="لوحة المتابعة" subtitle={`${ROLE_LABEL[s.profile.role]} — السنة الدراسية ${yearLabel(s.year?.label)}`} />
}

const LIST_ORDER: SubjectStatus[] = ['approved', 'submitted', 'returned', 'draft']

function TeacherDashboard() {
  const s = useSession()
  const subjectsQ = useSubjects({ year_id: s.yearId, teacher_id: s.profile.id })
  const progressQ = useProgress(s.yearId)
  const pmap = useMemo(() => new Map(progressQ.data?.map((p) => [p.subject_id, p])), [progressQ.data])
  const subjects = useMemo(() => subjectsQ.data ?? [], [subjectsQ.data])
  // مهمة التدريسي السعي: يُحسب اكتماله من السعي الذي يصله، وتُعدّ المواد حسب حالة سعيها
  const cwDone = useCourseworkDone(subjects)
  const withCw = subjects.filter((x) => x.coursework_max > 0)
  const count = (st: SubjectStatus) => withCw.filter((x) => x.cw_status === st).length
  const returned = withCw.filter((x) => x.cw_status === 'returned')
  const sent = count('submitted') + count('approved')
  const allSent = withCw.length > 0 && sent === withCw.length

  return (
    <div>
      <DashboardHeader />
      <EntryNotice />
      <section className="card mb-6 grid gap-6 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-12 sm:p-6" data-teacher-summary>
        <div>
          <div className="font-display text-display font-medium text-ink tabular-nums">
            {sent}
            <span className="text-title font-normal text-muted"> / {withCw.length}</span>
          </div>
          <div className="mt-2 text-body font-medium text-ink">مادة رُفع سعيها إلى اللجنة</div>
        </div>
        <StatusBar
          parts={(['draft', 'returned', 'submitted', 'approved'] as SubjectStatus[])
            .filter((k) => k !== 'returned' || count('returned') > 0)
            .map((k) => ({ label: CW_STATUS_LABEL[k], value: count(k), tone: STATUS_TONE[k], shape: STATUS_SHAPE[k] }))}
        />
      </section>
      {returned.length > 0 && (
        <Callout tone="warning" icon={<Undo2 />} className="mb-6">
          <b className="font-semibold text-ink">
            أعاد مدير النظام فتح السعي في {returned.length === 1 ? 'مادة واحدة' : returned.length === 2 ? 'مادتين' : `${returned.length} مواد`}.
          </b>{' '}
          راجع الملاحظة المرفقة ثم أعد رفع السعي إلى اللجنة.
        </Callout>
      )}
      {allSent && (
        <Callout tone="success" icon={<CheckCircle2 />} className="mb-6" title="شكراً لجهودك القيّمة">
          رُفع سعي كل موادك إلى اللجنة الامتحانية، ونقدّر تعاونك والتزامك.
        </Callout>
      )}
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="موادي الدراسية" subtitle="أدخل السعي لكل مادة ثم ارفعه إلى اللجنة الامتحانية">
          {subjectsQ.isLoading ? (
            <LoadingBlock />
          ) : failedQueries(subjectsQ).length ? (
            <LoadError queries={failedQueries(subjectsQ)} title="تعذر تحميل موادك" />
          ) : subjects.length === 0 ? (
            <EmptyState title="لا توجد مواد مسندة إليك في هذه السنة">
              يقوم مقرر القسم بإسناد المواد إلى التدريسيين. تأكد من اختيار السنة الدراسية الصحيحة من الأعلى.
            </EmptyState>
          ) : (
            <div className="divide-y divide-line">
              {subjects.map((x) => (
                <SubjectCard key={x.id} subject={x} progress={pmap.get(x.id)} coursework={{ done: cwDone.get(x.id) ?? 0 }} />
              ))}
            </div>
          )}
        </Section>
        <LatestAnnouncements />
      </div>
    </div>
  )
}

function EntryNotice() {
  const s = useSession()
  const dept = s.deptById(s.profile.department_id)
  if (entryOpenFor(s.settings, dept)) return null
  return (
    <Callout tone="danger" icon={<Lock />} className="mb-6">
      <b className="font-semibold text-ink">إدخال الدرجات مغلق حالياً</b> بقرار من إدارة الكلية.{' '}
      {gradesHiddenFor(s.profile, s.settings, dept) ? 'وقد حُجبت الدرجات عن التدريسيين لسريتها بعد انتهاء مدة الإدخال.' : 'يمكنك الاطلاع على القوائم دون تعديلها.'}
    </Callout>
  )
}

function OverviewDashboard() {
  const s = useSession()
  const progressQ = useProgress(s.yearId)
  const all = progressQ.data ?? []
  const scopeDept = s.profile.role === 'head' ? s.profile.department_id : null
  const rows = scopeDept ? all.filter((r) => r.department_id === scopeDept) : all
  const comp = completionOf(rows)
  const by = (st: string) => rows.filter((r) => r.status === st).length
  const depts = scopeDept ? s.departments.filter((d) => d.id === scopeDept) : s.departments
  const unitCount = scopeDept ? new Set(rows.map((r) => `${r.stage}${r.shift}`)).size : s.departments.length

  return (
    <div>
      <DashboardHeader />
      {s.profile.role === 'head' && <EntryNotice />}
      {progressQ.isLoading ? (
        <LoadingBlock />
      ) : failedQueries(progressQ).length ? (
        <LoadError queries={failedQueries(progressQ)} />
      ) : (
        <>
          {/* حزام الملخص: الأرقام الستة نفسها التي كانت في البطاقات */}
          <section className="card mb-6 grid gap-8 p-5 sm:p-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-end lg:gap-14">
            <div>
              <div className="text-meta text-muted">نسبة إنجاز الإدخال</div>
              <div className="mt-1 font-display text-display font-medium text-ink tabular-nums">{fmtPct(comp.ratio)}</div>
              <div className="mt-2 text-meta text-muted">
                <b className="font-semibold text-ink tabular-nums">{unitCount}</b> {scopeDept ? 'المراحل والدراسات' : 'الأقسام العلمية'} ·{' '}
                <b className="font-semibold text-ink tabular-nums">{rows.length}</b> المواد الدراسية · <b className="font-semibold text-ink tabular-nums">{studentCount(rows)}</b> الطلبة
              </div>
            </div>
            <div>
              <div className="mb-2 flex items-baseline justify-between text-meta text-muted">
                <span>حالة القوائم</span>
                <span>
                  قوائم معتمدة <b className="font-semibold text-ink tabular-nums">{by('approved')}</b> من أصل <span className="tabular-nums">{rows.length}</span>
                </span>
              </div>
              <StatusBar parts={LIST_ORDER.map((k) => ({ label: STATUS_LABEL[k], value: by(k), tone: STATUS_TONE[k], shape: STATUS_SHAPE[k] }))} />
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-6">
              <Section
                title="متابعة الإنجاز حسب القسم"
                subtitle="نسبة اكتمال إدخال الدرجات وحالة القوائم"
                action={
                  <Link to="/progress" className={linkClass}>
                    التقرير المفصل
                  </Link>
                }
              >
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>القسم</th>
                        <th className="hidden text-center! sm:table-cell">المواد</th>
                        <th className="hidden text-center! sm:table-cell">{STATUS_LABEL.approved}</th>
                        <th className="hidden text-center! sm:table-cell">{STATUS_LABEL.submitted}</th>
                        <th className="hidden text-center! sm:table-cell">معادة</th>
                        <th className="hidden text-center! md:table-cell">{STATUS_LABEL.draft}</th>
                        <th className="w-44">إنجاز الإدخال</th>
                      </tr>
                    </thead>
                    <tbody>
                      {depts.map((d) => {
                        const dr = rows.filter((r) => r.department_id === d.id)
                        const c = completionOf(dr)
                        const n = (st: string) => dr.filter((r) => r.status === st).length
                        const num = (v: number) => <td className={cx('hidden text-center tabular-nums sm:table-cell', v ? 'text-ink' : 'text-faint')}>{v}</td>
                        return (
                          <tr key={d.id}>
                            <td>
                              <Link to={`/departments/${d.id}`} className="font-medium text-ink hover:text-primary-text hover:underline">
                                {d.name}
                              </Link>
                              {!d.entry_open && (
                                <StatusMark tone="danger" shape="cross" className="ms-2">
                                  مغلق
                                </StatusMark>
                              )}
                              <div className="text-caption text-muted sm:hidden">
                                {subjectsText(dr.length)} · {n('approved')} معتمدة · {n('submitted')} بانتظار التدقيق · {n('returned')} معادة
                              </div>
                            </td>
                            {num(dr.length)}
                            {num(n('approved'))}
                            {num(n('submitted'))}
                            {num(n('returned'))}
                            <td className={cx('hidden text-center tabular-nums md:table-cell', n('draft') ? 'text-ink' : 'text-faint')}>{n('draft')}</td>
                            <td>
                              <div className="flex items-center gap-3">
                                <ProgressBar value={c.ratio} tone={c.ratio >= 1 ? 'success' : 'primary'} />
                                <span className="w-10 text-end text-meta font-medium tabular-nums">{Math.round(c.ratio * 100)}%</span>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                      {depts.length === 0 && (
                        <tr>
                          <td colSpan={7}>
                            <EmptyState title="لا توجد أقسام" />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Section>
              {canSeeAudit(s.profile) && <RecentActivity departmentId={scopeDept} />}
            </div>

            <div className="min-w-0 space-y-6">
              <AttentionList rows={rows} />
              <LatestAnnouncements />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** حالة الإدخال وزر إدارتها (لمن يملك فتح الإدخال وغلقه) — النصوص كما كانت في البطاقة */
function EntryLine() {
  const s = useSession()
  const open = s.settings.entry_open
  const closedDepts = s.departments.filter((d) => !d.entry_open)
  return (
    <div className={cx('flex items-center gap-3 border-t border-line bg-surface-2/50 px-5 py-3', !open && 'text-danger')}>
      {open ? <LockOpen className="size-5 shrink-0 text-success" /> : <Lock className="size-5 shrink-0 text-danger" />}
      <div className="min-w-0 flex-1">
        <div className={cx('text-body font-medium', open ? 'text-ink' : 'text-danger')}>{open ? 'إدخال الدرجات مفتوح' : 'إدخال الدرجات مغلق'}</div>
        <div className="text-meta text-muted">
          {open ? (closedDepts.length ? `مغلق في ${counted(closedDepts.length, 'قسم واحد', 'قسمين', 'أقسام', 'قسماً')}` : 'لجميع الأقسام') : 'لا يستطيع التدريسيون ومقررو الأقسام التعديل'}
        </div>
      </div>
      <Link to="/control" className={buttonClass(open ? 'secondary' : 'primary', 'sm')}>
        إدارة
      </Link>
    </div>
  )
}

function AttentionList({ rows }: { rows: SubjectProgress[] }) {
  const s = useSession()
  const subjectsQ = useSubjects({ year_id: s.yearId }, canViewAll(s.profile) || s.profile.role === 'head')
  const names = new Map(subjectsQ.data?.map((x) => [x.id, x]))
  const notStarted = rows.filter((r) => r.n_students > 0 && r.n_complete === 0 && r.status === 'draft')
  // ما ينتظر اللجنة في المسارات الثلاثة (القائمة، والسعي، والدور الثاني)، ثم القوائم المعادة
  const pick = (test: (x: Subject, r: SubjectProgress) => boolean, status: SubjectStatus, label: string, query = '') =>
    rows.flatMap((r) => {
      const x = names.get(r.subject_id)
      return x && test(x, r) ? [{ key: `${label}|${x.id}`, x, status, label, to: `/subjects/${x.id}${query}` }] : []
    })
  const waiting = [
    ...pick((x) => x.status === 'submitted', 'submitted', STATUS_LABEL.submitted),
    ...pick((x) => x.coursework_max > 0 && x.cw_status === 'submitted', 'submitted', 'سعي بانتظار الاعتماد'),
    ...pick((x) => x.status === 'approved' && x.r2_status === 'submitted', 'submitted', 'دور ثانٍ بانتظار التدقيق', '?round=2'),
  ]
  const all = [...waiting, ...pick((x) => x.status === 'returned', 'returned', STATUS_LABEL.returned)]
  const items = all.slice(0, 6)
  return (
    <Section title="يتطلب انتباهك" subtitle={`${subjectsText(notStarted.length)} لم يبدأ إدخال درجاتها بعد`}>
      <ul className="divide-y divide-line">
        {canEditSettings(s.profile) && <BackupReminder />}
        {s.profile.role === 'admin' && <SchemaNotice />}
        <RepeatersNotice />
        {items.map(({ key, x, status, label, to }) => (
          <li key={key}>
            <Link to={to} className="flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-surface-2/60">
              <span className="min-w-0">
                <span className="block truncate text-body font-medium text-ink">{x.name}</span>
                <span className="block truncate text-meta text-muted">
                  {s.deptById(x.department_id)?.name} · {stageShort(x.stage)} · {SHIFT_LABEL[x.shift]}
                </span>
              </span>
              <StatusMark tone={STATUS_TONE[status]} shape={STATUS_SHAPE[status]}>
                {label}
              </StatusMark>
            </Link>
          </li>
        ))}
        {canReview(s.profile) && waiting.length > 6 && (
          <li>
            <Link to="/review" className="block px-5 py-2.5 text-center text-meta font-medium text-primary-text hover:underline">
              كل ما ينتظر التدقيق ({waiting.length})
            </Link>
          </li>
        )}
        {items.length === 0 && <li className="px-5 py-5 text-center text-meta text-muted">لا توجد قوائم بانتظار إجراء.</li>}
      </ul>
      {canToggleEntry(s.profile) && <EntryLine />}
    </Section>
  )
}

/** معيدون أو عائدون من التأجيل لم تُثبَّت موادهم المستوفاة: تبقى نتائجهم غير مكتملة، ويُطالَب التدريسيون بدرجاتهم (CLAUDE.md القسمان 3-هـ و3-و) */
function RepeatersNotice() {
  const s = useSession()
  const alerts = useRepeaterAlerts(s.yearId, canViewAll(s.profile) || s.profile.role === 'head').data ?? []
  const waiting = alerts.filter((x) => x.waiting).length
  const stale = alerts.filter((x) => x.stale > 0).length
  if (!waiting && !stale) return null
  return (
    <li data-repeaters-notice={`${waiting}/${stale}`}>
      <Link to="/promotion" className="flex items-start gap-2.5 border-s-[3px] border-s-warning px-5 py-3.5 transition-colors hover:bg-surface-2/60">
        <BookCheck className="mt-0.5 size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium text-ink">
            {waiting ? `مواد مستوفاة لم تُثبَّت لـ ${ofStudents(waiting)}` : `درجات مستوفاة تغيّر أصلها لـ ${ofStudents(stale)}`}
          </span>
          <span className="block text-meta text-muted">
            {waiting ? 'تبقى نتائجهم غير مكتملة حتى تُثبَّت من صفحة «ترحيل الطلبة».' : 'صُحّحت درجاتهم في السنة السابقة بعد تثبيتها. راجعها في صفحة «ترحيل الطلبة».'}
            {waiting > 0 && stale > 0 && ` ومنهم ${ofStudents(stale)} تغيّر أصل درجاته المثبتة.`}
          </span>
        </span>
      </Link>
    </li>
  )
}

/** قاعدة البيانات أقدم من التطبيق: لا يتوقف شيء، لكن بعض المزايا تعمل جزئياً حتى يُشغَّل الملف */
function SchemaNotice() {
  if (!useSchemaOutdated(true)) return null
  return (
    <li className="border-s-[3px] border-s-warning px-5 py-3.5" data-schema-notice>
      <div className="flex items-start gap-2.5">
        <DatabaseZap className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <div className="text-body font-medium text-ink">قاعدة البيانات تحتاج إلى تحديث</div>
          <p className="text-meta text-muted">
            انسخ ملف <span dir="ltr">supabase/schema.sql</span> الأحدث إلى SQL Editor في Supabase ثم اضغط Run. لا يحذف الملف أي بيانات، ويعمل النظام قبله كالمعتاد مع نقص في المزايا الجديدة.
          </p>
        </div>
      </div>
    </li>
  )
}

function RecentActivity({ departmentId }: { departmentId: string | null }) {
  const q = useQuery({
    queryKey: ['audit', 'recent', departmentId],
    queryFn: () => backend.listAudit({ limit: 8, department_id: departmentId, action_prefix: null }),
  })
  return (
    <Section
      title="آخر العمليات"
      action={
        <Link to="/audit" className={linkClass}>
          السجل الكامل
        </Link>
      }
    >
      {q.isLoading ? (
        <LoadingBlock />
      ) : (
        <ul className="divide-y divide-line">
          {(q.data ?? []).map((a) => (
            <li key={a.id} className="grid gap-x-4 px-5 py-2.5 text-meta sm:grid-cols-[9rem_minmax(0,1fr)]">
              <span className="text-caption text-muted tabular-nums sm:text-meta">{fmtDateTime(a.at)}</span>
              <span className="min-w-0 truncate text-muted">
                <b className="font-medium text-ink">{ACTION_LABEL[a.action] ?? a.action}</b> · {a.user_name} — {a.summary}
              </span>
            </li>
          ))}
          {q.data?.length === 0 && <li className="px-5 py-5 text-center text-meta text-muted">لا توجد عمليات بعد</li>}
        </ul>
      )}
    </Section>
  )
}
