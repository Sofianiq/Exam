import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronDown, FileSpreadsheet, History, Search } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '../app/session'
import { useToast } from '../components/feedback'
import { LoadError, failedQueries } from '../components/LoadError'
import { Button, Card, EmptyState, LoadingBlock, PageHeader, Select, StatusMark, cx } from '../components/ui'
import { backend } from '../data'
import { SCOPE_LABEL, letterDate } from '../lib/decisions'
import { fmtDateTime, fmtNum, withYears } from '../lib/format'
import { AUDIENCE_LABEL, LEVEL_LABEL } from '../app/announcements'
import { ACTION_LABEL, ANNOUNCEMENT_FIELD_LABEL, GENDER_LABEL, GRADE_FIELD_LABEL, OUTCOME_LABEL, RECORD_FIELD_LABEL, ROLE_LABEL, SHIFT_LABEL, SPECIAL_LABEL, STATUS_LABEL, STUDENT_STATUS_LABEL, stageShort } from '../lib/labels'
import { canSeeAudit } from '../lib/perm'
import type { AnnouncementAudience, AnnouncementLevel, AuditEntry, MarkDecision, PromotionRow, Role, Shift, SpecialCode, StudentStatus, SubjectStatus } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

const CATEGORIES: { value: string; label: string }[] = [
  { value: '', label: 'كل العمليات' },
  { value: 'grade.', label: 'الدرجات' },
  { value: 'carried.', label: 'درجات مواد التحميل' },
  { value: 'decision.', label: 'درجات القرار' },
  { value: 'subject.', label: 'المواد وحالة القوائم' },
  { value: 'entry.', label: 'فتح وغلق الإدخال' },
  { value: 'student.', label: 'الطلبة' },
  { value: 'user.', label: 'الحسابات' },
  { value: 'auth.', label: 'الدخول والخروج' },
  { value: 'settings.', label: 'الإعدادات' },
  { value: 'report.', label: 'التقارير والتصدير' },
  { value: 'announcement.', label: 'الإعلانات' },
  { value: 'portal.', label: 'بوابة الطالب' },
  { value: 'appeal.', label: 'طلبات إعادة النظر' },
  { value: 'department.', label: 'الأقسام' },
  { value: 'year.', label: 'السنوات الدراسية' },
  { value: 'backup.', label: 'النسخ الاحتياطي' },
  { value: 'legacy.', label: 'ترحيل البيانات' },
]

const PAGE = 50
const tone = (a: string) =>
  a.startsWith('grade.update') || a.startsWith('subject.returned') || a === 'entry.close' || a === 'carried.reopen' || a === 'decision.revoke' || a === 'student.promote_undo'
    ? 'warning'
    : a.startsWith('subject.approved') || a === 'entry.open' || a === 'carried.approve' || a === 'decision.approve'
      ? 'success'
      : a.endsWith('delete')
        ? 'danger'
        : a.startsWith('auth.')
          ? 'neutral'
          : 'primary'

