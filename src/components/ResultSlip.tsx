import qrcode from 'qrcode-generator'
import { useMemo, type CSSProperties } from 'react'
import { FONT, fitText, textWidth } from '../app/textFit'
import { overallGrade, type ReportSection, type StudentReport } from '../app/results'
import { gradeRanges, type ResultStatus, type Round1Bar, type RowResult, type StudentSummary } from '../lib/calc'
import { fmtDate, yearLabel as isolatedYear } from '../lib/format'
import { SHIFT_LONG, SPECIAL_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import type { CurriculumItem, Department, Settings, Student, Term } from '../lib/types'
import { cx } from './ui'
import './result-slip.css'

export type ResultScope = Term | 0

export function scopeLabel(scope: ResultScope) {
  return scope === 0 ? 'الفصلان الأول والثاني' : TERM_LABEL[scope]
}

/** رمز التحقق بصيغة مقروءة: XXXX-XXXX-XXXX-XXXX */
export const formatCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

/** رابط صفحة التحقق العامة من النتيجة (يُشفَّر في رمز QR) */
export function verifyUrl(code: string) {
  const base = typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`
  return `${base}#/verify/${code}`
}

type Tone = 'ok' | 'carry' | 'fail' | 'muted'

export interface SlipRow {
  name: string
  units: number | null
  label: string
  note: string
  tone: Tone
}

export interface SlipSection {
  term: Term
  rows: SlipRow[]
  label: string | null
  units: number
}

export interface SlipModel {
  sections: SlipSection[]
  overallLabel: string | null
  units: number
  status: ResultStatus | 'withdrawn' | 'postponed'
  statusText: string
  failedTitle: string
  failed: string[]
  round: string
  /** مواد كان محملاً بها واجتازها في امتحان لاحق، وسنة الامتحان */
  cleared: { names: string[]; year: string } | null
  /** راسب في الدور الأول وسببه: لا دور ثانياً له */
  bar: Round1Bar | null
}

const STATUS_TEXT: Record<ResultStatus, string> = {
  pass: 'ناجح',
  pass_r2: 'ناجح (الدور الثاني)',
  pass_carry: 'ناجح بالتحميل',
  carry: 'مكمل',
  fail: 'راسب',
  incomplete: 'النتيجة غير مكتملة',
  none: 'لم تُرصد النتيجة بعد',
}

/** حالة من كان محملاً بمواد ثم اجتازها كلها (النتيجة المطبوعة وصفحة التحقق وبوابة الطالب) */
export const CLEARED_TEXT = 'ناجح (كان محملاً)'
export const CLEARED_TITLE = 'مواد كان محملاً بها واجتازها'

/** المواد المجتازة بامتحان تحميل وسنة آخرها، من مواد النتيجة */
export function clearedOf(items: { name: string; result: RowResult }[]): SlipModel['cleared'] {
  const list = items.filter((x) => x.result.carried && x.result.finalPassed === true)
  return list.length ? { names: list.map((x) => x.name), year: list.map((x) => x.result.carried!.year).sort().pop()! } : null
}

/** يحوّل تقرير الطالب إلى محتوى ورقة النتيجة (التقديرات فقط، دون الدرجات) — دالة نقية قابلة للاختبار */
export function slipModel(student: Pick<Student, 'status'>, report: StudentReport, scope: ResultScope): SlipModel {
  const secs = report.sections.filter((s) => scope === 0 || s.term === scope)
  const summary: StudentSummary | undefined = scope === 0 ? report.annual : secs[0]?.summary
  const status = summary?.status ?? 'none'
  const rowsOf = (sec: ReportSection): SlipRow[] =>
    sec.items.map(({ subject, result: r }) => {
      let note = '—'
      let tone: Tone = 'muted'
      if (r.finalPassed === true) {
        note = r.carried ? 'ناجح (تحميل)' : r.byDecision ? 'ناجح بقرار' : r.finalRound === 2 ? 'ناجح (د2)' : 'ناجح'
        tone = 'ok'
      } else if (r.finalPassed === false) {
        const pending = r.needsR2 && !r.r2Complete
        // المؤجل بعذر لم يرسب: دوره الثاني يُعد دوراً أول
        note = status === 'pass_carry' ? 'محملة' : pending && r.finalSpecial === 'postponed' ? 'مؤجل' : pending && status !== 'fail' ? 'مكمل' : 'راسب'
        tone = note === 'راسب' ? 'fail' : note === 'مؤجل' ? 'muted' : 'carry'
      }
      return {
        name: subject.name,
        units: subject.units,
        label: r.finalSpecial ? SPECIAL_LABEL[r.finalSpecial] : (r.finalLabel ?? '—'),
        note,
        tone,
      }
    })
  const sections = secs.map((sec) => ({
    term: sec.term,
    rows: rowsOf(sec),
    label: overallGrade(sec.summary),
    units: sec.items.reduce((a, x) => a + (x.subject.units ?? 0), 0),
  }))
  const failed = !summary
    ? []
    : status === 'fail'
      ? summary.finalFailed.length
        ? summary.finalFailed
        : summary.r1Failed
      : status === 'pass_carry'
        ? summary.finalFailed
        : status === 'carry'
          ? summary.pendingR2.length
            ? summary.pendingR2
            : summary.r1Failed
          : []
  const byDecision = (status === 'pass' || status === 'pass_r2') && (summary?.byDecision.length ?? 0) > 0
  // من حُدّثت له درجة تحميل دخل الدور الثاني في سنتها قبل أن يُحمَّل بها
  const anyR2 = secs.some((sec) => sec.items.some((x) => (x.result.carried?.before ?? x.result).finalRound === 2))
  const inactive = student.status === 'withdrawn' || student.status === 'postponed'
  const cleared = inactive ? null : clearedOf(secs.flatMap((sec) => sec.items.map((x) => ({ name: x.subject.name, result: x.result }))))
  return {
    sections,
    overallLabel: inactive ? null : overallGrade(summary),
    units: sections.reduce((a, s) => a + s.units, 0),
    status: inactive ? (student.status as 'withdrawn' | 'postponed') : status,
    statusText: inactive ? (student.status === 'withdrawn' ? 'منسحب' : 'مؤجل') : cleared && status === 'pass_r2' ? CLEARED_TEXT : byDecision ? 'ناجح بقرار' : STATUS_TEXT[status],
    failedTitle: status === 'fail' ? 'المواد الراسب فيها' : status === 'pass_carry' ? 'المواد المحملة' : 'المواد المكمل فيها',
    failed: inactive ? [] : failed,
    round: anyR2 ? 'الأول والثاني' : 'الأول',
    cleared,
    bar: inactive ? null : (summary?.bar ?? null),
  }
}

/** رمز QR بصيغة SVG على أبيض (كحلي في بطاقات البوابة، وزمردي داكن في النتيجة) */
export function QrCode({ value, className, color = '#14284b' }: { value: string; className?: string; color?: string }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    const count = qr.getModuleCount()
    let path = ''
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c},${r}h1v1h-1z`
    return { n: count, d: path }
  }, [value])
  return (
    <svg className={className} viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges" role="img" aria-label="رمز التحقق من النتيجة">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill={color} />
    </svg>
  )
}

export interface SlipProps {
  student: Student
  dept: Department | undefined
  yearLabel: string
  settings: Settings
  report: StudentReport
  scope: ResultScope
  /** وسم النسخة (نسخة الطالب / نسخة القسم) */
  copy?: string
  /** أسماء المواد بالإنكليزية من الخطة الدراسية (englishNames) */
  english?: Map<string, string>
}

const planKey = (term: Term, name: string) => `${term}|${normalizeArabic(name)}`

/** أسماء مواد المرحلة بالإنكليزية من الخطة الدراسية للقسم، بالاسم العربي نفسه والفصل نفسه */
export function englishNames(plan: CurriculumItem[] | undefined, stage: number): Map<string, string> {
  return new Map((plan ?? []).filter((c) => c.stage === stage && c.name_en).map((c) => [planKey(c.term, c.name), c.name_en!]))
}

/**
 * قياسات النتيجة: ارتفاع صف المادة ومقاس خطها من عدد الصفوف، لتملأ النتيجة نصف الورقة دون ازدحام أو فراغ.
 * المتاح للصفوف مقيس على الإطار المطبوع (مليمتر): الفصل الواحد بترويسة وتذييل واسعين، والسنوية (أكثر من 12 صفاً) بمضغوطين.
 * lines = السطور تحت الجدول (المواد المكمل فيها، والملاحظات).
 */
export function slipMetrics(rows: number, lines = 0) {
  const compact = rows > 12
  const room = compact ? 85.5 - lines * 3.7 : 63.6 - lines * 4.6
  const row = Math.max(3.1, Math.min(9.6, Math.floor((room / Math.max(1, rows)) * 100) / 100))
  return { compact, row, font: Math.min(10.6, Math.floor(row * 0.66 * (72 / 25.4) * 10) / 10) }
}

/** الحالات المحسومة التي تُختم نتيجتها بختم «معتمد من اللجنة الامتحانية» */
const SEALED_STATUSES: ReadonlySet<string> = new Set(['pass', 'pass_r2', 'pass_carry', 'carry', 'fail'])

const STATUS_CLASS: Partial<Record<SlipModel['status'], string>> = { pass: 'is-pass', pass_r2: 'is-pass', pass_carry: 'is-pass', carry: 'is-carry', fail: 'is-fail' }

/** ما يحتاج الطالب إلى معرفته عن نتيجته، بنص القواعد (CLAUDE.md القسمان 3 و4) */
export function slipNotes(m: SlipModel, scope: ResultScope): string[] {
  const open = m.sections.reduce((a, s) => a + s.rows.filter((r) => r.tone === 'muted' && r.label === '—').length, 0)
  const out: string[] = []
  if (m.status === 'incomplete' || m.status === 'none') out.push(`نتيجة غير نهائية${open ? `: ${open === 1 ? 'مادة واحدة لم تُعتمد' : open === 2 ? 'مادتان لم تُعتمدا' : `${open} ${open < 11 ? 'مواد' : 'مادة'} لم تُعتمد`} بعد` : ''}.`)
  if (m.bar) out.push(`راسب في الدور الأول ولا يدخل الدور الثاني: ${m.bar === 'absence' ? 'غياب بلا عذر' : 'لم يجتز أكثر من نصف المواد'} (المادة 8 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026).`)
  if (m.status === 'carry') out.push('تُؤدّى المواد المذكورة في امتحان الدور الثاني.')
  if (m.status === 'pass_carry' && scope === 0) out.push('تُؤدّى المواد المحملة في العام الدراسي اللاحق.')
  // نتيجة الفصل وصفية: لا يُفهم منها أنها النتيجة النهائية
  if (scope !== 0 && m.status !== 'withdrawn' && m.status !== 'postponed') out.push('هذه نتيجة فصل واحد؛ والنتيجة النهائية تُحتسب من مواد الفصلين معاً.')
  return out
}

/** عنوان بالعربية وتحته أو بجانبه بالإنكليزية */
const Bi = ({ ar, en }: { ar: string; en: string }) => (
  <>
    <span>{ar}</span> <i dir="ltr">{en}</i>
  </>
)

/** نتيجة الامتحانات النهائية لطالب واحد — نصف ورقة A4 أفقية */
export function ResultSlip({ student, dept, yearLabel, settings, report, scope, copy, english }: SlipProps) {
  const m = slipModel(student, report, scope)
  const groups = m.sections.length > 1
  const rowsCount = m.sections.reduce((a, s) => a + s.rows.length + (groups ? 1 : 0), 0)
  const notes = slipNotes(m, scope)
  const names = m.failed.join('، ')
  // أسطر قائمة المواد بعرض الوثيقة (122 مم) ومقاس خطها
  const listLines = (text: string) => Math.ceil((textWidth(text, FONT.amiri) * (rowsCount > 12 ? 7.8 : 8.8) * (25.4 / 72) * 1.05) / 122)
  const lines = (names ? listLines(`${m.failedTitle}: ${names}`) : 0) + (m.cleared ? listLines(`${CLEARED_TITLE}: ${m.cleared.names.join('، ')} — امتحان 2026 - 2027`) : 0) + notes.length
  const { compact, row, font } = slipMetrics(rowsCount, lines)
  // الأسماء الإنكليزية تظهر حين تُعرف لكل المواد ويتسع لها الصف: لا صف بلغتين وآخر بلغة
  const en = (term: Term, name: string) => english?.get(planKey(term, name))
  const bilingual = row >= 6.5 && m.sections.length > 0 && m.sections.every((sec) => sec.rows.every((r) => en(sec.term, r.name)))
  // الختم الإلكتروني يُطبع على النتيجة المحسومة فقط؛ غير المكتملة يبقى فيها مكان الختم فارغاً
  const sealed = SEALED_STATUSES.has(m.status)
  let n = 0
  return (
    <article className={cx('slip', compact && 'is-compact', bilingual && 'is-bilingual')} style={{ '--row': `${row}mm`, '--fs': `${font}pt` } as CSSProperties} data-result-slip>
      <div className="slip-frame">
        <Frame />
        <div className="slip-ground" aria-hidden>
          <svg viewBox="0 0 200 200">
            <use href="#slip-rosette" />
          </svg>
          <img src="./logo.png" alt="" />
        </div>
        <header className="slip-head">
          <div>
            <span>جمهورية العراق</span>
            <span>وزارة التعليم العالي والبحث العلمي</span>
            <b>{settings.university_name}</b>
            <span className="college">{settings.college_name}</span>
          </div>
          <img src="./logo.png" alt="شعار الجامعة" />
          <div className="en" dir="ltr">
            <span>Republic of Iraq</span>
            <span>Ministry of Higher Education &amp; Scientific Research</span>
            <b>Al-Siraj Private University</b>
            <span className="college">College of Health &amp; Medical Techniques</span>
          </div>
        </header>
        <div className="slip-rule" aria-hidden>
          <Star />
        </div>

        <div className="slip-title">
          <h1>نتيجة الامتحانات النهائية</h1>
          <p className="en" dir="ltr">
            Statement of Final Examination Results
          </p>
          <p className="when">
            {scope === 0 ? 'الفصلان الأول والثاني' : `الفصل الدراسي ${scope === 1 ? 'الأول' : 'الثاني'}`} <Star /> العام الدراسي {yearLabel}
          </p>
        </div>

        <dl className="slip-info">
          <div className="who">
            <div className="name">
              <dt>
                <Bi ar="اسم الطالب" en="Student" />
              </dt>
              <dd style={{ fontSize: `${fitText(student.full_name, student.student_no ? 52 : 97, 1, compact ? 13.5 : 15.5, FONT.amiriBold)}pt` }}>{student.full_name}</dd>
            </div>
            {student.student_no && (
              <div className="no">
                <dt>
                  <Bi ar="الرقم الجامعي" en="ID" />
                </dt>
                <dd dir="ltr">{student.student_no}</dd>
              </div>
            )}
          </div>
          <div className="cells">
            <div>
              <dt>
                <Bi ar="القسم" en="Department" />
              </dt>
              <dd style={{ fontSize: `${fitText(dept?.name ?? '', 42, 1, 9.6, FONT.amiriBold)}pt` }}>{dept?.name}</dd>
            </div>
            <div>
              <dt>
                <Bi ar="المرحلة" en="Stage" />
              </dt>
              <dd>{stageShort(student.stage)}</dd>
            </div>
            <div>
              <dt>
                <Bi ar="الدراسة" en="Study" />
              </dt>
              <dd>{SHIFT_LONG[student.shift].replace('الدراسة ', '')}</dd>
            </div>
            <div>
              <dt>
                <Bi ar="الدور" en="Round" />
              </dt>
              <dd>{m.round}</dd>
            </div>
          </div>
        </dl>

        <table className="slip-table">
          <thead>
            <tr>
              <th className="c-n">ت</th>
              <th className="c-name">
                <Bi ar="المادة الدراسية" en="Course" />
              </th>
              <th className="c-u">
                <Bi ar="الوحدات" en="Units" />
              </th>
              <th className="c-l">
                <Bi ar="التقدير" en="Grade" />
              </th>
              <th className="c-s">
                <Bi ar="النتيجة" en="Result" />
              </th>
            </tr>
          </thead>
          <tbody>
            {m.sections.map((sec) => [
              groups && (
                <tr key={`h${sec.term}`} className="slip-group">
                  <td colSpan={5}>
                    <span>{TERM_LABEL[sec.term]}</span>
                    <span className="meta">
                      التقدير العام: <b>{sec.label ?? '—'}</b> <Star /> الوحدات: <b>{sec.units}</b>
                    </span>
                  </td>
                </tr>
              ),
              ...sec.rows.map((r) => (
                <tr key={`${sec.term}-${r.name}`}>
                  <td className="c-n">{++n}</td>
                  <td className="c-name">
                    <span style={{ fontSize: `${fitText(r.name, 49.5, 1, bilingual ? Math.min(font, Math.floor(row * 13.2) / 10) : font, FONT.amiri)}pt` }}>{r.name}</span>
                    {bilingual && <i dir="ltr">{en(sec.term, r.name)}</i>}
                  </td>
                  <td className="c-u">{r.units ?? '—'}</td>
                  <td className={cx('c-l', r.tone === 'fail' && 'tone-fail')}>{r.label}</td>
                  <td className={`c-s tone-${r.tone}`}>{r.note}</td>
                </tr>
              )),
            ])}
            {m.sections.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">
                  لا توجد مواد مسجلة
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="slip-summary">
          <div className={cx('status', STATUS_CLASS[m.status] ?? 'is-open')}>
            <span className="k">
              <Bi ar={scope === 0 ? 'النتيجة النهائية' : 'نتيجة الفصل'} en={scope === 0 ? 'Final Result' : 'Semester Result'} />
            </span>
            <span className="v">
              <StatusShape status={m.status} />
              {m.status === 'incomplete' ? 'غير مكتملة' : m.statusText}
            </span>
          </div>
          <div>
            <span className="k">
              <Bi ar="التقدير العام" en="Overall Grade" />
            </span>
            <span className="v">{m.overallLabel ?? '—'}</span>
          </div>
          <div>
            <span className="k">
              <Bi ar="مجموع الوحدات" en="Total Units" />
            </span>
            <span className="v">{m.units}</span>
          </div>
        </div>

        <div className="slip-notes">
          {m.failed.length > 0 && (
            <p className={cx('list', m.status === 'fail' ? 'is-fail' : 'is-carry')}>
              <b>{m.failedTitle}:</b> {names}
            </p>
          )}
          {m.cleared && (
            <p className="list is-pass">
              <b>{CLEARED_TITLE}:</b> {m.cleared.names.join('، ')} — امتحان {isolatedYear(m.cleared.year)}
            </p>
          )}
          {notes.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </div>

        <footer className="slip-foot">
          {sealed ? (
            <img src="./seal.png" alt="ختم: معتمد من اللجنة الامتحانية" className="slip-seal" />
          ) : (
            <div className="slip-stamp">
              <span>الختم الرسمي</span>
            </div>
          )}
          <div className="slip-signs">
            <Sign title="رئيس القسم" name={dept?.head_name} />
            <Sign title="رئيس اللجنة الامتحانية" name={settings.committee_head_name} />
            <Sign title="عميد الكلية" name={settings.dean_name} />
          </div>
          <div className="slip-qr">
            <QrCode value={verifyUrl(student.verify_code)} color="#0a2e21" />
            <span>امسح للتحقق</span>
          </div>
        </footer>
        <p className="slip-scale">
          <b>سُلّم التقديرات</b>
          {gradeRanges(settings.grade_scale).map((g) => (
            <span key={g.label}>
              {g.label} {g.from == null ? `دون ${g.to + 1}` : <bdi dir="ltr">{`${g.from}–${g.to}`}</bdi>}
            </span>
          ))}
        </p>
        <div className="slip-meta">
          <span>
            رمز التحقق <b dir="ltr">{formatCode(student.verify_code)}</b>
          </span>
          <span>
            تاريخ الإصدار <bdi>{fmtDate(new Date())}</bdi>
          </span>
          <span className="copy">{copy}</span>
        </div>
      </div>
    </article>
  )
}

function Sign({ title, name }: { title: string; name: string | null | undefined }) {
  return (
    <div className="slip-sign">
      <b>{title}</b>
      <i />
      <span style={{ fontSize: `${fitText(name || ' ', 24.5, 1, 7.8, FONT.amiri)}pt` }}>{name || '\u00a0'}</span>
    </div>
  )
}

/** الحالة بالشكل مع اللون، فتُقرأ في الطباعة بالأسود أيضاً: ناجح دائرة، ناجح بالتحميل نصفها، مكمل مثلث، راسب ×، غير مكتملة حلقة */
function StatusShape({ status }: { status: SlipModel['status'] }) {
  const d =
    status === 'pass' || status === 'pass_r2'
      ? 'M5 1a4 4 0 1 0 0 8a4 4 0 1 0 0-8z'
      : status === 'pass_carry'
        ? 'M5 1a4 4 0 0 1 0 8zM5 1.6a3.4 3.4 0 0 0 0 6.8v.6a4 4 0 0 1 0-8z'
        : status === 'carry'
          ? 'M5 1L9.4 8.8H.6z'
          : status === 'fail'
            ? 'M1.4 2.6L2.6 1.4L5 3.8L7.4 1.4L8.6 2.6L6.2 5L8.6 7.4L7.4 8.6L5 6.2L2.6 8.6L1.4 7.4L3.8 5z'
            : 'M5 1a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM5 2a3 3 0 1 1 0 6a3 3 0 1 1 0-6z'
  return (
    <svg viewBox="0 0 10 10" aria-hidden>
      <path d={d} fill="currentColor" fillRule="evenodd" />
    </svg>
  )
}

/** نجمة ثمانية (مربعان متقاطعان): زخرفة الوثيقة في الزوايا والفواصل */
const starPath = (cx: number, cy: number, r: number) =>
  Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8
    const k = i % 2 ? r * 0.7654 : r
    return `${i ? 'L' : 'M'}${(cx + k * Math.sin(a)).toFixed(2)} ${(cy - k * Math.cos(a)).toFixed(2)}`
  }).join('') + 'z'
const STAR = starPath(5, 5, 5)
const Star = () => (
  <svg className="slip-star" viewBox="0 0 10 10" aria-hidden>
    <path d={STAR} fill="currentColor" />
  </svg>
)

/** قياس الإطار بأعشار المليمتر: نصف الورقة (148.5 × 210) عدا هوامشها */
const FRAME = { w: 1355, h: 1980 }
const MICRO = 'AL-SIRAJ PRIVATE UNIVERSITY · COLLEGE OF HEALTH & MEDICAL TECHNIQUES · EXAMINATION COMMITTEE · '

/**
 * إطار الوثيقة: خط زمردي، وسطر نص دقيق يُقرأ بالتكبير (يضيع عند التصوير فيكشف النسخة)، وخط ذهبي، ونجمة ثمانية في كل زاوية.
 */
function Frame() {
  const { w, h } = FRAME
  const edge = 16
  const corners = [
    [edge, edge],
    [w - edge, edge],
    [edge, h - edge],
    [w - edge, h - edge],
  ]
  const micro = (len: number) => MICRO.repeat(Math.round(len / 620)).replace(/ · $/, '')
  const side = { fontSize: 10.5, textAnchor: 'middle' as const, dominantBaseline: 'central' as const, lengthAdjust: 'spacing' as const }
  return (
    <svg className="slip-border" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <rect x="3" y="3" width={w - 6} height={h - 6} className="l1" />
      <rect x="29" y="29" width={w - 58} height={h - 58} className="l2" />
      <g className="micro" direction="ltr">
        <text x={w / 2} y={edge} textLength={w - 100} {...side}>
          {micro(w)}
        </text>
        <text x={w / 2} y={h - edge} textLength={w - 100} {...side}>
          {micro(w)}
        </text>
        <text transform={`translate(${edge} ${h / 2}) rotate(-90)`} textLength={h - 100} {...side}>
          {micro(h)}
        </text>
        <text transform={`translate(${w - edge} ${h / 2}) rotate(90)`} textLength={h - 100} {...side}>
          {micro(h)}
        </text>
      </g>
      {corners.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <path d={starPath(x, y, 25)} className="s0" />
          <path d={starPath(x, y, 21)} className="s1" />
          <path d={starPath(x, y, 9)} className="s2" />
        </g>
      ))}
    </svg>
  )
}

/** وردة دقيقة خلف الجدول كما في الوثائق المؤمَّنة: تُعرَّف مرة واحدة وتستعملها كل النتائج */
const ROSETTE = [
  { R: 92, r: 13, d: 21 },
  { R: 78, r: 16, d: 25 },
  { R: 63, r: 11, d: 15 },
].map(({ R, r, d }) => {
  const k = (R - r) / r
  let p = ''
  const steps = r * 110
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * r
    p += `${i ? 'L' : 'M'}${(100 + (R - r) * Math.cos(t) + d * Math.cos(k * t)).toFixed(1)} ${(100 + (R - r) * Math.sin(t) - d * Math.sin(k * t)).toFixed(1)}`
  }
  return p
})

/** عرض صفحة النتائج بالبكسل (96 نقطة للبوصة) للمعاينة: A4 أفقية، أو عمودية للورقة الكاملة */
export const slipSheetWidth = (full: boolean) => ((full ? 210 : 297) / 25.4) * 96

/**
 * صفحات النتائج: A4 أفقية في كل منها نتيجتان متجاورتان مع خط قص بينهما.
 * full = ورقة A4 عمودية كاملة لكل نتيجة: التصميم نفسه مكبراً (نصف الورقة وكاملها متشابهان: ‎× √2).
 */
export function ResultSheets({ items, className, full = false }: { items: SlipProps[]; className?: string; full?: boolean }) {
  const pages: SlipProps[][] = []
  const per = full ? 1 : 2
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per))
  return (
    <div className={className}>
      <svg className="slip-defs" aria-hidden>
        <symbol id="slip-rosette" viewBox="0 0 200 200">
          {ROSETTE.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth="0.3" />
          ))}
        </symbol>
      </svg>
      {pages.map((pg, i) => (
        <section key={i} className={cx('slip-sheet', full && 'is-full')}>
          {pg.map((p, j) => (
            <ResultSlip key={`${p.student.id}-${j}`} {...p} />
          ))}
          {!full && pg.length === 1 && <div className="slip slip-empty" />}
        </section>
      ))}
    </div>
  )
}
