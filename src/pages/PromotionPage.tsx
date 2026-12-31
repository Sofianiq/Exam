import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronsUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  buildPromotionPlan,
  countStates,
  earlierYearsOf,
  promotionRows,
  sourceYearOf,
  targetClasses,
  targetYearOf,
  type Move,
  type PlanClass,
  type PlanItem,
  type PromotionYear,
} from '../app/promotion'
import { keepersOf, sameStageOf } from '../app/kept'
import { failedQueries, useInvalidate, useSchemaOutdated } from '../app/queries'
import { useSession } from '../app/session'
import { LoadError } from '../components/LoadError'
import { AskList, ClassList, ConflictList } from '../components/promotion/PromotionLists'
import { RepeatersCard } from '../components/promotion/RepeatersCard'
import { EditStudentDialog } from '../components/StudentsTab'
import { errorText, useConfirm, useToast } from '../components/feedback'
import { Button, Callout, Card, EmptyState, Figures, LoadingBlock, PageHeader, Select, cx } from '../components/ui'
import { backend, isNetworkError } from '../data'
import { classLabel, ofStudents, studentsText, withYears, yearLabel } from '../lib/format'
import { stageLabel } from '../lib/labels'
import { canEditSettings, canManageDepartment, canViewAll } from '../lib/perm'
import type { AcademicYear, PromotionRow, Student } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/**
 * ترحيل الطلبة إلى السنة الجديدة (CLAUDE.md القسم 3-د): قائمة من النتائج المعتمدة يراجعها المستخدم ثم ينفّذها.
 * السنة الجديدة هي المختارة من أعلى الصفحة، والمنتهية هي السابقة لها مباشرة.
 */
export function PromotionPage() {
  const s = useSession()
  if (!canViewAll(s.profile) && s.profile.role !== 'head') return <NotFoundPage />
  return <Promotion key={s.yearId} />
}

async function loadYear(year: AcademicYear): Promise<PromotionYear> {
  const [subjects, students] = await Promise.all([backend.listSubjects({ year_id: year.id }), backend.listYearStudents(year.id)])
  return { year, subjects, students, grades: subjects.length ? await backend.getGrades(subjects.map((x) => x.id)) : [] }
}

/** ما يراه مقرر القسم من أقسام أخرى (صفوف يدرّس فيها) ناقص، فلا يُبنى عليه حكم */
function onlyDepartment(y: PromotionYear, department: string): PromotionYear {
  const subjects = y.subjects.filter((x) => x.department_id === department)
  const ids = new Set(subjects.map((x) => x.id))
  return { ...y, subjects, students: y.students.filter((x) => x.department_id === department), grades: y.grades.filter((g) => ids.has(g.subject_id)) }
}

/** الأسباب التي رآها المستخدم حين قرر: إن تغيّرت بعد تحديث القائمة عاد الطالب بلا قرار */
const seenReasons = (x: PlanItem) => x.reasons.join('؛ ')

