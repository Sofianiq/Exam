import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import {
  LIST_KINDS,
  LIST_NAME,
  LIST_TITLE,
  groupHead,
  paginate,
  summaryRows,
  type ListKind,
  type OfficialGroup,
  type OfficialLine,
  type OfficialStudent,
  type PagePart,
  type Printed,
  type PrintedGroup,
} from '../app/official'
import { round1RuleText } from '../lib/labels'
import type { Round1Rules, Settings } from '../lib/types'
import { cx } from './ui'

/** ما يُطبع: خلاصة الأعداد، ثم القوائم الثلاث (كل منها كتاب مستقل بترقيم صفحاته) */
export type OfficialSection = 'summary' | ListKind
export const OFFICIAL_SECTIONS: OfficialSection[] = ['summary', ...LIST_KINDS]
export const SECTION_NAME: Record<OfficialSection, string> = { summary: 'خلاصة النتائج', ...LIST_NAME }

export interface OfficialMeta {
  settings: Pick<Settings, 'university_name' | 'college_name' | 'committee_head_name' | 'dean_name'>
  year: string
  /** أحكام الدور الأول للسنة (تُذكر في المنهجية بنصها) */
  rules?: Round1Rules | null
  /** المستبعدون وأسبابهم (يُذكرون في منهجية الخلاصة) */
  excluded: { postponed: number; withdrawn: number }
}

// قياسات بالبكسل (96 نقطة للبوصة): مسافة بين قائمتين في صفحة واحدة، وهامش أمان فوق التواقيع
const GAP = 16
const SAFE = 10
const SHEET_W = 794

