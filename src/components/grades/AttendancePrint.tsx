import type { Student, Subject } from '../../lib/types'
import { PrintHeader, PrintSignatures } from '../PrintParts'

export interface AttendanceSheet {
  subject: Subject
  students: Student[]
  teachers: string
}

export interface AttendanceInfo {
  /** تاريخ الامتحان كما يُطبع (فارغ ← خط للكتابة باليد) */
  date?: string
  /** القاعة الامتحانية */
  hall?: string
}

const blank = (v: string | undefined, width = '110px') =>
  v?.trim() ? <b>{v.trim()}</b> : <span style={{ display: 'inline-block', minWidth: width, borderBottom: '1px dotted #555' }}>&nbsp;</span>

/**
 * قوائم حضور امتحان الدور الثاني: صفحة لكل مادة بأسماء طلبتها وخانة للتوقيع،
 * مع عدد الحاضرين والغائبين وتواقيع مراقب القاعة ومدرّس المادة واللجنة الامتحانية.
 */
export function AttendancePrint({ sheets, info }: { sheets: AttendanceSheet[]; info?: AttendanceInfo }) {
  return (
    <div className="print-only">
      {sheets.map((sh, i) => (
        <section key={sh.subject.id} data-attendance={sh.subject.id} style={{ breakAfter: i < sheets.length - 1 ? 'page' : 'auto' }}>
          <PrintHeader
            classKey={sh.subject}
            term={sh.subject.term}
            title={`قائمة حضور امتحان الدور الثاني — مادة: ${sh.subject.name}`}
            extra={
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px 18px' }}>
                <span>التدريسي: {sh.teachers || '—'}</span>
                <span>عدد الطلبة: {sh.students.length}</span>
                <span>تاريخ الامتحان: {blank(info?.date)}</span>
                <span>القاعة: {blank(info?.hall, '80px')}</span>
              </div>
            }
          />
          <table className="print-table" style={{ fontSize: '11pt' }}>
            <thead>
              <tr>
                <th style={{ width: '6%' }}>ت</th>
                <th>اسم الطالب</th>
                <th style={{ width: '27%' }}>التوقيع</th>
                <th style={{ width: '17%' }}>ملاحظات</th>
              </tr>
            </thead>
            <tbody>
              {sh.students.map((st, k) => (
                <tr key={st.id} style={{ height: '27px' }}>
                  <td>{k + 1}</td>
                  <td className="name">{st.full_name}</td>
                  <td />
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: '10px', fontSize: '11pt' }}>
            <span>عدد الحاضرين: {blank(undefined, '60px')}</span>
            <span>عدد الغائبين: {blank(undefined, '60px')}</span>
          </div>
          <PrintSignatures compact labels={['مراقب القاعة', 'مدرّس المادة', 'رئيس اللجنة الامتحانية']} />
        </section>
      ))}
    </div>
  )
}
