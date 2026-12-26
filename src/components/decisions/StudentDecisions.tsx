import { Stamp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDecisions } from '../../app/queries'
import type { StudentReport } from '../../app/results'
import { capOf, decisionTitle, letterText, usedOf } from '../../lib/decisions'
import { fmtDate, fmtNum, marksText } from '../../lib/format'
import { TERM_LABEL } from '../../lib/labels'
import type { Student, Subject } from '../../lib/types'
import { StruckGrade } from '../StruckGrade'
import { Card, CardHeader, ProgressBar, StatusMark } from '../ui'

interface Line {
  subject: Subject
  before: number | null
  marks: number
  after: number | null
}

/**
 * توثيق درجات القرار في صفحة الطالب: لكل كتاب كم استخدم الطالب من حده، وفي أي مادة، وكم كانت درجتها قبله.
 * والدرجات المستوردة من النظام السابق تُذكر بلا كتاب. لا تظهر البطاقة لمن ليست له درجات قرار.
 */
export function StudentDecisions({ student, report }: { student: Student; report: StudentReport }) {
  const q = useDecisions(student.year_id)
  const book = q.data ?? { decisions: [], grants: [] }
  const items = report.sections.flatMap((x) => x.items)
  const at = (id: string) => items.findIndex((x) => x.subject.id === id)
  // بترتيب المواد في الصفحة
  const mine = book.grants.filter((g) => g.student_id === student.id && at(g.subject_id) >= 0).sort((a, b) => at(a.subject_id) - at(b.subject_id))
  const byDecision = book.decisions.flatMap((d) => {
    const grants = mine.filter((g) => g.decision_id === d.id)
    return grants.length ? [{ d, grants }] : []
  })
  const legacy = items.flatMap<Line>(({ subject, result: r }) =>
    r.decision && !mine.some((g) => g.subject_id === subject.id && g.round === r.finalRound && g.approved_at) ? [{ subject, before: r.beforeDecision, marks: r.decision, after: r.finalTotal }] : [],
  )
  // أثناء التحميل لا تُعرض درجة موثّقة كأنها بلا كتاب
  if (q.isLoading || (!byDecision.length && !legacy.length)) return null
  const lines = (list: Line[]) => (
    <ul className="mt-3 divide-y divide-line">
      {list.map((x) => (
        <li key={x.subject.id} className="flex items-center justify-between gap-4 py-2 text-body">
          <span className="min-w-0">
            {x.subject.name} <span className="text-caption text-muted">{TERM_LABEL[x.subject.term]}</span>
          </span>
          <span className="flex shrink-0 items-center gap-3 tabular-nums">
            {x.before != null ? (
              <span className="ms-decided font-semibold!">
                <StruckGrade text={fmtNum(x.before)} />
                {fmtNum(x.after)}
              </span>
            ) : (
              <b className="font-semibold">{fmtNum(x.after)}</b>
            )}
            <bdi dir="ltr" className="w-8 text-end font-semibold text-success">
              +{fmtNum(x.marks)}
            </bdi>
          </span>
        </li>
      ))}
    </ul>
  )
  return (
    <Card data-student-decisions>
      <CardHeader title="درجات القرار" subtitle="ما أُضيف إلى مواد الطالب بكتاب رسمي، ودرجة كل مادة قبله" icon={<Stamp />} />
      <div className="divide-y divide-line">
        {byDecision.map(({ d, grants }) => {
          const cap = capOf(d, book.decisions)
          const used = d.basis === 'student' ? usedOf(d, book.decisions, mine, student.id) : grants.reduce((a, g) => a + g.marks, 0)
          const approved = grants.find((g) => g.approved_at)
          return (
            <section key={d.id} className="px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <Link to={`/decisions?d=${d.id}`} className="font-semibold text-ink hover:text-primary-text hover:underline">
                    {decisionTitle(d)} (الدور {d.round === 1 ? 'الأول' : 'الثاني'})
                  </Link>
                  <p className="mt-0.5 text-meta text-muted">{[d.authority, letterText(d)].filter(Boolean).join(' — ') || 'لم يُسجَّل عدد الكتاب وتاريخه بعد'}</p>
                  <div className="mt-2">
                    {approved ? (
                      <StatusMark tone="success" shape="dot">
                        اعتمدها {approved.approved_by_name ?? '—'}، {fmtDate(approved.approved_at)}
                      </StatusMark>
                    ) : (
                      <StatusMark tone="info" shape="half">
                        بانتظار المصادقة، ولم تُضف إلى الدرجات بعد
                      </StatusMark>
                    )}
                  </div>
                </div>
                <div className="w-44">
                  <p className="text-meta text-muted">
                    استخدم <b className="text-lead font-semibold text-ink tabular-nums">{used}</b> {d.basis === 'student' ? `من ${cap}` : `(الحد ${marksText(cap)} لكل مادة)`}
                  </p>
                  {d.basis === 'student' && <ProgressBar value={used / cap} className="mt-1.5" />}
                </div>
              </div>
              {lines(grants.map((g) => ({ subject: items[at(g.subject_id)].subject, before: g.before, marks: g.marks, after: g.after })))}
            </section>
          )
        })}
        {legacy.length > 0 && (
          <section className="px-5 py-4">
            <p className="font-semibold text-ink">من النظام السابق</p>
            <p className="mt-0.5 text-meta text-muted">نُقلت مع الدرجات، ولم يُسجَّل معها عدد الكتاب وتاريخه.</p>
            {lines(legacy)}
          </section>
        )}
      </div>
    </Card>
  )
}
