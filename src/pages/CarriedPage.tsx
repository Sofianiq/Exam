import { GraduationCap, UsersRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSubjects } from '../app/queries'
import { useSession } from '../app/session'
import { CarriedExams, type CarriedFilter } from '../components/carried/CarriedExams'
import { CarriedList } from '../components/carried/CarriedList'
import { PageHeader, Select, cx } from '../components/ui'
import { yearLabel } from '../lib/format'
import { SHIFT_LABEL, stageShort } from '../lib/labels'
import { canViewAll } from '../lib/perm'
import { NotFoundPage } from './NotFoundPage'

type Tab = 'list' | 'exams'

/**
 * الطلبة المحمّلون: قائمة من حُمّل بمواد في السنة المختارة، وتبويب لإدخال درجات من يؤدي فيها امتحان مادة حُمّل بها في سنة سابقة.
 */
export function CarriedPage() {
  const s = useSession()
  const [sp, setSp] = useSearchParams()
  const isHead = s.profile.role === 'head'
  // القسم غير المختار: القائمة تبدأ بأول قسم، وامتحان التحميل بكل الأقسام (أعداده قليلة)
  const [dept, setDept] = useState<string | null>(isHead ? (s.profile.department_id ?? '') : null)
  const [stage, setStage] = useState(0)
  const [shift, setShift] = useState<CarriedFilter['shift']>('')
  const allowed = canViewAll(s.profile) || isHead
  const sourceYears = s.years.filter((y) => s.year && y.label < s.year.label).sort((a, b) => b.label.localeCompare(a.label))
  const wanted = sp.get('tab')
  const subjectsQ = useSubjects({ year_id: s.yearId }, allowed)
  if (!allowed) return <NotFoundPage />

  // قبل اعتماد أي مادة من الفصل الثاني لا نتيجة سنوية، فقائمة المحملين فارغة حتماً: يُفتح تبويب الامتحان مباشرة
  const auto: Tab = !subjectsQ.data || subjectsQ.data.some((x) => x.term === 2 && x.status === 'approved') ? 'list' : 'exams'

  const tab: Tab = sourceYears.length === 0 ? 'list' : wanted === 'list' || wanted === 'exams' ? wanted : auto
  const filter: CarriedFilter = { dept: dept ?? (tab === 'list' ? (s.departments[0]?.id ?? '') : ''), stage, shift }
  const controls = (stages: number[]): ReactNode => (
    <>
      {!isHead && (
        <Select aria-label="القسم" className="w-auto min-w-44" value={filter.dept} onChange={(e) => (setDept(e.target.value), setStage(0))}>
          <option value="">كل الأقسام</option>
          {s.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      )}
      <Select aria-label="المرحلة" className="w-auto" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
        <option value={0}>كل المراحل</option>
        {stages.map((n) => (
          <option key={n} value={n}>
            المرحلة {stageShort(n)}
          </option>
        ))}
      </Select>
      <Select aria-label="الدراسة" className="w-auto" value={shift} onChange={(e) => setShift(e.target.value as CarriedFilter['shift'])}>
        <option value="">الصباحية والمسائية</option>
        <option value="morning">{SHIFT_LABEL.morning}</option>
        <option value="evening">{SHIFT_LABEL.evening}</option>
      </Select>
    </>
  )
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'list', label: 'قائمة المحملين', icon: <UsersRound className="size-4" /> },
    { id: 'exams', label: 'درجات امتحان التحميل', icon: <GraduationCap className="size-4" /> },
  ]

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="الطلبة المحمّلون"
          subtitle={
            tab === 'list'
              ? `الطلبة «الناجحون بالتحميل» في ${yearLabel(s.year?.label)} والمواد المحمّل بها كل منهم. تُعتمد النتيجة السنوية وحدها، فلا يظهر الطالب قبل اكتمال نتيجته.`
              : `من حُمّل بمادة في سنة سابقة يؤدي امتحانها في ${yearLabel(s.year?.label)}. بعد الاعتماد تحل الدرجة الجديدة محل القديمة في سجله مع علامة «ت».`
          }
        />
        {sourceYears.length > 0 && (
          <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setSp({ tab: t.id }, { replace: true })}
                className={cx(
                  '-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-body font-medium whitespace-nowrap transition max-sm:min-h-11',
                  tab === t.id ? 'border-primary text-primary-text' : 'border-transparent text-muted hover:text-ink',
                )}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === 'exams' && s.year ? <CarriedExams key={s.year.id} examYear={s.year} sourceYears={sourceYears} filter={filter} controls={controls} /> : <CarriedList filter={filter} controls={controls} />}
    </div>
  )
}
