import { useQuery } from '@tanstack/react-query'
import { DatabaseBackup, Lock, LockOpen, RotateCcw, Undo2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isActive, useAnnouncements } from '../app/announcements'
import { BACKUP_EVERY_DAYS, backupAgeDays, backupAgeText, backupDue } from '../app/backup'
import { useBackupDownload, useLastBackup } from '../app/useBackup'
import { completionOf, studentCount, useProgress, useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { SubjectCard } from '../components/SubjectCard'
import { AnnouncementCard } from '../components/AnnouncementCard'
import { Button, Callout, EmptyState, LoadingBlock, PageHeader, ProgressBar, STATUS_SHAPE, STATUS_TONE, StatusBar, StatusMark, buttonClass, cx } from '../components/ui'
import { backend } from '../data'
import { fmtDateTime, fmtPct, yearLabel } from '../lib/format'
import { ACTION_LABEL, ROLE_LABEL, STATUS_LABEL } from '../lib/labels'
import { canEditSettings, canSeeAudit, canToggleEntry, canViewAll, entryOpenFor, gradesHiddenFor } from '../lib/perm'
import type { Subject, SubjectProgress, SubjectStatus } from '../lib/types'
import { round2Rows } from '../app/round2'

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
  const subjects = subjectsQ.data ?? []
  const count = (st: string) => subjects.filter((x) => x.status === st).length
  const returned = subjects.filter((x) => x.status === 'returned')
  // تسميات الأرقام كما كانت في بطاقات لوحة التدريسي
  const TEACHER_LABEL: Partial<Record<SubjectStatus, string>> = { draft: 'قيد الإدخال', submitted: 'بانتظار التدقيق', approved: 'معتمدة', returned: STATUS_LABEL.returned }

  return (
    <div>
      <DashboardHeader />
      <EntryNotice />
      <section className="card mb-6 grid gap-6 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-12 sm:p-6">
        <div>
          <div className="font-display text-display font-medium text-ink tabular-nums">{subjects.length}</div>
          <div className="mt-2 text-body font-medium text-ink">موادي هذه السنة</div>
        </div>
        <StatusBar
          parts={(['draft', 'submitted', 'returned', 'approved'] as SubjectStatus[])
            .filter((k) => k !== 'returned' || count('returned') > 0)
            .map((k) => ({ label: TEACHER_LABEL[k], value: count(k), tone: STATUS_TONE[k], shape: STATUS_SHAPE[k] }))}
        />
      </section>
      <Round2Notice subjects={subjects} progress={progressQ.data ?? []} />
      {returned.length > 0 && (
        <Callout tone="warning" icon={<Undo2 />} className="mb-6">
          <b className="font-semibold text-ink">لديك {returned.length} قائمة معادة للتعديل من اللجنة الامتحانية.</b> راجع الملاحظات المرفقة ثم أعد الإرسال.
        </Callout>
      )}
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="موادي الدراسية">
          {subjectsQ.isLoading ? (
            <LoadingBlock />
          ) : subjects.length === 0 ? (
            <EmptyState title="لا توجد مواد مسندة إليك في هذه السنة">
              يقوم مقرر القسم بإسناد المواد إلى التدريسيين. تأكد من اختيار السنة الدراسية الصحيحة من الأعلى.
            </EmptyState>
          ) : (
            <div className="divide-y divide-line">
              {subjects.map((x) => (
                <SubjectCard key={x.id} subject={x} progress={pmap.get(x.id)} />
              ))}
            </div>
          )}
        </Section>
        <LatestAnnouncements />
      </div>
    </div>
  )
}

/** تذكير التدريسي بقوائم الدور الثاني التي تنتظر إدخال درجاتها، مع رابط إلى صفحة الدور الثاني */
function Round2Notice({ subjects, progress }: { subjects: Subject[]; progress: SubjectProgress[] }) {
  const rows = round2Rows(subjects, progress).filter((r) => r.state === 'todo' || r.state === 'returned' || r.state === 'ready')
  if (rows.length === 0) return null
  const students = rows.reduce((a, r) => a + (r.needed - r.done), 0)
  return (
    <Link
      to="/round2"
      className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-line border-s-[3px] border-s-gold bg-surface px-4 py-3 text-body text-ink transition-colors hover:bg-surface-2"
      data-round2-notice
    >
      <RotateCcw className="size-4 shrink-0 text-gold" />
      <span className="flex-1">
        <b className="font-semibold">الدور الثاني:</b> {rows.length === 1 ? 'مادة واحدة' : rows.length === 2 ? 'مادتان' : `${rows.length} مواد`} من موادك{' '}
        {students > 0 ? `فيها ${students === 1 ? 'طالب واحد' : students === 2 ? 'طالبان' : `${students} طلبة`} بانتظار إدخال ${students === 1 ? 'درجته' : 'درجاتهم'}` : 'أُدخلت درجاتها وتنتظر الإرسال إلى اللجنة'}.
      </span>
      <span className="font-medium text-primary-text">فتح صفحة الدور الثاني ←</span>
    </Link>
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
                                {dr.length} مادة · {n('approved')} معتمدة · {n('submitted')} بانتظار التدقيق · {n('returned')} معادة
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
          {open ? (closedDepts.length ? `مغلق لـ ${closedDepts.length} ${closedDepts.length === 1 ? 'قسم' : 'أقسام'}` : 'لجميع الأقسام') : 'لا يستطيع التدريسيون ومقررو الأقسام التعديل'}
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
  const returned = rows.filter((r) => r.status === 'returned')
  const submitted = rows.filter((r) => r.status === 'submitted')
  const notStarted = rows.filter((r) => r.n_students > 0 && r.n_complete === 0 && r.status === 'draft')
  const items = [...submitted.map((r) => ({ r, status: 'submitted' as const })), ...returned.map((r) => ({ r, status: 'returned' as const }))].slice(0, 6)
  return (
    <Section title="يتطلب انتباهك" subtitle={`${notStarted.length} مادة لم يبدأ إدخال درجاتها بعد`}>
      <ul className="divide-y divide-line">
        {canEditSettings(s.profile) && <BackupReminder />}
        {items.map(({ r, status }) => {
          const sub = names.get(r.subject_id)
          return (
            <li key={r.subject_id}>
              <Link to={`/subjects/${r.subject_id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-surface-2/60">
                <span className="min-w-0">
                  <span className="block truncate text-body font-medium text-ink">{sub?.name ?? '…'}</span>
                  <span className="block truncate text-meta text-muted">{s.deptById(r.department_id)?.name}</span>
                </span>
                <StatusMark tone={STATUS_TONE[status]} shape={STATUS_SHAPE[status]}>
                  {STATUS_LABEL[status]}
                </StatusMark>
              </Link>
            </li>
          )
        })}
        {items.length === 0 && <li className="px-5 py-5 text-center text-meta text-muted">لا توجد قوائم بانتظار إجراء.</li>}
      </ul>
      {canToggleEntry(s.profile) && <EntryLine />}
    </Section>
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
