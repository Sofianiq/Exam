// لصق الدرجات من Excel: بالترتيب (عمود الدرجات وحده)، أو بالأسماء إذا لُصق عمود الاسم معها.
// اللصق بالترتيب يضع الدرجات لغير أصحابها إن اختلف ترتيب الملف عن القائمة، لذلك تُطابَق الأسماء كلما وُجدت.
import { nameKey } from '../../app/health'
import { parseClipboardGrid, parseGradeInput } from '../../lib/parse'
import type { Student } from '../../lib/types'
import type { DraftRow } from './useGradeEditor'
import { ofStudents } from '../../lib/format'

export interface PastePlan {
  /** خلايا الدرجات لكل طالب، أولها للعمود الذي بدأ منه اللصق */
  rows: { student: Student; cells: string[] }[]
  /** طُوبقت الصفوف بالأسماء لا بالترتيب */
  byName: boolean
  /** أسماء لُصقت ولم تُطابق طالباً واحداً في القائمة */
  unmatched: string[]
  /** صفوف زادت بعد آخر طالب في القائمة (اللصق بالترتيب) */
  overflow: number
  /** في اللصق أسماء، لكنها ليست أسماء هذه القائمة: لا يُلصق شيء */
  foreign: boolean
}

/** القيم السابقة للخلايا التي غيّرها اللصق (لزر «تراجع») */
export type PasteUndo = [studentId: string, before: Partial<DraftRow>][]

export const pickOld = (before: DraftRow | undefined, patch: Partial<DraftRow>): Partial<DraftRow> =>
  Object.fromEntries((Object.keys(patch) as (keyof DraftRow)[]).map((k) => [k, before?.[k] ?? '']))

const ANY = Number.MAX_SAFE_INTEGER
const isValue = (cell: string) => parseGradeInput(cell, ANY).kind !== 'error'
/** خلية تشبه اسم شخص: كلمتان فأكثر وليست درجة ولا حالة */
const looksLikeName = (cell: string) => !isValue(cell) && (cell.match(/\p{L}{2,}/gu)?.length ?? 0) >= 2

/**
 * list: الطلبة كما يظهرون في الجدول (للصق بالترتيب من الصف start).
 * roster: كل طلبة القائمة (للمطابقة بالأسماء ولو كان الجدول مصفّى).
 */
export function planPaste(text: string, list: Student[], start: number, roster: Student[] = list): PastePlan {
  const grid = parseClipboardGrid(text)
  const plan: PastePlan = { rows: [], byName: false, unmatched: [], overflow: 0, foreign: false }
  const width = Math.max(0, ...grid.map((r) => r.length))
  const named = Array.from({ length: width }, (_, c) => grid.filter((r) => looksLikeName(r[c] ?? '')).length)
  const nameCol = named.indexOf(Math.max(...named))
  const filled = grid.filter((r) => r.some((c) => c.trim() !== '')).length

  if (width > 1 && named[nameCol] > 0 && named[nameCol] >= filled / 2) {
    const byKey = new Map<string, Student[]>()
    for (const st of roster) byKey.set(nameKey(st.full_name), [...(byKey.get(nameKey(st.full_name)) ?? []), st])
    // أعمدة الدرجات بعد الاسم؛ ويُتجاوز عمود نصي بينهما (الجنس مثلاً)
    const cols = Array.from({ length: width - nameCol - 1 }, (_, i) => nameCol + 1 + i).filter((c) => {
      const cells = grid.map((r) => (r[c] ?? '').trim()).filter(Boolean)
      return cells.length === 0 || cells.filter(isValue).length >= cells.length / 2
    })
    const used = new Set<string>()
    for (const r of grid) {
      const name = r[nameCol] ?? ''
      const found = byKey.get(nameKey(name)) ?? []
      if (found.length === 1 && !used.has(found[0].id)) {
        used.add(found[0].id)
        plan.rows.push({ student: found[0], cells: cols.map((c) => r[c] ?? '') })
      } else if (looksLikeName(name) && cols.some((c) => (r[c] ?? '').trim() !== '' && isValue(r[c]))) plan.unmatched.push(name.trim())
    }
    plan.byName = true
    if (!plan.rows.length || plan.unmatched.length > plan.rows.length) return { ...plan, rows: [], foreign: true }
    return plan
  }

  grid.forEach((cells, i) => {
    const student = list[start + i]
    if (student) plan.rows.push({ student, cells })
    else if (cells.some((c) => c.trim() !== '')) plan.overflow++
  })
  return plan
}

/** رسالة نتيجة اللصق للمستخدم */
export function pasteMessage(p: PastePlan): { tone: 'info' | 'warning' | 'error'; text: string } {
  const some = (names: string[]) => `${names.slice(0, 4).join('، ')}${names.length > 4 ? ` و${names.length - 4} غيرهم` : ''}`
  if (p.foreign) return { tone: 'error', text: 'لم يُلصق شيء: الأسماء الملصقة ليست أسماء طلبة هذه القائمة.' }
  if (p.byName)
    return p.unmatched.length
      ? { tone: 'warning', text: `لُصقت درجات ${ofStudents(p.rows.length)} بمطابقة الأسماء، ولم يُطابَق ${p.unmatched.length}: ${some(p.unmatched)}. أدخل درجاتهم يدوياً.` }
      : { tone: 'info', text: `لُصقت درجات ${ofStudents(p.rows.length)} بمطابقة الأسماء` }
  return p.overflow
    ? { tone: 'warning', text: `زاد اللصق ${p.overflow} صفاً على القائمة. تأكد من أن الملف بترتيب القائمة نفسه، أو الصق عمود الاسم مع الدرجة لتُطابَق بالأسماء.` }
    : { tone: 'info', text: `تم لصق درجات ${ofStudents(p.rows.length)}` }
}
