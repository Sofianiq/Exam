import { FileSpreadsheet, ListChecks, Printer } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildOfficialGroups, inOfficialScope, type OfficialGroup, type OfficialScope, type Printed } from '../app/official'
import { verifyOfficial, type VerifyNote, type VerifyReport } from '../app/officialVerify'
import { printPage } from '../app/print'
import { useGrades, useSubjects, useYearStudents } from '../app/queries'
import { useSession } from '../app/session'
import { LoadError, failedQueries } from '../components/LoadError'
import { OFFICIAL_SECTIONS, OfficialSheets, SECTION_NAME, type OfficialMeta, type OfficialSection } from '../components/OfficialSheets'
import { useToast } from '../components/feedback'
import { Button, Card, CardHeader, Checkbox, EmptyState, Figures, LoadingBlock, PageHeader, Segmented, Select, StatusMark } from '../components/ui'
import { backend } from '../data'
import { fmtPct, studentsText, yearLabel } from '../lib/format'
import { SHIFT_LONG, stageLabel, stageShort } from '../lib/labels'
import { canViewAll } from '../lib/perm'
import type { Shift } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/** القوائم الرسمية المرفوعة إلى الوزارة: لا تُطبع ولا تُصدَّر إلا بعد نجاح التحقق المستقل (CLAUDE.md القسمان 7 و12) */
export function OfficialListsPage() {
  const s = useSession()
  if (!canViewAll(s.profile) && s.profile.role !== 'head') return <NotFoundPage />
  return <OfficialLists />
}