/** لون هادئ لكل قسم؛ والمرحلة الأعلى أغمق في رأس القائمة (CLAUDE.md القسم 12). للمطبوعات وحدها */
const DEPT_COLORS = ['#2f5d7c', '#3f6b4f', '#7a5a2e', '#6b4a74', '#8a4b4b', '#3d6a70', '#5c5f33', '#4d5670']
const tint = (hex: string, strength: number) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - Number.parseInt(hex.slice(i, i + 2), 16)) * strength)).join(' ')})`

/** الأعمدة وعرض كل منها بالمليمتر (null = ما يتبقى من عرض الصفحة) */
type Column = [label: string, width: number | null]
const PASS_COLS: Column[] = [['ت', 11], ['الاسم', null], ['الجنس', 16], ['التقدير', 24], ['دور النجاح', 24], ['الملاحظات', 36]]
const FAIL_COLS: Column[] = [['ت', 10], ['الاسم', null], ['الجنس', 16], ['المادة', 58], ['الفصل', 15], ['الدرجة النهائية', 18], ['عدد المواد', 15]]
const SUMMARY_COLS: Column[] = [['القسم', null], ['المرحلة', 18], ['نوع الدراسة', 20], ['عدد الطلبة', 17], ['ناجح', 17], ['ناجح بالتحميل', 17], ['راسب', 17], ['نسبة النجاح', 19]]

const Cols = ({ of }: { of: Column[] }) => (
  <colgroup>
    {of.map(([label, width]) => (
      <col key={label} style={width ? { width: `${width}mm` } : undefined} />
    ))}
  </colgroup>
)
const Heads = ({ of }: { of: Column[] }) => (
  <tr>
    {of.map(([label]) => (
      <th key={label} scope="col">
        {label}
      </th>
    ))}
  </tr>
)

interface SheetPage {
  section: OfficialSection
  no: number
  of: number
  parts: PagePart[]
}

function Sheet({ page, meta, hidden, children }: { page: Pick<SheetPage, 'section' | 'no' | 'of'>; meta: OfficialMeta; hidden?: boolean; children?: ReactNode }) {
  const signs: [string, string | null][] = [
    ['رئيس اللجنة الامتحانية', meta.settings.committee_head_name],
    ['عضو اللجنة الامتحانية', null],
    ['عميد الكلية', meta.settings.dean_name],
  ]
  return (
    <section className={cx('of-sheet', hidden && 'hidden')} data-section={page.section} data-page={page.no} aria-label={`${SECTION_NAME[page.section]} — صفحة ${page.no} من ${page.of}`}>
      <header className="of-head">
        <div>
          <div>جمهورية العراق</div>
          <div>وزارة التعليم العالي والبحث العلمي</div>
          <div>{meta.settings.university_name}</div>
          <div>{meta.settings.college_name}</div>
          <div>اللجنة الامتحانية</div>
        </div>
        <img src="./logo.png" alt="" width={84} height={84} />
        <div className="of-ref">
          <div>العدد:</div>
          <div>التاريخ:&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/</div>
        </div>
      </header>
      <h2 className="of-title">{page.section === 'summary' ? 'خلاصة النتائج النهائية للطلبة' : LIST_TITLE[page.section]}</h2>
      <p className="of-sub">للعام الدراسي {meta.year}</p>
      <div className="of-body">{children}</div>
      <footer>
        <div className="of-sign">
          {signs.map(([label, name]) => (
            <div key={label}>
              <div className="of-sign-name">{name}</div>
              <div>{label}</div>
            </div>
          ))}
        </div>
        <div className="of-meta">
          <span>
            صفحة {page.no} من {page.of}
          </span>
          {page.no === page.of && <span>إعداد: م.م سفيان محمد</span>}
        </div>
      </footer>
    </section>
  )
}

function GroupTable({ group, list, from, to, cont, color }: { group: OfficialGroup; list: ListKind; from: number; to: number; cont: boolean; color: string }) {
  const cols = list === 'pass' ? PASS_COLS : FAIL_COLS
  const h = groupHead(group, list)
  const style = { '--of-ink': color, '--of-tint': tint(color, 0.1 * Math.min(group.stage, 4) + 0.02) } as CSSProperties
  return (
    <table className="of-table" data-group={group.key} data-list={list} style={style}>
      <Cols of={cols} />
      <thead>
        <tr className="of-group">
          <th colSpan={cols.length}>
            <span data-f="dept">{h.dept}</span>
            <i>|</i>
            <span data-f="stage">{h.stage}</span>
            <i>|</i>
            <span data-f="shift">{h.shift}</span>
            <i>|</i>العدد: <span data-f="total">{h.total}</span> (ذكور <span data-f="male">{h.male}</span> – إناث <span data-f="female">{h.female}</span>)
            {cont && <b> (تابع)</b>}
          </th>
        </tr>
        <Heads of={cols} />
      </thead>
      {group.lists[list].slice(from, to).map((x, i) => (list === 'pass' ? <PassRow key={x.id} x={x} no={from + i + 1} /> : <FailRows key={x.id} x={x} no={from + i + 1} />))}
    </table>
  )
}

function PassRow({ x, no }: { x: OfficialStudent; no: number }) {
  return (
    <tbody data-sid={x.id}>
      <tr>
        <td data-f="no">{no}</td>
        <td data-f="name" className="of-name">
          {x.name}
        </td>
        <td data-f="gender">{x.gender}</td>
        <td data-f="label">{x.label}</td>
        <td data-f="round">{x.round}</td>
        <td />
      </tr>
    </tbody>
  )
}

function FailRows({ x, no }: { x: OfficialStudent; no: number }) {
  const n = Math.max(1, x.lines.length)
  const lines: (OfficialLine | null)[] = x.lines.length ? x.lines : [null]
  return (
    <tbody data-sid={x.id}>
      {lines.map((l, i) => (
        <tr key={i}>
          {i === 0 && (
            <>
              <td data-f="no" rowSpan={n}>
                {no}
              </td>
              <td data-f="name" rowSpan={n} className="of-name">
                {x.name}
              </td>
              <td data-f="gender" rowSpan={n}>
                {x.gender}
              </td>
            </>
          )}
          <td className="of-name">
            <span data-f="subject">{l?.subject}</span>
            {l?.reason && (
              <small data-f="reason" className="of-reason">
                {l.reason}
              </small>
            )}
          </td>
          <td data-f="term">{l?.term}</td>
          <td data-f="grade">{l?.grade}</td>
          {i === 0 && (
            <td data-f="count" rowSpan={n}>
              {x.count}
            </td>
          )}
        </tr>
      ))}
    </tbody>
  )
}

/** جدول الخلاصة: صف لكل صف دراسي ثم المجموع، وتحته المصدر والمنهجية بنص القاعدة */
function SummaryTable({ groups, from, to, meta }: { groups: OfficialGroup[]; from: number; to: number; meta: OfficialMeta }) {
  const rows = summaryRows(groups)
  const shown = rows.slice(from, Math.min(to, rows.length))
  const { postponed, withdrawn } = meta.excluded
  return (
    <>
      {shown.length > 0 && (
        <table className="of-table" data-summary>
          <Cols of={SUMMARY_COLS} />
          <thead>
            <tr className="of-caption">
              <th colSpan={SUMMARY_COLS.length}>جدول (1): النتائج النهائية حسب القسم والمرحلة ونوع الدراسة{from > 0 && ' (تابع)'}</th>
            </tr>
            <Heads of={SUMMARY_COLS} />
          </thead>
          {shown.map((r) => {
            const g = groups.find((x) => x.key === r.key)
            return (
              <tbody key={r.key} data-key={r.key} className={g ? undefined : 'of-total'}>
                <tr>
                  {g ? (
                    <>
                      <td className="of-name">{g.department.name}</td>
                      <td>{g.stageText.replace('المرحلة ', '')}</td>
                      <td>{g.shift === 'morning' ? 'صباحية' : 'مسائية'}</td>
                    </>
                  ) : (
                    <td colSpan={3}>المجموع</td>
                  )}
                  <td data-f="students">{r.students}</td>
                  <td data-f="pass">{r.pass}</td>
                  <td data-f="carry">{r.carry}</td>
                  <td data-f="fail">{r.fail}</td>
                  <td data-f="rate">{r.rate}</td>
                </tr>
              </tbody>
            )
          })}
        </table>
      )}
      {to > rows.length && (
        <div className="of-notes" data-notes>
          <p>المصدر: سجلات الدرجات المعتمدة في نظام اللجنة الامتحانية.</p>
          <p>
            <b>طريقة الاحتساب:</b> تُعدّ المادة مجتازة إذا كانت درجتها النهائية 50 فأكثر، ويُشترط في المادة الوزارية أيضاً ألا تقل درجة الامتحان التقويمي عن 30 من 60. وتُحتسب النتيجة السنوية من مواد الفصلين الأول والثاني معاً
            بعد الدور الثاني: من اجتاز جميع المواد «ناجح»، ومن لم يجتز مادة أو مادتين «ناجح بالتحميل» (في المراحل الثلاث الأولى فقط)، ومن لم يجتز ثلاث مواد فأكثر «راسب». {round1RuleText(meta.rules)} ونسبة النجاح = (ناجح + ناجح بالتحميل) ÷ عدد الطلبة × 100.
          </p>
          <p>
            <b>المستبعدون من الإحصاء:</b>{' '}
            {postponed + withdrawn === 0 ? 'لا يوجد.' : `${postponed + withdrawn} (${[postponed && `مؤجل: ${postponed}`, withdrawn && `منسحب أو منتقل: ${withdrawn}`].filter(Boolean).join('، ')}).`}
          </p>
        </div>
      )}
    </>
  )
}

/** يصغّر صفحات A4 لعرض الشاشة، وتُطبع بقياسها الحقيقي (index.css: .of-scale) */
function Scaled({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [s, setS] = useState({ scale: 1, height: 0 })
  useLayoutEffect(() => {
    const update = () => {
      if (!box.current || !inner.current) return
      const scale = Math.min(1, box.current.clientWidth / SHEET_W)
      setS({ scale, height: Math.ceil(inner.current.offsetHeight * scale) })
    }
    update()
    const ro = new ResizeObserver(update)
    if (box.current) ro.observe(box.current)
    if (inner.current) ro.observe(inner.current)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} className="of-scale-box" style={{ height: s.height || undefined }}>
      <div ref={inner} className="of-scale" style={{ transform: `scale(${s.scale})` }}>
        {children}
      </div>
    </div>
  )
}

interface Props {
  groups: OfficialGroup[]
  meta: OfficialMeta
  show: OfficialSection | 'all'
  /** ترتيب الأقسام لاختيار اللون نفسه لكل قسم دائماً */
  departments: { id: string }[]
  /** ما ظهر فعلاً في الصفحات، ومشكلات التخطيط (تجاوز الصفحة) */
  onReady: (printed: Printed, layout: string[]) => void
}

/**
 * صفحات القوائم الرسمية. تُقاس ارتفاعات الصفوف مرة واحدة في نسخة مخفية، ثم تُقسم القوائم على صفحات ثابتة القياس،
 * ثم يُقرأ ما رُسم فعلاً ويُسلَّم للمدقّق: ما يُدقَّق هو نفسه ما يُطبع.
 */
export function OfficialSheets({ groups, meta, show, departments, onReady }: Props) {
  const [laid, setLaid] = useState<{ groups: OfficialGroup[]; pages: SheetPage[] } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const pages = laid?.groups === groups ? laid.pages : null
  const colorOf = (g: OfficialGroup) => DEPT_COLORS[Math.max(0, departments.findIndex((d) => d.id === g.department.id)) % DEPT_COLORS.length]

  useLayoutEffect(() => {
    if (!pages || !root.current) return
    onReady(readPrinted(root.current), layoutProblems(root.current))
  }, [pages, show, meta, onReady])

  if (!pages) return <Measure groups={groups} meta={meta} colorOf={colorOf} onDone={(p) => setLaid({ groups, pages: p })} />
  return (
    <Scaled>
      <div ref={root}>
        {pages.map((p) => (
          <Sheet key={`${p.section}-${p.no}`} page={p} meta={meta} hidden={show !== 'all' && show !== p.section}>
            {p.section === 'summary' ? (
              p.parts.map((part) => <SummaryTable key="s" groups={groups} from={part.from} to={part.to} meta={meta} />)
            ) : p.parts.length === 0 ? (
              <p className="of-empty">لا يوجد طلبة في هذه القائمة.</p>
            ) : (
              p.parts.map((part) => {
                const g = groups.find((x) => x.key === part.key)!
                return <GroupTable key={part.key} group={g} list={p.section as ListKind} from={part.from} to={part.to} cont={part.cont} color={colorOf(g)} />
              })
            )}
          </Sheet>
        ))}
      </div>
    </Scaled>
  )
}

function Measure({ groups, meta, colorOf, onDone }: { groups: OfficialGroup[]; meta: OfficialMeta; colorOf: (g: OfficialGroup) => string; onDone: (pages: SheetPage[]) => void }) {
  const ref: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const height = (el: Element | null | undefined) => el?.getBoundingClientRect().height ?? 0
    const pages = OFFICIAL_SECTIONS.flatMap((section) => {
      const avail = height(box.querySelector(`[data-section="${section}"] .of-body`)) - SAFE
      const tables = [...box.querySelectorAll<HTMLTableElement>(`[data-measure="${section}"] table`)]
      const blocks =
        section === 'summary'
          ? tables.map((t) => ({ key: 'summary', head: height(t.tHead), rows: [...[...t.querySelectorAll('tbody')].map(height), height(box.querySelector('[data-notes]')) + GAP] }))
          : tables.map((t) => ({ key: t.dataset.group!, head: height(t.tHead), rows: [...t.querySelectorAll('tbody')].map(height) }))
      const parts = paginate(blocks, avail, GAP)
      return parts.map((p, i) => ({ section, no: i + 1, of: parts.length, parts: p }))
    })
    onDone(pages)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups])
  return (
    <div className="of-measure" aria-hidden ref={ref}>
      {OFFICIAL_SECTIONS.map((section) => (
        <div key={section}>
          <Sheet page={{ section, no: 1, of: 1 }} meta={meta} />
          <div className="of-sheet of-long" data-measure={section}>
            {section === 'summary' ? (
              <SummaryTable groups={groups} from={0} to={Infinity} meta={meta} />
            ) : (
              groups.filter((g) => g.lists[section].length > 0).map((g) => <GroupTable key={g.key} group={g} list={section} from={0} to={Infinity} cont={false} color={colorOf(g)} />)
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

const text = (el: Element | null | undefined, f: string) => el?.querySelector(`[data-f="${f}"]`)?.textContent?.trim() ?? ''

/** يقرأ القوائم من الصفحات المرسومة نفسها (لا من البيانات التي بُنيت منها) */
export function readPrinted(root: HTMLElement): Printed {
  const groups: PrintedGroup[] = []
  for (const t of root.querySelectorAll<HTMLTableElement>('table[data-group]')) {
    const list = t.dataset.list as ListKind
    const key = t.dataset.group!
    const head = t.tHead
    const h = { dept: text(head, 'dept'), stage: text(head, 'stage'), shift: text(head, 'shift'), total: text(head, 'total'), male: text(head, 'male'), female: text(head, 'female') }
    let g = groups.find((x) => x.key === key && x.list === list)
    if (!g) groups.push((g = { list, key, ...h, students: [] }))
    for (const b of t.querySelectorAll<HTMLElement>('tbody[data-sid]'))
      g.students.push({
        id: b.dataset.sid!,
        no: text(b, 'no'),
        name: text(b, 'name'),
        gender: text(b, 'gender'),
        label: text(b, 'label'),
        round: text(b, 'round'),
        count: text(b, 'count'),
        lines: list === 'pass' ? [] : [...b.querySelectorAll('tr')].map((tr) => ({ term: text(tr, 'term'), subject: text(tr, 'subject'), grade: text(tr, 'grade'), reason: text(tr, 'reason') })),
      })
  }
  const summary = [...root.querySelectorAll<HTMLElement>('[data-summary] tbody[data-key]')].map((b) => ({
    key: b.dataset.key!,
    students: text(b, 'students'),
    pass: text(b, 'pass'),
    carry: text(b, 'carry'),
    fail: text(b, 'fail'),
    rate: text(b, 'rate'),
  }))
  return { groups, summary }
}

/** الفحص البصري آلياً: لا محتوى يغطي التواقيع أو يتجاوز حدود الصفحة، ولا نص يخرج من خانته */
export function layoutProblems(root: HTMLElement): string[] {
  const out: string[] = []
  for (const sheet of root.querySelectorAll<HTMLElement>('.of-sheet')) {
    if (sheet.offsetParent === null) continue
    const name = `${SECTION_NAME[sheet.dataset.section as OfficialSection]} — صفحة ${sheet.dataset.page}`
    const body = sheet.querySelector<HTMLElement>('.of-body')!
    if (body.scrollHeight > body.clientHeight + 1 || sheet.scrollHeight > sheet.clientHeight + 1) out.push(`${name}: المحتوى يتجاوز حدود الصفحة`)
    if (body.scrollWidth > body.clientWidth + 1) out.push(`${name}: الجدول أعرض من الصفحة`)
    if ([...sheet.querySelectorAll<HTMLElement>('td')].some((c) => c.scrollWidth > c.clientWidth + 1)) out.push(`${name}: نص أطول من خانته`)
  }
  return out
}
