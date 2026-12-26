// قياسات نتيجة الطالب المطبوعة (نصف ورقة A4 أفقية: 148.5 × 210 مم): مقاس خط المواد من عددها وطول أسمائها،
// فتبقى مواد الفصلين كلها في الورقة بأكبر خط يتسع، ولا يزيد اسم مادة على سطرين. دوال نقية تُختبر بمعزل عن الواجهة.
import { FONT, spans, textWidth } from './textFit'

const PT = 25.4 / 72
/** عرض محتوى النتيجة بين هامشيها، والمسافة بين عمودي الفصلين */
export const SLIP_WIDTH = 131.5
export const SLIP_GAP = 7
/** أعمدة نتيجة الفصل الواحد: التسلسل، والوحدات، والتقدير، والنتيجة (والمادة ما بقي) */
const SINGLE = { no: 6, units: 14, grade: 21, note: 20, gap: 2 }
/** هامش النص من طرفي شريط الفصل وصفوف مواده */
const INSET = 1.4
const COLUMN = (SLIP_WIDTH - SLIP_GAP) / 2 - 2 * INSET
const SINGLE_NAME = SLIP_WIDTH - 2 * INSET - SINGLE.no - SINGLE.units - SINGLE.grade - SINGLE.note - 4 * SINGLE.gap

/** ارتفاع ما يتسع لصفوف المواد والملاحظات تحتها (مم)، مقيس على الورقة المطبوعة */
const ROOM = { two: 95.7, one: 96.3 }
/** سطر الملاحظات (مم)، ومقاس خطها (بالنقطة) */
export const NOTE_LINE = 4.3
export const NOTE_SIZE = 10

export interface FitCourse {
  name: string
  /** الاسم الإنكليزي من الخطة، إن عُرف */
  en?: string
  /** ما يُكتب تحت التقدير في عمود الفصل: الوحدات والنتيجة */
  under: string
}
export interface CourseSize {
  /** مقاس الاسم العربي، ثم الإنكليزي (بالنقطة) */
  name: number
  en: number
}
export interface SlipFit {
  /** مقاس خط المواد؛ والتقدير وما تحته نسبة منه */
  font: number
  bilingual: boolean
  /** صفوف كثيرة جداً: الوحدات والنتيجة بجانب التقدير لا تحته */
  inline: boolean
  sizes: CourseSize[][]
}

const MAX = { two: 12.4, one: 13.2 }
const MIN = 7.4
/** مقاس ما تحت التقدير، ومقاس الاسم الإنكليزي، نسبةً إلى خط المواد */
export const UNDER = 0.74
const EN = 0.68

type Span = ReturnType<typeof spans>
/** أكبر مقاس يتسع به نص في عدد أسطر معلوم، بهامش أمان 3% كما في fitText */
const sizeFor = (span: Span, lines: 1 | 2, width: number, max: number, min: number) => Math.max(min, Math.min(max, Math.floor((width / (span[lines - 1] * PT * 1.03)) * 10) / 10))
const linesAt = (span: Span, width: number, size: number) => (span[0] * size * PT * 1.03 <= width ? 1 : 2)

interface Measured {
  name: Span
  en: Span | null
  under: number
}

function course(x: Measured, width: number, font: number, bilingual: boolean): CourseSize & { height: number } {
  // سطر واحد ولو صغر الخط قليلاً، وإلا فسطران
  const one = sizeFor(x.name, 1, width, font, font * 0.88)
  const name = linesAt(x.name, width, one) === 1 ? one : sizeFor(x.name, 2, width, font, 6)
  const en = bilingual ? sizeFor(x.en!, 2, width, Math.min(8.6, font * EN), 5) : 0
  const height = linesAt(x.name, width, name) * name * PT * 1.04 + (bilingual ? linesAt(x.en!, width, en) * en * PT * 1.12 + 0.4 : 0)
  return { name, en, height }
}

/** أكبر خط تتسع به مواد النتيجة في مكانها. notes = أسطر الملاحظات تحت المواد */
export function slipFit(columns: FitCourse[][], notes = 0): SlipFit {
  const two = columns.length > 1
  const room = (two ? ROOM.two : ROOM.one) - (notes ? notes * NOTE_LINE + 2 : 0)
  const rows = Math.max(0, ...columns.map((c) => c.length))
  // يُقاس كل نص مرة واحدة: نتائج صف كامل تُجهَّز عند الطباعة دون انتظار
  const measured = columns.map((c) => c.map<Measured>((x) => ({ name: spans(x.name, FONT.markazi), en: x.en ? spans(x.en, FONT.markazi) : null, under: textWidth(x.under, FONT.markazi) })))
  const attempt = (font: number, bilingual: boolean, inline = false) => {
    const under = (x: Measured) => x.under * font * UNDER * PT * 1.04
    // «جيد جداً» أعرض تقدير: 3 أضعاف مقاس الخط
    const mark = 3 * font * 1.05 * PT
    // ما يبقى لاسم المادة في صفها: الصف كله إلا التقدير وما تحته
    const width = (x: Measured) => (two ? COLUMN - 2.4 - (inline ? under(x) + 1.6 + mark : Math.max(under(x), mark)) : SINGLE_NAME)
    const sized = measured.map((c) => c.map((x) => course(x, width(x), font, bilingual)))
    // التقدير وتحته الوحدات والنتيجة: أقل ارتفاع للصف في عمودي الفصلين
    const side = !two ? font * 1.05 * PT : inline ? font * 1.05 * PT : font * 1.05 * PT + font * UNDER * PT * 1.12 + 0.5
    let height = 0
    for (let i = 0; i < rows; i++) height += Math.max(side, ...sized.map((c) => c[i]?.height ?? 0)) + 1.6
    return { height, fit: { font, bilingual, inline, sizes: sized.map((c) => c.map(({ name, en }) => ({ name, en }))) } }
  }
  // لا صف بلغتين وآخر بلغة: الإنكليزية لكل المواد أو تُترك كلها
  const known = rows > 0 && columns.every((c) => c.every((x) => x.en))
  const from = two ? MAX.two : MAX.one
  const tries: [bilingual: boolean, inline: boolean, least: number][] = [...(known ? [[true, false, 9.4] as [boolean, boolean, number]] : []), [false, false, 8.6], [false, true, MIN]]
  for (const [bilingual, inline, least] of tries)
    for (let font = from; font >= least; font = Math.round((font - 0.2) * 10) / 10) {
      const { height, fit } = attempt(font, bilingual, inline)
      if (height <= room) return fit
    }
  return attempt(MIN, false, true).fit
}
