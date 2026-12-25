// مقاس الخط الذي يتسع به نص في عرض معلوم (المليمتر) وعدد أسطر، للأوراق المطبوعة: لا كلمة أعرض من خليتها ولا سطر زائد.
// يُقاس النص بالخط نفسه في المتصفح؛ وقبل تحميل الخط (وفي الاختبارات) يُقدَّر بأكثر من حقيقته فيبقى آمناً.

const PT = 25.4 / 72
/** الخط بصيغة CSS بمقاس 100 بكسل، فيكون العرض المقاس ÷ 100 نسبةً إلى مقاس الخط */
export const FONT = {
  plexBold: '700 100px "IBM Plex Sans Arabic"',
  plexSemi: '600 100px "IBM Plex Sans Arabic"',
  plex: '500 100px "IBM Plex Sans Arabic"',
  amiri: '400 100px "Amiri"',
  amiriBold: '700 100px "Amiri"',
} as const
export type FitFont = (typeof FONT)[keyof typeof FONT]

let ctx: CanvasRenderingContext2D | null | undefined
const cache = new Map<string, number>()

/** تقدير بلا متصفح: حروف عريضة (ص س ط…)، وضيقة (ا ل ر د…)، وما بينهما */
const estimate = (text: string) => [...text].reduce((w, ch) => w + (/[صضطظسش]/.test(ch) ? 0.95 : /[الأإآرزدذوةه\s.،:()]/.test(ch) ? 0.36 : 0.6), 0)

/** عرض النص نسبةً إلى مقاس الخط */
export function textWidth(text: string, font: FitFont): number {
  if (typeof document === 'undefined' || !document.fonts?.check(font, text)) return estimate(text)
  const key = `${font}|${text}`
  let w = cache.get(key)
  if (w == null) {
    ctx ??= document.createElement('canvas').getContext('2d')
    if (!ctx) return estimate(text)
    ctx.font = font
    w = ctx.measureText(text).width / 100
    cache.set(key, w)
  }
  return w
}

/** عدد الأسطر عند كسر النص بين كلماته بعرض معلوم (نسبةً إلى مقاس الخط). Infinity = كلمة أعرض من السطر */
function wrapped(words: number[], space: number, width: number): number {
  let lines = 1
  let used = 0
  for (const w of words) {
    if (w > width) return Infinity
    const next = used ? used + space + w : w
    if (next > width) {
      lines++
      used = w
    } else used = next
  }
  return lines
}

export function fitText(text: string, width: number, lines: number, max: number, font: FitFont = FONT.plexBold, min = 5.5): number {
  // المسافة غير القابلة للكسر جزء من كلمتها
  const words = text.split(/[ \n]+/).filter(Boolean).map((w) => textWidth(w, font))
  const space = textWidth(' ', font)
  for (let size = max; size > min; size = Math.round((size - 0.1) * 10) / 10) {
    // هامش أمان 3% لاختلاف القياس بين الشاشة والطابعة
    if (wrapped(words, space, width / (size * PT * 1.03)) <= lines) return size
  }
  return min
}
