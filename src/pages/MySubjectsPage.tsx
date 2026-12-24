import { BookOpen, Building2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useCourseworkDone, useProgress, useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { SubjectCard } from '../components/SubjectCard'
import { LoadError, failedQueries } from '../components/LoadError'
import { Card, EmptyState, LoadingBlock, PageHeader, Segmented } from '../components/ui'
import { yearLabel } from '../lib/format'
import { TERM_LABEL } from '../lib/labels'

export function MySubjectsPage() {
  const s = useSession()
  const [term, setTerm] = useState<0 | 1 | 2>(0)
  const subjectsQ = useSubjects({ year_id: s.yearId, teacher_id: s.profile.id })
  const progressQ = useProgress(s.yearId)
  const pmap = useMemo(() => new Map(progressQ.data?.map((p) => [p.subject_id, p])), [progressQ.data])
  const all = useMemo(() => subjectsQ.data ?? [], [subjectsQ.data])
  // التدريسي: مهمته السعي فتظهر حالة سعي كل مادة واكتماله
  const teacher = s.profile.role === 'teacher'
  const cwDone = useCourseworkDone(all, teacher)
  const list = all.filter((x) => !term || x.term === term)

  return (
    <div>
      <PageHeader
        title="موادي الدراسية"
        subtitle={`المواد المسندة إليك في السنة الدراسية ${yearLabel(s.year?.label)}`}
        actions={
          <Segmented
            value={term}
            onChange={setTerm}
            options={[
              { value: 0, label: 'الكل' },
              { value: 1, label: TERM_LABEL[1] },
              { value: 2, label: TERM_LABEL[2] },
            ]}
          />
        }
      />
      {subjectsQ.isLoading ? (
        <LoadingBlock />
      ) : failedQueries(subjectsQ).length ? (
        <LoadError queries={failedQueries(subjectsQ)} title="تعذر تحميل موادك" />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState icon={<BookOpen />} title="لا توجد مواد" />
        </Card>
      ) : (
        <div className="space-y-7">
          {[...new Set(list.map((x) => x.department_id))].map((d) => (
            <section key={d}>
              {/* التدريسي قد يدرّس في أكثر من قسم: تُجمع المواد حسب القسم */}
              <h2 className="mb-3 flex items-center gap-2 border-t border-line-strong pt-3 text-lead font-semibold text-ink">
                <Building2 className="size-4 text-faint" />
                قسم {s.deptById(d)?.name}
                <span className="text-meta font-normal text-muted tabular-nums">({list.filter((x) => x.department_id === d).length})</span>
              </h2>
              <Card className="divide-y divide-line">
                {list
                  .filter((x) => x.department_id === d)
                  .map((x) => (
                    <SubjectCard key={x.id} subject={x} progress={pmap.get(x.id)} coursework={teacher ? { done: cwDone.get(x.id) ?? 0 } : undefined} />
                  ))}
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
