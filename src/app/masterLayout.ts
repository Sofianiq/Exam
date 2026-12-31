import { fmtNum, unitsLabel } from '../lib/format'
import { round2, type RowResult, type StudentSummary } from '../lib/calc'
import { CARRIED_MARK, carriedNote } from '../lib/carried'
import { KEPT_MARK, KEPT_WORD, keptNote } from '../lib/kept'
import type { Grade, SpecialCode, Subject } from '../lib/types'

/**
 * ترتيب أعمدة الماستر شيت كما في سجل درجات برنامج اللجنة الامتحانية:
 * لكل مادة: الدور الأول (السعي 40%، الامتحان النهائي 60%) ← الدور الثاني (الامتحان النهائي 60%) لمن امتحن فيه ← الدرجة النهائية 100%.
 * الامتحان النهائي عمود واحد يجمع العملي والنظري (قرار المستخدم، CLAUDE.md القسم 12)؛ وتفصيلهما في قائمة المادة، وتلميحاً على الشاشة.
 * لا يظهر عمود الدور الثاني إلا إذا امتحن فيه طالب واحد على الأقل. في النتيجة السنوية تظهر الدرجة النهائية لكل مادة فقط.
 * درجة القرار: في خانة الدرجة النهائية الدرجة السابقة في مربع مشطوب بخط أحمر مائل، وبجانبها الدرجة بعد القرار،
 * وتحتهما خط أحمر خفيف. (في Excel لها عمود «قبل القرار» ملاصق، لتبقى الدرجة رقماً يُجمع.)
 * دالة نقية تستخدمها الشاشة والطباعة وتصدير Excel.
 */

export type MsKind = 'cw' | 'exam' | 'r2exam' | 'final'

export interface MsCol {
  kind: MsKind
  /** عنوان العمود (يُكتب عمودياً) */
  label: string
  /** الدرجة العظمى للعمود */
  max: number | null
}

export interface MsGroup {
  subject: Subject
  /** موضع المادة في نتائج الطالب */
  index: number
  r1: MsCol[]
  r2: MsCol[]
  final: MsCol
  /** غيّر قرار درجة طالب واحد على الأقل في المادة: خانة الدرجة النهائية أوسع لتتسع للدرجتين */
  decided: boolean
  /** كل أعمدة المادة بالترتيب: الدور الأول ثم الثاني ثم الدرجة النهائية */
  cols: MsCol[]
}

export type MsTone = 'r2' | 'carried' | 'updated' | 'kept' | 'fail' | 'special'

export interface MsCell {
  text: string
  /** القيمة الرقمية (لتصدير Excel) */
  value: number | string | null
  tone?: MsTone
  /** الدرجة السابقة إن غيّرها قرار: تُرسم بجانب الجديدة في مربع مشطوب بخط أحمر مائل، وتحتهما خط أحمر خفيف */
  before?: number
  /** علامة صغيرة بجانب الدرجة على الشاشة: ت = حُدّثت بامتحان التحميل، س = مستوفاة من سنة سابقة، د2 = حُسمت في الدور الثاني (في النتيجة السنوية) */
  mark?: 'ت' | 'س' | 'د2'
  /** تفصيل العلامة (تلميح على الشاشة) */
  hint?: string
  /** سطر صغير تحت الدرجة في الورقة المطبوعة يفسّر اختلافها عن مجموع أجزائها عند التدقيق اليدوي */
  note?: string
}

/** الحالات الخاصة برمز مختصر داخل الأعمدة الضيقة */
export const SPECIAL_SHORT: Record<SpecialCode, string> = { absent: 'غ', banned: 'ح', postponed: 'م' }

type MasterRow = { results: RowResult[]; grades: (Grade | undefined)[]; summary: StudentSummary }

const hasR2Data = (g: Grade | undefined) => g != null && (g.r2_final_practical != null || g.r2_final_theory != null || g.r2_special != null)

