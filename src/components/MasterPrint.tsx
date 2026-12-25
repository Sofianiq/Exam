import { Fragment, type CSSProperties } from 'react'
import { MS_SHOW_LABEL, TOTALS_CAPTION, groupTitle, groupUnits, masterCell, masterGroups, masterTotals, type MsCell, type MsGroup, type MsOrder, type MsShow } from '../app/masterLayout'
import { MS_HEIGHT, MS_PAGE_ROWS, MS_SHEET, RESULT_PT, fitDigits, msLayout, msPageTotals, msPages, statusBrief, type MsLayout, type MsPage } from '../app/masterPages'
import { atYearEnd, overallGrade, type ClassResults, type StudentResultRow } from '../app/results'
import { FONT, fitText } from '../app/textFit'
import { bandCounts } from '../lib/calc'
import { fmtDate, fmtNum, fmtPct } from '../lib/format'
import { SHIFT_LONG, TERM_LABEL, stageShort } from '../lib/labels'
import type { Settings, Shift, Term } from '../lib/types'
import { StruckGrade } from './StruckGrade'
import { cx } from './ui'
import './master-print.css'

export interface MasterPrintProps {
  /** كل طلبة الصف (للخلاصة)، وما يُطبع منهم بعد الترتيب والتصفية */
  data: ClassResults
  rows: StudentResultRow[]
  annual: boolean
  show: MsShow
  order: MsOrder
  settings: Settings
  dept: { name: string; head_name?: string | null } | undefined
  stage: number
  shift: Shift
  termLabel: string
  year: string
}

/** «اللغة العربية 1»: لا ينفرد الرقم في سطر */
const keepNumber = (name: string) => name.replace(/\s+(\S{1,2})$/, '\u00a0$1')
const mm = (v: number) => `${Math.round(v * 1000) / 1000}mm`
const pt = (v: number) => `${v}pt`
const TONE: Partial<Record<NonNullable<MsCell['tone']>, string>> = { r2: 'mp-r2', carried: 'mp-carried', updated: 'mp-updated', fail: 'mp-fail', special: 'mp-special' }

/**
 * أوراق الماستر شيت: A3 أفقية، عشرة طلبة في كل ورقة، ثم ورقة الخلاصة.
 * تُرسم بالعناصر نفسها في المعاينة وعند الطباعة، بألوان ثابتة لا تتبع مظهر التطبيق.
 */
export function MasterSheets(p: MasterPrintProps) {
  const groups = masterGroups(p.data.subjects, p.data.rows, p.annual)
  const twoTerms = p.annual && new Set(p.data.subjects.map((x) => x.term)).size > 1
  const layout = msLayout(groups, p.annual, twoTerms)
  const pages = msPages(p.rows)
  // الخلاصة تصف الصف كله، فلا تُطبع مع قائمة مُصفّاة
  const summary = p.show === 'all'
  const sheets = pages.length + (summary ? 1 : 0)
  const head = (no: number, range: string) => <SheetHead {...p} no={no} of={sheets} range={range} />
  return (
    <>
      {pages.map((page) => {
        const last = page.from + page.rows.length - 1
        return (
          <Sheet key={page.no} no={page.no}>
            {head(page.no, `الطلبة ${page.from}${last > page.from ? ` – ${last}` : ''} من ${p.rows.length}`)}
            <Strip {...p} />
            <PageTable page={page} groups={groups} layout={layout} annual={p.annual} twoTerms={twoTerms} last={page.no === pages.length} total={p.rows.length} />
            <Legend annual={p.annual} groups={groups} rows={p.data.rows} />
            <Signatures {...p} />
            <Foot credit={!summary && page.no === pages.length} no={page.no} of={sheets} />
          </Sheet>
        )
      })}
      {summary && (
        <Sheet no={sheets}>
          {head(sheets, 'ورقة الخلاصة')}
          <Strip {...p} />
          <Summary {...p} sheets={pages.length} layout={layout} />
          <Signatures {...p} />
          <Foot credit no={sheets} of={sheets} />
        </Sheet>
      )}
    </>
  )
}

