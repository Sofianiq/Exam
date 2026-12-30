import { ArrowLeft, CheckCircle2, ClipboardCheck, ClipboardPen, Hourglass, PencilLine, Printer, RotateCcw, Search, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { printPage, usePrinting } from '../app/print'
import { useGrades, useProgress, useSubjects, useYearStudents } from '../app/queries'
import { ROUND2_STATE_LABEL, round2Roster, round2Rows, round2Summary, visibleForRound2, type Round2Row, type Round2State } from '../app/round2'
import { useSession } from '../app/session'
import { errorText } from '../components/feedback'
import { AttendancePrint, type AttendanceInfo, type AttendanceSheet } from '../components/grades/AttendancePrint'
import { Button, Callout, Card, Checkbox, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader, ProgressBar, Segmented, Select, StatCard, cx, buttonClass, StatusMark, type ShapeKind } from '../components/ui'
import { backend } from '../data'
import { counted, displayName, studentsText, subjectsText, yearLabel } from '../lib/format'
import { normalizeArabic } from '../lib/parse'
import { SHIFT_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { gradeEditBlockR2 } from '../lib/perm'
import { barredFromRound2 } from '../lib/round1'
import type { Subject } from '../lib/types'

/** شكل كل حالة مع لونها (عرض فقط) */
const STATE_SHAPE: Record<Round2State, ShapeKind> = { waiting_r1: 'ring', todo: 'dashed', ready: 'diamond', submitted: 'half', returned: 'triangle', approved: 'dot' }
const STATE_TONE: Record<Round2State, 'neutral' | 'warning' | 'info' | 'success' | 'danger' | 'gold'> = {
  waiting_r1: 'neutral',
  todo: 'warning',
  ready: 'gold',
  submitted: 'info',
  returned: 'danger',
  approved: 'success',
}

type Filter = 'all' | 'action' | 'submitted' | 'approved' | 'waiting'
const matches = (f: Filter, st: Round2State) =>
  f === 'all' ||
  (f === 'action' && (st === 'todo' || st === 'returned' || st === 'ready')) ||
  (f === 'submitted' && st === 'submitted') ||
  (f === 'approved' && st === 'approved') ||
  (f === 'waiting' && st === 'waiting_r1')

/**
 * صفحة الدور الثاني: مكان واحد لكل مواد الدور الثاني بدل البحث عنها داخل كل مادة.
 * تعرض لكل مادة عدد طلبة الدور الثاني وما أُدخل من درجاتهم وحالة القائمة، مع زر يفتح إدخال درجاتها مباشرة.
 */
export function Round2Page() {
  const s = useSession()
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const progressQ = useProgress(s.yearId)
  const seeAll = s.profile.role !== 'teacher' && s.profile.role !== 'head'
  const [dept, setDept] = useState('')
  const [term, setTerm] = useState<0 | 1 | 2>(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [attOpen, setAttOpen] = useState(false)
  const [attPrint, setAttPrint] = useState<{ sheets: AttendanceSheet[]; info: AttendanceInfo } | null>(null)
  const printing = usePrinting()
  useEffect(() => {
    if (!printing) setAttPrint(null)
  }, [printing])

  const rows = useMemo(
    () => round2Rows((subjectsQ.data ?? []).filter((x) => visibleForRound2(s.profile, x)), progressQ.data ?? []),
    [subjectsQ.data, progressQ.data, s.profile],
  )
  const scoped = rows.filter((r) => (!dept || r.subject.department_id === dept) && (!term || r.subject.term === term))
  const sum = round2Summary(scoped)
  const t = normalizeArabic(q)
  const shown = scoped.filter((r) => matches(filter, r.state) && (!t || normalizeArabic(r.subject.name).includes(t)))
  const loading = subjectsQ.isLoading || progressQ.isLoading
  const error = subjectsQ.error ?? progressQ.error

  // قوائم الحضور: للمواد التي اعتُمد دورها الأول (طلبتها معروفون) ضمن التصفية الحالية
  const attRows = scoped.filter((r) => r.state !== 'waiting_r1')

  // الدور الثاني امتحان نهائي يُدخله أعضاء اللجنة الامتحانية: لا مهمة للتدريسي فيه
  if (s.profile.role === 'teacher') {
    return (
      <div>
        <PageHeader title="الدور الثاني" />
        <Card>
          <EmptyState icon={<RotateCcw />} title="لا مهمة لك في الدور الثاني">
            درجات الدور الثاني امتحان نهائي يُدخلها أعضاء اللجنة الامتحانية. مهمة التدريسي إدخال السعي ورفعه إلى اللجنة من «موادي الدراسية».
          </EmptyState>
        </Card>
      </div>
    )
  }

  return (
    <div>
      <div className="no-print space-y-6">
        <PageHeader
          title="الدور الثاني"
          subtitle={`كل مواد الدور الثاني في مكان واحد — السنة الدراسية ${yearLabel(s.year?.label)}. السعي ثابت، ويُدخل الامتحان النهائي فقط للطلبة غير الناجحين في الدور الأول.`}
          actions={
            <>
              {seeAll && (
                <Select aria-label="القسم" className="w-auto min-w-48" value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="">كل الأقسام</option>
                  {s.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
              <Segmented<0 | 1 | 2>
                value={term}
                onChange={setTerm}
                options={[
                  { value: 0, label: 'الفصلان' },
                  { value: 1, label: TERM_LABEL[1] },
                  { value: 2, label: TERM_LABEL[2] },
                ]}
              />
              <Button icon={<ClipboardPen className="size-4" />} disabled={!attRows.length} onClick={() => setAttOpen(true)} data-attendance-open>
                قوائم الحضور
              </Button>
            </>
          }
        />

        {error ? (
          <Callout tone="danger">{errorText(error)}</Callout>
        ) : loading ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <Card>
            <EmptyState icon={<CheckCircle2 className="size-5 text-success" />} title="لا يوجد دور ثانٍ حالياً">
              لا توجد مواد فيها طلبة غير ناجحين في الدور الأول.
            </EmptyState>
          </Card>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="مواد فيها دور ثانٍ" value={sum.subjects} hint={sum.waitingR1 ? `${sum.waitingR1} بانتظار اعتماد الدور الأول` : undefined} icon={<RotateCcw className="size-5" />} />
              <StatCard
                label="طلبة الدور الثاني"
                value={sum.students}
                hint={`في كل المواد — أُدخلت درجات ${sum.entered} منهم`}
                icon={<Users className="size-5" />}
                tone="gold"
              />
              <StatCard label="قوائم تنتظر الإدخال" value={sum.pendingEntry} icon={<PencilLine className="size-5" />} tone={sum.pendingEntry ? 'warning' : 'success'} />
              <StatCard label="بانتظار التدقيق / معتمدة" value={`${sum.awaitingReview} / ${sum.approved}`} icon={<ClipboardCheck className="size-5" />} tone="info" />
            </div>

            <Card>
              <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
                <Segmented<Filter>
                  size="sm"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'all', label: `الكل (${scoped.length})` },
                    { value: 'action', label: `تحتاج إدخالاً أو إرسالاً (${scoped.filter((r) => matches('action', r.state)).length})` },
                    { value: 'submitted', label: `بانتظار التدقيق (${sum.awaitingReview})` },
                    { value: 'approved', label: `معتمدة (${sum.approved})` },
                    ...(sum.waitingR1 ? [{ value: 'waiting' as Filter, label: `بانتظار الدور الأول (${sum.waitingR1})` }] : []),
                  ]}
                />
                <div className="relative ms-auto w-full sm:w-64">
                  <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
                  <Input className="ps-9" placeholder="بحث باسم المادة" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث باسم المادة" />
                </div>
              </div>
              {shown.length === 0 ? (
                <EmptyState icon={<Hourglass className="size-5" />} title="لا توجد مواد بهذا التصنيف" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-surface-2 text-xs text-muted">
                      <tr>
                        <th className="px-4 py-2.5 text-start font-semibold">المادة</th>
                        <th className="px-3 py-2.5 text-start font-semibold">الصف</th>
                        <th className="px-3 py-2.5 text-start font-semibold">التدريسي</th>
                        <th className="px-3 py-2.5 font-semibold">طلبة الدور الثاني</th>
                        <th className="w-44 px-3 py-2.5 font-semibold">الإدخال</th>
                        <th className="px-3 py-2.5 font-semibold">حالة القائمة</th>
                        <th className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {shown.map((r) => {
                        const deptRow = s.deptById(r.subject.department_id)
                        const canEdit = gradeEditBlockR2(s.profile, r.subject, s.settings, deptRow) == null
                        const open = r.state !== 'waiting_r1'
                        return (
                          <tr key={r.subject.id} data-round2={r.state} className="hover:bg-surface-2/60">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-ink">{r.subject.name}</div>
                              <div className="text-xs text-muted">{TERM_LABEL[r.subject.term]}</div>
                            </td>
                            <td className="px-3 py-3 text-muted">
                              {seeAll && <div className="text-ink">{deptRow?.name}</div>}
                              <div className="whitespace-nowrap">
                                المرحلة {stageShort(r.subject.stage)} — {SHIFT_LABEL[r.subject.shift]}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-muted">{r.subject.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean).join(' + ') || '—'}</td>
                            <td className="px-3 py-3 text-center font-bold tabular-nums">{r.needed}</td>
                            <td className="px-3 py-3">
                              <div className="mb-1 text-center text-xs tabular-nums text-muted">
                                {open ? `${r.done} من ${r.needed}` : '—'}
                              </div>
                              <ProgressBar value={open ? r.done / r.needed : 0} tone={r.done >= r.needed ? 'success' : 'gold'} />
                            </td>
                            <td className="px-3 py-3 text-center">
                              <StatusMark tone={STATE_TONE[r.state]} shape={STATE_SHAPE[r.state]}>{ROUND2_STATE_LABEL[r.state]}</StatusMark>
                            </td>
                            <td className="px-4 py-3 text-end">
                              <Link to={open ? `/subjects/${r.subject.id}?round=2` : `/subjects/${r.subject.id}`} className={buttonClass(open && canEdit && r.state !== 'approved' ? 'primary' : 'secondary', 'sm')}>
                                <ArrowLeft /> {!open ? 'الدور الأول' : canEdit && r.state !== 'approved' && r.state !== 'submitted' ? 'إدخال الدرجات' : 'عرض'}
                              </Link>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <p className={cx('text-xs text-muted')}>
              تظهر هنا المواد التي فيها طلبة غير مجتازين أو محرومون أو مؤجلون في الدور الأول{s.settings.round1_rules?.[s.yearId] ? '، عدا الراسبين في الدور الأول (الغائب بلا عذر، ومن لم يجتز أكثر من نصف المواد)' : ' أو غائبون'}. يُفتح إدخال الدور الثاني لكل مادة بعد اعتماد نتائج دورها الأول.
            </p>
          </>
        )}
        {attOpen && (
          <AttendanceDialog
            rows={attRows}
            onClose={() => setAttOpen(false)}
            onPrint={(p) => {
              setAttOpen(false)
              setAttPrint(p)
              void backend.logEvent('report.print', `قوائم حضور الدور الثاني — ${subjectsText(p.sheets.length)}`)
              // تُرسم القوائم أولاً ثم تُفتح نافذة الطباعة
              setTimeout(() => printPage(), 0)
            }}
          />
        )}
      </div>
      {printing && attPrint && <AttendancePrint sheets={attPrint.sheets} info={attPrint.info} />}
    </div>
  )
}

/** اختيار مواد قوائم الحضور (كلها افتراضياً) مع تاريخ الامتحان والقاعة، ثم طباعة صفحة لكل مادة */
function AttendanceDialog({ rows, onClose, onPrint }: { rows: Round2Row[]; onClose: () => void; onPrint: (p: { sheets: AttendanceSheet[]; info: AttendanceInfo }) => void }) {
  const s = useSession()
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.map((r) => r.subject.id)))
  const [date, setDate] = useState('')
  const [hall, setHall] = useState('')
  const chosen = rows.filter((r) => picked.has(r.subject.id))
  const studentsQ = useYearStudents(s.yearId)
  // من لا يحق لهم الدور الثاني (المادة 8) يُعرفون من كل مواد صفوفهم، لا من المواد المختارة وحدها
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const rules = !!s.settings.round1_rules?.[s.yearId]
  const classOf = (x: Subject) => `${x.department_id}|${x.stage}|${x.shift}`
  const classes = new Set(chosen.map((r) => classOf(r.subject)))
  const needed = rules ? (subjectsQ.data ?? []).filter((x) => classes.has(classOf(x))) : chosen.map((r) => r.subject)
  const gradesQ = useGrades(needed.map((x) => x.id))
  const loading = studentsQ.isLoading || (rules && subjectsQ.isLoading) || (chosen.length > 0 && gradesQ.isLoading)
  const error = studentsQ.error ?? (rules ? subjectsQ.error : null) ?? gradesQ.error
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const print = () => {
    const barred = barredFromRound2(needed, studentsQ.data ?? [], gradesQ.data ?? [], s.settings)
    const sheets = chosen
      .map((r) => ({
        subject: r.subject,
        students: round2Roster(r.subject, studentsQ.data ?? [], gradesQ.data ?? [], s.settings, barred),
        teachers: r.subject.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean).join(' + '),
      }))
      .filter((x) => x.students.length > 0)
    onPrint({ sheets, info: { date, hall } })
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="قوائم حضور امتحان الدور الثاني"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button variant="primary" icon={<Printer className="size-4" />} disabled={!chosen.length || loading || !!error} loading={loading} onClick={print} data-attendance-print>
            طباعة {counted(chosen.length, 'قائمة واحدة', 'قائمتين', 'قوائم', 'قائمة')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">تُطبع صفحة لكل مادة بأسماء طلبة الدور الثاني فيها وخانة للتوقيع، مع تواقيع مراقب القاعة ومدرّس المادة ورئيس اللجنة الامتحانية.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="تاريخ الامتحان (اختياري)" hint="يُترك فارغاً ليُكتب باليد">
            <Input value={date} onChange={(e) => setDate(e.target.value)} placeholder="مثلاً: الأحد 2027/8/15" />
          </Field>
          <Field label="القاعة (اختياري)">
            <Input value={hall} onChange={(e) => setHall(e.target.value)} placeholder="مثلاً: القاعة 3" />
          </Field>
        </div>
        {error && <Callout tone="danger">{errorText(error)}</Callout>}
        <div className="rounded-xl border border-line">
          <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs text-muted">
            <span>
              المواد ({chosen.length} من {rows.length})
            </span>
            <button type="button" className="font-semibold text-primary-text hover:underline" onClick={() => setPicked(chosen.length === rows.length ? new Set() : new Set(rows.map((r) => r.subject.id)))}>
              {chosen.length === rows.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
            </button>
          </div>
          <ul className="max-h-72 divide-y divide-line overflow-y-auto">
            {rows.map((r) => (
              <li key={r.subject.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <Checkbox
                  checked={picked.has(r.subject.id)}
                  onChange={(v) => toggle(r.subject.id, v)}
                  label={
                    <span>
                      <span className="font-medium text-ink">{r.subject.name}</span>
                      <span className="block text-xs text-muted">
                        {s.deptById(r.subject.department_id)?.name} — المرحلة {stageShort(r.subject.stage)} — {SHIFT_LABEL[r.subject.shift]} — {TERM_LABEL[r.subject.term]}
                      </span>
                    </span>
                  }
                />
                <span className="shrink-0 text-xs tabular-nums text-muted">{studentsText(r.needed)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  )
}
