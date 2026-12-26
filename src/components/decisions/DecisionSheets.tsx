import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { BENEFITS, BENEFIT_LABEL, decisionStats, resultWord, type Benefit, type DecisionRow } from '../../app/decisions'
import type { PrintedDecision, PrintedDecisionGroup } from '../../app/decisionVerify'
import { paginate, type PagePart } from '../../app/official'
import { usePrintFonts } from '../../app/print'
import { capOf, letterDate, SCOPE_LABEL } from '../../lib/decisions'
import { marksText } from '../../lib/format'
import { SHIFT_LONG, stageLabel, stageShort } from '../../lib/labels'
import { collapseSpaces } from '../../lib/parse'
import type { Department, MarkDecision, Settings } from '../../lib/types'
import { PaperSheet, deptColor, deptTint, layoutProblems } from '../PaperSheet'
import { ScaledSheets } from '../ScaledSheets'

const GAP = 16
const SAFE = 10
const SHEET_W = 794
const classOf = (x: DecisionRow['student']) => `${x.department_id}|${x.stage}|${x.shift}`

export interface DecisionSheetsProps {
  decision: MarkDecision
  decisions: MarkDecision[]
  state: 'proposed' | 'approved'
  rows: DecisionRow[]
  settings: Settings
  year: string
  departments: Department[]
  onReady: (printed: PrintedDecision, layout: string[]) => void
}

/** استناد القائمة: الكتاب وجهته وعدده وتاريخه، وحد القرار ومن يشمله */
function Basis({ decision: d, decisions, state }: Pick<DecisionSheetsProps, 'decision' | 'decisions' | 'state'>) {
  const prev = decisions.find((x) => x.id === d.adds_to)
  const limits = [d.scope !== 'all' && SCOPE_LABEL[d.scope], d.stages && `المرحلة ${d.stages.map(stageShort).join(' و')}`, d.only_change && 'بشرط تغيّر نتيجة الطالب'].filter(Boolean)
  return (
    <p className="dc-basis" data-basis>
      استناداً إلى كتاب {d.authority || '.................................'} ذي العدد ({d.letter_no || '                    '}) في <bdi>{letterDate(d.letter_date) || '      /      /      '}</bdi>، القاضي بمنح {marksText(d.marks)}{' '}
      {d.basis === 'student' ? 'للطالب تُوزَّع على مواده غير المجتازة' : 'لكل مادة غير مجتازة'} في الدور {d.round === 1 ? 'الأول' : 'الثاني'}
      {limits.length > 0 && ` (${limits.join('، ')})`}
      {prev && <>، ويُجمع معه المتبقي من الكتاب ({prev.letter_no}) في <bdi>{letterDate(prev.letter_date)}</bdi>، فيكون الحد {marksText(capOf(d, decisions))}</>}
      {state === 'approved' ? '، نُدرج في أدناه الطلبة الذين استفادوا منه:' : '، نُدرج في أدناه الطلبة المقترح شمولهم به، للمصادقة:'}
    </p>
  )
}

const COLS: [string, number | null][] = [['ت', 7], ['الاسم', null], ['المادة', 46], ['الفصل', 12], ['قبل القرار', 12], ['الإضافة', 13], ['بعد القرار', 12], ['المستخدم', 16], ['النتيجة', 27]]

