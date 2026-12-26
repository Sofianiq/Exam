import { useState } from 'react'
import { BENEFITS, BENEFIT_LABEL, decisionStats, type DecisionRow } from '../../app/decisions'
import { fmtNum, marksText, studentsText } from '../../lib/format'
import type { MarkDecision, Student } from '../../lib/types'
import { EmptyState, Figures, Segmented, StatusBar, type ShapeKind, type Tone } from '../ui'

type Base = 'approved' | 'proposed' | 'candidates'
const BASE_LABEL: Record<Base, string> = { approved: 'المعتمدون', proposed: 'قائمة المصادقة', candidates: 'المرشحون' }
const EFFECT: Record<(typeof BENEFITS)[number], { tone: Tone; shape: ShapeKind }> = {
  pass: { tone: 'success', shape: 'dot' },
  carry: { tone: 'success', shape: 'half' },
  round2: { tone: 'warning', shape: 'triangle' },
  fewer: { tone: 'info', shape: 'half' },
  open: { tone: 'neutral', shape: 'dashed' },
}

/** إحصاء القرار: كم استفاد وكم استُخدم، ولكل صف ومادة، وكم درجة استخدم كل طالب */
export function DecisionStatsView({ rows, decision, classText }: { rows: Record<Base, DecisionRow[]>; decision: MarkDecision; classText: (s: Student) => string }) {
  const [pick, setPick] = useState<Base | null>(null)
  const base = pick ?? (['approved', 'proposed', 'candidates'] as const).find((b) => rows[b].length > 0) ?? 'candidates'
  const s = decisionStats(rows[base])
  const effects = BENEFITS.filter((b) => s.byBenefit[b] > 0)
  const top = Math.max(1, ...s.byMarks.map((x) => x.students))
  return (
    <div className="space-y-6 px-5 py-5" data-decision-stats={base}>
      <Segmented<Base> size="sm" value={base} onChange={setPick} options={(Object.keys(BASE_LABEL) as Base[]).map((b) => ({ value: b, label: `${BASE_LABEL[b]} (${rows[b].length})` }))} />
      {!s.students ? (
        <EmptyState title="لا أحد في هذه القائمة ضمن النطاق المختار" />
      ) : (
        <>
          <Figures
            cols="grid-cols-2 lg:grid-cols-4"
            items={[
              { label: 'الطلبة', value: s.students },
              { label: base === 'approved' ? 'المواد التي نجحت بالقرار' : 'المواد التي تنجح', value: s.subjects },
              { label: 'الدرجات المستخدمة', value: s.marks },
              { label: 'متوسط ما استخدمه الطالب', value: fmtNum(s.marks / s.students, 1) },
            ]}
          />
          <section>
            <h4 className="mb-3 text-body font-semibold text-ink">الأثر في النتيجة السنوية</h4>
            <StatusBar parts={effects.map((b) => ({ label: BENEFIT_LABEL[b], value: s.byBenefit[b], ...EFFECT[b] }))} />
          </section>
          <section>
            <h4 className="mb-3 text-body font-semibold text-ink">حسب القسم والمرحلة</h4>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="table-base min-w-[560px]">
                <thead>
                  <tr>
                    <th>الصف</th>
                    <th className="text-center!">الطلبة</th>
                    <th className="text-center!">المواد</th>
                    <th className="text-center!">الدرجات</th>
                    {effects.map((b) => (
                      <th key={b} className="text-center!">
                        {BENEFIT_LABEL[b]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.classes.map((c) => (
                    <tr key={c.key}>
                      <td>{classText(c.student)}</td>
                      <td className="text-center tabular-nums">{c.students}</td>
                      <td className="text-center tabular-nums">{c.subjects}</td>
                      <td className="text-center tabular-nums">{c.marks}</td>
                      {effects.map((b) => (
                        <td key={b} className="text-center tabular-nums">
                          {c.byBenefit[b] || <span className="text-faint">—</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <h4 className="mb-3 text-body font-semibold text-ink">كم درجة استخدم كل طالب{decision.basis === 'student' ? '' : ' في مواده'}</h4>
              <ul className="space-y-2">
                {s.byMarks.map((x) => (
                  <li key={x.marks} className="grid grid-cols-[6rem_1fr_5.5rem] items-center gap-3 text-meta">
                    <span className="text-muted">{marksText(x.marks)}</span>
                    <span className="h-3 overflow-hidden rounded-[2px] bg-surface-3">
                      <span className="block h-full bg-primary" style={{ width: `${(x.students / top) * 100}%` }} />
                    </span>
                    <span className="tabular-nums">{studentsText(x.students)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="mb-3 text-body font-semibold text-ink">المواد الأكثر استفادة</h4>
              <ul className="divide-y divide-line text-meta">
                {s.topSubjects.slice(0, 8).map((x, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-4 py-1.5">
                    <span className="min-w-0">
                      {x.name} <span className="block text-caption text-muted">{classText(x.student)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {studentsText(x.students)} <span className="text-muted">({marksText(x.marks)})</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
