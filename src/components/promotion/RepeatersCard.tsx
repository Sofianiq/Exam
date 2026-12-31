import { useQuery } from '@tanstack/react-query'
import { BookCheck, ChevronDown, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildKeptPlan, keptRows, linkRows, type KeptItem, type LinkRow, type Repeater, type RepeaterPlan, type SubjectLinks } from '../../app/kept'
import { officialKey } from '../../app/official'
import type { PromotionYear } from '../../app/promotion'
import { failedQueries, useInvalidate } from '../../app/queries'
import { useSession } from '../../app/session'
import { backend, isNetworkError } from '../../data'
import { classLabel, fmtNum, ofStudents, ofSubjects, studentsText, subjectsText, withYears, yearLabel } from '../../lib/format'
import { OUTCOME_LABEL, TERM_LABEL } from '../../lib/labels'
import { canKeepIn } from '../../lib/perm'
import type { AcademicYear, Grade, Subject } from '../../lib/types'
import { errorText, useConfirm, useToast } from '../feedback'
import { LoadError } from '../LoadError'
import { Button, Callout, Card, CardHeader, Field, LoadingBlock, Modal, Select, StatusMark, Textarea, cx, type ShapeKind, type Tone } from '../ui'

interface Props {
  /** من سُجل في السنة الجديدة في مرحلته نفسها، ومنهم الراسبون */
  registered: Repeater[]
  /** السنة المنتهية */
  from: PromotionYear
  /** السنة الجديدة */
  target: AcademicYear
  /** يُسمح بالتنفيذ: قاعدة البيانات محدَّثة، والنتائج مطابقة لإعادة احتسابها */
  act: boolean
  /** قاعدة البيانات تعرف العائد من تأجيل الفصل الثاني (الإصدار 19) */
  actReturning: boolean
  /** قرأ الخادم درجة غير التي في الصفحة: تُقرأ نتائج السنة المنتهية من جديد */
  onStale: () => Promise<unknown>
}

/**
 * المعيدون (CLAUDE.md القسم 3-هـ): ما اجتازه الراسب تبقى درجته في سجله الجديد، ويعيد ما رسب فيه وحده.
 * ومعهم من أجّل الفصل الثاني وحده (القسم 3-و): تبقى له درجات الفصل الأول، ويؤدي الثاني.
 * تُعرض القائمة للمراجعة، ولا يُثبَّت شيء قبل أن ينفّذها المستخدم.
 */