function GroupTable({ rows, cap, basis, from, to, cont, departments }: { rows: DecisionRow[]; cap: number; basis: MarkDecision['basis']; from: number; to: number; cont: boolean; departments: Department[] }) {
  const st = rows[0].student
  const color = deptColor(departments, st.department_id)
  const style = { '--of-ink': color, '--of-tint': deptTint(color, st.stage) } as CSSProperties
  return (
    <table className="of-table dc-table" data-group={classOf(st)} style={style}>
      <colgroup>
        {COLS.map(([label, width]) => (
          <col key={label} style={width ? { width: `${width}mm` } : undefined} />
        ))}
      </colgroup>
      <thead>
        <tr className="of-group">
          <th colSpan={COLS.length}>
            قسم {departments.find((d) => d.id === st.department_id)?.name}
            <i>|</i>
            {stageLabel(st.stage)}
            <i>|</i>
            {SHIFT_LONG[st.shift]}
            <i>|</i>الطلبة: <span data-f="students">{rows.length}</span>
            <i>|</i>المواد: <span data-f="subjects">{rows.reduce((a, r) => a + r.lines.length, 0)}</span>
            <i>|</i>الدرجات: <span data-f="marks">{rows.reduce((a, r) => a + r.used, 0)}</span>
            {cont && <b> (تابع)</b>}
          </th>
        </tr>
        <tr>
          {COLS.map(([label]) => (
            <th key={label} scope="col">
              {label === 'المستخدم' && basis === 'student' ? `المستخدم من ${cap}` : label === 'المستخدم' ? 'مجموع الإضافة' : label}
            </th>
          ))}
        </tr>
      </thead>
      {rows.slice(from, to).map((r, i) => (
        <tbody key={r.student.id} data-sid={r.student.id}>
          {r.lines.map((x, k) => (
            <tr key={x.subject.id}>
              {k === 0 && (
                <>
                  <td rowSpan={r.lines.length} data-f="no">
                    {from + i + 1}
                  </td>
                  <td rowSpan={r.lines.length} data-f="name" className="of-name">
                    {collapseSpaces(r.student.full_name)}
                  </td>
                </>
              )}
              <td className="of-name" data-f="subject">
                {collapseSpaces(x.subject.name)}
              </td>
              <td data-f="term">{x.subject.term === 1 ? 'الأول' : 'الثاني'}</td>
              <td data-f="before">{x.before}</td>
              <td data-f="add">{x.marks}</td>
              <td data-f="after" className="dc-after">
                {x.after}
              </td>
              {k === 0 && (
                <>
                  <td rowSpan={r.lines.length}>
                    <b data-f="used">{r.used + r.usedBefore}</b>
                    {r.usedBefore > 0 && <small className="of-reason">منها {r.usedBefore} سابقاً</small>}
                  </td>
                  <td rowSpan={r.lines.length}>
                    <span data-f="from">{resultWord(r.from)}</span>
                    {resultWord(r.from) !== resultWord(r.to) ? ' ← ' : <span className="sr-only"> ← </span>}
                    <b data-f="to" className={resultWord(r.from) !== resultWord(r.to) ? undefined : 'sr-only'}>
                      {resultWord(r.to)}
                    </b>
                    {r.benefit === 'fewer' && (
                      <small className="of-reason">
                        غير المجتازة: {r.from.finalFailed.length} ← {r.to.finalFailed.length}
                      </small>
                    )}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}

/** الخلاصة ثم فقراتها. كل صف وفقرة وحدة في التوزيع على الصفحات، وسطر «المصدر» مع صف المجموع فلا ينفصل عن جدوله */
function SummaryTable({ groups, all, from, to, props }: { groups: DecisionRow[][]; all: DecisionRow[]; from: number; to: number; props: DecisionSheetsProps }) {
  const { decision: d, state, departments } = props
  const effects = BENEFITS.filter((b) => all.some((r) => r.benefit === b))
  const cols: [string, number | null][] = [['القسم', null], ['المرحلة', 14], ['نوع الدراسة', 17], ['الطلبة', 12], ['المواد', 12], ['الدرجات', 14], ...effects.map<[string, number]>((b) => [BENEFIT_LABEL[b], effects.length > 4 ? 17 : 19])]
  const line = (key: string, rows: DecisionRow[]) => {
    const s = decisionStats(rows)
    const st = rows[0].student
    return (
      <tbody key={key} data-key={key} className={key === 'total' ? 'of-total' : undefined}>
        <tr>
          {key === 'total' ? (
            <td colSpan={3}>المجموع</td>
          ) : (
            <>
              <td className="of-name">{departments.find((x) => x.id === st.department_id)?.name}</td>
              <td>{stageShort(st.stage)}</td>
              <td>{st.shift === 'morning' ? 'صباحية' : 'مسائية'}</td>
            </>
          )}
          <td data-f="students">{s.students}</td>
          <td data-f="subjects">{s.subjects}</td>
          <td data-f="marks">{s.marks}</td>
          {effects.map((b: Benefit) => (
            <td key={b} data-effect={b}>
              {s.byBenefit[b]}
            </td>
          ))}
        </tr>
      </tbody>
    )
  }
  const lines = [...groups.map((g) => line(classOf(g[0].student), g)), line('total', all)]
  const texts = [
    <p key="method">
      <b>طريقة الإضافة:</b> تُكمَّل درجة المادة غير المجتازة إلى 50 بلا زيادة، ضمن الحد المذكور في الكتاب، بدءاً بالمادة الأقل حاجة. ولا تُضاف درجات لا تكفي للنجاح في المادة. ويُشترط في المادة الوزارية ألا تقل درجة الامتحان التقويمي عن 30 من 60 قبل القرار.
    </p>,
    d.notes && (
      <p key="notes">
        <b>ملاحظات:</b> {d.notes}
      </p>
    ),
    state === 'proposed' ? (
      <p key="council">
        <b>المصادقة:</b> صادق مجلس الكلية على هذه القائمة في محضره المرقم (&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;) في &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;.
      </p>
    ) : (
      d.council_ref && (
        <p key="council">
          <b>مصادقة مجلس الكلية:</b> {d.council_ref}
        </p>
      )
    ),
  ].filter(Boolean)
  const shown = texts.slice(Math.max(0, from - lines.length), Math.max(0, to - lines.length))
  return (
    <>
      {from < lines.length && (
        <table className="of-table" data-summary>
          <colgroup>
            {cols.map(([label, width]) => (
              <col key={label} style={width ? { width: `${width}mm` } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr className="of-caption">
              <th colSpan={cols.length}>جدول (1): خلاصة درجات القرار حسب القسم والمرحلة ونوع الدراسة{from > 0 && ' (تابع)'}</th>
            </tr>
            <tr>
              {cols.map(([label]) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          {lines.slice(from, to)}
        </table>
      )}
      {from < lines.length && to >= lines.length && (
        <div className="of-notes" data-source>
          <p>المصدر: سجلات الدرجات المعتمدة في نظام اللجنة الامتحانية.</p>
        </div>
      )}
      {shown.length > 0 && (
        <div className="of-notes" data-notes>
          {shown}
        </div>
      )}
    </>
  )
}

/**
 * قائمة درجات القرار على ورق A4: المقترحة لمصادقة مجلس الكلية، أو المعتمدة. تُقاس الصفوف ثم تُقسم على الصفحات،
 * ثم يُقرأ ما رُسم فعلاً ويُسلَّم للمدقّق: ما يُدقَّق هو نفسه ما يُطبع.
 */
export function DecisionSheets(props: DecisionSheetsProps) {
  const { rows, decision, decisions, state, settings, year, departments, onReady } = props
  const [laid, setLaid] = useState<{ rows: DecisionRow[]; pages: PagePart[][] } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const fonts = usePrintFonts(true)
  const pages = laid?.rows === rows ? laid.pages : null
  const groups = [...new Set(rows.map((r) => classOf(r.student)))].map((k) => rows.filter((r) => classOf(r.student) === k))
  const cap = capOf(decision, decisions)
  const paper = {
    settings,
    section: state,
    label: 'قائمة درجات القرار',
    title: state === 'approved' ? 'قائمة الطلبة المستفيدين من درجات القرار' : 'قائمة مقترحة بدرجات القرار لمصادقة مجلس الكلية',
    sub: `الدور ${decision.round === 1 ? 'الأول' : 'الثاني'} للعام الدراسي ${year}`,
  }

  useLayoutEffect(() => {
    const box = measure.current
    if (pages || !box) return
    const height = (el: Element | null | undefined) => el?.getBoundingClientRect().height ?? 0
    const avail = height(box.querySelector('.of-body')) - SAFE
    const tables = [...box.querySelectorAll<HTMLTableElement>('table[data-group]')]
    const summary = box.querySelector<HTMLTableElement>('table[data-summary]')
    setLaid({
      rows,
      pages: paginate(
        [
          { key: 'basis', head: 0, rows: [height(box.querySelector('[data-basis]'))] },
          ...tables.map((t) => ({ key: t.dataset.group!, head: height(t.tHead), rows: [...t.querySelectorAll('tbody')].map(height) })),
          ...(summary
            ? [
                {
                  key: 'summary',
                  head: height(summary.tHead),
                  rows: [
                    ...[...summary.querySelectorAll('tbody')].map((b, i, all) => height(b) + (i === all.length - 1 ? height(box.querySelector('[data-source]')) + GAP : 0)),
                    ...[...box.querySelectorAll('[data-notes] > p')].map((p) => height(p) + GAP),
                  ],
                },
              ]
            : []),
        ],
        avail,
        GAP,
      ),
    })
  }, [pages, rows, fonts])

  useLayoutEffect(() => {
    if (pages && root.current) onReady(readDecision(root.current), layoutProblems(root.current))
  }, [pages, onReady, decision, settings])

  if (!fonts) return null
  if (!pages)
    return (
      <div className="of-measure" aria-hidden ref={measure}>
        <PaperSheet {...paper} no={1} of={1} />
        <div className="of-sheet of-long">
          <Basis decision={decision} decisions={decisions} state={state} />
          {groups.map((g) => (
            <GroupTable key={classOf(g[0].student)} rows={g} cap={cap} basis={decision.basis} from={0} to={Infinity} cont={false} departments={departments} />
          ))}
          {rows.length > 0 && <SummaryTable groups={groups} all={rows} from={0} to={Infinity} props={props} />}
        </div>
      </div>
    )
  return (
    <ScaledSheets width={SHEET_W}>
      <div ref={root}>
        {pages.map((parts, i) => (
          <PaperSheet key={i} {...paper} no={i + 1} of={pages.length}>
            {parts.map((p) =>
              p.key === 'basis' ? (
                <Basis key="basis" decision={decision} decisions={decisions} state={state} />
              ) : p.key === 'summary' ? (
                <SummaryTable key="summary" groups={groups} all={rows} from={p.from} to={p.to} props={props} />
              ) : (
                <GroupTable key={p.key} rows={groups.find((g) => classOf(g[0].student) === p.key)!} cap={cap} basis={decision.basis} from={p.from} to={p.to} cont={p.cont} departments={departments} />
              ),
            )}
          </PaperSheet>
        ))}
      </div>
    </ScaledSheets>
  )
}

const text = (el: Element | null | undefined, f: string) => el?.querySelector(`[data-f="${f}"]`)?.textContent?.trim() ?? ''

/** يقرأ القائمة من الصفحات المرسومة نفسها (لا من البيانات التي بُنيت منها) */
export function readDecision(root: HTMLElement): PrintedDecision {
  const groups: PrintedDecisionGroup[] = []
  for (const t of root.querySelectorAll<HTMLTableElement>('table[data-group]')) {
    const key = t.dataset.group!
    let g = groups.find((x) => x.key === key)
    if (!g) groups.push((g = { key, students: text(t.tHead, 'students'), subjects: text(t.tHead, 'subjects'), marks: text(t.tHead, 'marks'), rows: [] }))
    for (const b of t.querySelectorAll<HTMLElement>('tbody[data-sid]'))
      g.rows.push({
        id: b.dataset.sid!,
        no: text(b, 'no'),
        name: text(b, 'name'),
        used: text(b, 'used'),
        from: text(b, 'from'),
        to: text(b, 'to'),
        lines: [...b.querySelectorAll('tr')].map((tr) => ({ subject: text(tr, 'subject'), term: text(tr, 'term'), before: text(tr, 'before'), marks: text(tr, 'add'), after: text(tr, 'after') })),
      })
  }
  const summary = [...root.querySelectorAll<HTMLElement>('[data-summary] tbody[data-key]')].map((b) => ({
    key: b.dataset.key!,
    students: text(b, 'students'),
    subjects: text(b, 'subjects'),
    marks: text(b, 'marks'),
    effects: [...b.querySelectorAll('[data-effect]')].map((x) => x.textContent?.trim() ?? ''),
  }))
  return { groups, summary }
}
