import { ArrowLeft, Check, ChevronDown, Pencil, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Move, PlanClass, PlanItem, PlanOutcome, PlanState } from '../../app/promotion'
import { classLabel, studentsText, withYears } from '../../lib/format'
import { OUTCOME_LABEL, SHIFT_LONG, stageLabel } from '../../lib/labels'
import type { Department, Student } from '../../lib/types'
import { Button, Card, CardHeader, RESULT_MARK, StatusMark, buttonClass, cx, type ShapeKind, type Tone } from '../ui'

type MarkStyle = { tone: Tone; shape: ShapeKind }

const OUTCOME_MARK: Record<PlanOutcome, MarkStyle> = {
  pass: RESULT_MARK.pass,
  carry: RESULT_MARK.pass_carry,
  fail: RESULT_MARK.fail,
  open: RESULT_MARK.incomplete,
  postponed: { tone: 'warning', shape: 'triangle' },
  withdrawn: { tone: 'danger', shape: 'cross' },
}

/** ترتيب المجموعات في الصف: ما يحتاج إلى عمل أولاً */
const STATE_ORDER: PlanState[] = ['ask', 'conflict', 'next', 'stay', 'open', 'done', 'withdrawn', 'registered']
const STATE_MARK: Record<PlanState, MarkStyle & { label: (c: PlanClass) => string; hint?: string }> = {
  next: { tone: 'success', shape: 'dot', label: (c) => `إلى ${stageLabel(c.stage + 1)}` },
  stay: { tone: 'danger', shape: 'cross', label: (c) => `يبقون في ${stageLabel(c.stage)}` },
  ask: { tone: 'pending', shape: 'diamond', label: () => 'ينتظرون قراراً', hint: 'القرار في القائمة أعلى الصفحة' },
  conflict: { tone: 'warning', shape: 'triangle', label: () => 'مرحلتهم تخالف نتيجتهم', hint: 'التصحيح في القائمة أعلى الصفحة' },
  open: { tone: 'neutral', shape: 'dashed', label: () => 'لم تُحسم نتائجهم', hint: 'لا يُرحَّلون حتى تُعتمد نتائجهم' },
  done: { tone: 'info', shape: 'square', label: () => 'أنهوا مراحلهم' },
  withdrawn: { tone: 'neutral', shape: 'cross', label: () => 'منسحبون' },
  registered: { tone: 'info', shape: 'ring', label: () => 'مسجلون في السنة الجديدة' },
}

function Outcome({ x }: { x: PlanItem }) {
  return (
    <StatusMark {...OUTCOME_MARK[x.outcome]}>
      {OUTCOME_LABEL[x.outcome]}
    </StatusMark>
  )
}

const StudentLink = ({ st }: { st: Student }) => (
  <Link to={`/student/${st.id}`} className="font-medium text-ink hover:text-primary-text hover:underline">
    {st.full_name}
  </Link>
)

const moveText = (x: PlanItem, m: Move) =>
  m === 'next' ? `ينتقل إلى ${stageLabel(x.student.stage + 1)}` : x.outcome === 'postponed' ? `يُسجَّل في ${stageLabel(x.student.stage)}` : `يبقى في ${stageLabel(x.student.stage)}`

const SHORT = 12

/** قائمة طويلة تُعرض أوائلها، والبقية بزر */
function useShortList<T>(list: T[]) {
  const [all, setAll] = useState(false)
  const rest = all ? 0 : list.length - SHORT
  return {
    shown: rest > 0 ? list.slice(0, SHORT) : list,
    more: rest > 0 && (
      <div className="border-t border-line px-5 py-3 text-center">
        <Button size="sm" onClick={() => setAll(true)}>
          عرض {rest} غيرهم
        </Button>
      </div>
    ),
  }
}