function Promotion() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  // الترحيل من الإصدار 17، وتثبيت المواد المستوفاة للمعيد من 18، وللعائد من تأجيل الفصل الثاني من 19
  const outdated = useSchemaOutdated(true, 17)
  const keptOutdated = useSchemaOutdated(true, 18)
  const returnOutdated = useSchemaOutdated(true, 19)
  const own = s.profile.role === 'head' ? (s.profile.department_id ?? '') : null
  const [dept, setDept] = useState('')
  const [choices, setChoices] = useState<Record<string, { move: Move; seen: string } | undefined>>({})
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [rename, setRename] = useState<Student | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [added, setAdded] = useState(0)

  const target = s.year
  const from = sourceYearOf(s.years, target)
  const following = targetYearOf(s.years, target)
  // تُقرأ من جديد مع كل فتح للصفحة، ومع أي تعديل على الطلبة وهي مفتوحة
  const q = useQuery({
    queryKey: ['students', 'promotion', from?.id, target?.id],
    queryFn: async () => {
      const [years, students] = await Promise.all([Promise.all([from!, ...earlierYearsOf(s.years, from!)].map(loadYear)), backend.listYearStudents(target!.id)])
      return { years, students }
    },
    enabled: !!from && !!target,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const years = useMemo(() => (own == null ? q.data?.years : q.data?.years.map((y) => onlyDepartment(y, own))), [q.data, own])
  const plan = useMemo(() => {
    if (!q.data || !years || !target) return null
    const [now, ...earlier] = years
    const students = own == null ? q.data.students : q.data.students.filter((x) => x.department_id === own)
    return buildPromotionPlan({ from: now, earlier, target: { year: target, students }, settings: s.settings, departments: s.departments })
  }, [q.data, years, target, own, s.settings, s.departments])

  // أقسام لها طلبة في السنة المنتهية
  const departments = s.departments.filter((d) => plan?.classes.some((c) => c.department.id === d.id))
  const classes = useMemo(() => (plan?.classes ?? []).filter((c) => !dept || c.department.id === dept), [plan, dept])
  const items = useMemo(() => classes.flatMap((c) => c.items), [classes])
  const counts = useMemo(() => countStates(items), [items])
  const sameStage = useMemo(() => sameStageOf(items), [items])
  const keepers = useMemo(() => (years ? keepersOf(sameStage, years[0], s.settings) : []), [sameStage, years, s.settings])
  const returning = keepers.filter((x) => x.outcome === 'postponed').length
  const may = classes.some((c) => canManageDepartment(s.profile, c.department.id))
  const act = may && !outdated && !plan?.differences.length
  const choiceOf = (x: PlanItem) => {
    const c = choices[x.student.id]
    return c?.seen === seenReasons(x) ? c.move : undefined
  }
  const asked = items.filter((x) => x.state === 'ask')
  const rows = act ? promotionRows({ classes }, Object.fromEntries(asked.map((x) => [x.student.id, choiceOf(x)])), unticked) : []
  const undecided = asked.filter((x) => !choiceOf(x)).length

  const [fromLabel, toLabel] = [yearLabel(from?.label), yearLabel(target?.label)]
  const header = (
    <PageHeader
      title="ترحيل الطلبة"
      subtitle={
        from ? (
          <>
            من {fromLabel} إلى {toLabel}: الناجح والمحمل إلى المرحلة التالية، والراسب يبقى في مرحلته. لا يُضاف أحد قبل أن تراجع القائمة وتنفّذ.
          </>
        ) : undefined
      }
      actions={
        departments.length > 1 && (
          <Select aria-label="القسم" className="w-auto min-w-52" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">كل الأقسام</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                قسم {d.name}
              </option>
            ))}
          </Select>
        )
      }
    />
  )
  const goNext = following && (
    <Button size="sm" onClick={() => s.setYearId(following.id)}>
      الترحيل إلى {yearLabel(following.label)}
    </Button>
  )

  const run = async () => {
    if (!from || !target || !q.data) return
    const ok = await confirm({
      title: `ترحيل ${ofStudents(rows.length)} إلى ${toLabel}`,
      message: <Summary classes={classes} rows={rows} present={q.data.students} undecided={undecided} year={toLabel} />,
      confirmText: 'ترحيل',
    })
    if (!ok) return
    setBusy(true)
    setProblem(null)
    try {
      const n = await backend.promoteStudents(from.id, target.id, rows, q.data.students.map((x) => x.id))
      // تُقرأ القائمة من جديد قبل إعلان النجاح. ومن استُثني يبقى مستثنى
      await invalidate('students', 'progress', 'audit')
      setAdded((x) => x + n)
      window.scrollTo({ top: 0 }) // النتيجة والخطوات التالية في أعلى الصفحة
    } catch (e) {
      // قد يصل الطلب وينفَّذ ولا يصل الرد: القائمة المحدَّثة هي الحَكَم
      setProblem(isNetworkError(e) ? 'انقطع الاتصال قبل وصول رد الخادم، فقُرئت القائمة من جديد: من ظهر فيها مسجلاً فقد رُحّل، ومن بقي لم يُرحَّل.' : errorText(e))
      await q.refetch()
    } finally {
      setBusy(false)
    }
  }

  const undo = async (c: PlanClass) => {
    if (!from) return
    const ok = await confirm({
      title: 'التراجع عن ترحيل صف',
      message: (
        <>
          يُحذف من {toLabel} {studentsText(c.items.filter((x) => x.promoted).length)} رُحّلوا من <b>{classLabel(c.department, c.stage, c.shift)}</b>. تبقى سجلاتهم في {fromLabel} كما هي، ويمكن ترحيلهم من جديد.
        </>
      ),
      confirmText: 'تراجع عن الترحيل',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    setProblem(null)
    try {
      const n = await backend.undoPromotion({ year_id: from.id, department_id: c.department.id, stage: c.stage, shift: c.shift })
      await invalidate('students', 'progress', 'audit')
      setAdded(0)
      toast.success(`حُذف ${studentsText(n)} من ${toLabel}`)
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  if (!from || !target) {
    const label = target ? `${Number(target.label.slice(0, 4)) - 1}-${target.label.slice(0, 4)}` : ''
    return (
      <div>
        {header}
        <Card>
          <EmptyState icon={<ChevronsUp />} title={`السنة السابقة ${yearLabel(label)} غير موجودة في النظام`} action={goNext || undefined}>
            يكون الترحيل من السنة السابقة مباشرة إلى السنة المختارة من أعلى الصفحة. اختر منه السنة الجديدة.
          </EmptyState>
        </Card>
      </div>
    )
  }
  if (q.isError && !q.data) {
    return (
      <div>
        {header}
        <LoadError queries={failedQueries(q)} title="تعذر تحميل نتائج السنة المنتهية" />
      </div>
    )
  }
  if (!plan) {
    return (
      <div>
        {header}
        <LoadingBlock label="جارٍ قراءة النتائج المعتمدة…" />
      </div>
    )
  }
  if (!plan.classes.length) {
    return (
      <div>
        {header}
        <Card>
          <EmptyState icon={<ChevronsUp />} title={`لا يوجد طلبة في ${fromLabel}`} action={goNext || undefined}>
            اختر من أعلى الصفحة السنة التي تريد إضافة الطلبة إليها.
          </EmptyState>
        </Card>
      </div>
    )
  }

  const open = counts.next + counts.stay + counts.ask
  return (
    <div className="space-y-5" data-promotion={`${from.label}>${target.label}`}>
      <div className="-mb-1">
        {header}
        <div aria-live="polite">
          {added > 0 && (
            <Callout tone="success" className="mb-6" title={`أُضيف ${studentsText(added)} إلى ${toLabel}`}>
              الخطوات التالية: راجع قائمة كل صف وأضف إليها طلبته الجدد، ثم أضف مواده من الخطة الدراسية
              {keepers.length > 0 ? `، ثم ثبّت المواد المستوفاة ${returning ? 'للمعيدين والعائدين من التأجيل' : 'للمعيدين'} من بطاقتهم أدناه.` : '.'}
            </Callout>
          )}
        </div>
      </div>

      {outdated && (
        <Callout tone="warning" title="الترحيل ينتظر تحديث قاعدة البيانات">
          يشغّل مدير النظام ملف supabase/schema.sql الأحدث في SQL Editor مرة واحدة، ثم تُفتح الصفحة من جديد. ويمكنك مراجعة القائمة من الآن.
        </Callout>
      )}
      {plan.differences.length > 0 && (
        <Callout tone="danger" title={`الترحيل متوقف: نتائج ${fromLabel} تخالف إعادة احتسابها المستقلة`}>
          <ul className="list-disc space-y-0.5 ps-5">
            {plan.differences.slice(0, 10).map((d) => (
              <li key={d}>{withYears(d)}</li>
            ))}
            {plan.differences.length > 10 && <li>و{plan.differences.length - 10} غيرها</li>}
          </ul>
        </Callout>
      )}
      {!may && <Callout tone="info">للاطلاع فقط: ينفّذ الترحيلَ مدير النظام أو العميد أو معاونه، ومقرر القسم لقسمه.</Callout>}
      {goNext && (
        <Callout tone="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>هذه القائمة لطلبة {toLabel}، وهي السنة المختارة من أعلى الصفحة.</span>
            {goNext}
          </div>
        </Callout>
      )}

      <Figures
        cols="grid-cols-2 sm:grid-cols-4 xl:grid-cols-8"
        items={[
          { label: 'كل الطلبة', value: items.length },
          { label: 'ينتقلون', value: counts.next, tone: counts.next ? 'success' : undefined },
          { label: 'يبقون في مرحلتهم', value: counts.stay },
          { label: 'ينتظرون قراراً', value: counts.ask, tone: counts.ask ? 'warning' : undefined },
          { label: 'مرحلة مخالفة', value: counts.conflict, tone: counts.conflict ? 'danger' : undefined },
          { label: 'مسجلون من قبل', value: counts.registered },
          { label: 'لم تُحسم نتائجهم', value: counts.open, tone: counts.open ? 'warning' : undefined },
          { label: 'أنهوا أو انسحبوا', value: counts.done + counts.withdrawn },
        ]}
      />

      {open === 0 && counts.open === 0 && (
        <Callout tone="success" title={`كل طلبة ${fromLabel} لهم سجل في ${toLabel} أو لا يُرحَّلون`}>
          {!following && canEditSettings(s.profile) && (
            <>
              عند بدء السنة القادمة: أضفها من{' '}
              <Link to="/settings" className="text-primary-text hover:underline">
                الإعدادات
              </Link>
              ، واخترها من أعلى الصفحة، ثم افتح هذه الصفحة.
            </>
          )}
        </Callout>
      )}

      <AskList items={asked} deptById={s.deptById} choiceOf={choiceOf} onChoose={act ? (x, move) => setChoices((c) => ({ ...c, [x.student.id]: move && { move, seen: seenReasons(x) } })) : null} onRename={setRename} />
      <ConflictList items={items.filter((x) => x.state === 'conflict')} deptById={s.deptById} target={toLabel} />
      {!outdated && (keptOutdated ? keepers.length > 0 : returnOutdated && returning > 0) && (
        <Callout tone="warning" title={`تثبيت المواد المستوفاة ${keptOutdated ? '' : 'للعائدين من التأجيل '}ينتظر تحديث قاعدة البيانات`}>
          يشغّل مدير النظام ملف supabase/schema.sql الأحدث في SQL Editor مرة واحدة، ثم تُفتح الصفحة من جديد. ويمكنك مراجعة ما تبقى درجته من الآن.
        </Callout>
      )}
      <RepeatersCard registered={sameStage} from={years![0]} target={target} act={!keptOutdated && !plan.differences.length} actReturning={!returnOutdated} onStale={() => q.refetch()} />
      <ClassList
        classes={classes}
        unticked={unticked}
        busy={busy}
        onUndo={may && !outdated ? (c) => void undo(c) : null}
        onTick={
          act
            ? (ids, on) =>
                setUnticked((old) => {
                  const next = new Set(old)
                  for (const id of ids) if (on) next.delete(id)
                  else next.add(id)
                  return next
                })
            : null
        }
      />
      <Unmatched students={plan.unmatched.filter((x) => !dept || x.department_id === dept)} from={fromLabel} to={toLabel} />

      {act && open > 0 && (
        <div className="no-print sticky bottom-0 z-10 -mx-4 space-y-3 border-t border-line bg-surface px-4 py-3 shadow-pop sm:bottom-3 sm:mx-0 sm:rounded-lg sm:border sm:px-5" data-promotion-bar={rows.length}>
          {problem && (
            <div role="alert">
              <Callout tone="danger">{withYears(problem)}</Callout>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <p className="text-meta text-muted">
              {rows.length ? (
                <>
                  المختارون: <b className="font-semibold text-ink tabular-nums">{rows.filter((r) => r.move === 'next').length}</b> إلى المرحلة التالية، و
                  <b className="font-semibold text-ink tabular-nums">{rows.filter((r) => r.move === 'stay').length}</b> في مرحلتهم.
                </>
              ) : (
                'لم تختر أحداً.'
              )}
              {undecided > 0 && (
                <>
                  {' '}
                  بلا قرار: <b className="font-semibold text-pending tabular-nums">{undecided}</b>
                </>
              )}
            </p>
            <Button variant="primary" icon={<ChevronsUp />} className="ms-auto max-sm:w-full" loading={busy} disabled={!rows.length || q.isFetching} onClick={() => void run()} data-promote>
              {rows.length ? `ترحيل ${ofStudents(rows.length)}` : 'ترحيل'}
            </Button>
          </div>
        </div>
      )}
      <EditStudentDialog student={rename} onClose={() => setRename(null)} />
    </div>
  )
}

/** ما سيُضاف إلى كل صف، قبل التأكيد */
function Summary({ classes, rows, present, undecided, year }: { classes: PlanClass[]; rows: PromotionRow[]; present: Student[]; undecided: number; year: string }) {
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-lg border border-line" data-promotion-summary>
        {targetClasses({ classes }, rows, present).map((t) => (
          <li key={`${t.department.id}|${t.stage}|${t.shift}`} className="px-3 py-2">
            <span className="block font-medium text-ink">{classLabel(t.department, t.stage, t.shift)}</span>
            <span className="block text-meta">
              {[t.movers > 0 && `من ${stageLabel(t.stage - 1)}: ${t.movers}`, t.repeaters > 0 && `باقون في مرحلتهم: ${t.repeaters}`, t.present > 0 && `مسجلون فيه الآن: ${t.present}`].filter(Boolean).join('، ')}
            </span>
          </li>
        ))}
      </ul>
      {undecided > 0 && <p className="text-pending">بلا قرار: {undecided}. لا يُرحَّلون الآن، ويبقون في القائمة.</p>}
      <p>
        يُنقل الاسم والجنس والرقم الجامعي وحدها. ويمكن التراجع عن ترحيل أي صف ما لم تُدخل درجة لأحد طلبته في {year}.
      </p>
    </div>
  )
}

/** مسجلون في السنة الجديدة من المرحلة الثانية فما فوق ولا سجل لهم في المنتهية: قد يكون بينهم من كُتب اسمه بشكل آخر */
function Unmatched({ students, from, to }: { students: Student[]; from: string; to: string }) {
  const s = useSession()
  const [open, setOpen] = useState(false)
  if (!students.length) return null
  return (
    <Card data-promotion-unmatched={students.length}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-5 py-3.5 text-start">
        <span className="min-w-0 flex-1">
          <span className="block text-lead font-semibold text-ink">
            في {to} بلا سجل في {from} ({students.length})
          </span>
          <span className="block text-meta text-muted">من المرحلة الثانية فما فوق. قد يكون بينهم منتقل من كلية أخرى، أو من كُتب اسمه بشكل آخر فلم يُعرف سجله.</span>
        </span>
        <ChevronDown className={cx('size-4 shrink-0 text-muted transition-transform duration-[160ms]', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="grid border-t border-line px-5 py-2 sm:grid-cols-2 sm:gap-x-8 xl:grid-cols-3">
          {students.map((x) => (
            <li key={x.id} className="py-1.5">
              <Link to={`/student/${x.id}`} className="text-body text-ink hover:text-primary-text hover:underline">
                {x.full_name}
              </Link>
              <span className="block text-caption text-muted">{classLabel(s.deptById(x.department_id), x.stage, x.shift)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