export function AuditPage() {
  const s = useSession()
  const toast = useToast()
  const isHead = s.profile.role === 'head'
  const [cat, setCat] = useState('')
  const [dept, setDept] = useState(isHead ? (s.profile.department_id ?? '') : '')
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  const q = useInfiniteQuery({
    queryKey: ['audit', 'list', cat, dept, term],
    queryFn: ({ pageParam }) => backend.listAudit({ action_prefix: cat || null, department_id: dept || null, search: term || null, limit: PAGE, before_id: pageParam }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    enabled: canSeeAudit(s.profile),
  })
  if (!canSeeAudit(s.profile)) return <NotFoundPage />
  const rows = q.data?.pages.flat() ?? []

  const deptName = (id: string) => s.deptById(id)?.name
  const exportExcel = async () => {
    try {
      const { exportTableXlsx } = await import('../lib/excel')
      await exportTableXlsx({
        settings: s.settings,
        title: 'سجل العمليات',
        subtitle: CATEGORIES.find((c) => c.value === cat)?.label,
        sheet: 'سجل العمليات',
        headers: ['التاريخ والوقت', 'المستخدم', 'العملية', 'القسم', 'التفاصيل', 'القيم السابقة', 'القيم الجديدة', 'السبب / الملاحظة'],
        widths: [18, 24, 18, 20, 40, 30, 30, 30],
        rows: rows.map((a) => [fmtDateTime(a.at), a.user_name ?? '', ACTION_LABEL[a.action] ?? a.action, s.deptById(a.department_id)?.name ?? '', a.summary ?? '', valuesText(a, 'old', deptName), valuesText(a, 'next', deptName), reasonOf(a)]),
        filename: `سجل العمليات - ${fmtDateTime(new Date()).replace(/[/:]/g, '-')}.xlsx`,
      })
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <div>
      <PageHeader
        title="سجل العمليات"
        subtitle="سجل غير قابل للتعديل أو الحذف لكل عمليات الإدخال والتعديل والاعتماد"
        actions={
          <Button size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={() => void exportExcel()} disabled={!rows.length}>
            Excel
          </Button>
        }
      />
      <Card>
        <form
          className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            setTerm(search.trim())
          }}
        >
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-auto">
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          {!isHead && (
            <Select value={dept} onChange={(e) => setDept(e.target.value)} className="w-auto">
              <option value="">كل الأقسام</option>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          )}
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
            <input className="field ps-9" placeholder="بحث باسم طالب أو مادة أو مستخدم… (Enter)" value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setTerm(search.trim())} />
          </div>
        </form>
        {q.isLoading ? (
          <LoadingBlock />
        ) : failedQueries(q).length ? (
          <LoadError queries={failedQueries(q)} title="تعذر تحميل السجل" />
        ) : rows.length === 0 ? (
          <EmptyState icon={<History className="size-5" />} title="لا توجد عمليات مطابقة" />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((a) => {
              const hasDetails = changesOf(a).length > 0
              const expanded = open === a.id
              return (
                <li key={a.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className="w-36 shrink-0 text-xs tabular-nums text-muted">{fmtDateTime(a.at)}</span>
                    <StatusMark tone={tone(a.action)} shape={tone(a.action) === 'danger' ? 'cross' : tone(a.action) === 'warning' ? 'triangle' : tone(a.action) === 'success' ? 'dot' : 'ring'}>{ACTION_LABEL[a.action] ?? a.action}</StatusMark>
                    {/* على الهاتف نص العملية في سطر كامل تحت الوقت والنوع، لا في عمود ضيق يتجاوز الشاشة */}
                    <span className="min-w-0 flex-1 text-sm break-words max-sm:basis-full">
                      <b>{a.user_name}</b>
                      <span className="text-muted"> — {a.summary}</span>
                      {a.department_id && <span className="text-xs text-faint"> ({s.deptById(a.department_id)?.name})</span>}
                    </span>
                    {hasDetails && !isGrade(a) && (
                      <button className="flex items-center gap-1 text-xs text-primary-text hover:underline" onClick={() => setOpen(expanded ? null : a.id)}>
                        التفاصيل <ChevronDown className={`size-3.5 transition ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                    )}
                  </div>
                  {(expanded || isGrade(a)) && <Changes list={changesOf(a)} reason={reasonOf(a)} deptName={deptName} />}
                </li>
              )
            })}
          </ul>
        )}
        {q.hasNextPage && (
          <div className="border-t border-line p-3 text-center">
            <Button size="sm" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              تحميل المزيد
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}

type Vals = Record<string, unknown> | null | undefined
/** عمليات الدرجات تظهر تفاصيلها دون فتح: القيمة القديمة والجديدة لكل حقل */
const isGrade = (a: AuditEntry) => a.action.startsWith('grade.') || a.action.startsWith('carried.')
interface Change {
  /** صاحب التغيير عند تعدد السجلات في عملية واحدة */
  who?: string
  field: string
  old: unknown
  next: unknown
}

/** طالب في عملية ترحيل أو تراجع عنه */
interface PromotedEntry {
  name: string
  result?: PromotionRow['result']
  move?: PromotionRow['move']
  reason?: string | null
  stage?: number
}

/** مادة مستوفاة ثُبّتت (ومعها ما مُسح مما أُدخل لها) أو أُلغي تثبيتها */
interface KeptEntry {
  name: string
  from?: string
  mark: number
  year: string
  entered?: Record<string, unknown>
}

/** حقول تتغير تلقائياً مع كل حفظ ولا تعني القارئ */
const NOISE = new Set(['id', 'updated_at', 'updated_by', 'created_at', 'created_by', 'verify_code', 'legacy_meta', 'legacy_import_id', 'portal_account_id', 'promoted_from', 'year_id', 'sort', 'seq'])
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** ما تغيّر فعلاً في العملية، بأي شكل سُجلت تفاصيلها */
function changesOf(a: AuditEntry): Change[] {
  const d = a.details as { old?: Vals; new?: Vals; changes?: { name: string; old?: Vals; new?: Vals }[]; from?: string; to?: string; items?: { student: string; subject: string; before: number; after: number }[]; students?: PromotedEntry[]; stage?: number; subjects?: KeptEntry[] } | null
  if (!d) return []
  const diff = (old: Vals, next: Vals, who?: string): Change[] => {
    const order = isGrade(a) ? Object.keys(GRADE_FIELD_LABEL) : [...new Set([...Object.keys(old ?? {}), ...Object.keys(next ?? {})])]
    return order.filter((k) => !NOISE.has(k) && !same(old?.[k], next?.[k])).map((k) => ({ who, field: a.action.startsWith(ANN) ? ANN + k : k, old: old?.[k], next: next?.[k] }))
  }
  if (Array.isArray(d.changes)) return d.changes.flatMap((c) => diff(c.old, c.new, c.name))
  // درجات القرار: كل طالب ومادة، والدرجة قبل القرار وبعده (وعند الإلغاء تعود كما كانت)
  if (Array.isArray(d.items)) return d.items.map((x) => ({ who: `${x.student} — ${x.subject}`, field: 'total', old: a.action === 'decision.revoke' ? x.after : x.before, next: a.action === 'decision.revoke' ? x.before : x.after }))
  // ترحيل الطلبة: نتيجة كل طالب ومرحلته قبل الترحيل وبعده، وسبب القرار إن وُجد. وفي التراجع: المرحلة التي حُذف منها
  if (Array.isArray(d.students)) {
    const stage = d.stage ?? 0
    return d.students.map((x) =>
      x.move
        ? { who: [x.name, x.result && OUTCOME_LABEL[x.result], x.reason && withYears(x.reason)].filter(Boolean).join(' — '), field: 'stage', old: stage, next: x.move === 'next' ? stage + 1 : stage }
        : { who: x.name, field: 'stage', old: x.stage, next: null },
    )
  }
  if (Array.isArray(d.subjects))
    return d.subjects.map((x) => {
      const who = [x.name, x.from && `باسم «${x.from}»`, `مستوفاة من ${withYears(x.year)}`].filter(Boolean).join('، ')
      const cleared = Object.keys(GRADE_FIELD_LABEL).flatMap((k) => (x.entered?.[k] == null ? [] : [`${GRADE_FIELD_LABEL[k]} ${fmtVal(k, x.entered[k])}`])).join('، ')
      return a.action === 'student.release' ? { who, field: 'total', old: x.mark, next: null } : { who, field: 'total', old: cleared || null, next: x.mark }
    })
  if (d.old || d.new) return diff(d.old, d.new)
  if (d.from && d.to) return [{ field: 'status', old: d.from, next: d.to }]
  return []
}

const ANN = 'announcement.'
const fieldLabel = (k: string) => (k.startsWith(ANN) ? (ANNOUNCEMENT_FIELD_LABEL[k.slice(ANN.length)] ?? RECORD_FIELD_LABEL[k.slice(ANN.length)] ?? k) : (GRADE_FIELD_LABEL[k] ?? RECORD_FIELD_LABEL[k] ?? k))
function fmtVal(k: string, v: unknown, deptName?: (id: string) => string | undefined): string {
  if (v == null || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'نعم' : 'لا'
  if (k.startsWith(ANN)) {
    const f = k.slice(ANN.length)
    const t = String(v)
    if (f === 'level') return LEVEL_LABEL[t as AnnouncementLevel] ?? t
    if (f === 'audience') return AUDIENCE_LABEL[t as AnnouncementAudience] ?? t
    if (f === 'kind') return { general: 'إعلان', event: 'موعد', exams: 'جدول امتحانات' }[t] ?? t
    if (f === 'publish_at' || f === 'expires_at') return fmtDateTime(t)
    if (f === 'revision') return Number(v) > 1 ? 'نُبّهوا إلى التعديل' : '—'
    return fmtVal(f, v, deptName)
  }
  if (k === 'approved_round') return ['غير معتمدة', 'معتمدة (الدور الأول)', 'معتمدة (الدور الثاني)'][Number(v)] ?? '—'
  if (k === 'round') return v === 2 ? 'الثاني' : 'الأول'
  if (typeof v === 'number') return k === 'stage' ? stageShort(v) : fmtNum(v)
  if (k === 'stages' && Array.isArray(v)) return v.map((x) => stageShort(Number(x))).join(' و')
  if (Array.isArray(v)) return k === 'extra_department_ids' ? v.map((x) => deptName?.(String(x)) ?? '؟').join('، ') || '—' : k === 'teacher_ids' ? `${v.length}` : 'عُدّل'
  const t = String(v)
  if (k === 'special' || k === 'r2_special') return SPECIAL_LABEL[t as SpecialCode] ?? t
  if (k === 'gender') return GENDER_LABEL[t as 'male' | 'female'] ?? t
  if (k === 'shift') return SHIFT_LABEL[t as Shift] ?? t
  if (k === 'role') return ROLE_LABEL[t as Role] ?? t
  if (k === 'department_id') return deptName?.(t) ?? t
  if (k === 'status') return STUDENT_STATUS_LABEL[t as StudentStatus] ?? STATUS_LABEL[t as SubjectStatus] ?? t
  if (k === 'basis') return { student: 'للطالب', subject: 'لكل مادة' }[t] ?? t
  if (k === 'scope') return SCOPE_LABEL[t as MarkDecision['scope']] ?? t
  if (k === 'adds_to') return 'نعم'
  if (k === 'letter_date') return letterDate(t)
  if (k === 'rounding') return { none: 'بدون تقريب', round: 'لأقرب عدد صحيح', ceil: 'إلى الأعلى دائماً' }[t] ?? t
  if (k === 'average_mode') return { simple: 'متوسط بسيط', weighted: 'موزون بالوحدات' }[t] ?? t
  return typeof v === 'object' ? 'عُدّل' : t
}

function valuesText(a: AuditEntry, which: 'old' | 'next', deptName: (id: string) => string | undefined) {
  return changesOf(a)
    .map((c) => `${c.who ? `${c.who} — ` : ''}${fieldLabel(c.field)}: ${fmtVal(c.field, c[which], deptName)}`)
    .join('، ')
}

function reasonOf(a: AuditEntry) {
  const d = a.details as { reason?: string; note?: string } | null
  return d?.reason ?? d?.note ?? ''
}

function Changes({ list, reason, deptName }: { list: Change[]; reason: string; deptName: (id: string) => string | undefined }) {
  if (!list.length && !reason) return null
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5 ps-0 text-xs sm:ps-39" data-audit-changes>
      {list.map((c, i) => (
        <span key={i} className={cx('rounded-md bg-surface-2 px-2 py-0.5', c.field === `${ANN}schedule` && 'whitespace-pre-line')}>
          {c.who && <span className="text-muted">{c.who} — </span>}
          {fieldLabel(c.field)}: <span className="text-danger line-through">{fmtVal(c.field, c.old, deptName)}</span> ← <b className="text-success">{fmtVal(c.field, c.next, deptName)}</b>
        </span>
      ))}
      {reason && <span className="rounded-md bg-gold-soft px-2 py-0.5 text-gold-text">السبب: {reason}</span>}
    </div>
  )
}
