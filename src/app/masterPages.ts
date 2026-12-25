// تخطيط الماستر شيت المطبوع: ورق A3 أفقي دائماً، و10 طلبة في كل ورقة، بأكبر أرقام يسمح بها عدد الأعمدة ليسهل التدقيق اليدوي.
// كل القياسات بالمليمتر (والخط بالنقطة) ومحسوبة هنا لا متروكة للمتصفح، فتخرج الورقة نفسها من كل جهاز.
import type { StudentSummary } from '../lib/calc'
import type { StudentStatus } from '../lib/types'
import { masterCell, type MsGroup } from './masterLayout'

/** عدد الطلبة في الورقة الواحدة (طلب اللجنة) */
export const MS_PAGE_ROWS = 10

export interface MsPage<T> {
  no: number
  /** تسلسل أول طالب في الورقة */
  from: number
  rows: T[]
}

export function msPages<T>(rows: T[]): MsPage<T>[] {
  const out: MsPage<T>[] = []
  for (let i = 0; i < rows.length; i += MS_PAGE_ROWS) out.push({ no: out.length + 1, from: i + 1, rows: rows.slice(i, i + MS_PAGE_ROWS) })
  return out
}

/** مقاس الورقة وهوامشها (المليمتر) */
export const MS_SHEET = { width: 420, height: 297, padX: 8, padTop: 7, padBottom: 5.5 }
const INNER = MS_SHEET.width - 2 * MS_SHEET.padX

/** ارتفاع كل جزء من الورقة عدا صفوف الطلبة؛ وما يبقى يُقسم على عشرة صفوف */
export const MS_HEIGHT = { head: 23, strip: 8, gap: 2, term: 6.5, subject: 14.5, round: 6, label: 24, annual: 25, control: 8, legend: 11, sign: 19.5, foot: 5 }

/** عرض خانة الدرجة النهائية نسبةً إلى عمود درجة واحد: أوسع (قد تبلغ 100)، وضعفها حيث وُجدت درجة قرار لتتسع للدرجتين */
const FINAL = { term: 1.25, termDecided: 2.35, annual: 1, annualDecided: 1.6 }

export interface MsLayout {
  /** عرض الأعمدة الثابتة */
  seq: number
  name: number
  sum: number
  average: number
  rank: number
  result: number
  check: number
  /** عرض أعمدة كل مادة بترتيبها */
  cols: number[][]
  /** أحرف السطر الواحد في خانة النتيجة */
  line: number
  /** ارتفاع صف الطالب */
  row: number
  /** مقاس أرقام الدرجات (نقطة) */
  digits: number
}

/** عرض الرقم الواحد من IBM Plex Sans Arabic نسبةً إلى مقاس الخط، والنقطة بالمليمتر */
const DIGIT = 0.6
const PT = 25.4 / 72

/** مقاس سطور التفصيل في خانة النتيجة */
export const RESULT_PT = 7.4

/** أكبر مقاس خط يتسع به رقم من عدد خانات في عرض معلوم */
export const fitDigits = (chars: number, width: number, max: number, pad = 1.3) => Math.min(max, Math.floor(((width - pad) / (chars * DIGIT * PT)) * 10) / 10)

export function msLayout(groups: MsGroup[], annual: boolean, twoTerms: boolean): MsLayout {
  const weights = groups.map((g) => g.cols.map((c) => (c.kind !== 'final' ? 1 : annual ? (g.decided ? FINAL.annualDecided : FINAL.annual) : g.decided ? FINAL.termDecided : FINAL.term)))
  const total = weights.flat().reduce((a, b) => a + b, 0) || 1
  // أعمدة كثيرة: تضيق الأعمدة الثابتة لتتسع أعمدة الدرجات
  const fixed =
    total > 50
      ? { seq: 7, name: 42, sum: 13.5, average: 14.5, rank: 7.5, result: 30, check: 8 }
      : total > 34
        ? { seq: 7.5, name: 46, sum: 15, average: 16, rank: 8.5, result: 33, check: 9 }
        : { seq: 9, name: 54, sum: 17, average: 19, rank: 10, result: 40, check: 11 }
  const free = INNER - Object.values(fixed).reduce((a, b) => a + b, 0)
  const unit = Math.min(annual ? 21 : 12.5, free / total)
  const spare = free - unit * total
  const h = MS_HEIGHT
  const thead = annual ? (twoTerms ? h.term : 0) + h.annual : h.subject + h.round + h.label
  const used = MS_SHEET.padTop + MS_SHEET.padBottom + h.head + h.strip + 2 * h.gap + thead + h.control + h.legend + h.sign + h.foot
  const result = fixed.result + spare * 0.6
  return {
    ...fixed,
    name: fixed.name + spare * 0.4,
    result,
    line: Math.floor((result - 2.8) / (RESULT_PT * PT * 0.47)),
    cols: weights.map((g) => g.map((w) => unit * w)),
    row: Math.floor(((MS_SHEET.height - used) / MS_PAGE_ROWS) * 100) / 100,
    // هامش أبيض بين الرقم وجاره؛ ويضيق مع كثرة الأعمدة حتى لا تصغر الأرقام كثيراً
    digits: fitDigits(2, unit, annual ? 17 : 15.5, total > 50 ? 0.75 : 1.3),
  }
}

