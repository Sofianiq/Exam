import { useQuery } from '@tanstack/react-query'
import { printPage, usePrinting } from '../app/print'
import { ChevronLeft, Eye, EyeOff, History, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { classKeyOf, useCurriculum, useGrades, useSubjects } from '../app/queries'
import { buildStudentReport, type ReportSection } from '../app/results'
import { useSession } from '../app/session'
import { ResultSheets, englishNames, scopeLabel, slipSheetWidth, type ResultScope, type SlipProps } from '../components/ResultSlip'
import { StudentDecisions } from '../components/decisions/StudentDecisions'
import { LoadError, failedQueries } from '../components/LoadError'
import { Button, Callout, Card, CardHeader, LoadingBlock, PageHeader, Segmented, cx, StatusMark, RESULT_MARK } from '../components/ui'
import { WithholdDialog } from '../components/WithholdDialog'
import { backend } from '../data'
import type { StudentSummary } from '../lib/calc'
import { CARRIED_MARK, carriedNote } from '../lib/carried'
import { fmtDateTime, fmtNum, subjectsText, unitsLabel, withYears, yearLabel } from '../lib/format'
import { KEPT_MARK, keptNote } from '../lib/kept'
import { SHIFT_LABEL, SPECIAL_LABEL, STUDENT_STATUS_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'
import { canSeeDepartment, canViewAll } from '../lib/perm'
import { NotFoundPage } from './NotFoundPage'
import { ScaledSheets } from '../components/ScaledSheets'

export const STATUS_TONE = { pass: 'success', pass_r2: 'success', pass_carry: 'success', carry: 'warning', fail: 'danger', incomplete: 'neutral', none: 'neutral' } as const

export function StudentPage() {
  const printing = usePrinting()
  const { studentId } = useParams()
  const s = useSession()
  const [scope, setScope] = useState<ResultScope | null>(null)
  // نسختان في ورقة A4 (للطالب وللقسم)، أو نسخة واحدة، أو ورقة A4 كاملة
  const [form, setForm] = useState<'two' | 'one' | 'full'>('two')
  const full = form === 'full'
  const [withholding, setWithholding] = useState(false)
  const studentQ = useQuery({ queryKey: ['student', studentId], queryFn: () => backend.getStudent(studentId!), enabled: !!studentId })
  const student = studentQ.data ?? undefined
  const subjectsQ = useSubjects(student ? classKeyOf(student) : { year_id: '' }, !!student)
  const subjects = useMemo(() => subjectsQ.data ?? [], [subjectsQ.data])
  const gradesQ = useGrades(subjects.map((x) => x.id))
  const report = useMemo(
    () => (student ? buildStudentReport(subjects, gradesQ.data ?? [], student.id, s.settings) : null),
    [student, subjects, gradesQ.data, s.settings],
  )
  // النتيجة الرسمية المطبوعة: المعتمد فقط، لتطابق صفحة التحقق برمز QR
  const official = useMemo(
    () => (student ? buildStudentReport(subjects, gradesQ.data ?? [], student.id, s.settings, true) : null),
    [student, subjects, gradesQ.data, s.settings],
  )

  // أسماء المواد بالإنكليزية من الخطة الدراسية (زيادة في النتيجة المطبوعة؛ تعذّرها لا يمنع شيئاً)
  const planQ = useCurriculum(student?.department_id)
  const english = useMemo(() => englishNames(planQ.data, student?.stage ?? 0), [planQ.data, student?.stage])

  if (studentQ.isLoading || subjectsQ.isLoading || gradesQ.isLoading) return <LoadingBlock />
  const failed = failedQueries(studentQ, subjectsQ, gradesQ)
  if (failed.length) return <LoadError queries={failed} title="تعذر تحميل بيانات الطالب" />
  if (!student || !report || !canSeeDepartment(s.profile, student.department_id)) return <NotFoundPage title="الطالب غير موجود" />
  const dept = s.deptById(student.department_id)
  const year = yearLabel(s.years.find((y) => y.id === student.year_id)?.label)
  const scopes: { value: ResultScope; label: string }[] = [
    ...report.sections.map((x) => ({ value: x.term as ResultScope, label: TERM_LABEL[x.term] })),
    ...(report.sections.length > 1 ? [{ value: 0 as ResultScope, label: 'الفصلان معاً' }] : []),
  ]
  // الافتراضي: الفصلان معاً إذا كان لكليهما نتائج، وإلا آخر فصل فيه نتائج
  const withData = report.sections.filter((x) => x.summary.status !== 'none')
  const defaultScope: ResultScope = withData.length > 1 ? 0 : (withData[withData.length - 1]?.term ?? scopes[0]?.value ?? 1)
  const effectiveScope = scope != null && scopes.some((x) => x.value === scope) ? scope : defaultScope
  // نسختان في الصفحة الأفقية: نسخة للطالب ونسخة لأرشيف القسم
  const slip: SlipProps = { student, dept, yearLabel: year, settings: s.settings, report: official ?? report, scope: effectiveScope, english }
  const unapproved = subjects.filter((x) => (effectiveScope === 0 || x.term === effectiveScope) && x.status !== 'approved').length
  const slips: SlipProps[] = form === 'two' ? [{ ...slip, copy: 'نسخة الطالب' }, { ...slip, copy: 'نسخة القسم' }] : [slip]

  return (
    <div>
      <div className="no-print">
        <PageHeader
          crumbs={
            <>
              <Link to={`/departments/${student.department_id}`} className="hover:text-ink">
                {dept?.name}
              </Link>
              <ChevronLeft className="size-4" />
              <Link to={`/class/${student.department_id}/${student.stage}/${student.shift}?tab=master`} className="hover:text-ink">
                {stageLabel(student.stage)} — {SHIFT_LABEL[student.shift]}
              </Link>
            </>
          }
          title={student.full_name}
          subtitle={
            <span className="flex flex-wrap items-center gap-2">
              قسم {dept?.name} — {stageLabel(student.stage)} — {SHIFT_LABEL[student.shift]} — {year}
              {student.student_no && (
                <span className="text-muted">
                  — الرقم الجامعي: <span dir="ltr" className="tabular-nums">{student.student_no}</span>
                </span>
              )}
              {student.status !== 'active' && (
                <StatusMark tone="warning" shape="triangle">
                  {STUDENT_STATUS_LABEL[student.status]}
                </StatusMark>
              )}
              {student.legacy_import_id && <span className="text-caption text-muted">مرحّل من النظام السابق</span>}
              {student.result_withheld && (
                <StatusMark tone="danger" shape="cross">
                  النتيجة محجوبة
                </StatusMark>
              )}
            </span>
          }
          actions={
            <>
              {canViewAll(s.profile) && (
                <Button size="sm" variant={student.result_withheld ? 'secondary' : 'danger-soft'} icon={student.result_withheld ? <Eye className="size-4" /> : <EyeOff className="size-4" />} onClick={() => setWithholding(true)}>
                  {student.result_withheld ? 'رفع الحجب' : 'حجب النتيجة'}
                </Button>
              )}
              {scopes.length > 0 && (
              <>
                <Segmented value={effectiveScope} onChange={setScope} options={scopes} size="sm" />
                <Segmented<'two' | 'one' | 'full'>
                  value={form}
                  onChange={setForm}
                  size="sm"
                  options={[
                    { value: 'two', label: 'نسختان' },
                    { value: 'one', label: 'نسخة واحدة' },
                    { value: 'full', label: 'ورقة A4 كاملة' },
                  ]}
                />
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Printer className="size-4" />}
                  onClick={() => {
                    void backend.logEvent('report.print', `طباعة نتيجة — ${student.full_name}`)
                    printPage()
                  }}
                >
                  طباعة النتيجة
                </Button>
              </>
              )}
            </>
          }
        />

        {student.result_withheld && (
          <Callout tone="danger" icon={<EyeOff className="size-5" />} title="نتيجة هذا الطالب محجوبة مؤقتاً" className="mb-4">
            لا تظهر النتيجة للطالب في بوابة الطالب ولا في صفحة التحقق برمز QR، ولا تُطبع مع الطباعة الجماعية للنتائج. الدرجات أدناه كما هي داخل النظام.
            {(student.withheld_at || student.withheld_by_name) && (
              <span className="mt-1 block text-xs">
                حُجبت {student.withheld_at ? fmtDateTime(student.withheld_at) : ''}
                {student.withheld_by_name ? ` — بواسطة ${student.withheld_by_name}` : ''}
              </span>
            )}
            {student.withheld_reason && <span className="mt-1 block text-xs">الملاحظة الظاهرة للطالب: «{student.withheld_reason}»</span>}
          </Callout>
        )}

        <div className="space-y-4">
          {report.sections.map((sec) => (
            <SectionDetails key={sec.term} section={sec} />
          ))}
          {report.sections.length > 1 && <SummaryCard title="النتيجة السنوية (الفصلان معاً)" summary={report.annual} />}
          <StudentDecisions student={student} report={report} />
          {report.sections.length === 0 && (
            <Card className="p-8 text-center text-sm text-muted">لا توجد مواد مسجلة لصف هذا الطالب بعد.</Card>
          )}
          {student.student_no && <AcademicHistory studentNo={student.student_no} currentId={student.id} />}
        </div>

        {report.sections.length > 0 && (
          <>
            <h2 className="mt-8 mb-3 font-semibold">
              معاينة النتيجة للطباعة — <span className="text-gold-text">{scopeLabel(effectiveScope)}</span>
              <span className="ms-2 text-sm font-normal text-muted">({full ? 'A4 عمودية' : 'A4 أفقية'})</span>
            </h2>
            {unapproved > 0 && (
              <p className="mb-3 text-sm text-warning">
                تتضمن النتيجة الرسمية المواد المعتمدة فقط؛ بقيت {subjectsText(unapproved)} دون اعتماد، وتظهر «غير مكتملة» حتى اعتمادها.
              </p>
            )}
            <ScaledSheets width={slipSheetWidth(full)}>
              <ResultSheets items={slips} full={full} className="slip-preview" />
            </ScaledSheets>
          </>
        )}
      </div>
      {printing && report.sections.length > 0 && <ResultSheets items={slips} full={full} className="print-only" />}
      {withholding && <WithholdDialog student={student} onClose={() => setWithholding(false)} />}
    </div>
  )
}

function SectionDetails({ section }: { section: ReportSection }) {
  const anyR2 = section.items.some((x) => x.result.complete && x.result.needsR2)
  return (
    <Card>
      <CardHeader title={TERM_LABEL[section.term]} subtitle={`${subjectsText(section.items.length)} — ${unitsLabel(section.summary.units)}`} />
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>المادة</th>
              <th className="text-center">الوحدات</th>
              <th className="text-center">السعي</th>
              <th className="text-center">النهائي</th>
              <th className="text-center">المجموع</th>
              {anyR2 && <th className="text-center">الدور الثاني</th>}
              <th className="text-center">الدرجة النهائية</th>
              <th className="text-center">التقدير</th>
            </tr>
          </thead>
          <tbody>
            {section.items.map(({ subject, result: r }) => (
              <tr key={subject.id}>
                <td className="font-medium">
                  <Link to={`/subjects/${subject.id}`} className="hover:text-primary-text hover:underline">
                    {subject.name}
                  </Link>
                  {r.carried && (
                    <div className="mt-0.5 text-caption font-normal text-muted" data-carried-note>
                      {carriedNote(r)}
                    </div>
                  )}
                  {r.kept && (
                    <div className="mt-0.5 text-caption font-normal text-muted" data-kept-note>
                      {withYears(keptNote(r))}
                    </div>
                  )}
                </td>
                <td className="text-center tabular-nums text-muted">{subject.units ?? '—'}</td>
                <td className="text-center tabular-nums">{fmtNum(r.coursework)}</td>
                <td className="text-center tabular-nums">{r.special ? <span className="text-warning">{SPECIAL_LABEL[r.special]}</span> : fmtNum(r.finalSum)}</td>
                <td className={cx('text-center font-semibold tabular-nums', r.total != null && r.passed === false && 'text-danger')}>
                  {fmtNum(r.total)}
                  {r.finalRound === 1 && !!r.decision && <span className="ms-1 text-xs font-medium text-gold-text">(قرار +{fmtNum(r.decision)})</span>}
                </td>
                {anyR2 && (
                  <td className="text-center tabular-nums">
                    {r.complete && r.needsR2 ? (
                      r.r2Special ? (
                        <span className="text-warning">{SPECIAL_LABEL[r.r2Special]}</span>
                      ) : r.r2Total != null ? (
                        <span
                          className={cx('font-semibold', r.finalPassed === false ? 'text-danger' : 'text-success')}
                          title={r.r2Raw != null && r.r2Raw !== r.r2Total ? `المجموع قبل خصم الدور الثاني: ${fmtNum(r.r2Raw)}` : undefined}
                        >
                          {fmtNum(r.r2FinalSum)} ← {fmtNum(r.r2Total)}
                          {r.finalRound === 2 && !!r.decision && <span className="ms-1 text-xs font-medium text-gold-text">(قرار +{fmtNum(r.decision)})</span>}
                        </span>
                      ) : (
                        <StatusMark tone="warning" shape="triangle">بانتظار الدور الثاني</StatusMark>
                      )
                    ) : (
                      ''
                    )}
                  </td>
                )}
                <td className={cx('text-center text-base font-bold tabular-nums', r.finalPassed === false && 'text-danger')}>
                  {r.finalSpecial ? <span className="text-sm text-warning">{SPECIAL_LABEL[r.finalSpecial]}</span> : fmtNum(r.finalTotal)}
                  {r.carried && (
                    <sup className="ms-0.5 text-caption font-semibold text-info" title={carriedNote(r)}>
                      {CARRIED_MARK}
                    </sup>
                  )}
                  {r.kept && (
                    <sup className="ms-0.5 text-caption font-semibold text-info" title={withYears(keptNote(r))}>
                      {KEPT_MARK}
                    </sup>
                  )}
                  {r.overridden && !r.kept && (
                    <span className="ms-1 align-middle text-caption font-medium text-info" title="الدرجة النهائية مثبتة كما وردت من النظام السابق">
                      مثبتة
                    </span>
                  )}
                </td>
                <td className={cx('text-center text-sm font-medium', r.finalPassed === false ? 'text-danger' : 'text-primary-text')}>{r.finalLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SummaryBar summary={section.summary} />
    </Card>
  )
}

function SummaryBar({ summary }: { summary: StudentSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line bg-surface-2/50 px-5 py-3 text-sm">
      <span>
        مجموع الدرجات: <b className="tabular-nums">{fmtNum(summary.sum) || '—'}</b>
      </span>
      <span>
        المعدل: <b className="tabular-nums">{fmtNum(summary.average) || '—'}</b>
        {summary.averageLabel && <span className="text-muted"> ({summary.averageLabel})</span>}
      </span>
      <span className="flex items-center gap-2">
        النتيجة: <StatusMark wrap tone={RESULT_MARK[summary.status].tone} shape={RESULT_MARK[summary.status].shape}>{summary.statusText || '—'}</StatusMark>
      </span>
    </div>
  )
}

function SummaryCard({ title, summary }: { title: string; summary: StudentSummary }) {
  return (
    <Card>
      <CardHeader title={title} />
      <SummaryBar summary={summary} />
    </Card>
  )
}

/** السجل الأكاديمي للطالب في كل السنوات (يربطها الرقم الجامعي) */
function AcademicHistory({ studentNo, currentId }: { studentNo: string; currentId: string }) {
  const s = useSession()
  const q = useQuery({
    queryKey: ['history', studentNo],
    queryFn: async () => {
      const records = await backend.findStudentsByNo(studentNo)
      const rows = []
      for (const st of records) {
        const subjects = await backend.listSubjects({ year_id: st.year_id, department_id: st.department_id, stage: st.stage, shift: st.shift })
        const grades = await backend.getGrades(subjects.map((x) => x.id))
        const rep = buildStudentReport(subjects, grades, st.id, s.settings)
        rows.push({ st, year: s.years.find((y) => y.id === st.year_id)?.label ?? '', annual: rep.annual, terms: rep.sections.length })
      }
      return rows.sort((a, b) => a.year.localeCompare(b.year) || a.st.stage - b.st.stage)
    },
  })
  const rows = q.data ?? []
  if (rows.length < 2) return null
  return (
    <Card>
      <CardHeader title="السجل الأكاديمي" subtitle="نتائج الطالب في كل السنوات الدراسية (بالرقم الجامعي)" icon={<History className="size-5" />} />
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>السنة الدراسية</th>
              <th>القسم والمرحلة</th>
              <th className="text-center">المعدل السنوي</th>
              <th className="text-center">النتيجة</th>
              <th>المواد المحملة / الراسبة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ st, year, annual }) => (
              <tr key={st.id} className={cx(st.id === currentId && 'bg-primary-soft/40')}>
                <td className="font-medium tabular-nums">
                  <Link to={`/student/${st.id}`} className="hover:text-primary-text hover:underline">
                    {yearLabel(year)}
                  </Link>
                </td>
                <td>
                  {s.deptById(st.department_id)?.name} — {stageLabel(st.stage)} — {SHIFT_LABEL[st.shift]}
                </td>
                <td className="text-center font-semibold tabular-nums">
                  {fmtNum(annual.average) || '—'}
                  {annual.averageLabel && <span className="ms-1 text-xs font-normal text-muted">({annual.averageLabel})</span>}
                </td>
                <td className="text-center">
                  <StatusMark wrap tone={RESULT_MARK[annual.status].tone} shape={RESULT_MARK[annual.status].shape}>{annual.statusText || '—'}</StatusMark>
                </td>
                <td className="text-sm text-muted">{annual.finalFailed.join('، ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