function OfficialLists() {
  const s = useSession()
  const toast = useToast()
  const isHead = s.profile.role === 'head'
  const [dept, setDept] = useState(isHead ? (s.profile.department_id ?? '') : '')
  const [stage, setStage] = useState(0)
  const [shift, setShift] = useState<Shift | ''>('')
  const [show, setShow] = useState<OfficialSection | 'all'>('all')
  const [confirmed, setConfirmed] = useState<unknown>(null)
  const [read, setRead] = useState<{ groups: OfficialGroup[]; printed: Printed; layout: string[] } | null>(null)
  const [exporting, setExporting] = useState(false)

  const scope: OfficialScope = useMemo(() => ({ department_id: dept || null, stage: stage || null, shift: shift || null }), [dept, stage, shift])
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const studentsQ = useYearStudents(s.yearId)
  const subjects = useMemo(() => (subjectsQ.data ?? []).filter(inOfficialScope(scope)), [subjectsQ.data, scope])
  const students = useMemo(() => (studentsQ.data ?? []).filter(inOfficialScope(scope)), [studentsQ.data, scope])
  const gradesQ = useGrades(subjects.map((x) => x.id))
  const failed = failedQueries(subjectsQ, studentsQ, gradesQ)
  const loading = subjectsQ.isLoading || studentsQ.isLoading || (subjects.length > 0 && gradesQ.isLoading)
  const ready = !loading && failed.length === 0 && students.some((x) => x.status === 'active')

  const input = useMemo(
    () => ({ subjects, students, grades: gradesQ.data ?? [], settings: s.settings, departments: s.departments }),
    [subjects, students, gradesQ.data, s.settings, s.departments],
  )
  const groups = useMemo(() => (ready ? buildOfficialGroups(input) : null), [ready, input])
  const year = yearLabel(s.year?.label)
  const meta = useMemo<OfficialMeta>(
    () => ({
      settings: s.settings,
      year,
      rules: s.settings.round1_rules?.[s.yearId],
      excluded: { postponed: students.filter((x) => x.status === 'postponed').length, withdrawn: students.filter((x) => x.status === 'withdrawn').length },
    }),
    [s.settings, s.yearId, year, students],
  )
  // المدقّق يعمل على ما رُسم فعلاً في الصفحات، بعد كل تغيير في البيانات أو النطاق
  const onReady = useCallback((printed: Printed, layout: string[]) => groups && setRead({ groups, printed, layout }), [groups])
  const report = useMemo<VerifyReport | null>(() => {
    if (!read || read.groups !== groups) return null
    const r = verifyOfficial({ ...input, years: s.years }, read.printed)
    return { ...r, differences: [...r.differences, ...read.layout] }
  }, [read, groups, input, s.years])

  const clean = !!report && report.blockers.length === 0 && report.differences.length === 0
  const allowed = clean && (report.confirm.length === 0 || confirmed === input)
  const department = s.deptById(dept)
  const scopeText = [department ? `قسم ${department.name}` : 'الكلية', stage && stageLabel(stage), shift && SHIFT_LONG[shift]].filter(Boolean).join(' — ')
  const describe = () => `${scopeText} — ${studentsText(report?.students ?? 0)} (ناجح ${report?.pass}، ناجح بالتحميل ${report?.carry}، راسب ${report?.fail})`

  const print = () => {
    void backend.logEvent('report.print', `طباعة القوائم الرسمية (${show === 'all' ? 'كلها' : SECTION_NAME[show]}) — ${describe()}`)
    printPage()
  }
  const exportXlsx = async () => {
    if (!read || !groups) return
    setExporting(true)
    try {
      const m = await import('../lib/officialExcel')
      await m.exportOfficialXlsx(read.printed, {
        university: s.settings.university_name,
        college: s.settings.college_name,
        year: s.year?.label ?? '',
        scope: scopeText,
        classes: groups.map((g) => ({ key: g.key, department: g.department.name, stage: stageShort(g.stage), shift: g.shift === 'morning' ? 'صباحية' : 'مسائية' })),
      })
      void backend.logEvent('report.export', `تصدير القوائم الرسمية — ${describe()}`)
    } catch (e) {
      toast.error(e)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <div className="no-print space-y-6">
        <PageHeader
          title="القوائم الرسمية"
          subtitle={`أسماء الناجحين والمحملين والراسبين للعام الدراسي ${year}، من النتائج المعتمدة للفصلين معاً`}
          actions={
            <>
              <Button icon={<FileSpreadsheet className="size-4" />} disabled={!allowed} loading={exporting} onClick={exportXlsx}>
                تصدير Excel
              </Button>
              <Button variant="primary" icon={<Printer className="size-4" />} disabled={!allowed} onClick={print} data-print-official>
                طباعة / PDF
              </Button>
            </>
          }
        />

        <Card className="flex flex-wrap items-center gap-3 px-4 py-3.5">
          {!isHead && (
            <Select aria-label="القسم" className="w-auto min-w-52" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">كل الأقسام</option>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  قسم {d.name}
                </option>
              ))}
            </Select>
          )}
          <Select aria-label="المرحلة" className="w-auto min-w-36" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
            <option value={0}>كل المراحل</option>
            {Array.from({ length: department?.stages ?? Math.max(4, ...s.departments.map((d) => d.stages)) }, (_, i) => (
              <option key={i} value={i + 1}>
                {stageLabel(i + 1)}
              </option>
            ))}
          </Select>
          <Select aria-label="نوع الدراسة" className="w-auto min-w-44" value={shift} onChange={(e) => setShift(e.target.value as Shift | '')}>
            <option value="">الصباحية والمسائية</option>
            <option value="morning">{SHIFT_LONG.morning}</option>
            <option value="evening">{SHIFT_LONG.evening}</option>
          </Select>
          <Segmented<OfficialSection | 'all'>
            value={show}
            onChange={setShow}
            options={[{ value: 'all', label: 'الكل' }, ...OFFICIAL_SECTIONS.map((x) => ({ value: x, label: SECTION_NAME[x] }))]}
          />
        </Card>

        {loading && <LoadingBlock label="جارٍ إعداد القوائم…" />}
        {!loading && <LoadError queries={failed} title="تعذر تحميل بيانات القوائم" />}
        {!loading && failed.length === 0 && !ready && (
          <Card>
            <EmptyState icon={<ListChecks className="size-5" />} title="لا يوجد طلبة في هذا النطاق">
              اختر قسماً أو مرحلة أخرى، أو سنة دراسية أخرى من أعلى الصفحة.
            </EmptyState>
          </Card>
        )}
        {ready && report && <VerifyPanel report={report} clean={clean} confirmed={confirmed === input} onConfirm={(v) => setConfirmed(v ? input : null)} />}
        {ready && !report && <LoadingBlock label="جارٍ التحقق من القوائم…" />}
      </div>

      {groups && (
        <>
          {!allowed && <p className="print-only">لا تُطبع القوائم الرسمية قبل اكتمال التحقق منها. افتح الصفحة وعالج الملاحظات المذكورة فيها.</p>}
          <div className={allowed ? 'mt-6 print:mt-0' : 'no-print mt-6'} data-official-sheets>
            <OfficialSheets groups={groups} meta={meta} show={show} departments={s.departments} onReady={onReady} />
          </div>
        </>
      )}
    </div>
  )
}