/**
 * مقاس خط نص عربي (اسم مادة أو طالب) ليتسع في عرض وعدد أسطر: لا تُكسر كلمة ولا يتجاوز الخلية.
 * متوسط عرض الحرف مقاس من الخط نفسه: 0.35–0.47 من مقاسه (والمستعمل أعلاه، ليبقى هامش أمان).
 */
export function fitText(text: string, width: number, lines: number, max: number, min = 6, char = 0.47): number {
  const longest = Math.max(1, ...text.split(/\s+/).map((w) => w.length))
  const byWord = width / (longest * char * PT)
  // الالتفاف لا يملأ السطر كاملاً
  const byLines = (width * lines * (lines > 1 ? 0.84 : 1)) / (Math.max(1, text.length) * char * PT)
  return Math.max(min, Math.floor(Math.min(max, byWord, byLines) * 10) / 10)
}

type Row = Parameters<typeof masterCell>[2]

/** مجموع كل عمود في الورقة: يقارنه المدقق بجمعه اليدوي. null = لا أرقام في العمود */
export function msPageTotals(groups: MsGroup[], rows: Row[], annual: boolean): (number | null)[][] {
  return groups.map((g) =>
    g.cols.map((c) => {
      const nums = rows.map((r) => masterCell(g, c, r, annual).value).filter((v): v is number => typeof v === 'number')
      return nums.length ? nums.reduce((a, b) => a + b, 0) : null
    }),
  )
}

/** يذكر من الأسماء ما يتسع له المكان، ثم عدد الباقي (وهي مؤشرة كلها بالأحمر في صف الطالب) */
export function clipNames(names: string[], limit: number): string {
  const out: string[] = []
  let used = 0
  for (const n of names) {
    if (out.length && used + n.length + 2 > limit) break
    // اسم أطول من المكان كله: يُقص عند آخر كلمة تتسع
    out.push(n.length > limit ? `${n.slice(0, limit).replace(/\s+\S*$/, '')}…` : n)
    used += n.length + 2
  }
  const rest = names.length - out.length
  const more = rest === 1 ? 'مادة أخرى' : rest === 2 ? 'مادتان أخريان' : `${rest} ${rest < 11 ? 'مواد' : 'مادة'} أخرى`
  return out.join('، ') + (rest ? ` و${more}` : '')
}

export interface StatusBrief {
  word: string
  detail: string | null
  tone: 'pass' | 'carry' | 'fail' | 'muted'
}

/** النتيجة في خانة الورقة: كلمة كبيرة، وتحتها المواد أو السبب */
export function statusBrief(s: StudentSummary, student: StudentStatus, limit = 70): StatusBrief {
  if (student !== 'active') return { word: student === 'withdrawn' ? 'منسحب' : 'مؤجل', detail: null, tone: 'muted' }
  const names = () => clipNames(s.finalFailed, limit)
  switch (s.status) {
    case 'carry':
      return { word: 'مكمل', detail: names(), tone: 'carry' }
    case 'pass_carry':
      return { word: 'ناجح بالتحميل', detail: names(), tone: 'pass' }
    case 'fail':
      return s.bar
        ? { word: 'راسب في الدور الأول', detail: s.bar === 'absence' ? 'غياب بلا عذر' : 'لم يجتز أكثر من نصف المواد', tone: 'fail' }
        : { word: 'راسب', detail: names(), tone: 'fail' }
    case 'incomplete':
      return { word: 'غير مكتملة', detail: s.missing ? `تنقص ${s.missing} ${s.missing > 2 && s.missing < 11 ? 'مواد' : 'مادة'}` : null, tone: 'muted' }
    case 'none':
      return { word: '—', detail: null, tone: 'muted' }
    default:
      return s.cleared.length ? { word: 'ناجح', detail: `كان محملاً بـ: ${clipNames(s.cleared, limit - 14)}`, tone: 'pass' } : { word: s.statusText, detail: null, tone: 'pass' }
  }
}