function Sheet({ no, children }: { no: number; children: React.ReactNode }) {
  const s = MS_SHEET
  return (
    <section className="mp-sheet" data-master-sheet={no} style={{ width: mm(s.width), height: mm(s.height), padding: `${mm(s.padTop)} ${mm(s.padX)} ${mm(s.padBottom)}` }}>
      {children}
    </section>
  )
}

/** ترويسة كل ورقة (CLAUDE.md القسم 12): الجهة يميناً، والشعار والعنوان وسطاً، والعدد والتاريخ يساراً للملء اليدوي */
function SheetHead({ settings, dept, stage, shift, termLabel, year, no, of, range }: MasterPrintProps & { no: number; of: number; range: string }) {
  return (
    <header className="mp-head" style={{ height: mm(MS_HEIGHT.head) }}>
      <div className="mp-org">
        <span>جمهورية العراق</span>
        <span>وزارة التعليم العالي والبحث العلمي</span>
        <b>{settings.university_name}</b>
        <span>{settings.college_name}</span>
        <span>اللجنة الامتحانية</span>
      </div>
      <div className="mp-title">
        <img src="./logo.png" alt="" />
        <div>
          <h1>
            سجل درجات الطلبة <small>الماستر شيت</small>
          </h1>
          <p className="mp-title-class">
            قسم {dept?.name} <i /> المرحلة {stageShort(stage)} <i /> {SHIFT_LONG[shift]}
          </p>
          <p>
            {termLabel} <i /> العام الدراسي {year}
          </p>
        </div>
      </div>
      <div className="mp-ref">
        <div className="mp-fill">
          <span>العدد:</span>
          <span>التاريخ:</span>
        </div>
        <div className="mp-page">
          <b>
            الورقة <bdi>{no}</bdi> من <bdi>{of}</bdi>
          </b>
          <span>{range}</span>
        </div>
      </div>
    </header>
  )
}

function Strip({ data, rows, show, order, settings }: MasterPrintProps) {
  const { subjects } = data
  const approved = subjects.filter((x) => x.status === 'approved').length
  const items: [string, string | number][] = [
    ['عدد الطلبة', show === 'all' ? rows.length : `${rows.length} من ${data.rows.length} (${MS_SHOW_LABEL[show]})`],
    ['عدد المواد', subjects.length],
    ['مجموع الوحدات', subjects.reduce((a, x) => a + (x.units ?? 0), 0)],
    ['درجة النجاح', settings.pass_mark],
    ['المواد المعتمدة', `${approved} من ${subjects.length}`],
    ['تاريخ الطباعة', fmtDate(new Date())],
  ]
  if (order !== 'seq') items.push(['الترتيب', order === 'name' ? 'أبجدي' : 'حسب المعدل'])
  return (
    <div className="mp-strip" style={{ height: mm(MS_HEIGHT.strip), marginBottom: mm(MS_HEIGHT.gap) }}>
      {items.map(([k, v]) => (
        <span key={k}>
          {k}: <b>{v}</b>
        </span>
      ))}
      {approved < subjects.length && <span className="mp-draft">نسخة أولية للتدقيق: قوائم لم تُعتمد بعد</span>}
    </div>
  )
}

/** نص عمودي يُقرأ من الأسفل إلى الأعلى كما في السجل، بارتفاع معلوم يتسع له */
function Vertical({ text, sub, height, max = 8.8 }: { text: string; sub?: string; height: number; max?: number }) {
  return (
    <span className="mp-v" style={{ height: mm(height), fontSize: pt(fitText(sub ? `${text}  ${sub}` : text, height, 1, max, FONT.plexSemi)) }}>
      {text} {sub && <small>{sub}</small>}
    </span>
  )
}

