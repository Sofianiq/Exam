import { Plus, Stamp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { failedQueries, useDecisions, useGrades, useInvalidate, useSubjects, useYearStudents } from '../app/queries'
import { useSession } from '../app/session'
import { DecisionDialog, type YearData } from '../components/decisions/DecisionDialog'
import { DecisionWorkspace } from '../components/decisions/DecisionWorkspace'
import { LoadError } from '../components/LoadError'
import { Button, Callout, Card, EmptyState, LoadingBlock, PageHeader, StatusMark, cx } from '../components/ui'
import { decisionTitle, hasLetter, letterText } from '../lib/decisions'
import { studentsText, yearLabel } from '../lib/format'
import { canApproveDecisions, canPrepareDecisions, canViewAll } from '../lib/perm'
import type { DecisionBook, MarkDecision } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/**
 * درجات القرار (CLAUDE.md القسم 3-ج): لكل كتاب رسمي سجل بشروطه، ويعرض النظام كل من يمكن أن يستفيد منه وكيف تتغير نتيجته.
 * تُعدّ اللجنة قائمة المصادقة، وتعتمدها الإدارة، ويُوثَّق لكل طالب ما استخدمه ودرجة كل مادة قبل القرار.
 */
export function DecisionsPage() {
  const s = useSession()
  if (!canViewAll(s.profile) && s.profile.role !== 'head') return <NotFoundPage />
  return <Decisions key={s.yearId} />
}

function Decisions() {
  const s = useSession()
  const invalidate = useInvalidate()
  const [, setSp] = useSearchParams()
  const [dialog, setDialog] = useState<MarkDecision | 'new' | null>(null)
  const prepare = canPrepareDecisions(s.profile)

  const bookQ = useDecisions(s.yearId)
  const subjectsQ = useSubjects({ year_id: s.yearId })
  const studentsQ = useYearStudents(s.yearId)
  const subjectIds = useMemo(() => (subjectsQ.data ?? []).map((x) => x.id), [subjectsQ.data])
  const gradesQ = useGrades(subjectIds)
  const failed = failedQueries(bookQ, subjectsQ, studentsQ, gradesQ)
  const loading = bookQ.isLoading || subjectsQ.isLoading || studentsQ.isLoading || (subjectIds.length > 0 && gradesQ.isLoading)
  const data = useMemo<YearData | null>(
    () => (loading ? null : { subjects: subjectsQ.data ?? [], students: studentsQ.data ?? [], grades: gradesQ.data ?? [], settings: s.settings, departments: s.departments }),
    [loading, subjectsQ.data, studentsQ.data, gradesQ.data, s.settings, s.departments],
  )
  const outdated = bookQ.data === null
  const book: DecisionBook = bookQ.data ?? { decisions: [], grants: [] }
  const open = (id: string | null) => setSp(id ? { d: id } : {}, { replace: true })
  const add = prepare && !outdated && (
    <Button variant="primary" icon={<Plus />} disabled={loading} onClick={() => setDialog('new')}>
      تسجيل قرار
    </Button>
  )

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="درجات القرار"
          subtitle="تُضاف بكتاب رسمي لإيصال المادة إلى 50. ويُوثَّق لكل طالب كم استخدم من الحد، وفي أي مادة، وكم كانت درجته قبلها."
          actions={book.decisions.length ? add : undefined}
        />
      </div>
      {failed.length ? (
        <LoadError queries={failed} title="تعذر تحميل بيانات القرارات" />
      ) : loading || !data ? (
        <LoadingBlock label="جارٍ تحميل درجات السنة…" />
      ) : outdated ? (
        <Callout tone="warning" title="درجات القرار تنتظر تحديث قاعدة البيانات">
          يشغّل مدير النظام ملف supabase/schema.sql الأحدث في SQL Editor مرة واحدة، ثم تُفتح الصفحة من جديد. بقية النظام يعمل كما هو.
        </Callout>
      ) : !book.decisions.length ? (
        <Card>
          <EmptyState icon={<Stamp />} title={`لا يوجد قرار مسجل في ${yearLabel(s.year?.label)}`} action={add || undefined}>
            عند صدور كتاب بدرجات القرار سجّل هنا عدد درجاته وشروطه وعدد الكتاب وتاريخه، فتظهر أسماء كل من يمكن أن يستفيد منه والمواد التي تنجح.
          </EmptyState>
        </Card>
      ) : (
        <OpenDecision book={book} data={data} onPick={open} onEdit={setDialog} />
      )}
      {dialog && (
        <DecisionDialog
          decision={dialog === 'new' ? null : dialog}
          book={book}
          data={data}
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            void invalidate('decisions', 'audit')
            open(id)
          }}
        />
      )}
    </div>
  )
}

