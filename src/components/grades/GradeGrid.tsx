import { memo, useLayoutEffect, useMemo, useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { componentsOf, type ComponentDef } from '../../lib/calc'
import { fmtNum, withYears } from '../../lib/format'
import { keptNote } from '../../lib/kept'
import { SPECIAL_LABEL } from '../../lib/labels'
import { parseGradeInput } from '../../lib/parse'
import type { GradeComponent, SpecialCode, Student, Subject } from '../../lib/types'
import { cx } from '../ui'
import { pickOld, planPaste, type PastePlan, type PasteUndo } from './pasteGrades'
import type { DraftRow, ParsedRow } from './useGradeEditor'

interface Props {
  subject: Subject
  students: Student[]
  /** رقم التسلسل المعروض لكل طالب (موقعه في القائمة الكاملة حتى عند البحث) */
  numberOf: Map<string, number>
  drafts: Record<string, DraftRow>
  parsed: Record<string, ParsedRow>
  readOnly: boolean
  highlightMissing: boolean
  onChange: (studentId: string, patch: Partial<DraftRow>) => void
  /** كل طلبة القائمة (للمطابقة بالأسماء عند اللصق ولو كان الجدول مصفّى) */
  roster?: Student[]
  onPaste?: (plan: PastePlan, undo: PasteUndo) => void
  /** الطلبة الذين عُدّلت درجاتهم ولم تُحفظ بعد (للإشارة في الجدول) */
  dirtyIds?: ReadonlySet<string>
  /**
   * قفل كل جزء على حدة: السعي (يقفل متى رُفع إلى اللجنة) والامتحان النهائي مع الحالة الخاصة والملاحظات.
   * إن لم يُحدَّد فـ readOnly يقفل الجدول كله
   */
  lock?: { coursework: boolean; final: boolean }
  /** قائمة التدريسي: أعمدة السعي ومجموعه والحالة الخاصة والملاحظات، بلا امتحان نهائي ولا درجة نهائية ولا تقدير */
  courseworkOnly?: boolean
}

interface Layout {
  comps: ComponentDef[]
  cw: ComponentDef[]
  fin: ComponentDef[]
  showCwSum: boolean
  showFinSum: boolean
  courseworkMax: number
  cwOnly: boolean
  lockCw: boolean
  lockFin: boolean
}

/** معالجات ثابتة المرجع (تقرأ أحدث القيم من مرجع) حتى لا يُعاد رسم كل الصفوف عند الكتابة في صف واحد */
interface Handlers {
  change: (studentId: string, patch: Partial<DraftRow>) => void
  keyDown: (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => void
  paste: (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => void
  /** عند مغادرة الخلية: «غ» تصبح حالة خاصة، والدرجة تُكتب عدداً صحيحاً بعد الجبر */
  commit: (studentId: string, key: GradeComponent, raw: string, max: number) => void
}

export function GradeGrid({ subject, students, numberOf, drafts, parsed, readOnly, highlightMissing, onChange, roster = students, onPaste, dirtyIds, lock, courseworkOnly = false }: Props) {
  const lockCw = lock ? lock.coursework : readOnly
  const lockFin = lock ? lock.final : readOnly
  const layout = useMemo<Layout>(() => {
    const all = componentsOf(subject)
    const cw = all.filter((c) => c.group === 'coursework')
    const fin = courseworkOnly ? [] : all.filter((c) => c.group === 'final')
    return {
      comps: [...cw, ...fin],
      cw,
      fin,
      showCwSum: cw.length > 1,
      showFinSum: fin.length > 1,
      courseworkMax: subject.coursework_max,
      cwOnly: courseworkOnly,
      lockCw,
      lockFin,
    }
  }, [subject, courseworkOnly, lockCw, lockFin])
  const { cw, fin, showCwSum, showFinSum } = layout
  const tableRef = useRef<HTMLTableElement>(null)
  const headRef = useRef<HTMLTableRowElement>(null)

  // ارتفاع صف العنوان الأول لتثبيت الصف الثاني تحته؛ يُقاس عند تغير الحجم فقط (لا عند كل ضغطة مفتاح)
  useLayoutEffect(() => {
    const head = headRef.current
    const table = tableRef.current
    if (!head || !table) return
    const apply = () => table.style.setProperty('--head-row-1', `${head.getBoundingClientRect().height}px`)
    apply()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(apply)
    ro.observe(head)
    return () => ro.disconnect()
  }, [])

  const latest = useRef({ students, layout, drafts, onChange, roster, onPaste })
  latest.current = { students, layout, drafts, onChange, roster, onPaste }

  const handlers = useMemo<Handlers>(() => {
    const focusCell = (r: number, c: number, down = 0) => {
      const at = (row: number) => tableRef.current?.querySelector<HTMLInputElement>(`input[data-r="${row}"][data-c="${c}"]`)
      let el = at(r)
      // صف المستوفي للمادة بلا خانات: يُتجاوز إلى الذي بعده
      while (!el && down && r >= 0 && r < latest.current.students.length) el = at((r += down))
      if (el) {
        el.focus()
        el.select()
      }
    }
    return {
      change: (id, patch) => latest.current.onChange(id, patch),
      // التنقل مثل Excel: الأسهم وEnter تنقل بين الخلايا مباشرة
      keyDown: (e, r, c) => {
        const moves: Record<string, [number, number]> = {
          Enter: e.shiftKey ? [r - 1, c] : [r + 1, c],
          ArrowDown: [r + 1, c],
          ArrowUp: [r - 1, c],
          ArrowLeft: [r, c + 1], // الاتجاه من اليمين لليسار: يسار = العمود التالي
          ArrowRight: [r, c - 1],
        }
        const to = moves[e.key]
        if (!to) return
        e.preventDefault()
        focusCell(to[0], to[1], to[0] - r)
      },
      commit: (id, key, raw, max) => {
        const p = parseGradeInput(raw, max)
        if (p.kind === 'special') latest.current.onChange(id, { [key]: '', special: p.code })
        else if (p.kind === 'number' && String(p.value) !== raw.trim()) latest.current.onChange(id, { [key]: String(p.value) })
      },
      paste: (e, r, c) => {
        const text = e.clipboardData.getData('text/plain')
        if (!/[\t\n]/.test(text.trim())) return
        e.preventDefault()
        const { students: list, layout: lay, onChange: change } = latest.current
        const plan = planPaste(text, list, r, latest.current.roster)
        const undo: PasteUndo = []
        for (const { student: st, cells } of plan.rows) {
          if (latest.current.drafts[st.id]?.kept_year) continue
          const patch: Partial<DraftRow> = {}
          cells.forEach((raw, dc) => {
            const comp = lay.comps[c + dc]
            if (!comp) return
            // لا يُلصق في جزء مقفل (السعي المرفوع، أو الامتحان النهائي لمن لا يملكه)
            if (comp.group === 'coursework' ? lay.lockCw : lay.lockFin) return
            const p = parseGradeInput(raw, comp.max)
            if (p.kind === 'special') {
              patch.special = p.code
              patch[comp.key] = ''
            } else {
              patch[comp.key] = p.kind === 'number' ? String(p.value) : raw.trim()
            }
          })
          undo.push([st.id, pickOld(latest.current.drafts[st.id], patch)])
          change(st.id, patch)
        }
        latest.current.onPaste?.(plan, undo)
      },
    }
  }, [])

  // قائمة التدريسي: أعمدة السعي بعرض ثابت ويأخذ اسم الطالب ما بقي (لا تتمدد خانات الأرقام على عرض الصفحة)
  const head = (c: ComponentDef) => (
    <th key={c.key} className={cx('px-1 py-2 text-center text-caption font-medium text-muted', courseworkOnly && 'w-40')}>
      {c.group === 'coursework' ? (cw.length > 1 ? c.label.replace('السعي ', '') : 'الدرجة') : fin.length > 1 ? c.label.replace(' النهائي', '') : 'الدرجة'}
      <span className="block font-normal tabular-nums text-faint">({c.max})</span>
    </th>
  )

  return (
    <table ref={tableRef} className={cx('grade-grid w-full text-sm', courseworkOnly ? 'min-w-[720px]' : 'min-w-[860px]')}>
      <thead>
        <tr ref={headRef}>
          <th rowSpan={2} className="sticky-col start-0 w-11 px-2 py-2 text-center text-caption font-medium text-muted">ت</th>
          <th rowSpan={2} className="sticky-col start-11 min-w-56 px-3 py-2 text-start text-caption font-medium text-muted">اسم الطالب</th>
          {cw.length > 0 && (
            <th colSpan={cw.length + (showCwSum ? 1 : 0)} className="grid-group px-2 py-2 text-center text-meta font-semibold text-ink">
              السعي الفصلي ({subject.coursework_max}%)
            </th>
          )}
          {fin.length > 0 && (
            <th colSpan={fin.length + (showFinSum ? 1 : 0)} className="grid-group px-2 py-2 text-center text-meta font-semibold text-ink">
              الامتحان النهائي ({100 - subject.coursework_max}%)
            </th>
          )}
          {!courseworkOnly && (
            <>
              <th rowSpan={2} className="grid-group w-20 px-2 py-2 text-center text-meta font-semibold text-ink">
                الدرجة النهائية
                <span className="block font-normal text-faint">(100)</span>
              </th>
              <th rowSpan={2} className="w-20 px-2 py-2 text-center text-caption font-medium text-muted">التقدير</th>
            </>
          )}
          <th rowSpan={2} className="w-24 px-2 py-2 text-center text-caption font-medium text-muted">حالة خاصة</th>
          <th rowSpan={2} className="min-w-32 px-2 py-2 text-start text-caption font-medium text-muted">ملاحظات</th>
        </tr>
        <tr>
          {cw.map(head)}
          {showCwSum && (
            <th className={cx('px-1 py-2 text-center text-caption font-medium text-muted', courseworkOnly && 'w-28')}>
              المجموع<span className="block font-normal tabular-nums text-faint">({subject.coursework_max})</span>
            </th>
          )}
          {fin.map(head)}
          {showFinSum && (
            <th className="px-1 py-2 text-center text-caption font-medium text-muted">
              المجموع<span className="block font-normal tabular-nums text-faint">({100 - subject.coursework_max})</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {students.map((st, r) => (
          <GradeRow
            key={st.id}
            st={st}
            r={r}
            n={numberOf.get(st.id)}
            d={drafts[st.id]}
            p={parsed[st.id]}
            layout={layout}
            highlightMissing={highlightMissing}
            dirty={!!dirtyIds?.has(st.id)}
            h={handlers}
          />
        ))}
      </tbody>
    </table>
  )
}

interface RowProps {
  st: Student
  r: number
  n: number | undefined
  d: DraftRow | undefined
  p: ParsedRow | undefined
  layout: Layout
  highlightMissing: boolean
  dirty: boolean
  h: Handlers
}

const sumCell = (v: number | null, max: number) => (
  <td className="cell-sum px-2 text-center text-body font-medium tabular-nums text-muted">
    {v == null ? '' : `${fmtNum(v)}`}
    <span className="sr-only"> من {max}</span>
  </td>
)

/** صف طالب واحد — لا يُعاد رسمه إلا إذا تغيرت درجاته أو حالته */
const GradeRow = memo(function GradeRow({ st, r, n, d, p, layout, highlightMissing, dirty, h }: RowProps) {
  const { cw, fin, showCwSum, showFinSum, courseworkMax, cwOnly, lockCw, lockFin } = layout
  // الحالة الخاصة والملاحظة: يسجّلها التدريسي مع السعي، وأعضاء اللجنة مع الامتحان النهائي
  const lockSn = cwOnly ? lockCw : lockFin
  const res = p?.result
  const inactive = st.status !== 'active'
  const fail = res?.total != null && res.passed === false
  let ci = 0
  const cell = (c: ComponentDef, col: number) => {
    const err = p?.errors[c.key]
    const val = d?.[c.key] ?? ''
    const missing = highlightMissing && !p?.values.special && val.trim() === '' && !inactive
    const locked = c.group === 'coursework' ? lockCw : lockFin
    return (
      <td key={c.key} className={cx('p-0.5', err && 'cell-error', missing && 'cell-missing')} title={err}>
        <input
          className="cell-input"
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${c.label} — ${st.full_name}`}
          data-r={r}
          data-c={col}
          value={val}
          disabled={locked}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => h.change(st.id, { [c.key]: e.target.value })}
          onBlur={(e) => h.commit(st.id, c.key, e.target.value, c.max)}
          onKeyDown={(e) => h.keyDown(e, r, col)}
          onPaste={(e) => h.paste(e, r, col)}
        />
      </td>
    )
  }
  if (res?.kept)
    return (
      <tr data-kept={st.id}>
        <td className="sticky-col start-0 px-2 text-center text-caption tabular-nums text-muted">{n}</td>
        <td className="sticky-col start-11 px-3 py-1 font-medium whitespace-nowrap">{st.full_name}</td>
        <td colSpan={cw.length + (showCwSum ? 1 : 0) + fin.length + (showFinSum ? 1 : 0)} className="h-[38px] px-3 text-caption text-muted">
          {withYears(keptNote(res))}
        </td>
        {!cwOnly && (
          <>
            <td className="px-2 text-center text-lead font-semibold tabular-nums text-ink">{fmtNum(res.finalTotal)}</td>
            <td className="px-2 text-center text-meta font-medium text-muted">{res.finalLabel}</td>
          </>
        )}
        <td />
        <td className="px-2 text-caption text-muted">{d?.note}</td>
      </tr>
    )
  return (
    <tr className={cx(inactive && 'opacity-55')}>
      <td className="sticky-col start-0 px-2 text-center text-caption tabular-nums text-muted">{n}</td>
      <td className="sticky-col start-11 px-3 py-1 font-medium whitespace-nowrap">
        {st.full_name}
        {inactive && <span className="ms-2 text-caption text-warning">({st.status === 'withdrawn' ? 'منسحب' : 'مؤجل'})</span>}
        {dirty && (
          <span className="row-dirty ms-2 inline-block size-1.5 rotate-45 bg-gold align-middle" title="عُدّلت ولم تُحفظ بعد">
            <span className="sr-only">عُدّلت ولم تُحفظ بعد</span>
          </span>
        )}
      </td>
      {cw.map((c) => cell(c, ci++))}
      {showCwSum && sumCell(res?.coursework ?? null, courseworkMax)}
      {fin.map((c) => cell(c, ci++))}
      {showFinSum && sumCell(res?.finalSum ?? null, 100 - courseworkMax)}
      {!cwOnly && (
        <>
          <td
            className={cx('px-2 text-center text-lead font-semibold tabular-nums', fail ? 'text-danger' : 'text-ink')}
            title={res?.belowFinalMin ? 'لم يبلغ الحد الأدنى في الامتحان النهائي (مادة تقويمية)' : undefined}
          >
            {res?.special ? <span className="text-meta text-warning">{SPECIAL_LABEL[res.special]}</span> : fmtNum(res?.total ?? null)}
            {!!p?.values.decision && (
              <span className="block text-caption font-medium text-gold-text" title="درجات قرار مضافة إلى المجموع">
                قرار +{fmtNum(p.values.decision)}
              </span>
            )}
            {res?.overridden && (
              <span className="block text-caption font-medium text-info" title="الدرجة النهائية مثبتة كما وردت من النظام السابق">
                النهائية {fmtNum(res.finalTotal)}
              </span>
            )}
          </td>
          <td className={cx('px-2 text-center text-meta font-medium', fail ? 'text-danger' : 'text-muted')}>{res?.label}</td>
        </>
      )}
      <td className="p-0.5">
        <select
          aria-label={`حالة خاصة — ${st.full_name}`}
          className={cx('h-[34px] w-full rounded-sm bg-transparent px-1 text-caption', d?.special ? 'font-semibold text-warning' : 'text-faint')}
          value={d?.special ?? ''}
          disabled={lockSn}
          onChange={(e) => h.change(st.id, { special: e.target.value as SpecialCode | '' })}
        >
          <option value="">—</option>
          {Object.entries(SPECIAL_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </td>
      <td className="p-0.5">
        <input
          className="cell-input text-start! px-2 text-caption"
          aria-label={`ملاحظة — ${st.full_name}`}
          value={d?.note ?? ''}
          disabled={lockSn}
          onChange={(e) => h.change(st.id, { note: e.target.value })}
        />
      </td>
    </tr>
  )
})
