import { courseworkComponents, courseworkSum, type CourseworkStats } from '../../lib/coursework'
import { fmtNum } from '../../lib/format'
import { keptNote } from '../../lib/kept'
import { CW_STATUS_LABEL, SPECIAL_LABEL } from '../../lib/labels'
import type { Student, Subject } from '../../lib/types'
import { PrintHeader, PrintSignatures } from '../PrintParts'
import type { ParsedRow } from './useGradeEditor'

/** قائمة السعي المطبوعة (للتدريسي): درجات السعي ومجموعها مع الحالة الخاصة والملاحظات، دون أي شيء من الامتحان النهائي */
export function CourseworkPrint({
  subject,
  students,
  parsed,
  stats,
  teachers,
}: {
  subject: Subject
  students: Student[]
  parsed: Record<string, ParsedRow>
  stats: CourseworkStats
  teachers: string
}) {
  const cw = courseworkComponents(subject)
  const split = cw.length > 1
  return (
    <div className="print-only">
      <PrintHeader
        classKey={subject}
        term={subject.term}
        title={`قائمة السعي الفصلي لمادة: ${subject.name}`}
        extra={
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>التدريسي: {teachers || '—'}</span>
            <span>حالة السعي: {CW_STATUS_LABEL[subject.cw_status]}</span>
            <span>عدد الطلبة: {students.length}</span>
          </div>
        }
      />
      <table className="print-table">
        <thead>
          <tr>
            <th rowSpan={split ? 2 : 1} style={{ width: '5%' }}>
              ت
            </th>
            <th rowSpan={split ? 2 : 1}>اسم الطالب</th>
            {split ? <th colSpan={cw.length + 1}>السعي الفصلي ({subject.coursework_max}%)</th> : <th>السعي الفصلي ({subject.coursework_max})</th>}
            <th rowSpan={split ? 2 : 1} style={{ width: '24%' }}>
              ملاحظات
            </th>
          </tr>
          {split && (
            <tr>
              {cw.map((c) => (
                <th key={c.key}>
                  {c.label.replace('السعي ', '')} ({c.max})
                </th>
              ))}
              <th>المجموع ({subject.coursework_max})</th>
            </tr>
          )}
        </thead>
        <tbody>
          {students.map((st, i) => {
            const v = parsed[st.id]?.values
            return (
              <tr key={st.id}>
                <td>{i + 1}</td>
                <td className="name">
                  {st.full_name}
                  {st.status !== 'active' && ` (${st.status === 'withdrawn' ? 'منسحب' : 'مؤجل'})`}
                </td>
                {split && cw.map((c) => <td key={c.key}>{fmtNum(v?.[c.key] ?? null)}</td>)}
                <td style={{ fontWeight: 700 }}>{fmtNum(courseworkSum(subject, v))}</td>
                <td className="name">{[keptNote({ kept: v?.kept_year ?? undefined }), v?.special ? SPECIAL_LABEL[v.special] : '', v?.note ?? ''].filter(Boolean).join(' — ')}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <table className="print-table" style={{ marginTop: '8px', breakInside: 'avoid' }}>
        <tbody>
          <tr>
            <th>عدد الطلبة</th>
            <td>{stats.count}</td>
            <th>أُدخل سعيهم</th>
            <td>{stats.complete}</td>
            <th>أعلى / أدنى</th>
            <td>{stats.max == null ? '—' : `${fmtNum(stats.max)} / ${fmtNum(stats.min)}`}</td>
            <th>معدل السعي</th>
            <td>{fmtNum(stats.avg)}</td>
          </tr>
        </tbody>
      </table>
      <PrintSignatures labels={['توقيع التدريسي', 'رئيس القسم']} />
    </div>
  )
}