function VerifyPanel({ report: r, clean, confirmed, onConfirm }: { report: VerifyReport; clean: boolean; confirmed: boolean; onConfirm: (v: boolean) => void }) {
  const excluded = r.excluded.postponed.length + r.excluded.withdrawn.length
  return (
    <Card data-verify={clean ? 'ok' : 'blocked'}>
      <CardHeader
        title="التحقق قبل الإصدار"
        subtitle="تُحتسب نتيجة كل طالب مرة ثانية من الدرجات الخام بشيفرة مستقلة، وتُقارن بما يظهر في الصفحات أدناه"
        icon={<ListChecks className="size-5" />}
        actions={
          clean ? (
            <StatusMark tone="success" shape="dot">
              مطابقة
            </StatusMark>
          ) : (
            <StatusMark tone="danger" shape="cross">
              الإصدار متوقف
            </StatusMark>
          )
        }
      />
      <div className="space-y-5 px-5 py-4">
        <Figures
          cols="grid-cols-2 sm:grid-cols-4 xl:grid-cols-8"
          items={[
            { label: 'عدد الطلبة', value: r.students },
            { label: 'ناجح', value: r.pass },
            { label: 'ناجح بالتحميل', value: r.carry },
            { label: 'راسب', value: r.fail },
            { label: 'نسبة النجاح', value: r.pass + r.carry + r.fail === r.students ? fmtPct((r.pass + r.carry) / r.students) : '—' },
            { label: 'المستبعدون', value: excluded },
            { label: 'غائبون عن فصل كامل', value: r.absent.length, tone: r.absent.length ? 'warning' : undefined },
            { label: 'الاختلافات', value: r.differences.length, tone: r.differences.length ? 'danger' : 'success' },
          ]}
        />
        {r.blockers.length > 0 && <Notes title="يتوقف الإصدار حتى تُستكمل" items={r.blockers} mark="blocker" />}
        {r.differences.length > 0 && (
          <Notes title="اختلاف بين القوائم وإعادة الاحتساب" items={r.differences.slice(0, 20).map((d) => ({ title: d, detail: '' }))} more={r.differences.length - 20} mark="difference" />
        )}
        {r.confirm.length > 0 && (
          <div className="space-y-3">
            <Notes title="راجع هذه الحالات قبل الإصدار" items={r.confirm} mark="confirm" />
            {clean && <Checkbox checked={confirmed} onChange={onConfirm} label="راجعتُ الحالات أعلاه، والقوائم جاهزة للإصدار" />}
          </div>
        )}
      </div>
    </Card>
  )
}

function Notes({ title, items, more = 0, mark }: { title: string; items: VerifyNote[]; more?: number; mark: 'blocker' | 'difference' | 'confirm' }) {
  return (
    <section>
      <h4 className="mb-2 text-body font-semibold text-ink">{title}</h4>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {items.map((x, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-meta" data-note={mark}>
            <div className="min-w-0 flex-1 basis-72">
              <div className="font-medium text-ink">{x.title}</div>
              {x.detail && <div className="mt-0.5 text-muted">{x.detail}</div>}
            </div>
            {x.link && (
              <Link to={x.link} className="shrink-0 text-primary-text hover:underline">
                فتح
              </Link>
            )}
          </li>
        ))}
        {more > 0 && <li className="px-4 py-2.5 text-meta text-muted">و{more} غيرها</li>}
      </ul>
    </section>
  )
}