export function masterGroups(subjects: Subject[], rows: MasterRow[], compact: boolean): MsGroup[] {
  return subjects.map((subject, index) => {
    const final: MsCol = { kind: 'final', label: 'الدرجة النهائية', max: 100 }
    const decided = rows.some((row) => row.results[index]?.beforeDecision != null)
    if (compact) return { subject, index, r1: [], r2: [], final, decided, cols: [final] }
    const examMax = round2(subject.practical_max + subject.final_max)
    const r1: MsCol[] = []
    if (subject.coursework_max > 0) r1.push({ kind: 'cw', label: 'السعي', max: subject.coursework_max })
    if (examMax > 0) r1.push({ kind: 'exam', label: 'الامتحان النهائي', max: examMax })
    const r2: MsCol[] = []
    if (examMax > 0 && rows.some((row) => row.results[index]?.needsR2 && hasR2Data(row.grades[index]))) r2.push({ kind: 'r2exam', label: 'الامتحان النهائي', max: examMax })
    return { subject, index, r1, r2, final, decided, cols: [...r1, ...r2, final] }
  })
}

/** عنوان المادة: الاسم ثم الوحدات */
export const groupTitle = (s: Subject) => `${s.name}`
export const groupUnits = (s: Subject) => `${s.units ? unitsLabel(s.units) : 'الوحدات غير محددة'}${s.ministerial ? ' · وزارية' : ''}`

const num = (v: number | null | undefined): MsCell => ({ text: fmtNum(v ?? null), value: v ?? null })
/** درجة المادة كما تُكتب: رقمها أو رمز حالتها */
const gradeText = (r: RowResult) => (r.finalSpecial ? SPECIAL_SHORT[r.finalSpecial] : fmtNum(r.finalTotal))
const special = (code: SpecialCode): MsCell => ({ text: SPECIAL_SHORT[code], value: SPECIAL_SHORT[code], tone: 'special' })

/** درجة الامتحان مجموعةً من جزأيها؛ ولا يُكتب جزء واحد كأنه الدرجة كلها */
function examCell(subject: Subject, sum: number | null, practical: number | null | undefined, theory: number | null | undefined): MsCell {
  const cell = num(sum)
  if (subject.practical_max <= 0 || subject.final_max <= 0) return cell
  if (sum != null) cell.hint = `العملي النهائي ${fmtNum(practical ?? null)} + النظري ${fmtNum(theory ?? null)}`
  else if (practical != null) cell.hint = `العملي النهائي ${fmtNum(practical)}، والنظري لم يُدخل بعد`
  else if (theory != null) cell.hint = `النظري ${fmtNum(theory)}، والعملي النهائي لم يُدخل بعد`
  return cell
}

export function masterCell(group: MsGroup, col: MsCol, row: MasterRow, compact: boolean): MsCell {
  const r = row.results[group.index]
  const g = row.grades[group.index]
  if (!r) return { text: '', value: null }
  switch (col.kind) {
    case 'cw':
      return num(r.coursework)
    case 'exam':
      return r.special ? special(r.special) : examCell(group.subject, r.finalSum, g?.final_practical, g?.final_theory)
    case 'r2exam':
      // درجة الدور الثاني لمن يحق له فقط (راسب في الأول أو حالة خاصة)
      if (!r.needsR2 || !hasR2Data(g)) return { text: '', value: null }
      return { ...(r.r2Special ? special(r.r2Special) : examCell(group.subject, r.r2FinalSum, g?.r2_final_practical, g?.r2_final_theory)), tone: 'r2' }
    case 'final': {
      const was = r.carried ? `${CARRIED_MARK} ${gradeText(r.carried.before)}` : undefined
      if (r.finalSpecial) return r.carried ? { ...special(r.finalSpecial), mark: CARRIED_MARK, hint: carriedNote(r), note: was } : special(r.finalSpecial)
      if (r.finalTotal == null) return { text: '', value: null }
      const cell: MsCell = num(r.finalTotal)
      // المعيد لا يؤدي ما اجتازه: درجة من سنة سابقة، فلا سعي بجانبها ولا امتحان
      if (r.kept) return { ...cell, tone: 'kept', mark: KEPT_MARK, note: KEPT_WORD, hint: keptNote(r) }
      if (r.beforeDecision != null) {
        cell.before = r.beforeDecision
        cell.hint = `الدرجة قبل القرار ${fmtNum(r.beforeDecision)}، وبعده ${fmtNum(r.finalTotal)}`
      }
      if (r.finalPassed === false) {
        // المادة الراسبة لطالب «ناجح بالتحميل» = مادة محمل بها
        cell.tone = row.summary.status === 'pass_carry' ? 'carried' : 'fail'
      } else if (r.carried) {
        cell.tone = 'updated'
      }
      // درجة كان محملاً بمادتها وحُدّثت بامتحان لاحق: لا تُقرأ كأنها درجة سنتها
      if (r.carried) {
        cell.mark = CARRIED_MARK
        cell.hint = carriedNote(r)
        cell.note = was
      } else if (r.finalBelowMin) {
        // مجموعها 50 فأكثر ولم تُجتز: امتحان المادة الوزارية دون حده الأدنى
        const exam = r.finalRound === 2 ? r.r2FinalSum : r.finalSum
        cell.note = `دون ${fmtNum(group.subject.final_min)}`
        cell.hint = `الامتحان التقويمي ${fmtNum(exam)} أقل من ${fmtNum(group.subject.final_min)}`
        if (compact && r.finalRound === 2) cell.mark = 'د2'
      } else if (compact) {
        if (r.finalRound === 2) cell.note = cell.mark = 'د2'
      } else if (r.overridden) {
        // درجة مثبتة كما وردت من النظام السابق وتخالف مجموع أجزائها
        if ((r.r2Total ?? r.total) !== r.finalTotal) cell.note = 'مثبتة'
      } else if (r.finalRound === 2 && r.r2Raw != null && r.r2Raw !== r.finalTotal) {
        cell.note = `(${fmtNum(r.r2Raw)})`
        cell.hint = [cell.hint, `المجموع قبل خصم الدور الثاني ${fmtNum(r.r2Raw)}`].filter(Boolean).join('؛ ')
      }
      return cell
    }
  }
}

