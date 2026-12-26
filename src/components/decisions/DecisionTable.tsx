import { SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BENEFIT_LABEL, type DecisionBoard, type DecisionRow } from '../../app/decisions'
import type { StudentSummary } from '../../lib/calc'
import { fmtDate, marksText } from '../../lib/format'
import { RESULT_SHORT, TERM_LABEL } from '../../lib/labels'
import type { MarkDecision, Student } from '../../lib/types'
import { StruckGrade } from '../StruckGrade'
import { IconButton, ProgressBar, RESULT_MARK, StatusMark, cx } from '../ui'

export interface Selection {
  has: (id: string) => boolean
  set: (ids: string[], on: boolean) => void
}

const Mark = ({ s }: { s: Pick<StudentSummary, 'status'> }) => (
  <StatusMark tone={RESULT_MARK[s.status].tone} shape={RESULT_MARK[s.status].shape}>
    {RESULT_SHORT[s.status]}
  </StatusMark>
)

/** مواد الطالب: الدرجة السابقة مشطوبة وبجانبها 50 (كما في الماستر شيت)، وما أُضيف */
function Lines({ row }: { row: DecisionRow }) {
  return (
    <ul className="space-y-2" data-lines>
      {row.lines.map((x) => (
        <li key={x.subject.id} className="flex items-center justify-between gap-4">
          <span className="min-w-0">
            {x.subject.name} <span className="text-caption text-muted">{TERM_LABEL[x.subject.term]}</span>
            {x.problem && <span className="block text-caption text-danger">{x.problem}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-2.5 tabular-nums">
            <span className="ms-decided font-semibold!">
              <StruckGrade text={String(x.before)} />
              {x.after}
            </span>
            <bdi dir="ltr" className="w-7 text-end text-meta font-semibold text-success">
              +{x.marks}
            </bdi>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** كم استخدم الطالب من الحد */
function Used({ row, basis }: { row: DecisionRow; basis: MarkDecision['basis'] }) {
  if (basis === 'subject')
    return (
      <>
        <b className="text-lead font-semibold tabular-nums">{row.used}</b>
        <span className="block text-caption text-muted">الحد {row.cap} لكل مادة</span>
      </>
    )
  const total = row.used + row.usedBefore
  return (
    <div className="mx-auto w-28 max-w-full text-start">
      <div className="text-meta text-muted">
        <b className="text-lead font-semibold text-ink tabular-nums">{total}</b> من {row.cap}
      </div>
      <ProgressBar value={total / row.cap} className="mt-1" />
      {row.usedBefore > 0 && <div className="mt-1 text-caption text-muted">منها {marksText(row.usedBefore)} سابقاً</div>}
    </div>
  )
}

function Effect({ row }: { row: DecisionRow }) {
  if (row.benefit === 'open') return <span className="text-meta text-muted">تُعرف النتيجة بعد اكتمال السنة</span>
  return (
    <div data-benefit={row.benefit}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Mark s={row.from} />
        <span aria-hidden="true" className="text-faint">
          ←
        </span>
        <Mark s={row.to} />
      </div>
      <div className="mt-1 text-caption text-muted">
        غير المجتازة: <span className="tabular-nums">{row.from.finalFailed.length}</span> ← <span className="tabular-nums">{row.to.finalFailed.length}</span>
      </div>
    </div>
  )
}

/** جدول الطلبة ومواد كل منهم؛ وعلى الهاتف بطاقة لكل طالب */
export function DecisionTable({
  rows,
  basis,
  selection,
  classText,
  onPick,
  approved,
}: {
  rows: DecisionRow[]
  basis: MarkDecision['basis']
  selection: Selection | null
  classText: (s: Student) => string
  /** تعديل توزيع الدرجات على مواد الطالب (للمرشحين) */
  onPick?: (r: DecisionRow) => void
  approved?: boolean
}) {
  const all = !!selection && rows.every((r) => selection.has(r.student.id))
  const some = !!selection && rows.some((r) => selection.has(r.student.id))
  const box = (r: DecisionRow) =>
    selection && (
      <input type="checkbox" className="size-4 accent-[var(--primary)] max-md:size-5" aria-label={`اختيار ${r.student.full_name}`} checked={selection.has(r.student.id)} onChange={(e) => selection.set([r.student.id], e.target.checked)} />
    )
  const pick = (r: DecisionRow): ReactNode =>
    onPick && (r.lines.length > 1 || r.rest.some((x) => x.need.need != null)) ? (
      <IconButton label={`توزيع الدرجات على مواد ${r.student.full_name}`} onClick={() => onPick(r)}>
        <SlidersHorizontal />
      </IconButton>
    ) : null
  const who = (r: DecisionRow) => (
    <>
      <Link to={`/student/${r.student.id}`} className="font-medium hover:text-primary-text hover:underline">
        {r.student.full_name}
      </Link>
      <div className="text-caption text-muted">{classText(r.student)}</div>
      {approved && r.lines[0]?.grant?.approved_at && (
        <div className="text-caption text-muted">
          اعتمدها {r.lines[0].grant.approved_by_name ?? '—'}، {fmtDate(r.lines[0].grant.approved_at)}
        </div>
      )}
    </>
  )
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="table-base min-w-[900px]" data-decision-table>
          <thead>
            <tr>
              {selection && (
                <th className="w-10 text-center!">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    aria-label="اختيار كل الطلبة المعروضين"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = some && !all
                    }}
                    onChange={(e) => selection.set(rows.map((r) => r.student.id), e.target.checked)}
                  />
                </th>
              )}
              <th className="w-10 text-center!">ت</th>
              <th>الطالب</th>
              <th>المواد، وقبل القرار وبعده</th>
              <th className="text-center!">{basis === 'student' ? 'المستخدم' : 'مجموع الإضافة'}</th>
              <th>أثره في النتيجة السنوية</th>
              {onPick && <th className="w-12" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.student.id} data-decision-row={r.student.id} className={cx(selection && !approved && !selection.has(r.student.id) && 'opacity-55')}>
                {selection && <td className="text-center">{box(r)}</td>}
                <td className="text-center text-muted tabular-nums">{i + 1}</td>
                <td>{who(r)}</td>
                <td className="min-w-80">
                  <Lines row={r} />
                </td>
                <td className="text-center">
                  <Used row={r} basis={basis} />
                </td>
                <td>
                  <Effect row={r} />
                </td>
                {onPick && <td className="text-end">{pick(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((r) => (
          <li key={r.student.id} className="space-y-3 px-4 py-4" data-decision-card={r.student.id}>
            <div className="flex items-start gap-3">
              {selection && <label className="flex size-11 shrink-0 items-center justify-center -ms-2 -mt-2">{box(r)}</label>}
              <div className="min-w-0 flex-1">{who(r)}</div>
              {pick(r)}
            </div>
            <Lines row={r} />
            <div className="flex items-end justify-between gap-4">
              <Effect row={r} />
              <div className="shrink-0">
                <Used row={r} basis={basis} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

/** من لم يجتز مادة أو أكثر ولا يشمله القرار، وسبب كل مادة */
export function ExcludedTable({ rows, classText }: { rows: DecisionBoard['excluded']; classText: (s: Student) => string }) {
  return (
    <ul className="divide-y divide-line" data-excluded>
      {rows.map((r) => (
        <li key={r.student.id} className="grid gap-x-6 gap-y-2 px-5 py-3 md:grid-cols-[minmax(13rem,1fr)_2fr_8.5rem] md:items-center">
          <div className="min-w-0">
            <Link to={`/student/${r.student.id}`} className="font-medium hover:text-primary-text hover:underline">
              {r.student.full_name}
            </Link>
            <div className="text-caption text-muted">{classText(r.student)}</div>
          </div>
          <ul className="space-y-1 text-meta">
            {r.rest.map((x) => (
              <li key={x.subject.id}>
                {x.subject.name}
                {x.need.before != null && <span className="font-semibold tabular-nums"> {x.need.before}</span>}
                <span className="text-muted"> — {x.text}</span>
              </li>
            ))}
          </ul>
          <div>
            <Mark s={r.from} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export const benefitOptions = (rows: DecisionRow[]) => (Object.keys(BENEFIT_LABEL) as DecisionRow['benefit'][]).map((b) => ({ value: b, label: BENEFIT_LABEL[b], n: rows.filter((r) => r.benefit === b).length })).filter((x) => x.n > 0)
