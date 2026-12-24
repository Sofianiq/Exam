import { Check, FileSpreadsheet, GraduationCap, PencilLine, Printer, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { buildCarriedExams, type CarriedExamItem, type CarriedState } from '../../app/carriedExams'
import { printPage, usePrinting } from '../../app/print'
import { useCarriedExams, useGrades, useInvalidate, useSubjects, useYearStudents } from '../../app/queries'
import { useSession } from '../../app/session'
import { backend } from '../../data'
import type { RowResult } from '../../lib/calc'
import { carriedKey, markText } from '../../lib/carried'
import { fmtNum, yearLabel } from '../../lib/format'
import { SHIFT_LABEL, SPECIAL_LABEL, TERM_LABEL, stageShort } from '../../lib/labels'
import { normalizeArabic } from '../../lib/parse'
import { canApproveCarried, carriedEditBlock } from '../../lib/perm'
import type { AcademicYear } from '../../lib/types'
import { errorText, useConfirm, useToast } from '../feedback'
import { PrintHeader, PrintSignatures } from '../PrintParts'
import { Button, Callout, Card, EmptyState, Figures, Input, LoadingBlock, Segmented, Select, StatusMark, cx, type ShapeKind, type Tone } from '../ui'
import { CarriedExamDialog } from './CarriedExamDialog'

const STATE: Record<CarriedState, { label: string; tone: Tone; shape: ShapeKind }> = {
  waiting: { label: 'لم تُدخل', tone: 'neutral', shape: 'ring' },
  partial: { label: 'إدخال ناقص', tone: 'warning', shape: 'dashed' },
  entered: { label: 'بانتظار الاعتماد', tone: 'info', shape: 'half' },
  round2: { label: 'ينتظر الدور الثاني', tone: 'warning', shape: 'triangle' },
  passed: { label: 'اجتاز', tone: 'success', shape: 'dot' },
  failed: { label: 'لم يجتز', tone: 'danger', shape: 'cross' },
  cleared: { label: 'اجتازها سابقاً', tone: 'success', shape: 'dot' },
}

type Filter = 'all' | 'todo' | 'entered' | 'done'
const IN: Record<Exclude<Filter, 'all'>, CarriedState[]> = { todo: ['waiting', 'partial', 'round2'], entered: ['entered'], done: ['passed', 'failed', 'cleared'] }
const matches = (f: Filter, x: CarriedExamItem) => f === 'all' || IN[f].includes(x.state)
const needsEntry = (x: CarriedExamItem) => IN.todo.includes(x.state)

/** درجة واحدة، درجتان (أو درجتين)، 5 درجات، 12 درجة */
const gradesCount = (n: number, two: 'درجتان' | 'درجتين') => (n === 1 ? 'درجة واحدة' : n === 2 ? two : n <= 10 ? `${n} درجات` : `${n} درجة`)
/** درجة الامتحان كما أُدخلت: الدور الثاني إن وُجد، وإلا الأول */
const examText = (r: RowResult | null) => (!r ? '' : r.finalSpecial ? SPECIAL_LABEL[r.finalSpecial] : fmtNum(r.finalRound === 2 ? r.r2FinalSum : r.finalSum))
const newText = (r: RowResult | null) => (!r || (r.finalTotal == null && !r.finalSpecial) ? '' : markText(r.finalTotal, r.finalSpecial))
const roundText = (r: RowResult | null) => (!r || (r.finalTotal == null && !r.finalSpecial) ? '' : r.finalRound === 2 ? 'الثاني' : 'الأول')

export interface CarriedFilter {
  dept: string
  stage: number
  shift: '' | 'morning' | 'evening'
}

/**
 * درجات امتحان المواد المحمل بها: كل طالب حُمّل بمادة في سنة سابقة يؤدي امتحانها هذه السنة.
 * تُدخل درجته الجديدة هنا، وبعد اعتمادها تحل محل القديمة في سجله مع علامة تبيّن ذلك (CLAUDE.md القسم 3-أ).
 */
export function CarriedExams({ examYear, sourceYears, filter, controls }: { examYear: AcademicYear; sourceYears: AcademicYear[]; filter: CarriedFilter; controls: (stages: number[]) => ReactNode }) {
  const s = useSession()
  const printing = usePrinting()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const [sourceId, setSourceId] = useState(sourceYears[0].id)
  const source = sourceYears.find((y) => y.id === sourceId) ?? sourceYears[0]
  const [show, setShow] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [approving, setApproving] = useState(false)

  const subjectsQ = useSubjects({ year_id: source.id })
  const studentsQ = useYearStudents(source.id)
  const inScope = (x: { department_id: string; stage: number; shift: string }) => (!filter.dept || x.department_id === filter.dept) && (!filter.stage || x.stage === filter.stage) && (!filter.shift || x.shift === filter.shift)
  const subjects = useMemo(() => (subjectsQ.data ?? []).filter(inScope), [subjectsQ.data, filter.dept, filter.stage, filter.shift]) // eslint-disable-line react-hooks/exhaustive-deps
  const ids = useMemo(() => subjects.map((x) => x.id), [subjects])
  const gradesQ = useGrades(ids)
  const carriedQ = useCarriedExams(ids)
  const loading = subjectsQ.isLoading || studentsQ.isLoading || (ids.length > 0 && (gradesQ.isLoading || carriedQ.isLoading))
  const outdated = carriedQ.data === null
  const error = subjectsQ.error ?? studentsQ.error ?? gradesQ.error ?? carriedQ.error
  const items = useMemo(
    () =>
      loading || !gradesQ.data
        ? []
        : buildCarriedExams({ subjects, students: studentsQ.data ?? [], grades: gradesQ.data, settings: s.settings, departments: s.departments, carried: carriedQ.data ?? [], examYear }),
    [loading, subjects, studentsQ.data, gradesQ.data, carriedQ.data, s.settings, s.departments, examYear],
  )
  const stages = useMemo(() => [...new Set((subjectsQ.data ?? []).filter((x) => !filter.dept || x.department_id === filter.dept).map((x) => x.stage))].sort(), [subjectsQ.data, filter.dept])

  const count = (...states: CarriedState[]) => items.filter((x) => states.includes(x.state)).length
  const word = normalizeArabic(q)
  const visible = items.filter((x) => matches(show, x) && (!word || normalizeArabic(x.student.full_name).includes(word) || normalizeArabic(x.subject.name).includes(word)))
  const reviewer = canApproveCarried(s.profile)
  const canEdit = (x: CarriedExamItem) => !outdated && !carriedEditBlock(s.profile, x.subject.department_id, s.settings, s.deptById(x.subject.department_id))
  const ready = visible.filter((x) => x.state === 'entered')
  const allDepts = !filter.dept
  const scopeText = [allDepts ? 'كل الأقسام' : `قسم ${s.deptById(filter.dept)?.name ?? ''}`, filter.stage ? `المرحلة ${stageShort(filter.stage)}` : '', filter.shift ? SHIFT_LABEL[filter.shift] : ''].filter(Boolean).join(' — ')
  const title = 'درجات امتحان المواد المحمل بها'
  const classText = (x: CarriedExamItem) => [allDepts ? s.deptById(x.student.department_id)?.name : null, `المرحلة ${stageShort(x.student.stage)}`, SHIFT_LABEL[x.student.shift]].filter(Boolean).join(' — ')

  const refresh = (approved: boolean) => void invalidate('carried', 'audit', ...(approved ? ['grades', 'history', 'portal'] : []))
  const current = open ? items.find((x) => x.key === open) : undefined
  // التالي: أول من يحتاج إدخالاً بعد الحالي، ثم من بداية القائمة
  const at = open ? visible.findIndex((x) => x.key === open) : -1
  const next = [...visible.slice(at + 1), ...visible.slice(0, Math.max(at, 0))].find((x) => x.key !== open && needsEntry(x) && canEdit(x))

  const approveAll = async () => {
    const ok = await confirm({
      title: `اعتماد ${gradesCount(ready.length, 'درجتين')}`,
      message: (
        <>
          تحل الدرجات الجديدة محل السابقة في سجلات الطلبة لسنة <bdi>{source.label}</bdi> مع العلامة «ت»، وتبقى الدرجة السابقة محفوظة. القوائم الرسمية وإحصاءات تلك السنة لا تتغير.
          <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto text-ink">
            {ready.map((x) => (
              <li key={x.key} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  {x.student.full_name} <span className="text-muted">— {x.subject.name}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {markText(x.previous.total, x.previous.special)} ← <b className={cx('font-semibold', x.result?.finalPassed ? 'text-success' : 'text-danger')}>{newText(x.result)}</b>
                </span>
              </li>
            ))}
          </ul>
        </>
      ),
      confirmText: 'اعتماد',
    })
    if (!ok) return
    setApproving(true)
    try {
      const n = await backend.approveCarried(ready.map((x) => carriedKey({ subject_id: x.subject.id, student_id: x.student.id, exam_year_id: examYear.id })))
      toast.success(`اعتُمدت ${gradesCount(n, 'درجتان')}، وحلّت محل السابقة في سجلات الطلبة`)
    } catch (e) {
      toast.error(e)
    } finally {
      setApproving(false)
      refresh(true)
    }
  }

  const exportExcel = async () => {
    try {
      const { exportTableXlsx } = await import('../../lib/excel')
      await exportTableXlsx({
        settings: s.settings,
        title: `${title} — امتحانات السنة الدراسية ${examYear.label}`,
        subtitle: `${scopeText} — حُمّلوا في ${source.label}`,
        sheet: 'امتحان التحميل',
        headers: ['ت', 'اسم الطالب', 'القسم', 'المرحلة', 'الدراسة', 'المادة', 'الفصل', 'الدرجة السابقة', 'السعي', 'الامتحان النهائي', 'الدور', 'الدرجة الجديدة', 'الحالة'],
        widths: [5, 30, 22, 9, 10, 32, 12, 10, 8, 10, 9, 10, 18],
        rows: visible.map((x, i) => [
          i + 1,
          x.student.full_name,
          s.deptById(x.student.department_id)?.name ?? '',
          stageShort(x.student.stage),
          SHIFT_LABEL[x.student.shift],
          x.subject.name,
          TERM_LABEL[x.term],
          x.previous.special ? markText(null, x.previous.special) : x.previous.total,
          x.result?.coursework ?? '',
          examText(x.result),
          roundText(x.result),
          x.result?.finalTotal ?? newText(x.result),
          STATE[x.state].label,
        ]),
        filename: `درجات امتحان التحميل ${examYear.label} - ${allDepts ? 'كل الأقسام' : (s.deptById(filter.dept)?.name ?? '')}.xlsx`,
      })
      void backend.logEvent('report.export', `تصدير ${title} — ${scopeText}`)
    } catch (e) {
      toast.error(e)
    }
  }

  const action = (x: CarriedExamItem, block = false) => {
    if (x.state === 'cleared') return null
    const edit = canEdit(x)
    const entry = edit && needsEntry(x)
    return (
      <Button size="sm" variant={entry ? 'primary' : 'secondary'} className={block ? 'w-full' : undefined} icon={entry ? <PencilLine /> : undefined} disabled={outdated} onClick={() => setOpen(x.key)}>
        {!entry ? (edit && x.state === 'entered' ? 'تعديل' : 'عرض') : x.state === 'round2' || (x.state === 'partial' && x.row?.approved_round === 1) ? 'الدور الثاني' : x.state === 'partial' ? 'إكمال' : 'إدخال الدرجة'}
      </Button>
    )
  }
  const mark = (x: CarriedExamItem) => (
    <StatusMark tone={STATE[x.state].tone} shape={STATE[x.state].shape}>
      {x.state === 'cleared' ? `اجتازها في ${x.clearedYear}` : STATE[x.state].label}
    </StatusMark>
  )
  const newGrade = (x: CarriedExamItem) =>
    newText(x.result) ? (
      <>
        <span className={cx('text-lead font-semibold tabular-nums', x.result?.finalPassed ? 'text-success' : 'text-danger')}>{newText(x.result)}</span>
        {x.result?.finalRound === 2 && <span className="block text-caption text-muted">الدور الثاني</span>}
      </>
    ) : (
      <span className="text-faint">—</span>
    )

  return (
    <>
      <div className="no-print space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="سنة التحميل" className="w-auto" value={source.id} onChange={(e) => (setSourceId(e.target.value), setOpen(null))}>
            {sourceYears.map((y) => (
              <option key={y.id} value={y.id}>
                محملو سنة {y.label}
              </option>
            ))}
          </Select>
          {controls(stages)}
          <div className="ms-auto flex flex-wrap gap-2">
            <Button icon={<Printer />} disabled={!visible.length} onClick={() => (void backend.logEvent('report.print', `طباعة ${title} — ${scopeText}`), printPage())}>
              طباعة / PDF
            </Button>
            <Button icon={<FileSpreadsheet />} disabled={!visible.length} onClick={() => void exportExcel()}>
              Excel
            </Button>
          </div>
        </div>

        {error ? (
          <Callout tone="danger">{errorText(error)}</Callout>
        ) : loading ? (
          <LoadingBlock />
        ) : items.length === 0 ? (
          <Card>
            <EmptyState icon={<GraduationCap />} title="لا يوجد محملون في هذا النطاق">
              لا يوجد طالب «ناجح بالتحميل» في نتائج {yearLabel(source.label)} المعتمدة ضمن هذا النطاق. اختر سنة تحميل أخرى أو قسماً آخر.
            </EmptyState>
          </Card>
        ) : (
          <>
            {outdated && (
              <Callout tone="warning" title="إدخال هذه الدرجات ينتظر تحديث قاعدة البيانات">
                يشغّل مدير النظام ملف supabase/schema.sql الأحدث في SQL Editor مرة واحدة، ثم تُفتح الصفحة من جديد. بقية النظام يعمل كما هو.
              </Callout>
            )}
            <Figures
              cols="grid-cols-2 sm:grid-cols-5"
              className="max-sm:[&>div:last-child]:col-span-2"
              items={[
                { label: 'لم تُدخل بعد', value: count('waiting', 'partial') },
                { label: 'بانتظار الاعتماد', value: count('entered') },
                { label: 'ينتظرون الدور الثاني', value: count('round2'), tone: count('round2') ? 'warning' : undefined },
                { label: 'اجتازوا المادة', value: count('passed', 'cleared'), tone: count('passed', 'cleared') ? 'success' : undefined },
                { label: 'لم يجتازوها', value: count('failed'), tone: count('failed') ? 'danger' : undefined },
              ]}
            />
            <Card>
              <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
                <Segmented<Filter>
                  size="sm"
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: 'all', label: `الكل (${items.length})` },
                    { value: 'todo', label: `للإدخال (${items.filter(needsEntry).length})` },
                    { value: 'entered', label: `بانتظار الاعتماد (${count('entered')})` },
                    { value: 'done', label: `معتمدة (${items.filter((x) => matches('done', x)).length})` },
                  ]}
                />
                <div className="relative w-full sm:ms-auto sm:w-56">
                  <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
                  <Input className="ps-9" placeholder="اسم الطالب أو المادة" aria-label="بحث باسم الطالب أو المادة" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {reviewer && ready.length > 0 && !outdated && (
                  <Button variant="primary" className="max-sm:w-full" icon={<Check />} loading={approving} onClick={() => void approveAll()}>
                    اعتماد المُدخل ({ready.length})
                  </Button>
                )}
              </div>
              {visible.length === 0 ? (
                <EmptyState title="لا توجد نتائج بهذا التصنيف" />
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="table-base min-w-[860px]" data-carried-exams>
                      <thead>
                        <tr>
                          <th className="w-10 text-center!">ت</th>
                          <th>اسم الطالب</th>
                          <th>المادة المحمل بها</th>
                          <th className="text-center!">الدرجة السابقة</th>
                          <th className="text-center!">السعي</th>
                          <th className="text-center!">الامتحان</th>
                          <th className="text-center!">الدرجة الجديدة</th>
                          <th>الحالة</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((x, i) => (
                          <tr key={x.key} data-carried-exam={x.state}>
                            <td className="text-center text-muted tabular-nums">{i + 1}</td>
                            <td>
                              <Link to={`/student/${x.student.id}`} className="font-medium hover:text-primary-text hover:underline">
                                {x.student.full_name}
                              </Link>
                              <div className="text-caption text-muted">{classText(x)}</div>
                            </td>
                            <td>
                              {x.subject.name}
                              <div className="text-caption text-muted">
                                {TERM_LABEL[x.term]}
                                {x.subject.ministerial ? ' — وزارية' : ''}
                              </div>
                            </td>
                            <td className="text-center tabular-nums text-muted">
                              {markText(x.previous.total, x.previous.special)}
                              {x.previous.year && <span className="block text-caption">{yearLabel(x.previous.year)}</span>}
                            </td>
                            <td className="text-center tabular-nums">{fmtNum(x.result?.coursework) || <span className="text-faint">—</span>}</td>
                            <td className="text-center tabular-nums">{examText(x.result) || <span className="text-faint">—</span>}</td>
                            <td className="text-center">{newGrade(x)}</td>
                            <td>{mark(x)}</td>
                            <td className="text-end">{action(x)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {/* الهاتف: بطاقة لكل مادة بدل جدول عريض */}
                  <ul className="divide-y divide-line md:hidden">
                    {visible.map((x) => (
                      <li key={x.key} className="space-y-3 px-4 py-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link to={`/student/${x.student.id}`} className="font-medium">
                              {x.student.full_name}
                            </Link>
                            <div className="text-caption text-muted">{classText(x)}</div>
                          </div>
                          {mark(x)}
                        </div>
                        <div className="flex items-end justify-between gap-3">
                          <div className="min-w-0 text-meta">
                            {x.subject.name}
                            <div className="text-caption text-muted">{TERM_LABEL[x.term]}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-center tabular-nums">
                            <span className="text-muted">{markText(x.previous.total, x.previous.special)}</span>
                            <span aria-hidden="true" className="text-faint">
                              ←
                            </span>
                            <span>{newGrade(x)}</span>
                          </div>
                        </div>
                        {action(x, true)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
          </>
        )}
      </div>

      {current && <CarriedExamDialog key={current.key} item={current} examYear={examYear} onNext={next ? () => setOpen(next.key) : null} onClose={() => setOpen(null)} onSaved={refresh} />}

      {printing && visible.length > 0 && (
        <div className="print-only print-landscape">
          <PrintHeader
            title={`${title} — ${yearLabel(examYear.label)}`}
            extra={
              <>
                {scopeText} — الطلبة الناجحون بالتحميل في السنة الدراسية {yearLabel(source.label)}
              </>
            }
          />
          <table className="print-table">
            <thead>
              <tr>
                <th>ت</th>
                <th>اسم الطالب</th>
                {allDepts && <th>القسم</th>}
                <th>المرحلة</th>
                <th>المادة المحمل بها</th>
                <th>الفصل</th>
                <th>الدرجة السابقة</th>
                <th>السعي</th>
                <th>الامتحان</th>
                <th>الدور</th>
                <th>الدرجة الجديدة</th>
                <th>النتيجة</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((x, i) => (
                  <tr key={x.key}>
                    <td>{i + 1}</td>
                    <td className="name">{x.student.full_name}</td>
                    {allDepts && <td className="name">{s.deptById(x.student.department_id)?.name}</td>}
                    <td>
                      {stageShort(x.student.stage)} {SHIFT_LABEL[x.student.shift]}
                    </td>
                    <td className="name" style={{ whiteSpace: 'normal' }}>
                      {x.subject.name}
                    </td>
                    <td>{TERM_LABEL[x.term].replace('الفصل ', '')}</td>
                    <td>{markText(x.previous.total, x.previous.special)}</td>
                    <td>{fmtNum(x.result?.coursework)}</td>
                    <td>{examText(x.result)}</td>
                    <td>{roundText(x.result)}</td>
                    <td style={{ fontWeight: 700 }}>{newText(x.result)}</td>
                    <td>{x.state === 'cleared' ? `اجتازها في ${x.clearedYear}` : STATE[x.state].label}</td>
                  </tr>
              ))}
            </tbody>
          </table>
          <PrintSignatures labels={['مقرر القسم', 'رئيس القسم', 'رئيس اللجنة الامتحانية']} />
        </div>
      )}
    </>
  )
}
