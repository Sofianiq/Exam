import { Award, CheckCircle2, CircleSlash, Eye, EyeOff, Hourglass, Printer, Search, Users, XCircle } from 'lucide-react'
import { printPage, usePrinting } from '../app/print'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { parseShift, useCurriculum, useGrades, useStudents, useSubjects } from '../app/queries'
import { buildStudentReport, overallGrade } from '../app/results'
import { useSession } from '../app/session'
import { CLEARED_TEXT, ResultSheets, englishNames, scopeLabel, slipSheetWidth, type ResultScope, type SlipProps } from '../components/ResultSlip'
import { LoadError, failedQueries } from '../components/LoadError'
import { ScaledSheets } from '../components/ScaledSheets'
import { Button, Callout, Card, EmptyState, LoadingBlock, PageHeader, Segmented, Select, StatCard, cx, buttonClass, StatusMark, RESULT_MARK } from '../components/ui'
import { backend } from '../data'
import type { ResultStatus, StudentSummary } from '../lib/calc'
import { fmtNum, fmtPct, yearLabel } from '../lib/format'
import { RESULT_SHORT, SHIFT_LABEL, STUDENT_STATUS_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import { canSeeAudit, canSeeDepartment } from '../lib/perm'
import type { ClassKey, Shift } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

type Filter = 'all' | 'pass' | 'carry' | 'fail' | 'incomplete'
const MATCH: Record<Filter, ResultStatus[]> = {
  all: ['pass', 'pass_r2', 'pass_carry', 'carry', 'fail', 'incomplete', 'none'],
  pass: ['pass', 'pass_r2', 'pass_carry'],
  carry: ['carry'],
  fail: ['fail'],
  incomplete: ['incomplete', 'none'],
}

/** صفحة النتائج: نتائج طلبة كل قسم ومرحلة ودراسة، مع طباعة النتيجة الرسمية (نتيجتان في ورقة A4، أو ورقة كاملة لكل طالب) */
export function ResultsPage() {
  const printing = usePrinting()
  const s = useSession()
  const [sp, setSp] = useSearchParams()
  const isHead = s.profile.role === 'head'
  const deptId = isHead ? (s.profile.department_id ?? '') : (sp.get('dept') ?? s.departments[0]?.id ?? '')
  const dept = s.deptById(deptId)
  const stage = Math.min(Math.max(Number(sp.get('stage') ?? '1') || 1, 1), dept?.stages ?? 4)
  const shift: Shift = dept?.has_evening ? parseShift(sp.get('shift') ?? undefined) : 'morning'
  const termParam = Number(sp.get('term') ?? '1')
  const scope: ResultScope = termParam === 0 ? 0 : termParam === 2 ? 2 : 1
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  /** ورقة A4 كاملة لكل طالب بدل نتيجتين في الورقة */
  const [full, setFull] = useState(false)
  // التحديد يخص الصف والفصل المعروضين فقط، ويُلغى عند تغيير أي منهما (ولو بأزرار الرجوع في المتصفح)
  const selKey = `${deptId}|${stage}|${shift}|${scope}`
  const [sel, setSel] = useState<{ key: string; ids: Set<string> }>({ key: selKey, ids: new Set() })
  const picked = sel.key === selKey ? sel.ids : new Set<string>()
  const setPicked = (f: Set<string> | ((p: Set<string>) => Set<string>)) => setSel({ key: selKey, ids: typeof f === 'function' ? f(picked) : f })

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(sp)
    next.set(k, v)
    setSp(next, { replace: true })
  }

  const key: ClassKey = { year_id: s.yearId, department_id: deptId, stage, shift }
  const subjectsQ = useSubjects(key, !!dept)
  const studentsQ = useStudents(dept ? key : null)
  const subjects = useMemo(() => subjectsQ.data ?? [], [subjectsQ.data])
  const gradesQ = useGrades(subjects.map((x) => x.id))
  // أسماء المواد بالإنكليزية من الخطة الدراسية: زيادة في النتيجة المطبوعة، وتعذّرها لا يمنع الطباعة
  const planQ = useCurriculum(dept?.id)
  const english = useMemo(() => englishNames(planQ.data, stage), [planQ.data, stage])

  const rows = useMemo(
    () =>
      (studentsQ.data ?? []).map((st) => {
        // النتيجة الرسمية: المعتمد من اللجنة الامتحانية فقط (تطابق صفحة التحقق برمز QR)
        const report = buildStudentReport(subjects, gradesQ.data ?? [], st.id, s.settings, true)
        const summary: StudentSummary | undefined = scope === 0 ? report.annual : report.sections.find((x) => x.term === scope)?.summary
        return { student: st, report, summary, status: (summary?.status ?? 'none') as ResultStatus }
      }),
    [studentsQ.data, subjects, gradesQ.data, s.settings, scope],
  )

  if (!canSeeAudit(s.profile)) return <NotFoundPage />
  if (dept && !canSeeDepartment(s.profile, dept.id)) return <NotFoundPage />

  const active = rows.filter((r) => r.student.status === 'active')
  const count = (f: Filter) => active.filter((r) => MATCH[f].includes(r.status)).length
  const t = normalizeArabic(q)
  const shown = rows.filter((r) => (filter === 'all' || (r.student.status === 'active' && MATCH[filter].includes(r.status))) && (!t || normalizeArabic(r.student.full_name).includes(t)))
  const shownActive = shown.filter((r) => r.student.status === 'active')
  // النتائج المحجوبة لا تُطبع مع الطباعة الجماعية؛ تُطبع فقط إذا حُدِّدت يدوياً
  const withheldShown = shownActive.filter((r) => r.student.result_withheld).length
  const toPrint = picked.size ? shown.filter((r) => picked.has(r.student.id)) : shownActive.filter((r) => !r.student.result_withheld)
  const year = yearLabel(s.year?.label)
  const slips: SlipProps[] = toPrint.map((r) => ({ student: r.student, dept, yearLabel: year, settings: s.settings, report: r.report, scope, english }))
  const pages = full ? slips.length : Math.ceil(slips.length / 2)
  const passed = count('pass')
  const decided = passed + count('carry') + count('fail')
  const allPicked = shownActive.length > 0 && shownActive.every((r) => picked.has(r.student.id))
  const pendingSubjects = subjects.filter((x) => (scope === 0 || x.term === scope) && (x.status !== 'approved' || (x.r2_status !== 'approved' && x.r2_status !== 'draft'))).length
  const loading = subjectsQ.isLoading || studentsQ.isLoading || (subjects.length > 0 && gradesQ.isLoading)
  const failed = failedQueries(subjectsQ, studentsQ, gradesQ)

  const print = () => {
    void backend.logEvent('report.print', `طباعة ${toPrint.length} نتيجة — ${dept?.name ?? ''} — المرحلة ${stageShort(stage)} — ${scopeLabel(scope)}`)
    printPage()
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="النتائج"
          subtitle="نتائج الطلبة حسب القسم والمرحلة والدراسة، وطباعة النتيجة الرسمية: نتيجتان في ورقة A4، أو ورقة كاملة لكل طالب"
          actions={
            <Button variant="primary" icon={<Printer className="size-4" />} disabled={toPrint.length === 0 || loading || planQ.isLoading || failed.length > 0} onClick={print} data-print-results>
              {picked.size ? `طباعة المحدد (${toPrint.length})` : `طباعة النتائج (${toPrint.length})`}
            </Button>
          }
        />

        <Card className="mb-5 space-y-3 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={deptId} disabled={isHead} onChange={(e) => setParam('dept', e.target.value)} className="w-auto min-w-52" aria-label="القسم">
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  قسم {d.name}
                </option>
              ))}
            </Select>
            <Segmented<number>
              value={stage}
              onChange={(v) => setParam('stage', String(v))}
              options={Array.from({ length: dept?.stages ?? 4 }, (_, i) => ({ value: i + 1, label: `المرحلة ${stageShort(i + 1)}` }))}
            />
            {dept?.has_evening && (
              <Segmented<Shift>
                value={shift}
                onChange={(v) => setParam('shift', v)}
                options={[
                  { value: 'morning', label: SHIFT_LABEL.morning },
                  { value: 'evening', label: SHIFT_LABEL.evening },
                ]}
              />
            )}
            <Segmented<number>
              value={scope}
              onChange={(v) => setParam('term', String(v))}
              options={[
                { value: 1, label: TERM_LABEL[1] },
                { value: 2, label: TERM_LABEL[2] },
                { value: 0, label: 'الفصلان معاً' },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented<Filter>
              value={filter}
              onChange={(v) => {
                setFilter(v)
                setPicked(new Set())
              }}
              size="sm"
              options={[
                { value: 'all', label: `الكل (${active.length})` },
                { value: 'pass', label: `ناجح (${count('pass')})` },
                { value: 'carry', label: `مكمل (${count('carry')})` },
                { value: 'fail', label: `راسب (${count('fail')})` },
                { value: 'incomplete', label: `غير مكتملة (${count('incomplete')})` },
              ]}
            />
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
              <input className="field ps-9" placeholder="بحث باسم الطالب…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {!dept?.head_name && (
              <StatusMark tone="warning" shape="triangle">
                لم يُحدد اسم رئيس القسم (الإعدادات ← الأقسام)
              </StatusMark>
            )}
          </div>
        </Card>

        {pendingSubjects > 0 && (
          <Callout tone="warning" className="mb-5" title={`${pendingSubjects} من مواد ${scope === 0 ? 'الصف' : TERM_LABEL[scope]} غير معتمدة بعد`}>
            النتيجة الرسمية تعتمد على القوائم المعتمدة من اللجنة الامتحانية فقط (وكذلك صفحة التحقق برمز QR)، لذلك تظهر هذه المواد «غير مكتملة» حتى اعتمادها.
            ودرجات الدور الثاني تظهر بعد اعتماد قائمة الدور الثاني.
          </Callout>
        )}

        {withheldShown > 0 && (
          <Callout tone="danger" className="mb-5" icon={<EyeOff className="size-5" />} title={`${withheldShown} ${withheldShown === 1 ? 'نتيجة محجوبة' : 'نتائج محجوبة'} في هذه القائمة`}>
            النتائج المحجوبة لا تظهر للطلبة في بوابة الطالب ولا تُطبع مع «طباعة النتائج»؛ لطباعة إحداها حدّدها يدوياً، ولرفع الحجب افتح صفحة الطالب.
          </Callout>
        )}

        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <StatCard label="عدد الطلبة" value={active.length} icon={<Users className="size-5" />} />
          <StatCard label="الناجحون" value={passed} hint={decided ? `نسبة النجاح ${fmtPct(passed / decided)}` : undefined} icon={<CheckCircle2 className="size-5" />} tone="success" />
          <StatCard label="المكملون" value={count('carry')} icon={<Hourglass className="size-5" />} tone="warning" />
          <StatCard label="الراسبون" value={count('fail')} icon={<XCircle className="size-5" />} tone="danger" />
          <StatCard label="نتائج غير مكتملة" value={count('incomplete')} icon={<CircleSlash className="size-5" />} tone="neutral" />
        </div>

        <Card className="mb-6">
          {loading ? (
            <LoadingBlock />
          ) : failed.length ? (
            <LoadError queries={failed} title="تعذر تحميل النتائج" />
          ) : !dept ? (
            <EmptyState icon={<Award className="size-5" />} title="اختر قسماً لعرض نتائجه" />
          ) : rows.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title="لا يوجد طلبة في هذا الصف" />
          ) : subjects.length === 0 ? (
            <EmptyState icon={<Award className="size-5" />} title="لا توجد مواد لهذا الصف في السنة الحالية" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-10">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        aria-label="تحديد الكل"
                        checked={allPicked}
                        onChange={(e) => setPicked(e.target.checked ? new Set(shownActive.map((r) => r.student.id)) : new Set())}
                      />
                    </th>
                    <th className="w-12">ت</th>
                    <th>اسم الطالب</th>
                    <th className="text-center">المعدل</th>
                    <th className="text-center">التقدير العام</th>
                    <th className="text-center">النتيجة</th>
                    <th>المواد غير المجتازة</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const failed =
                      r.status === 'fail' ? (r.summary?.finalFailed.length ? r.summary.finalFailed : (r.summary?.r1Failed ?? [])) : r.status === 'carry' ? (r.summary?.pendingR2 ?? []) : r.status === 'pass_carry' ? (r.summary?.finalFailed ?? []) : []
                    const inactive = r.student.status !== 'active'
                    return (
                      <tr key={r.student.id} className={cx(inactive && 'opacity-55')}>
                        <td>
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--primary)]"
                            aria-label={`تحديد ${r.student.full_name}`}
                            checked={picked.has(r.student.id)}
                            onChange={(e) =>
                              setPicked((p) => {
                                const n = new Set(p)
                                if (e.target.checked) n.add(r.student.id)
                                else n.delete(r.student.id)
                                return n
                              })
                            }
                          />
                        </td>
                        <td className="tabular-nums text-muted">{r.student.seq}</td>
                        <td className="font-medium">
                          <Link to={`/student/${r.student.id}`} className="hover:text-primary-text hover:underline">
                            {r.student.full_name}
                          </Link>
                          {r.student.result_withheld && (
                            <StatusMark tone="danger" shape="cross" className="ms-2">
                              محجوبة
                            </StatusMark>
                          )}
                        </td>
                        <td className="text-center tabular-nums">{fmtNum(r.summary?.average) || '—'}</td>
                        <td className="text-center font-semibold text-primary-text">{overallGrade(r.summary) ?? '—'}</td>
                        <td className="text-center">
                          {inactive ? (
                            <StatusMark tone="warning" shape="triangle">
                              {STUDENT_STATUS_LABEL[r.student.status]}
                            </StatusMark>
                          ) : (
                            <StatusMark tone={RESULT_MARK[r.status].tone} shape={RESULT_MARK[r.status].shape}>
                              {r.status === 'pass_r2' && r.summary?.cleared.length ? CLEARED_TEXT : RESULT_SHORT[r.status]}
                            </StatusMark>
                          )}
                        </td>
                        <td className="max-w-80 text-sm text-danger">{failed.join('، ')}</td>
                        <td>
                          <Link to={`/student/${r.student.id}`} className={buttonClass('secondary', 'sm')}>
                            <Eye /> عرض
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

        {slips.length > 0 && (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex flex-wrap items-baseline gap-2 font-semibold">
                معاينة الطباعة
                <span className="text-sm font-normal text-muted">
                  — {scopeLabel(scope)} — {slips.length} نتيجة في {pages} صفحة A4 (تُعرض الصفحة الأولى)
                </span>
              </h2>
              <Segmented<'half' | 'full'>
                size="sm"
                value={full ? 'full' : 'half'}
                onChange={(v) => setFull(v === 'full')}
                options={[
                  { value: 'half', label: 'نتيجتان في الورقة' },
                  { value: 'full', label: 'ورقة كاملة لكل طالب' },
                ]}
              />
            </div>
            <ScaledSheets width={slipSheetWidth(full)}>
              <ResultSheets items={slips.slice(0, full ? 1 : 2)} full={full} className="slip-preview" />
            </ScaledSheets>
          </>
        )}
      </div>
      {printing && <ResultSheets items={slips} full={full} className="print-only" />}
    </div>
  )
}
