import { BookMarked, FileSpreadsheet, Layers, Printer, UsersRound } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildCarriedReport, type CarriedStudent } from '../app/carried'
import { printPage, usePrinting } from '../app/print'
import { useGrades, useSubjects, useYearStudents } from '../app/queries'
import { useSession } from '../app/session'
import { errorText, useToast } from '../components/feedback'
import { PrintHeader, PrintSignatures } from '../components/PrintParts'
import { Button, Callout, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, Select, StatCard, Shape } from '../components/ui'
import { backend } from '../data'
import { fmtNum } from '../lib/format'
import { SHIFT_LABEL, SPECIAL_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { canViewAll } from '../lib/perm'
import type { SpecialCode, Term } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

const basisText = (b: CarriedStudent['basis']) => (b === 'annual' ? 'النتيجة السنوية' : `${TERM_LABEL[b as Term]} (السنة غير مكتملة)`)
const finalText = (x: { final: number | null; special: string | null }) => (x.special ? SPECIAL_LABEL[x.special as SpecialCode] : fmtNum(x.final))

/**
 * الطلبة المحمّلون على مستوى القسم: كل طالب «ناجح بالتحميل» والمواد المحمّل بها مع فصل كل مادة ودرجتها،
 * والمواد الأكثر تحميلاً. للطباعة والتصدير إلى Excel.
 */
export function CarriedPage() {
  const s = useSession()
  const printing = usePrinting()
  const toast = useToast()
  const isHead = s.profile.role === 'head'
  const [dept, setDept] = useState(isHead ? (s.profile.department_id ?? '') : (s.departments[0]?.id ?? ''))
  const [stage, setStage] = useState(0)
  const [shift, setShift] = useState<'' | 'morning' | 'evening'>('')

  const subjectsQ = useSubjects({ year_id: s.yearId })
  const studentsQ = useYearStudents(s.yearId)
  const subjects = useMemo(() => (subjectsQ.data ?? []).filter((x) => (!dept || x.department_id === dept) && (!stage || x.stage === stage) && (!shift || x.shift === shift)), [subjectsQ.data, dept, stage, shift])
  const students = useMemo(() => (studentsQ.data ?? []).filter((x) => (!dept || x.department_id === dept) && (!stage || x.stage === stage) && (!shift || x.shift === shift)), [studentsQ.data, dept, stage, shift])
  const gradesQ = useGrades(subjects.map((x) => x.id))
  const loading = subjectsQ.isLoading || studentsQ.isLoading || (subjects.length > 0 && gradesQ.isLoading)
  const error = subjectsQ.error ?? studentsQ.error ?? gradesQ.error
  const report = useMemo(() => (loading ? null : buildCarriedReport(subjects, students, gradesQ.data ?? [], s.settings, s.departments)), [loading, subjects, students, gradesQ.data, s.settings, s.departments])
  const stages = useMemo(() => [...new Set((subjectsQ.data ?? []).filter((x) => !dept || x.department_id === dept).map((x) => x.stage))].sort(), [subjectsQ.data, dept])

  if (!canViewAll(s.profile) && !isHead) return <NotFoundPage />

  const deptName = dept ? (s.deptById(dept)?.name ?? '') : 'كل الأقسام'
  const scopeText = [dept ? `قسم ${deptName}` : 'كل الأقسام', stage ? `المرحلة ${stageShort(stage)}` : '', shift ? SHIFT_LABEL[shift] : ''].filter(Boolean).join(' — ')
  const unapproved = subjects.filter((x) => x.status !== 'approved' || (x.r2_status !== 'approved' && x.r2_status !== 'draft')).length
  const totalSubjects = report?.students.reduce((a, c) => a + c.subjects.length, 0) ?? 0

  const exportExcel = async () => {
    if (!report) return
    try {
      const { exportTableXlsx } = await import('../lib/excel')
      let n = 0
      await exportTableXlsx({
        settings: s.settings,
        title: 'الطلبة المحمّلون',
        subtitle: `${scopeText} — السنة الدراسية ${s.year?.label ?? ''}`,
        sheet: 'الطلبة المحملون',
        headers: ['ت', 'اسم الطالب', 'القسم', 'المرحلة', 'الدراسة', 'المادة المحمّل بها', 'الفصل', 'الوحدات', 'الدرجة النهائية', 'على أساس'],
        widths: [5, 30, 22, 9, 10, 32, 12, 9, 12, 22],
        rows: report.students.flatMap((c) => {
          n++
          return c.subjects.map((x, k) => [
            k === 0 ? n : '',
            k === 0 ? c.student.full_name : '',
            s.deptById(c.student.department_id)?.name ?? '',
            stageShort(c.student.stage),
            SHIFT_LABEL[c.student.shift],
            x.subject.name,
            TERM_LABEL[x.term],
            x.subject.units ?? '',
            x.special ? SPECIAL_LABEL[x.special as SpecialCode] : x.final,
            k === 0 ? basisText(c.basis) : '',
          ])
        }),
        filename: `الطلبة المحملون - ${deptName} - ${s.year?.label ?? ''}.xlsx`,
      })
      void backend.logEvent('report.export', `تصدير قائمة الطلبة المحملين — ${scopeText}`)
    } catch (e) {
      toast.error(e)
    }
  }

  const table = (print: boolean) =>
    report && (
      <table className={print ? 'print-table' : 'w-full min-w-[820px] text-sm'}>
        <thead className={print ? undefined : 'bg-surface-2 text-xs text-muted'}>
          <tr>
            <th className="px-3 py-2.5 font-semibold">ت</th>
            <th className="px-3 py-2.5 text-start font-semibold">اسم الطالب</th>
            {!dept && <th className="px-3 py-2.5 text-start font-semibold">القسم</th>}
            <th className="px-3 py-2.5 font-semibold">المرحلة</th>
            <th className="px-3 py-2.5 font-semibold">الدراسة</th>
            <th className="px-3 py-2.5 text-start font-semibold">المادة المحمّل بها</th>
            <th className="px-3 py-2.5 font-semibold">الفصل</th>
            <th className="px-3 py-2.5 font-semibold">الوحدات</th>
            {/* الدرجة النهائية للشاشة فقط: القائمة المطبوعة بلا درجات */}
            {!print && <th className="px-3 py-2.5 font-semibold">الدرجة النهائية</th>}
          </tr>
        </thead>
        <tbody className={print ? undefined : 'divide-y divide-line'}>
          {report.students.map((c, i) => (
            <Fragment key={c.student.id}>
              {c.subjects.map((x, k) => (
                <tr key={x.subject.id} data-carried={k === 0 ? c.student.id : undefined} className={print ? undefined : k === 0 ? 'border-t-2 border-line' : undefined}>
                  {k === 0 && (
                    <>
                      <td rowSpan={c.subjects.length} className="px-3 py-2 text-center tabular-nums text-muted">
                        {i + 1}
                      </td>
                      <td rowSpan={c.subjects.length} className={print ? 'name' : 'px-3 py-2 font-semibold'}>
                        {print ? (
                          c.student.full_name
                        ) : (
                          <Link to={`/student/${c.student.id}`} className="hover:text-primary-text hover:underline">
                            {c.student.full_name}
                          </Link>
                        )}
                        {!print && c.basis !== 'annual' && <div className="text-xs font-normal text-muted">{basisText(c.basis)}</div>}
                      </td>
                      {!dept && (
                        <td rowSpan={c.subjects.length} className={print ? undefined : 'px-3 py-2 text-muted'}>
                          {s.deptById(c.student.department_id)?.name}
                        </td>
                      )}
                      <td rowSpan={c.subjects.length} className="px-3 py-2 text-center">
                        {stageShort(c.student.stage)}
                      </td>
                      <td rowSpan={c.subjects.length} className="px-3 py-2 text-center">
                        {SHIFT_LABEL[c.student.shift]}
                      </td>
                    </>
                  )}
                  <td className={print ? 'name' : 'px-3 py-2'}>{x.subject.name}</td>
                  <td className="px-3 py-2 text-center">{TERM_LABEL[x.term]}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{x.subject.units ?? '—'}</td>
                  {!print && <td className="px-3 py-2 text-center font-semibold tabular-nums text-danger">{finalText(x)}</td>}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    )

  return (
    <div>
      <div className="no-print space-y-6">
        <PageHeader
          title="الطلبة المحمّلون"
          subtitle="كل طالب «ناجح بالتحميل» والمواد المحمّل بها مع فصل كل مادة ودرجتها النهائية. تُعتمد النتيجة السنوية (الفصلان معاً) فقط؛ لا يظهر الطالب هنا قبل اكتمال نتيجته السنوية."
          actions={
            <>
              {!isHead && (
                <Select aria-label="القسم" className="w-auto min-w-44" value={dept} onChange={(e) => (setDept(e.target.value), setStage(0))}>
                  <option value="">كل الأقسام</option>
                  {s.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
              <Select aria-label="المرحلة" className="w-auto" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
                <option value={0}>كل المراحل</option>
                {stages.map((n) => (
                  <option key={n} value={n}>
                    المرحلة {stageShort(n)}
                  </option>
                ))}
              </Select>
              <Select aria-label="الدراسة" className="w-auto" value={shift} onChange={(e) => setShift(e.target.value as typeof shift)}>
                <option value="">الصباحية والمسائية</option>
                <option value="morning">{SHIFT_LABEL.morning}</option>
                <option value="evening">{SHIFT_LABEL.evening}</option>
              </Select>
              <Button icon={<Printer className="size-4" />} disabled={!report?.students.length} onClick={() => printPage()}>
                طباعة / PDF
              </Button>
              <Button variant="primary" icon={<FileSpreadsheet className="size-4" />} disabled={!report?.students.length} onClick={() => void exportExcel()}>
                Excel
              </Button>
            </>
          }
        />

        {error ? (
          <Callout tone="danger">{errorText(error)}</Callout>
        ) : loading || !report ? (
          <LoadingBlock />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label="الطلبة المحمّلون" value={report.students.length} hint={scopeText} icon={<UsersRound className="size-5" />} tone="gold" />
              <StatCard label="مواد محمّلة (مجموع)" value={totalSubjects} icon={<BookMarked className="size-5" />} tone="warning" />
              <StatCard
                label="حسب المرحلة"
                value={
                  <span className="text-base">
                    {[...new Set(report.students.map((c) => c.student.stage))]
                      .sort()
                      .map((n) => `${stageShort(n)}: ${report.students.filter((c) => c.student.stage === n).length}`)
                      .join(' · ') || '—'}
                  </span>
                }
                icon={<Layers className="size-5" />}
                tone="info"
              />
            </div>

            {unapproved > 0 && (
              <Callout tone="warning">
                {unapproved === 1 ? 'قائمة واحدة غير معتمدة' : unapproved === 2 ? 'قائمتان غير معتمدتين' : `${unapproved} ${unapproved <= 10 ? 'قوائم' : 'قائمة'} غير معتمدة`} بعد في هذا النطاق. لا يظهر طلبة صفوفها هنا حتى تعتمد
                اللجنة قوائم الفصلين والدور الثاني.
              </Callout>
            )}
            <Card>
              <CardHeader title="قائمة الطلبة المحمّلين" subtitle={scopeText} icon={<UsersRound className="size-5" />} />
              {report.students.length === 0 ? (
                <EmptyState icon={<UsersRound className="size-5" />} title="لا يوجد طلبة محمّلون">
                  لا يوجد طالب «ناجح بالتحميل» في هذا النطاق حتى الآن. تظهر القائمة بعد اعتماد قوائم الفصلين ونتائج الدور الثاني.
                </EmptyState>
              ) : (
                <div className="overflow-x-auto">{table(false)}</div>
              )}
            </Card>

            {report.bySubject.length > 0 && (
              <Card>
                <CardHeader title="المواد الأكثر تحميلاً" subtitle="عدد الطلبة المحمّلين في كل مادة" icon={<BookMarked className="size-5" />} />
                <ul className="flex flex-wrap gap-2 px-5 py-4">
                  {report.bySubject.map((x) => (
                    <li key={`${x.stage}|${x.term}|${x.name}`}>
                      <span className="inline-flex items-center gap-1.5 text-meta text-ink">
                        <Shape kind="triangle" size={9} className={x.count >= 3 ? 'text-danger' : 'text-warning'} />
                        {x.name} — المرحلة {stageShort(x.stage)}، {TERM_LABEL[x.term]}: <b className="font-semibold tabular-nums">{x.count}</b>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
      </div>

      {printing && report && (
        <div className="print-only">
          <PrintHeader title="قائمة الطلبة المحمّلين" extra={scopeText} />
          {table(true)}
          <p style={{ marginTop: '6pt', fontSize: '9pt' }}>
            عدد الطلبة المحمّلين: {report.students.length} — مجموع المواد المحمّلة: {totalSubjects}
          </p>
          <PrintSignatures labels={['مقرر القسم', 'رئيس القسم', 'رئيس اللجنة الامتحانية']} />
        </div>
      )}
    </div>
  )
}