function PageTable({ page, groups, layout: l, annual, twoTerms, last, total }: { page: MsPage<StudentResultRow>; groups: MsGroup[]; layout: MsLayout; annual: boolean; twoTerms: boolean; last: boolean; total: number }) {
  const h = MS_HEIGHT
  const sums = msPageTotals(groups, page.rows, annual)
  const rows = twoTerms ? 2 : annual ? 1 : 3
  const width = (g: number) => l.cols[g].reduce((a, b) => a + b, 0)
  // في السنوية يفصل خط سميك بين الفصلين، وفي الفصل بين كل مادتين
  const starts = (i: number) => (annual ? i === 0 || groups[i].subject.term !== groups[i - 1].subject.term : true)
  const digits = (text: string, w: number) => (text.length > 2 ? pt(fitDigits(text.length, w, l.digits, 1)) : undefined)

  const subjectHead = (g: MsGroup, i: number) => {
    const w = width(i)
    const lines = annual ? 4 : 2
    return (
      <th key={g.subject.id} colSpan={g.cols.length} className={cx('mp-subject', i % 2 ? 'mp-b' : 'mp-a', starts(i) && 'mp-g')}>
        <b style={{ fontSize: pt(fitText(keepNumber(groupTitle(g.subject)), w - 1.4, lines, annual ? 9.5 : 11)) }}>{keepNumber(groupTitle(g.subject))}</b>
        <small style={{ fontSize: pt(fitText(groupUnits(g.subject), w - 1.4, annual ? 2 : 1, 7.6, FONT.plex)) }}>{groupUnits(g.subject)}</small>
        {g.subject.status !== 'approved' && <em>غير معتمدة</em>}
      </th>
    )
  }
  // تحت كل عنوان عمودي درجته العظمى
  const label = (text: string, max: number | null, height = h.label - 5.6) => (
    <>
      <Vertical text={text} height={height} />
      <b>{max ?? ''}</b>
    </>
  )
  const tall = h.round + h.label - 5.6
  const full = (twoTerms ? h.term : 0) + (annual ? h.annual : h.subject + h.round + h.label) - 3
  /** عنوان دور من عمود واحد يُكتب مع اسم العمود عمودياً، فلا يضيق به العرض */
  const roundHead = (g: MsGroup, cols: MsGroup['r1'], name: string, cls: string, first: boolean) =>
    cols.length === 1 ? (
      <th rowSpan={2} className={cx('mp-label', cls, first && 'mp-g')}>
        {label(`${cols[0].label === 'النظري' && g.r1.length < 3 ? 'امتحان' : cols[0].label} ${name}`, cols[0].max, tall)}
      </th>
    ) : cols.length > 1 ? (
      <th colSpan={cols.length} className={cx('mp-round', cls, first && 'mp-g')} style={{ fontSize: pt(fitText(name, cols.length * l.cols[g.index][0] - 1, 1, 9.4)) }}>
        {name}
      </th>
    ) : null

  return (
    <div className="mp-body">
      <table className="mp-table" style={{ fontSize: pt(l.digits) }}>
        <colgroup>
          <col style={{ width: mm(l.seq) }} />
          <col style={{ width: mm(l.name) }} />
          {l.cols.flatMap((g, i) => g.map((w, k) => <col key={`${i}-${k}`} style={{ width: mm(w) }} />))}
          {[l.sum, l.average, l.rank, l.result, l.check].map((w, i) => (
            <col key={i} style={{ width: mm(w) }} />
          ))}
        </colgroup>
        <thead>
          <tr style={{ height: mm(twoTerms ? h.term : annual ? h.annual : h.subject) }}>
            <th rowSpan={rows} className="mp-seq">
              ت
            </th>
            <th rowSpan={rows} className="mp-name">
              اسم الطالب
            </th>
            {twoTerms
              ? ([1, 2] as Term[]).map((t) => (
                  <th key={t} colSpan={groups.filter((g) => g.subject.term === t).reduce((a, g) => a + g.cols.length, 0)} className="mp-term mp-g">
                    {TERM_LABEL[t]}
                  </th>
                ))
              : groups.map(subjectHead)}
            <th rowSpan={rows} className="mp-sum mp-g">
              <Vertical text="مجموع الدرجات" sub={TOTALS_CAPTION.total} height={full} max={9.5} />
            </th>
            <th rowSpan={rows} className="mp-average">
              <Vertical text="المعدل" sub={TOTALS_CAPTION.average} height={full} max={9.5} />
            </th>
            <th rowSpan={rows} className="mp-rank">
              <Vertical text="الترتيب" height={full} max={9.5} />
            </th>
            <th rowSpan={rows} className="mp-result">
              النتيجة والملاحظات
            </th>
            <th rowSpan={rows} className="mp-check">
              <Vertical text="تأشير المدقق" height={full} max={9.5} />
            </th>
          </tr>
          {twoTerms && <tr style={{ height: mm(h.annual) }}>{groups.map(subjectHead)}</tr>}
          {!annual && (
            <tr style={{ height: mm(h.round) }}>
              {groups.map((g) => (
                <Fragment key={g.subject.id}>
                  {roundHead(g, g.r1, 'الدور الأول', 'mp-h1', true)}
                  {roundHead(g, g.r2, 'الدور الثاني', 'mp-h2', g.r1.length === 0)}
                  <th rowSpan={2} className="mp-label mp-hf">
                    {label(g.final.label, g.final.max, tall)}
                  </th>
                </Fragment>
              ))}
            </tr>
          )}
          {!annual && (
            <tr style={{ height: mm(h.label) }}>
              {groups.map((g) => (
                <Fragment key={g.subject.id}>
                  {g.r1.length > 1 &&
                    g.r1.map((c, k) => (
                      <th key={c.kind} className={cx('mp-label mp-h1', k === 0 && 'mp-g')}>
                        {label(c.label, c.max)}
                      </th>
                    ))}
                  {g.r2.length > 1 &&
                    g.r2.map((c) => (
                      <th key={c.kind} className="mp-label mp-h2">
                        {label(c.label, c.max)}
                      </th>
                    ))}
                </Fragment>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {page.rows.map((row, i) => {
            const totals = masterTotals(row.summary)
            const inactive = row.student.status !== 'active'
            // سطر الملاحظة يأخذ مكانه من سطور المواد، فلا يعلو الصف
            const brief = statusBrief(row.summary, row.student.status, Math.floor(l.line * (row.student.notes ? 1.6 : 2.4)))
            const note = row.student.notes ? clip(row.student.notes, noteRoom(l, row)) : null
            const grade = inactive ? null : overallGrade(row.summary)
            const name = row.student.full_name
            return (
              <tr key={row.student.id} style={{ height: mm(l.row) }} className={cx(i % 2 === 1 && 'mp-alt', (i + 1) % 5 === 0 && 'mp-five', inactive && 'mp-inactive')} data-student={row.student.id}>
                <td className="mp-seq">{page.from + i}</td>
                <td className="mp-name">
                  <b style={{ fontSize: pt(fitText(name, l.name - 4, 2, 13)) }}>{name}</b>
                  {row.student.student_no && (
                    <small>
                      الرقم الجامعي <bdi>{row.student.student_no}</bdi>
                    </small>
                  )}
                </td>
                {groups.map((g, gi) =>
                  g.cols.map((c, k) => {
                    const cell = masterCell(g, c, row, annual)
                    const w = l.cols[gi][k]
                    return (
                      <td key={`${g.subject.id}-${c.kind}`} className={cx(k === 0 && starts(gi) && 'mp-g', k === 0 && annual && 'mp-s', c.kind === 'final' && 'mp-final', cell.tone && TONE[cell.tone])}>
                        {cell.before != null ? (
                          <span className="mp-decided" style={{ fontSize: pt(Math.min(l.digits, Math.floor(((w - 2.6) / DECIDED_EM) * 10) / 10)) }}>
                            <StruckGrade text={fmtNum(cell.before)} />
                            {cell.text}
                          </span>
                        ) : (
                          <span style={{ fontSize: digits(cell.text, w) }}>{cell.text}</span>
                        )}
                        {cell.note && <small style={{ fontSize: pt(fitDigits(cell.note.length, w, 7.6, 0.3)) }}>{cell.note}</small>}
                      </td>
                    )
                  }),
                )}
                <td className="mp-sum mp-g">{fmtNum(totals.total)}</td>
                <td className="mp-average">
                  <b>{fmtNum(totals.average)}</b>
                  {grade && <small>{grade}</small>}
                </td>
                <td className="mp-rank">{row.rank ?? ''}</td>
                <td className={cx('mp-result', `mp-is-${brief.tone}`)}>
                  <div className="mp-result-in" style={{ maxHeight: mm(l.row - 0.4) }}>
                  <b style={{ fontSize: pt(fitText(brief.word, l.result - 3, 1, 11.6)) }}>{brief.word}</b>
                  {brief.detail && <span style={{ fontSize: pt(RESULT_PT) }}>{brief.detail}</span>}
                  {note && (
                    <span className="mp-note" style={{ fontSize: pt(RESULT_PT) }}>
                      {note}
                    </span>
                  )}
                  </div>
                </td>
                <td className="mp-check" />
              </tr>
            )
          })}
          <tr className="mp-control" style={{ height: mm(h.control) }}>
            <th colSpan={2}>
              مجموع الورقة <small>لمطابقة الجمع اليدوي</small>
            </th>
            {sums.map((g, gi) =>
              g.map((v, k) => (
                <td key={`${gi}-${k}`} className={cx(k === 0 && starts(gi) && 'mp-g', k === 0 && annual && 'mp-s')}>
                  <span style={{ fontSize: pt(fitDigits(Math.max(3, fmtNum(v).length), l.cols[gi][k], 10, 0.9)) }}>{fmtNum(v)}</span>
                </td>
              )),
            )}
            <td className="mp-sum mp-g">{fmtNum(page.rows.reduce((a, r) => a + (masterTotals(r.summary).total ?? 0), 0))}</td>
            <td colSpan={4} />
          </tr>
        </tbody>
      </table>
      {last && page.rows.length < MS_PAGE_ROWS && (
        <p className="mp-end">
          <i /> انتهى السجل بالتسلسل {total} <i />
        </p>
      )}
    </div>
  )
}

/** عرض الدرجتين معاً (المربع المشطوب والمسافة والجديدة) نسبةً إلى مقاس الخط، بالمليمتر لكل نقطة */
const DECIDED_EM = ((1.95 * 0.92 + 0.3 + 1.2) * 25.4) / 72

/** طول الملاحظة التي يتسع لها صف الطالب؛ وما زاد يُكتب كاملاً في ورقة الخلاصة */
const noteRoom = (l: MsLayout, r: StudentResultRow) => Math.floor(l.line * (statusBrief(r.summary, r.student.status).detail ? 0.9 : 2.4))
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** مفتاح القراءة: عينات مما يظهر فعلاً في أوراق هذا الصف */
function Legend({ annual, groups, rows }: { annual: boolean; groups: MsGroup[]; rows: StudentResultRow[] }) {
  const results = rows.flatMap((r) => r.results)
  const cells = rows.flatMap((r) => groups.map((g) => masterCell(g, g.final, r, annual)))
  const has = (f: (c: MsCell) => boolean) => cells.some(f)
  return (
    <div className="mp-legend" style={{ height: mm(MS_HEIGHT.legend), marginTop: mm(MS_HEIGHT.gap) }}>
      {groups.some((g) => g.decided) && (
        <span className="mp-key">
          <span className="mp-decided">
            <StruckGrade text="48" />
            50
          </span>
          درجة القرار: السابقة في المربع مشطوبة، وبجانبها الدرجة بعد القرار
        </span>
      )}
      {!annual && groups.some((g) => g.r2.length > 0) && (
        <span className="mp-key">
          <i className="mp-chip mp-r2" /> الدور الثاني
        </span>
      )}
      {has((c) => c.tone === 'fail') && (
        <span className="mp-key">
          <i className="mp-chip mp-fail">35</i> غير مجتازة
        </span>
      )}
      {has((c) => c.tone === 'carried') && (
        <span className="mp-key">
          <i className="mp-chip mp-carried">42</i> مادة محمل بها
        </span>
      )}
      {has((c) => c.note?.startsWith('(') ?? false) && (
        <span className="mp-key">
          <b>(64)</b> المجموع قبل خصم الدور الثاني
        </span>
      )}
      {has((c) => c.note?.startsWith('دون') ?? false) && (
        <span className="mp-key">
          <b>دون 30</b> امتحان المادة الوزارية أقل من حده الأدنى
        </span>
      )}
      {annual && has((c) => c.note === 'د2') && (
        <span className="mp-key">
          <b>د2</b> حُسمت في الدور الثاني
        </span>
      )}
      {has((c) => c.note === 'مثبتة') && (
        <span className="mp-key">
          <b>مثبتة</b> درجة نهائية كما وردت من النظام السابق
        </span>
      )}
      {has((c) => c.mark === 'ت') && (
        <span className="mp-key">
          <b>ت 42</b> كان محملاً بها بدرجة 42 وحُدّثت بامتحان التحميل
        </span>
      )}
      {results.some((r) => r.special || r.r2Special) && (
        <span className="mp-key">
          <b>غ</b> غائب <b>ح</b> محروم <b>م</b> مؤجل
        </span>
      )}
      <span className="mp-key">
        <b>المعدل</b> = Σ (الدرجة النهائية × الوحدات) ÷ مجموع الوحدات
      </span>
    </div>
  )
}

function Signatures({ settings, dept }: MasterPrintProps) {
  const people: [string, string | null | undefined][] = [
    ['مقرر القسم', null],
    ['المدقق', null],
    ['رئيس القسم', dept?.head_name],
    ['رئيس اللجنة الامتحانية', settings.committee_head_name],
    ['عميد الكلية', settings.dean_name],
  ]
  return (
    <div className="mp-signs" style={{ height: mm(MS_HEIGHT.sign) }}>
      {people.map(([role, name]) => (
        <div key={role}>
          <b>{role}</b>
          <i />
          <span>{name || 'الاسم والتوقيع'}</span>
        </div>
      ))}
    </div>
  )
}

function Foot({ no, of, credit }: { no: number; of: number; credit: boolean }) {
  return (
    <footer className="mp-foot" style={{ height: mm(MS_HEIGHT.foot) }}>
      <span>نظام إدارة اللجنة الامتحانية</span>
      <span>
        <bdi>{no}</bdi> / <bdi>{of}</bdi>
      </span>
      {/* يُكتب في آخر المخرج (CLAUDE.md القسم 12) */}
      <span>{credit ? 'إعداد: م.م سفيان محمد' : ''}</span>
    </footer>
  )
}

/** الورقة الأخيرة: إحصاء كل مادة، وأعداد النتائج، والتقديرات، والأوائل، وجدول التدقيق اليدوي */
function Summary({ data, settings, sheets, layout }: MasterPrintProps & { sheets: number; layout: MsLayout }) {
  const { rows, subjects, subjectStats } = data
  const active = rows.filter((r) => r.student.status === 'active')
  const settled = active.map((r) => atYearEnd(r))
  const count = (...st: string[]) => settled.filter((x) => st.includes(x.status)).length
  const passed = count('pass', 'pass_r2', 'pass_carry')
  const failed = settled.filter((x) => x.status === 'fail')
  const barred = failed.filter((x) => x.bar).length
  const open = count('incomplete', 'none')
  const decided = active.length - open
  const results: [string, number, boolean?][] = [
    ['ناجح من الدور الأول', count('pass')],
    ['ناجح بعد الدور الثاني', count('pass_r2')],
    ['ناجح بالتحميل', count('pass_carry')],
    ['مكمل (بانتظار الدور الثاني)', count('carry')],
    ...(barred ? ([['راسب في الدور الأول', barred]] as [string, number][]) : []),
    [barred ? 'راسب بعد الدور الثاني' : 'راسب', failed.length - barred],
    ...(open ? ([['نتيجته غير مكتملة', open]] as [string, number][]) : []),
    ['مجموع الطلبة المستمرين', active.length, true],
  ]
  const out = rows.length - active.length
  const bands = bandCounts(settled.filter((x) => x.status !== 'none' && x.status !== 'incomplete').map((x) => x.average), settings.grade_scale)
  const graded = bands.reduce((a, b) => a + b.count, 0)
  const top = active.filter((r) => r.rank != null).sort((a, b) => a.rank! - b.rank!).slice(0, 10)
  const notes = rows.filter((r) => (r.student.notes?.length ?? 0) > noteRoom(layout, r))
  const special = (j: number, code: string) => active.filter((r) => r.results[j].special === code).length || '—'
  return (
    <div className="mp-summary">
      <div className="mp-sum-main">
        <h2>إحصاء المواد</h2>
        <table className="mp-list" style={{ '--row': mm(Math.min(12.5, 128 / subjects.length)) } as CSSProperties}>
          <thead>
            <tr>
              {['ت', 'المادة', 'الوحدات', 'الممتحنون', 'الناجحون', 'غير المجتازين', 'نسبة النجاح', 'المعدل العام', 'أعلى درجة', 'أدنى درجة', 'غائب', 'محروم', 'مؤجل'].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {subjects.map((x, j) => {
              const st = subjectStats[j]
              return (
                <tr key={x.id} className={cx(j > 0 && subjects[j - 1].term !== x.term && 'mp-split')}>
                  <td>{j + 1}</td>
                  <td className="mp-start">{x.name}</td>
                  <td>{x.units ?? '—'}</td>
                  <td>{st.graded}</td>
                  <td>{st.pass}</td>
                  <td>{st.fail}</td>
                  <td>
                    <b>{fmtPct(st.passRate)}</b>
                  </td>
                  <td>{fmtNum(st.avg) || '—'}</td>
                  <td>{fmtNum(st.max) || '—'}</td>
                  <td>{fmtNum(st.min) || '—'}</td>
                  <td>{special(j, 'absent')}</td>
                  <td>{special(j, 'banned')}</td>
                  <td>{special(j, 'postponed')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <h2>التدقيق اليدوي</h2>
        <table className="mp-list mp-audit">
          <thead>
            <tr>
              {['المدقق', 'الاسم الثلاثي', 'من الورقة – إلى الورقة', 'تاريخ التدقيق', 'التوقيع', 'الملاحظات'].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {['الأول', 'الثاني'].map((x) => (
              <tr key={x}>
                <td>{x}</td>
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mp-statement">
          أوراق السجل: <b>{sheets + 1}</b> ({sheets} للدرجات، وورقة الخلاصة هذه). عدد الطلبة: <b>{rows.length}</b>. عدد المواد: <b>{subjects.length}</b>.
        </p>
        {notes.length > 0 && (
          <div className="mp-notes">
            <b>ملاحظات الطلبة كاملة:</b>
            {notes.map((r) => (
              <span key={r.student.id}>
                {rows.indexOf(r) + 1}. {r.student.full_name}: {r.student.notes}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="mp-sum-side">
        <h2>خلاصة النتائج</h2>
        <table className="mp-list">
          <thead>
            <tr>
              <th>النتيجة</th>
              <th>العدد</th>
              <th>النسبة</th>
            </tr>
          </thead>
          <tbody>
            {results.map(([k, n, bold]) => (
              <tr key={k} className={cx(bold && 'mp-total')}>
                <td className="mp-start">{k}</td>
                <td>{n}</td>
                <td>{fmtPct(active.length ? n / active.length : null)}</td>
              </tr>
            ))}
            <tr className="mp-total">
              <td className="mp-start">نسبة النجاح{open || count('carry') ? ' (أولية)' : ''}</td>
              <td>{passed}</td>
              <td>{fmtPct(decided ? passed / decided : null)}</td>
            </tr>
          </tbody>
        </table>
        {out > 0 && <p className="mp-aside">خارج الإحصاء: {out} (منسحب أو مؤجل للسنة).</p>}
        <div className="mp-pair">
          <div>
            <h2>التقديرات</h2>
            <table className="mp-list">
              <thead>
                <tr>
                  <th>التقدير</th>
                  <th>العدد</th>
                  <th>النسبة</th>
                </tr>
              </thead>
              <tbody>
                {bands.map((b) => (
                  <tr key={b.label}>
                    <td className="mp-start">{b.label}</td>
                    <td>{b.count}</td>
                    <td>{fmtPct(graded ? b.count / graded : null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h2>الأوائل</h2>
            <table className="mp-list">
              <thead>
                <tr>
                  <th>ت</th>
                  <th>الاسم</th>
                  <th>المعدل</th>
                </tr>
              </thead>
              <tbody>
                {top.map((r) => (
                  <tr key={r.student.id}>
                    <td>{r.rank}</td>
                    <td className="mp-start">{r.student.full_name}</td>
                    <td>
                      <b>{fmtNum(atYearEnd(r).average)}</b>
                    </td>
                  </tr>
                ))}
                {top.length === 0 && (
                  <tr>
                    <td colSpan={3}>لا نتائج محسومة بعد</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