/** القرار المعروض: المختار من الرابط، وإلا ما ينتظر الاعتماد لمن يعتمد، وإلا أحدث قرار */
function OpenDecision({ book, data, onPick, onEdit }: { book: DecisionBook; data: YearData; onPick: (id: string | null) => void; onEdit: (d: MarkDecision) => void }) {
  const s = useSession()
  const [sp] = useSearchParams()
  // يُحدَّد عند فتح الصفحة، فلا ينتقل العرض إلى قرار آخر بعد اعتماد القائمة
  const [first] = useState(() => (canApproveDecisions(s.profile) ? book.decisions.filter((d) => book.grants.some((g) => g.decision_id === d.id && !g.approved_at)).pop()?.id : undefined))
  const current = book.decisions.find((d) => d.id === (sp.get('d') ?? first)) ?? book.decisions[book.decisions.length - 1]
  return (
    <div className="space-y-5">
      {book.decisions.length > 1 && <DecisionPicker book={book} current={current} onPick={onPick} />}
      <DecisionWorkspace key={current.id} decision={current} book={book} data={data} onEdit={() => onEdit(current)} onDeleted={() => onPick(null)} />
    </div>
  )
}

/** قرارات السنة: لكل كتاب بطاقة بما اعتُمد منه وما ينتظر المصادقة */
function DecisionPicker({ book, current, onPick }: { book: DecisionBook; current: MarkDecision; onPick: (id: string) => void }) {
  const count = (d: MarkDecision, approved: boolean) => new Set(book.grants.filter((g) => g.decision_id === d.id && !!g.approved_at === approved).map((g) => g.student_id)).size
  return (
    <div className="no-print grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="group" aria-label="قرارات السنة">
      {book.decisions.map((d) => {
        const on = d.id === current.id
        const [approved, waiting] = [count(d, true), count(d, false)]
        return (
          <button
            key={d.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(d.id)}
            data-decision-pick={d.id}
            className={cx('card px-4 py-3.5 text-start transition-colors duration-[120ms]', on ? 'border-primary! ring-1 ring-primary' : 'hover:border-line-strong!')}
          >
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-lead font-semibold text-ink">{decisionTitle(d)}</span>
              <span className="text-meta text-muted">الدور {d.round === 1 ? 'الأول' : 'الثاني'}</span>
            </span>
            <span className="mt-1 block truncate text-meta text-muted">{hasLetter(d) ? <bdi>{letterText(d)}</bdi> : 'بلا عدد كتاب وتاريخ بعد'}</span>
            <span className="mt-2.5 flex flex-wrap gap-2">
              {approved > 0 && (
                <StatusMark tone="success" shape="dot">
                  اعتُمد لـ {studentsText(approved)}
                </StatusMark>
              )}
              {waiting > 0 && (
                <StatusMark tone="info" shape="half">
                  بانتظار المصادقة {waiting}
                </StatusMark>
              )}
              {!approved && !waiting && (
                <StatusMark tone="neutral" shape="ring">
                  لم يُستخدم بعد
                </StatusMark>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