/** مجموع الدرجات الموزون (الدرجة × الوحدات) والمعدل (المجموع ÷ الوحدات) */
export const masterTotals = (summary: StudentSummary) => ({ total: summary.weightedSum, average: summary.average, units: summary.units })

export const TOTALS_CAPTION = { total: 'الدرجة × الوحدات', average: 'المجموع ÷ الوحدات' }

/** ترتيب طلبة الماستر شيت: التسلسل المعتمد، أو أبجدياً، أو تنازلياً حسب المعدل */
export type MsOrder = 'seq' | 'name' | 'avg'
/** تصفية حسب النتيجة (المنسحب والمؤجل يظهران في «الكل» فقط) */
export type MsShow = 'all' | 'pass' | 'pass_carry' | 'carry' | 'fail' | 'incomplete'

export const MS_SHOW_LABEL: Record<MsShow, string> = {
  all: 'الكل',
  pass: 'الناجحون',
  pass_carry: 'المحمّلون',
  carry: 'المكملون',
  fail: 'الراسبون',
  incomplete: 'غير المكتملة',
}

type Brief = Pick<StudentSummary, 'status' | 'average'>
type ArrangeRow = { student: { full_name: string; status: string }; summary: Brief; before?: Brief }
/** التصفية والأعداد والترتيب بنتيجة نهاية السنة، فتطابق القوائم الرسمية ولو حُدّثت بعدها درجة مادة محمل بها */
const settled = (r: ArrangeRow): Brief => r.before ?? r.summary

export function msMatches(show: MsShow, row: ArrangeRow): boolean {
  if (show === 'all') return true
  if (row.student.status !== 'active') return false
  const st = settled(row).status
  if (show === 'pass') return st === 'pass' || st === 'pass_r2' || st === 'pass_carry'
  if (show === 'incomplete') return st === 'incomplete' || st === 'none'
  return st === show
}

export function arrangeRows<T extends ArrangeRow>(rows: T[], order: MsOrder, show: MsShow): T[] {
  const list = rows.filter((r) => msMatches(show, r))
  if (order === 'name') return [...list].sort((a, b) => a.student.full_name.localeCompare(b.student.full_name, 'ar'))
  if (order === 'avg')
    return [...list].sort((a, b) => (settled(b).average ?? -1) - (settled(a).average ?? -1) || a.student.full_name.localeCompare(b.student.full_name, 'ar'))
  return list
}