/** من لا تحسمهم القواعد: لكل طالب سببه وما يجوز له، بلا اختيار مسبق (CLAUDE.md القسم 3-د، البند 2) */
export function AskList({
  items,
  deptById,
  choiceOf,
  onChoose,
  onRename,
}: {
  items: PlanItem[]
  deptById: (id: string) => Department | undefined
  choiceOf: (x: PlanItem) => Move | undefined
  /** null = للاطلاع فقط */
  onChoose: ((x: PlanItem, m: Move | undefined) => void) | null
  onRename: (st: Student) => void
}) {
  const { shown, more } = useShortList(items)
  if (!items.length) return null
  return (
    <Card data-promotion-ask={items.length}>
      <CardHeader
        title={`ينتظرون قراراً (${items.length})`}
        subtitle={onChoose ? 'لا تحسمهم القواعد. من لا تختار له شيئاً لا يُرحَّل الآن، ويبقى في هذه القائمة.' : 'لا تحسمهم القواعد، فيقرر لكل منهم من ينفّذ الترحيل.'}
      />
      <ul className="divide-y divide-line">
        {shown.map((x) => {
          const chosen = choiceOf(x)
          return (
            <li key={x.student.id} className="grid gap-x-6 gap-y-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center" data-ask={x.student.id}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <StudentLink st={x.student} />
                  <Outcome x={x} />
                </div>
                <p className="mt-0.5 text-caption text-muted">{classLabel(deptById(x.student.department_id), x.student.stage, x.student.shift)}</p>
                <ul className="mt-1.5 space-y-1 text-meta text-ink">
                  {x.reasons.map((r) => (
                    <li key={r}>{withYears(r)}</li>
                  ))}
                  {x.notes.map((r) => (
                    <li key={r} className="text-muted">
                      {withYears(r)}
                    </li>
                  ))}
                </ul>
                {x.similar.length > 0 && (
                  <p className="mt-1.5 text-meta text-muted">
                    {onChoose && 'إن كان الطالب نفسه فهو مسجل: اتركه بلا اختيار، ووحّد الاسم في السجلين ليُعرف. '}السجل في السنة الجديدة:{' '}
                    {x.similar.map((o, i) => (
                      <span key={o.id}>
                        {i > 0 && '، '}
                        <Link to={`/student/${o.id}`} className="text-primary-text hover:underline">
                          {o.full_name}
                        </Link>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              {onChoose && (
                <div className="flex flex-wrap gap-2 lg:justify-end" role="group" aria-label={`قرار ${x.student.full_name}`}>
                  {x.moves.map((m) => (
                    <button key={m} type="button" aria-pressed={chosen === m} data-move={m} onClick={() => onChoose(x, chosen === m ? undefined : m)} className={buttonClass(chosen === m ? 'primary' : 'secondary', 'sm')}>
                      {chosen === m && <Check />}
                      {moveText(x, m)}
                    </button>
                  ))}
                  {(!x.moves.length || x.similar.length > 0) && (
                    <Button size="sm" variant={x.moves.length ? 'ghost' : 'secondary'} icon={<Pencil />} onClick={() => onRename(x.student)}>
                      تعديل الاسم
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {more}
    </Card>
  )
}

/** مسجلون في السنة الجديدة في مرحلة تخالف نتيجتهم: يُعرضون للتصحيح ولا يُغيَّرون آلياً (T64) */
export function ConflictList({ items, deptById, target }: { items: PlanItem[]; deptById: (id: string) => Department | undefined; target: string }) {
  const { shown, more } = useShortList(items)
  if (!items.length) return null
  return (
    <Card data-promotion-conflicts={items.length}>
      <CardHeader title={`مرحلتهم تخالف نتيجتهم (${items.length})`} subtitle={`مسجلون في ${target} من قبل، ولا يغيّر النظام سجلاً موجوداً`} />
      <p className="border-b border-line px-5 py-3 text-meta text-muted">
        إن كان التسجيل خطأً يُحذف الطالب من قائمة صفه في {target}، ثم يُرحَّل من هذه الصفحة إلى مرحلته الصحيحة. وإن كانت نتيجته هي الخطأ تُصحَّح درجته.
      </p>
      <ul className="divide-y divide-line">
        {shown.map((x) => (
          <li key={x.student.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3.5" data-conflict={x.student.id}>
            <div className="min-w-0 flex-1 basis-64">
              <StudentLink st={x.student} />
              <p className="text-caption text-muted">{classLabel(deptById(x.student.department_id), x.student.stage, x.student.shift)}</p>
              <p className="mt-1 text-meta text-ink">{withYears(x.reasons.join('، '))}</p>
              {x.notes.length > 0 && <p className="text-meta text-muted">{withYears(x.notes.join('، '))}</p>}
            </div>
            {x.record && (
              <Link to={`/class/${x.record.department_id}/${x.record.stage}/${x.record.shift}?tab=students`} className={buttonClass('secondary', 'sm')}>
                <ArrowLeft /> قائمة صفه الحالي
              </Link>
            )}
          </li>
        ))}
      </ul>
      {more}
    </Card>
  )
}

interface ClassListProps {
  classes: PlanClass[]
  /** null = للاطلاع فقط */
  unticked: ReadonlySet<string>
  onTick: ((ids: string[], on: boolean) => void) | null
  onUndo: ((c: PlanClass) => void) | null
  busy: boolean
}

/** صفوف السنة المنتهية مجموعةً بأقسامها: ما يصير إليه كل صف، وأسماء طلبته عند فتحه */
export function ClassList({ classes, ...rest }: ClassListProps) {
  const departments = [...new Map(classes.map((c) => [c.department.id, c.department])).values()]
  return (
    <>
      {departments.map((d) => {
        const mine = classes.filter((c) => c.department.id === d.id)
        return (
          <Card key={d.id}>
            <CardHeader title={`قسم ${d.name}`} subtitle={studentsText(mine.reduce((n, c) => n + c.items.length, 0))} />
            <ul className="divide-y divide-line">
              {mine.map((c) => (
                <ClassRow key={c.key} c={c} {...rest} />
              ))}
            </ul>
          </Card>
        )
      })}
    </>
  )
}

function ClassRow({ c, unticked, onTick, onUndo, busy }: Omit<ClassListProps, 'classes'> & { c: PlanClass }) {
  const [open, setOpen] = useState(false)
  const groups = STATE_ORDER.map((state) => ({ state, list: c.items.filter((x) => x.state === state) })).filter((g) => g.list.length > 0)
  const promoted = c.items.filter((x) => x.promoted).length
  return (
    <li data-promotion-class={c.key}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-5 py-3.5 text-start transition-colors duration-[120ms] hover:bg-surface-2/50">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
          <span className="min-w-52 flex-1">
            <span className="block font-medium text-ink">
              {stageLabel(c.stage)} — {SHIFT_LONG[c.shift]}
            </span>
            <span className="block text-caption text-muted">{studentsText(c.items.length)}</span>
          </span>
          <span className="flex flex-wrap gap-1.5">
            {groups.map(({ state, list }) => (
              <StatusMark key={state} tone={STATE_MARK[state].tone} shape={STATE_MARK[state].shape}>
                {STATE_MARK[state].label(c)} <b className="font-semibold tabular-nums">{list.length}</b>
              </StatusMark>
            ))}
          </span>
        </span>
        <ChevronDown className={cx('size-4 shrink-0 text-muted transition-transform duration-[160ms]', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="border-t border-line">
          {groups.map(({ state, list }) => (
            <StateGroup key={state} c={c} state={state} list={list} unticked={unticked} onTick={state === 'next' || state === 'stay' ? onTick : null} />
          ))}
          {onUndo && promoted > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
              <p className="text-meta text-muted">رُحّل من هذا الصف {studentsText(promoted)}. يمكن التراجع ما لم تُدخل درجة لأحدهم في السنة الجديدة.</p>
              <Button size="sm" variant="danger-soft" icon={<RotateCcw />} disabled={busy} onClick={() => onUndo(c)} data-undo>
                تراجع عن ترحيل الصف
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function StateGroup({ c, state, list, unticked, onTick }: { c: PlanClass; state: PlanState; list: PlanItem[]; unticked: ReadonlySet<string>; onTick: ClassListProps['onTick'] }) {
  const ids = list.map((x) => x.student.id)
  const on = ids.filter((id) => !unticked.has(id)).length
  const { label, hint } = STATE_MARK[state]
  return (
    <section data-state={state}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface-2/50 px-5 py-2">
        {onTick && (
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)] max-md:size-5"
            aria-label={`اختيار الكل: ${label(c)}`}
            checked={on === ids.length}
            ref={(el) => {
              if (el) el.indeterminate = on > 0 && on < ids.length
            }}
            onChange={(e) => onTick(ids, e.target.checked)}
          />
        )}
        <h4 className="text-meta font-semibold text-ink">
          {label(c)} <span className="font-normal text-muted tabular-nums">({onTick && on < ids.length ? `${on} من ${ids.length}` : ids.length})</span>
        </h4>
        {hint && <span className="text-caption text-muted">{hint}</span>}
      </div>
      <ul className="divide-y divide-line border-b border-line last:border-b-0">
        {list.map((x) => {
          const off = !!onTick && unticked.has(x.student.id)
          const details = [...(state === 'registered' && x.record?.department_id === x.student.department_id ? [stageLabel(x.record.stage)] : []), ...x.reasons, ...x.notes]
          return (
            <li key={x.student.id} className={cx('flex items-start gap-3 px-5 py-2', off && 'opacity-55')}>
              {onTick && (
                <label className="flex shrink-0 items-center justify-center max-md:-ms-3 max-md:-my-1 max-md:size-11">
                  <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)] max-md:mt-0 max-md:size-5" aria-label={`ترحيل ${x.student.full_name}`} checked={!off} onChange={(e) => onTick([x.student.id], e.target.checked)} />
                </label>
              )}
              <div className="min-w-0 flex-1 max-md:py-1">
                <StudentLink st={x.record ?? x.student} />
                {details.length > 0 && <p className="text-caption text-muted">{withYears(details.join('، '))}</p>}
              </div>
              <span className="shrink-0 max-md:py-1">
                <Outcome x={x} />
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