export function RepeatersCard({ registered: repeaters, from, target, act, actReturning, onStale }: Props) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const [links, setLinks] = useState<SubjectLinks>({})
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [releasing, setReleasing] = useState<RepeaterPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  const ids = repeaters.map((r) => r.record.id)
  const q = useQuery({
    queryKey: ['grades', 'repeaters', target.id, [...ids].sort().join()],
    queryFn: async () => {
      const classes = new Set(repeaters.map((r) => officialKey(r.record)))
      const subjects = (await backend.listSubjects({ year_id: target.id })).filter((x) => classes.has(officialKey(x)))
      const mine = new Set(ids)
      const grades = subjects.length ? (await backend.getGrades(subjects.map((x) => x.id))).filter((g) => mine.has(g.student_id)) : []
      return { subjects, grades }
    },
    enabled: repeaters.length > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const settings = s.settings
  const build = (now: { subjects: Subject[]; grades: Grade[] }, chosen?: SubjectLinks) => buildKeptPlan({ repeaters, from, now, settings, links: chosen })
  const { plans, rows } = useMemo(() => {
    if (!q.data) return { plans: [], rows: [] }
    const input = { repeaters, from, now: q.data, settings }
    return { plans: buildKeptPlan({ ...input, links }), rows: linkRows(buildKeptPlan(input)) }
  }, [q.data, repeaters, from, settings, links])

  // غير الراسب يظهر إن بقيت له درجات من فصله الأول، أو كانت له مواد مثبتة ثم صُحّحت نتيجته: يُعرف بعد قراءة درجاته
  if (q.data ? !plans.length : !repeaters.some((r) => r.outcome === 'fail' || (q.isError && r.outcome === 'postponed'))) return null
  const [fromLabel, toLabel] = [yearLabel(from.year.label), yearLabel(target.label)]
  /** ما ينتظر التثبيت ويملك المستخدم تثبيته (القائمة المرسلة للجنة والإدارة) */
  const ready = (p: RepeaterPlan) => (isAway(p) && !actReturning ? [] : p.keep.filter((x) => canKeepIn(s.profile, x.subject)))
  const chosenOf = (list: RepeaterPlan[]) => list.filter((p) => !unticked.has(p.record.id)).map((p) => ({ ...p, keep: ready(p) })).filter((p) => p.keep.length > 0)
  const chosen = act ? chosenOf(plans) : []
  const count = (list: { keep: KeptItem[] }[]) => list.reduce((n, p) => n + p.keep.length, 0)
  const needsWork = (p: RepeaterPlan) => p.keep.length > 0 || p.broken.length > 0 || isSettled(p)
  const sorted = [...plans].sort((a, b) => Number(needsWork(b)) - Number(needsWork(a)))
  const waiting = plans.filter(needsWork).length
  const shown = all ? sorted : sorted.slice(0, SHORT)
  const away = plans.filter(isAway).length
  const who = !away ? 'المعيدون' : away === plans.length ? 'العائدون من التأجيل' : 'المعيدون والعائدون من التأجيل'

  /** يثبّت القائمة كما هي في الخادم لحظة التأكيد: ما أُدخل بعد فتح الصفحة يظهر قبل مسحه */
  const run = async (pick: (list: RepeaterPlan[]) => (Repeater & { keep: KeptItem[] })[]) => {
    setBusy(true)
    setProblem(null)
    try {
      const fresh = await q.refetch({ throwOnError: true })
      const list = pick(build(fresh.data!, links))
      if (!list.length) return
      const n = count(list)
      const ok = await confirm({
        title: `تثبيت ${ofSubjects(n)} لـ ${ofStudents(list.length)}`,
        message: <Summary list={list} from={fromLabel} to={toLabel} />,
        confirmText: 'تثبيت',
      })
      if (!ok) return
      await backend.keepPassed(keptRows(list))
      await invalidate('grades', 'progress', 'audit', 'student')
      toast.success(`ثُبّتت درجات ${ofSubjects(n)} لـ ${ofStudents(list.length)}`)
    } catch (e) {
      setProblem(isNetworkError(e) ? 'انقطع الاتصال قبل وصول رد الخادم، فقُرئت القائمة من جديد: ما ظهر فيها مثبتاً فقد ثُبّت، وما بقي لم يُثبَّت.' : errorText(e))
      await Promise.all([q.refetch(), onStale()])
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card data-repeaters={waiting}>
      <CardHeader
        title={q.data ? `${who} (${plans.length})` : who}
        subtitle={
          <>
            {away < plans.length && `رسبوا في ${fromLabel} وسُجلوا في المرحلة نفسها: تبقى لكل منهم درجات المواد التي اجتازها، ويعيد ما رسب فيه وحده بسعي وامتحان جديدين.`}
            {away > 0 && ` ومن أجّل الفصل الثاني في ${fromLabel} تبقى له درجات الفصل الأول إن اجتازه كله، ويؤدي الثاني.`}
          </>
        }
      />
      {q.isError && !q.data ? (
        <LoadError queries={failedQueries(q)} title="تعذر تحميل مواد المعيدين" />
      ) : !q.data ? (
        <LoadingBlock label="جارٍ قراءة مواد صفوفهم الجديدة…" />
      ) : (
        <>
          {rows.length > 0 && <Links rows={rows} links={links} from={fromLabel} disabled={!act || busy} onChange={(key, id) => setLinks((l) => ({ ...l, [key]: id }))} />}
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <Row
                key={p.record.id}
                p={p}
                ready={ready(p).length}
                waitsForUpdate={act && isAway(p) && !actReturning && p.keep.length > 0}
                ticked={act && ready(p).length > 0 ? !unticked.has(p.record.id) : null}
                onTick={(on) =>
                  setUnticked((old) => {
                    const next = new Set(old)
                    if (on) next.delete(p.record.id)
                    else next.add(p.record.id)
                    return next
                  })
                }
                onRelease={act ? () => setReleasing(p) : null}
                onRestore={act ? (x) => void run((list) => list.filter((o) => o.record.id === p.record.id).map((o) => ({ ...o, keep: o.released.filter((r) => r.subject.id === x.subject.id) })).filter((o) => o.keep.length > 0)) : null}
                busy={busy}
                from={fromLabel}
              />
            ))}
          </ul>
          {sorted.length > shown.length && (
            <div className="border-t border-line px-5 py-3 text-center">
              <Button size="sm" onClick={() => setAll(true)}>
                عرض {sorted.length - shown.length} غيرهم
              </Button>
            </div>
          )}
          {(count(plans) > 0 || problem) && (
            <div className="space-y-3 border-t border-line px-5 py-3.5">
              {problem && (
                <div role="alert">
                  <Callout tone="danger">{withYears(problem)}</Callout>
                </div>
              )}
              {act && count(plans) > 0 && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                  <p className="text-meta text-muted">
                    {chosen.length ? `المختارون: ${studentsText(chosen.length)} (${subjectsText(count(chosen))} تنتظر التثبيت)` : 'لم تختر أحداً.'}
                  </p>
                  <Button variant="primary" icon={<BookCheck />} className="ms-auto max-sm:w-full" loading={busy} disabled={!chosen.length || q.isFetching} onClick={() => void run(chosenOf)} data-keep>
                    {chosen.length ? `تثبيت ${ofSubjects(count(chosen))}` : 'تثبيت'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {releasing && (
        <ReleaseDialog
          p={releasing}
          onClose={() => setReleasing(null)}
          onDone={async (n) => {
            await invalidate('grades', 'progress', 'audit', 'student')
            toast.success(`أُلغي تثبيت ${ofSubjects(n)}، ويؤديها الطالب مع صفه`)
          }}
        />
      )}
    </Card>
  )
}

const SHORT = 12

/** مواد لا يُعرف مقابلها بالاسم: يختاره المستخدم مرة لكل صف، ولا يُفترض شيء (القسم 3-هـ، البند 5) */
function Links({ rows, links, from, disabled, onChange }: { rows: LinkRow[]; links: SubjectLinks; from: string; disabled: boolean; onChange: (key: string, id: string | undefined) => void }) {
  const s = useSession()
  return (
    <div className="space-y-3 border-b border-line bg-surface-2/50 px-5 py-4" data-kept-links={rows.length}>
      <p className="max-w-[75ch] text-meta text-ink">
        {rows.length === 1 ? 'مادة في الصف الجديد لا مقابل لها بالاسم' : 'مواد في الصف الجديد لا مقابل لها بالاسم'} في {from}. إن كانت المادة نفسها باسم آخر فاختر مقابلها؛ وإن كانت مستحدثة فاتركها، فيؤدونها مع صفهم.
      </p>
      <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
        {rows.map((r) => {
          const used = new Set(rows.filter((x) => x.key !== r.key && x.student.stage === r.student.stage && officialKey(x.student) === officialKey(r.student)).map((x) => links[x.key]))
          return (
            <Field key={r.key} label={r.subject.name} hint={`${TERM_LABEL[r.subject.term]}، ${classLabel(s.deptById(r.subject.department_id), r.subject.stage, r.subject.shift)}`}>
              <Select value={links[r.key] ?? ''} disabled={disabled} onChange={(e) => onChange(r.key, e.target.value || undefined)}>
                <option value="">لا مقابل لها: يؤديها الطالب</option>
                {r.options.map((o) => (
                  <option key={o.id} value={o.id} disabled={used.has(o.id)}>
                    {o.name} ({TERM_LABEL[o.term]})
                  </option>
                ))}
              </Select>
            </Field>
          )
        })}
      </div>
    </div>
  )
}

/** أُجّلت دراسته في السنة المنتهية */
const isAway = (p: Pick<RepeaterPlan, 'outcome'>) => p.outcome === 'postponed'
/** لم يعد راسباً ولا مؤجلاً، ومواده ما زالت مثبتة */
const isSettled = (p: Pick<RepeaterPlan, 'outcome'>) => p.outcome !== 'fail' && !isAway(p)

const marksOf = (p: RepeaterPlan, ready: number): { key: string; tone: Tone; shape: ShapeKind; text: string }[] => {
  const changed = p.keep.filter((x) => x.was != null).length
  const fresh = p.keep.length - changed
  const locked = p.keep.length - ready
  const settled = isSettled(p) ? [{ key: 'outcome', tone: 'danger' as const, shape: 'cross' as const, text: `نتيجته الآن: ${OUTCOME_LABEL[p.outcome]}` }] : []
  if (p.empty) return [{ key: 'empty', tone: 'neutral', shape: 'dashed', text: 'لا مواد في صفه بعد' }]
  return [
    ...settled,
    ...(p.broken.length ? [{ key: 'broken', tone: 'danger' as const, shape: 'cross' as const, text: `${p.blocked ? 'لم تعد تبقى له' : 'لم تعد مجتازة'}: ${p.broken.length}` }] : []),
    ...(changed ? [{ key: 'changed', tone: 'warning' as const, shape: 'triangle' as const, text: `تغيّرت بعد التثبيت: ${changed}` }] : []),
    ...(fresh ? [{ key: 'waiting', tone: 'pending' as const, shape: 'diamond' as const, text: locked ? `تنتظر اللجنة: ${locked}` : `تنتظر التثبيت: ${fresh}` }] : []),
    ...(p.kept.length ? [{ key: 'kept', tone: 'success' as const, shape: 'dot' as const, text: `مستوفاة: ${p.kept.length}` }] : []),
    ...(!p.keep.length && !p.kept.length && !p.broken.length ? [{ key: 'none', tone: 'neutral' as const, shape: 'ring' as const, text: p.blocked ? 'لا تبقى له درجات' : 'لا مادة مستوفاة' }] : []),
  ]
}

function Row({
  p,
  ready,
  waitsForUpdate,
  ticked,
  onTick,
  onRelease,
  onRestore,
  busy,
  from,
}: {
  p: RepeaterPlan
  ready: number
  /** عائد من التأجيل، وقاعدة البيانات لم تُحدَّث بعد */
  waitsForUpdate: boolean
  /** null = لا شيء لتثبيته، أو للاطلاع فقط */
  ticked: boolean | null
  onTick: (on: boolean) => void
  onRelease: (() => void) | null
  onRestore: ((x: KeptItem) => void) | null
  busy: boolean
  from: string
}) {
  const s = useSession()
  const [open, setOpen] = useState(false)
  const again = [...p.repeat.map((x) => x.subject), ...p.released.map((x) => x.subject)]
  const pinned = p.kept.length + p.broken.length + p.keep.filter((x) => x.was != null).length
  return (
    <li data-repeater={p.record.id}>
      <div className="flex items-start gap-3 px-5 py-3.5">
        {ticked != null && (
          <label className="flex shrink-0 items-center justify-center max-md:-ms-3 max-md:-my-1.5 max-md:size-11">
            <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)] max-md:mt-0 max-md:size-5" aria-label={`تثبيت مواد ${p.record.full_name}`} checked={ticked} onChange={(e) => onTick(e.target.checked)} />
          </label>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Link to={`/student/${p.record.id}`} className="font-medium text-ink hover:text-primary-text hover:underline">
              {p.record.full_name}
            </Link>
            {marksOf(p, ready).map((m) => (
              <StatusMark key={m.key} tone={m.tone} shape={m.shape}>
                {m.text}
              </StatusMark>
            ))}
          </div>
          <p className="mt-0.5 text-caption text-muted">{classLabel(s.deptById(p.record.department_id), p.record.stage, p.record.shift)}</p>
          <p className="mt-1 text-meta text-ink">
            {isAway(p) && `مؤجل في ${from}. ${p.blocked ? `${p.blocked}، فلا تبقى له درجاته. ` : ''}`}
            {isSettled(p) ? (
              `لم يعد راسباً في ${from}، ومواده ما زالت مثبتة. راجع نتيجته ومرحلته، ثم ألغِ تثبيتها إن لم يكن معيداً.`
            ) : p.empty ? (
              <>
                أضف مواد صفه من الخطة الدراسية، ثم ثبّت له ما اجتازه.{' '}
                <Link to={`/class/${p.record.department_id}/${p.record.stage}/${p.record.shift}?tab=subjects`} className="text-primary-text hover:underline">
                  مواد الصف
                </Link>
              </>
            ) : again.length ? (
              `${isAway(p) ? 'يؤدي' : 'يعيد'} ${subjectsText(again.length)}: ${again.map((x) => x.name).join('، ')}`
            ) : (
              `لا مادة ${isAway(p) ? 'يؤديها' : 'يعيدها'} في صفه الجديد: تأكد من أن مواد الصف كاملة.`
            )}
          </p>
          {waitsForUpdate && <p className="mt-1 text-meta text-warning">ينتظر تثبيتها تحديث قاعدة البيانات.</p>}
        </div>
        {!p.empty && (
          <Button size="sm" variant="ghost" aria-expanded={open} aria-label={`تفاصيل ${p.record.full_name}`} onClick={() => setOpen(!open)} icon={<ChevronDown className={cx('transition-transform duration-[160ms]', open && 'rotate-180')} />}>
            <span className="max-sm:sr-only">التفاصيل</span>
          </Button>
        )}
      </div>
      {open && (
        <div className="grid gap-x-8 gap-y-5 border-t border-line bg-surface-2/50 px-5 py-4 lg:grid-cols-2" data-repeater-details>
          <Group title="تبقى درجتها" empty={p.blocked ? `${p.blocked}.` : 'لم يجتز أي مادة من مواد صفه الجديد.'}>
            {[...p.keep, ...p.kept]
              .sort((a, b) => a.subject.term - b.subject.term || a.subject.sort - b.subject.sort)
              .map((x) => (
                <Line key={x.subject.id} subject={x.subject} mark={fmtNum(x.mark)}>
                  {x.from.name !== x.subject.name && <span>باسم «{x.from.name}» في {from}</span>}
                  {yearLabel(x.year) !== from && <span>اجتازها في {yearLabel(x.year)}</span>}
                  {x.was != null && <span className="text-warning">مثبتة بدرجة {fmtNum(x.was)}، وصُحّحت بعدها</span>}
                  {x.entered && <span className="text-warning">أُدخل له هذه السنة: {x.entered}. يُمسح عند التثبيت</span>}
                  {!canKeepIn(s.profile, x.subject) && <span>قائمتها مرسلة أو معتمدة: يثبّتها أعضاء اللجنة أو الإدارة</span>}
                </Line>
              ))}
            {p.broken.map((x) => (
              <Line key={x.id} subject={x} mark="—">
                <span className="text-danger">{p.blocked ? 'لم تعد تبقى له' : `لم تعد مجتازة في ${from}`}. ألغِ تثبيتها، أو راجع درجاته هناك</span>
              </Line>
            ))}
          </Group>
          <Group title={`${isAway(p) ? 'يؤديها' : 'يعيدها'} بكل درجاتها`} empty="لا شيء.">
            {p.repeat.map((x) => (
              <Line key={x.subject.id} subject={x.subject} mark={x.mark || '—'}>
                {x.unmatched && <span>لا مقابل لها بالاسم في {from}</span>}
              </Line>
            ))}
            {p.released.map((x) => (
              <Line key={x.subject.id} subject={x.subject} mark={fmtNum(x.mark)}>
                <span>كانت مثبتة وأُلغي تثبيتها</span>
                {onRestore && canKeepIn(s.profile, x.subject) && (
                  <button type="button" disabled={busy} className="text-primary-text hover:underline" onClick={() => onRestore(x)}>
                    تثبيتها من جديد
                  </button>
                )}
              </Line>
            ))}
          </Group>
          {onRelease && pinned > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
              <p className="text-meta text-muted">إن كان عليه أن يعيد مادة مستوفاة فألغِ تثبيتها، فتُدخل له درجاتها مع صفه.</p>
              <Button size="sm" variant="danger-soft" icon={<RotateCcw />} disabled={busy} onClick={onRelease} data-release>
                إلغاء تثبيت مواد
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function Group({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  const n = children.flat().length
  return (
    <section>
      <h4 className="flex items-baseline justify-between gap-3 border-b border-line-strong pb-1.5 text-meta font-semibold text-ink">
        <span>
          {title} <span className="font-normal text-muted tabular-nums">({n})</span>
        </span>
        {n > 0 && <span className="text-caption font-normal text-muted">درجته السابقة</span>}
      </h4>
      {n > 0 ? <ul className="divide-y divide-line">{children}</ul> : <p className="py-2 text-meta text-muted">{empty}</p>}
    </section>
  )
}

function Line({ subject, mark, children }: { subject: Subject; mark: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <span className="text-body text-ink">{subject.name}</span> <span className="text-caption text-muted">({TERM_LABEL[subject.term]})</span>
        <div className="flex flex-wrap gap-x-3 text-caption text-muted">{children}</div>
      </div>
      <span className="shrink-0 font-medium text-ink tabular-nums">{mark}</span>
    </li>
  )
}

/** ما سيتغيّر، قبل التأكيد: خصوصاً ما يُمسح مما أُدخل هذه السنة */
function Summary({ list, from, to }: { list: (Repeater & { keep: KeptItem[] })[]; from: string; to: string }) {
  const entered = list.flatMap((p) => p.keep.filter((x) => x.entered).map((x) => ({ key: `${p.record.id}|${x.subject.id}`, text: `${p.record.full_name}، ${x.subject.name}: ${x.entered}` })))
  return (
    <div className="space-y-3">
      <ul className="max-h-52 divide-y divide-line overflow-y-auto rounded-lg border border-line" data-keep-summary>
        {list.map((p) => (
          <li key={p.record.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
            <span className="font-medium text-ink">{p.record.full_name}</span>
            <span className="shrink-0 text-meta">{subjectsText(p.keep.length)}</span>
          </li>
        ))}
      </ul>
      <p>
        تُكتب درجاتها كما هي في {from} في سجلهم في {to}، ولا يُدخل لهم فيها سعي ولا امتحان.
      </p>
      {entered.length > 0 && (
        <Callout tone="warning" title="يُمسح ما أُدخل لهم فيها هذه السنة">
          <ul className="list-disc space-y-0.5 ps-5" data-keep-entered={entered.length}>
            {entered.slice(0, 8).map((x) => (
              <li key={x.key}>{x.text}</li>
            ))}
            {entered.length > 8 && <li>و{entered.length - 8} غيرها</li>}
          </ul>
          <p className="mt-1 text-meta text-muted">تبقى قيمته في سجل العمليات.</p>
        </Callout>
      )}
    </div>
  )
}

function ReleaseDialog({ p, onClose, onDone }: { p: RepeaterPlan; onClose: () => void; onDone: (n: number) => Promise<unknown> }) {
  const s = useSession()
  const list = [...p.broken.map((subject) => ({ subject, mark: null as number | null })), ...[...p.keep.filter((x) => x.was != null).map((x) => ({ subject: x.subject, mark: x.was })), ...p.kept].map((x) => ({ subject: x.subject, mark: x.mark }))]
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(p.broken.filter((x) => canKeepIn(s.profile, x)).map((x) => x.id)))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const n = await backend.releaseKept([...picked].map((subject_id) => ({ student_id: p.record.id, subject_id })), reason)
      await onDone(n)
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title="إلغاء تثبيت مواد مستوفاة"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            رجوع
          </Button>
          <Button variant="danger" icon={<RotateCcw />} loading={busy} disabled={!picked.size || !reason.trim()} onClick={() => void submit()} data-release-confirm>
            {picked.size ? `إلغاء تثبيت ${ofSubjects(picked.size)}` : 'إلغاء التثبيت'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-body text-muted">
          <b className="font-semibold text-ink">{p.record.full_name}</b>: اختر ما عليه أن يعيده. تعود المادة فارغة، ويُدخل سعيها وامتحانها مع صفه.
        </p>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {list.map(({ subject, mark }) => {
            const may = canKeepIn(s.profile, subject)
            return (
              <li key={subject.id}>
                <label className={cx('flex items-center gap-3 px-3 py-2 max-sm:min-h-11', may ? 'cursor-pointer' : 'opacity-55')}>
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-[var(--primary)]"
                    disabled={!may}
                    checked={picked.has(subject.id)}
                    onChange={(e) =>
                      setPicked((old) => {
                        const next = new Set(old)
                        if (e.target.checked) next.add(subject.id)
                        else next.delete(subject.id)
                        return next
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 text-body text-ink">
                    {subject.name}
                    {!may && <span className="block text-caption text-muted">قائمتها مرسلة أو معتمدة: يلغي تثبيتها أعضاء اللجنة أو الإدارة</span>}
                  </span>
                  <span className="text-meta text-muted tabular-nums">{mark == null ? 'لم تعد مجتازة' : fmtNum(mark)}</span>
                </label>
              </li>
            )
          })}
        </ul>
        <Field label="السبب" hint="يُحفظ في سجل العمليات">
          <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: ثُبّتت بمقابل خاطئ" />
        </Field>
        {error && (
          <div role="alert">
            <Callout tone="danger">{withYears(error)}</Callout>
          </div>
        )}
      </div>
    </Modal>
  )
}
