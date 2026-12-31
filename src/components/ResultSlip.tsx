import qrcode from 'qrcode-generator'
import { useMemo, type CSSProperties } from 'react'
import { usePrintFonts } from '../app/print'
import { NOTE_LINE, NOTE_SIZE, SLIP_WIDTH, slipFit, type CourseSize } from '../app/slipLayout'
import { FONT, fitText, keepNumber, lineCount } from '../app/textFit'
import { overallGrade, type StudentReport } from '../app/results'
import { type ResultStatus, type Round1Bar, type RowResult, type StudentSummary } from '../lib/calc'
import { counted, fmtDate, yearLabel as isolatedYear } from '../lib/format'
import { KEPT_WORD } from '../lib/kept'
import { SHIFT_LONG, SPECIAL_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import type { CurriculumItem, Department, Settings, Student, Subject, Term } from '../lib/types'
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
function clearedOf(items: { name: string; result: RowResult }[]): SlipModel['cleared'] {
  const list = items.filter((x) => x.result.carried && x.result.finalPassed === true)
  return list.length ? { names: list.map((x) => x.name), year: list.map((x) => x.result.carried!.year).sort().pop()! } : null
}

/** ما تحتاجه الورقة من التقرير: يكفيه تقرير الطالب (الورقة وبوابة الطالب)، ونتيجة صفحة التحقق */
export interface SlipSource {
  sections: { term: Term; items: { subject: Pick<Subject, 'name' | 'units'>; result: RowResult }[]; summary: StudentSummary }[]
  annual: StudentSummary
}

/** يحوّل تقرير الطالب إلى محتوى ورقة النتيجة (التقديرات فقط، دون الدرجات) — دالة نقية قابلة للاختبار */
export function slipModel(student: Pick<Student, 'status'>, report: SlipSource, scope: ResultScope): SlipModel {
  const secs = report.sections.filter((s) => scope === 0 || s.term === scope)
  const summary: StudentSummary | undefined = scope === 0 ? report.annual : secs[0]?.summary
  const status = summary?.status ?? 'none'
  const rowsOf = (sec: SlipSource['sections'][number]): SlipRow[] =>
    sec.items.map(({ subject, result: r }) => {
      let note = '—'
      let tone: Tone = 'muted'
      if (r.finalPassed === true) {
        note = r.kept ? KEPT_WORD : r.carried ? 'ناجح (تحميل)' : r.byDecision ? 'ناجح بقرار' : r.finalRound === 2 ? 'ناجح (د2)' : 'ناجح'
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

/** رمز QR بصيغة SVG على أبيض (كحلي في بطاقات البوابة، وأسود في النتيجة) */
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

/** الحالات المحسومة التي تُختم نتيجتها بختم «معتمد من اللجنة الامتحانية» */
export const SEALED_STATUSES: ReadonlySet<string> = new Set(['pass', 'pass_r2', 'pass_carry', 'carry', 'fail'])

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

const units = (n: number) => counted(n, 'وحدة واحدة', 'وحدتان', 'وحدات', 'وحدة')
/** «في مادتين»: عدد المواد المكمل فيها أو المحمل بها أو الراسب فيها */
const inSubjects = (n: number) => `في ${counted(n, 'مادة واحدة', 'مادتين', 'مواد', 'مادة')}`

/** ما تحت التقدير في عمود الفصل: الوحدات، والنتيجة إن أضافت شيئاً إلى التقدير نفسه («مؤجل») */
const underGrade = (r: SlipRow) => [r.units == null ? null : units(r.units), r.note === '—' || r.note === r.label ? null : r.note].filter(Boolean).join(' · ')

/** ما تُسمى به النتيجة في اللوحة: «مكمل» نتيجة الدور الأول لا نهائية (CLAUDE.md القسم 1)، والمنسحب والمؤجل حالة لا نتيجة */
export function resultTitle(status: SlipModel['status'], scope: ResultScope): string {
  if (status === 'withdrawn' || status === 'postponed') return 'حالة الطالب'
  if (scope !== 0) return 'نتيجة الفصل'
  if (status === 'carry') return 'نتيجة الدور الأول'
  return status === 'incomplete' || status === 'none' ? 'النتيجة السنوية' : 'النتيجة النهائية'
}

/** «ناجح (الدور الثاني)» ← الكلمة الكبيرة وما يوضحها تحتها */
export function statusWords(m: Pick<SlipModel, 'status' | 'statusText'>): [string, string | null] {
  const text = m.status === 'incomplete' ? 'غير مكتملة' : m.statusText
  const parts = /^(.+?) \((.+)\)$/.exec(text)
  return parts ? [parts[1], parts[2]] : [text, null]
}

/** عرض لوحة النتيجة، وما يبقى فيها للكلمة بجانب الشكل (مم) */
const PANEL = { w: 48, text: 35 }

/** نتيجة الامتحانات النهائية لطالب واحد — نصف ورقة A4 أفقية: الاسم والنتيجة أولاً، ثم الفصلان في عمودين متجاورين */
export function ResultSlip({ student, dept, yearLabel, settings, report, scope, copy, english }: SlipProps) {
  const m = slipModel(student, report, scope)
  const two = m.sections.length > 1
  const notes = slipNotes(m, scope)
  // «التخدير 2»: لا ينفرد رقم المادة في سطر
  const list = (all: string[]) => all.map((x) => keepNumber(x)).join('، ')
  const names = list(m.failed)
  const cleared = m.cleared && `${list(m.cleared.names)} — امتحان ${isolatedYear(m.cleared.year)}`
  const linesOf = (text: string) => lineCount(text, SLIP_WIDTH, NOTE_SIZE, FONT.markaziBold)
  const noteLines = (names ? linesOf(`${m.failedTitle}: ${names}`) : 0) + (cleared ? linesOf(`${CLEARED_TITLE}: ${cleared}`) : 0) + notes.reduce((a, x) => a + linesOf(x), 0)
  const en = (term: Term, name: string) => {
    const x = english?.get(planKey(term, name))
    return x && keepNumber(x, 3)
  }
  const fit = slipFit(
    m.sections.map((sec) => sec.rows.map((r) => ({ name: keepNumber(r.name), en: en(sec.term, r.name), under: underGrade(r) }))),
    noteLines,
  )
  const rows = Math.max(0, ...m.sections.map((x) => x.rows.length))
  // الختم الإلكتروني يُطبع على النتيجة المحسومة فقط؛ غير المكتملة يبقى فيها مكان الختم فارغاً، ولوحتها بلا لون مصمت
  const sealed = SEALED_STATUSES.has(m.status)
  const [word, detail] = statusWords(m)
  const course = (sec: SlipSection, r: SlipRow, size: CourseSize) => (
    <div className="name">
      <b style={{ fontSize: `${size.name}pt` }}>{keepNumber(r.name)}</b>
      {fit.bilingual && (
        <i dir="ltr" style={{ fontSize: `${size.en}pt` }}>
          {en(sec.term, r.name)}
        </i>
      )}
    </div>
  )
  return (
    <article className="slip" style={{ '--fs': `${fit.font}pt`, '--n': rows, '--note': `${NOTE_LINE}mm`, '--note-fs': `${NOTE_SIZE}pt` } as CSSProperties} data-result-slip>
      <div className="slip-frame">
        <header className="slip-head">
          <img src="./logo.png" alt="شعار الجامعة" />
          <div className="org">
            <span>جمهورية العراق — وزارة التعليم العالي والبحث العلمي</span>
            <b>{settings.university_name}</b>
            <span>{settings.college_name}</span>
          </div>
          <dl className="slip-meta">
            <div>
              <dt>رمز التحقق</dt>
              <dd dir="ltr">{formatCode(student.verify_code)}</dd>
            </div>
            <div>
              <dt>تاريخ الإصدار</dt>
              <dd>{fmtDate(new Date())}</dd>
            </div>
            {copy && <div className="copy">{copy}</div>}
          </dl>
        </header>

        <div className="slip-title">
          <h1>نتيجة الامتحانات النهائية</h1>
          <p>
            {scope === 0 ? scopeLabel(scope) : <b className={`sem-${scope}`}>{scopeLabel(scope)}</b>}، {yearLabel}
          </p>
        </div>

        <div className="slip-top">
          <div className="slip-info">
            <p className="who" style={{ fontSize: `${fitText(student.full_name, SLIP_WIDTH - PANEL.w - 6, 1, 21, FONT.markaziBold, 11)}pt` }}>
              {student.full_name}
            </p>
            <p className="dept">{dept?.name}</p>
            <dl>
              <div>
                <dt>المرحلة</dt>
                <dd>{stageShort(student.stage)}</dd>
              </div>
              <div>
                <dt>الدراسة</dt>
                <dd>{SHIFT_LONG[student.shift].replace('الدراسة ', '')}</dd>
              </div>
              <div>
                <dt>الدور</dt>
                <dd>{m.round}</dd>
              </div>
              {student.student_no && (
                <div>
                  <dt>الرقم الجامعي</dt>
                  <dd dir="ltr" style={{ fontSize: `${fitText(student.student_no, 25, 1, 12, FONT.markaziBold, 6.5)}pt` }}>
                    {student.student_no}
                  </dd>
                </div>
              )}
            </dl>
          </div>
          <div className={cx('slip-status', !sealed && 'is-open')}>
            <span className="k">{resultTitle(m.status, scope)}</span>
            <p className="v" style={{ fontSize: `${fitText(word, PANEL.text, 1, detail ? 20 : 27, FONT.markaziBold, 11)}pt` }}>
              <StatusShape status={m.status} />
              <span>
                {word}
                {detail && <small> ({detail})</small>}
              </span>
            </p>
            <p className="x">
              {m.overallLabel ? (
                <span>
                  التقدير العام <b>{m.overallLabel}</b>
                </span>
              ) : (
                m.failed.length > 0 && (
                  <span>
                    <b>{inSubjects(m.failed.length)}</b>
                  </span>
                )
              )}
              {m.units > 0 && <span>{units(m.units)}</span>}
            </p>
          </div>
        </div>

        <div className={cx('slip-courses', two ? 'is-two' : 'is-one', two && fit.inline && 'is-inline')}>
          {two &&
            m.sections.map((sec, c) => (
              <section key={sec.term} className={`sem-${sec.term}`}>
                <h2 style={{ gridColumn: c + 1, gridRow: 1 }}>
                  {TERM_LABEL[sec.term]}
                  <span>
                    {sec.label && <b>{sec.label}</b>} {units(sec.units)}
                  </span>
                </h2>
                {sec.rows.map((r, i) => (
                  <div key={r.name} className="slip-row" style={{ gridColumn: c + 1, gridRow: i + 2 }}>
                    {course(sec, r, fit.sizes[c][i])}
                    <div className={`grade tone-${r.tone}`}>
                      <b>{r.label}</b>
                      <span>{underGrade(r)}</span>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          {!two && m.sections.length > 0 && (
            <>
              <div className={`slip-row head sem-${m.sections[0].term}`}>
                <span>ت</span>
                <span className="name">المادة الدراسية</span>
                <span>الوحدات</span>
                <span>التقدير</span>
                <span>النتيجة</span>
              </div>
              {m.sections[0].rows.map((r, i) => (
                <div key={r.name} className={`slip-row tone-${r.tone}`}>
                  <span className="no">{i + 1}</span>
                  {course(m.sections[0], r, fit.sizes[0][i])}
                  <span>{r.units ?? '—'}</span>
                  <b className="mark">{r.label}</b>
                  <span className="mark-note">{r.note}</span>
                </div>
              ))}
            </>
          )}
          {rows === 0 && <p className="empty">لا توجد مواد مسجلة</p>}
          {noteLines > 0 && (
            <div className="slip-notes">
              {names && (
                <p>
                  <b>{m.failedTitle}:</b> {names}
                </p>
              )}
              {cleared && (
                <p>
                  <b>{CLEARED_TITLE}:</b> {cleared}
                </p>
              )}
              {notes.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          )}
        </div>

        <footer className="slip-foot">
          <div className="slip-signs">
            <Sign title="رئيس القسم" name={dept?.head_name} />
            <Sign title="رئيس اللجنة الامتحانية" name={settings.committee_head_name} />
            <Sign title="عميد الكلية" name={settings.dean_name} />
          </div>
          {sealed ? (
            <img src="./seal.png" alt="ختم: معتمد من اللجنة الامتحانية" className="slip-seal" />
          ) : (
            <div className="slip-stamp">
              <span>الختم الرسمي</span>
            </div>
          )}
          <div className="slip-qr">
            <QrCode value={verifyUrl(student.verify_code)} color="#16181c" />
            <span>امسح للتحقق</span>
          </div>
        </footer>
      </div>
    </article>
  )
}

function Sign({ title, name }: { title: string; name: string | null | undefined }) {
  return (
    <div>
      <b>{title}</b>
      <span style={{ fontSize: `${fitText(name || ' ', 27, 1, 8.8, FONT.markazi, 6)}pt` }}>{name || '\u00a0'}</span>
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

/** عرض صفحة النتائج بالبكسل (96 نقطة للبوصة) للمعاينة: A4 أفقية، أو عمودية للورقة الكاملة */
export const slipSheetWidth = (full: boolean) => ((full ? 210 : 297) / 25.4) * 96

/**
 * صفحات النتائج: A4 أفقية في كل منها نتيجتان متجاورتان مع خط قص بينهما.
 * full = ورقة A4 عمودية كاملة لكل نتيجة: التصميم نفسه مكبراً (نصف الورقة وكاملها متشابهان: ‎× √2).
 */
export function ResultSheets({ items, className, full = false }: { items: SlipProps[]; className?: string; full?: boolean }) {
  // المقاسات من عرض النص بخط الوثيقة: يُعاد الرسم حين يصل الخط
  usePrintFonts()
  const pages: SlipProps[][] = []
  const per = full ? 1 : 2
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per))
  return (
    <div className={className}>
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
