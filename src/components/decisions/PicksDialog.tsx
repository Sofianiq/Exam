import { useMemo, useState } from 'react'
import { buildDecisionBoard, type BoardInput, type DecisionRow } from '../../app/decisions'
import { RESULT_SHORT, TERM_LABEL } from '../../lib/labels'
import { Button, Modal, ProgressBar, RESULT_MARK, StatusMark, cx } from '../ui'

/** اختيار المواد التي تُضاف إليها درجات القرار لطالب واحد، ضمن حده: لمن ترى اللجنة أن غير التوزيع المقترح أنفع له */
export function PicksDialog({ row, input, onApply, onReset, onClose }: { row: DecisionRow; input: BoardInput; onApply: (ids: Set<string>) => void; onReset: () => void; onClose: () => void }) {
  const [on, setOn] = useState(() => new Set(row.lines.map((x) => x.subject.id)))
  // ما يمكن اختياره: المقترح، وما لم يسعه الحد
  const options = useMemo(
    () => [...row.lines.map((x) => ({ subject: x.subject, before: x.before, need: x.marks })), ...row.rest.flatMap((x) => (x.need.need != null ? [{ subject: x.subject, before: x.need.before!, need: x.need.need }] : []))].sort((a, b) => a.need - b.need),
    [row],
  )
  const blocked = row.rest.filter((x) => x.need.need == null)
  const left = input.decision.basis === 'student' ? row.cap - row.usedBefore : row.cap
  const used = options.reduce((a, x) => a + (on.has(x.subject.id) ? x.need : 0), 0)
  const one = useMemo(() => ({ ...input, students: [row.student], grades: input.grades.filter((g) => g.student_id === row.student.id) }), [input, row.student])
  const result = useMemo(() => buildDecisionBoard({ ...one, decision: { ...one.decision, only_change: false } }, new Map([[row.student.id, on]])).candidates[0]?.to ?? row.from, [one, on, row])
  const fits = (need: number) => (input.decision.basis === 'student' ? used + need <= left : need <= left)

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={
        <>
          توزيع درجات القرار
          <span className="mt-0.5 block text-meta font-normal text-muted">{row.student.full_name}</span>
        </>
      }
      footer={
        <>
          <Button variant="ghost" className="me-auto" onClick={() => (onReset(), onClose())}>
            التوزيع المقترح
          </Button>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" onClick={() => (onApply(on), onClose())}>
            تطبيق
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-picks-dialog>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {options.map((x) => {
            const checked = on.has(x.subject.id)
            const disabled = !checked && !fits(x.need)
            return (
              <li key={x.subject.id}>
                <label className={cx('flex items-center gap-3 px-4 py-2.5 max-sm:min-h-11', disabled ? 'opacity-55' : 'cursor-pointer hover:bg-surface-2/60')}>
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={checked}
                    disabled={disabled}
                    onChange={(e) => {
                      const next = new Set(on)
                      if (e.target.checked) next.add(x.subject.id)
                      else next.delete(x.subject.id)
                      setOn(next)
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    {x.subject.name} <span className="text-caption text-muted">{TERM_LABEL[x.subject.term]}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {x.before}{' '}
                    <bdi dir="ltr" className="ms-1 font-semibold text-success">
                      +{x.need}
                    </bdi>
                  </span>
                </label>
              </li>
            )
          })}
          {blocked.map((x) => (
            <li key={x.subject.id} className="flex items-center gap-3 px-4 py-2.5 text-muted">
              <span className="min-w-0 flex-1">{x.subject.name}</span>
              <span className="text-meta">{x.text}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="w-48">
            <div className="text-meta text-muted">
              المستخدم <b className="text-lead font-semibold text-ink tabular-nums">{used + row.usedBefore}</b>
              {input.decision.basis === 'student' && ` من ${row.cap}`}
            </div>
            {input.decision.basis === 'student' && <ProgressBar value={(used + row.usedBefore) / row.cap} className="mt-1" />}
          </div>
          <div className="flex items-center gap-2 text-meta text-muted">
            النتيجة المتوقعة
            <StatusMark tone={RESULT_MARK[result.status].tone} shape={RESULT_MARK[result.status].shape}>
              {RESULT_SHORT[result.status]}
            </StatusMark>
          </div>
        </div>
      </div>
    </Modal>
  )
}
