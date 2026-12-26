// مقاس الخط الذي يتسع به نص في عرض معلوم (المليمتر) وعدد أسطر، للأوراق المطبوعة: لا كلمة أعرض من خليتها ولا سطر زائد.
// يُقاس النص بالخط نفسه في المتصفح؛ وقبل تحميل الخط (وفي الاختبارات) يُقدَّر بأكثر من حقيقته فيبقى آمناً.

const PT = 25.4 / 72
/** الخط بصيغة CSS بمقاس 100 بكسل، فيكون العرض المقاس ÷ 100 نسبةً إلى مقاس الخط */
export const FONT = {
  plexBold: '700 100px "IBM Plex Sans Arabic"',
  plexSemi: '600 100px "IBM Plex Sans Arabic"',
  plex: '500 100px "IBM Plex Sans Arabic"',
  markazi: '500 100px "Markazi Text"',
  markaziBold: '700 100px "Markazi Text"',
} as const
export type FitFont = (typeof FONT)[keyof typeof FONT]

let ctx: CanvasRenderingContext2D | null | undefined
const cache = new Map<string, number>()

/** تقدير بلا متصفح: حروف عريضة (ص س ط…)، وضيقة (ا ل ر د…)، وما بينهما. خط Markazi أضيق */
const estimate = (text: string, font: FitFont) => (font.includes('Markazi') ? 0.84 : 1) * [...text].reduce((w, ch) => w + (/[صضطظسش]/.test(ch) ? 0.95 : /[الأإآرزدذوةه\s.،:()]/.test(ch) ? 0.36 : 0.6), 0)

/** عرض النص نسبةً إلى مقاس الخط */
export function textWidth(text: string, font: FitFont): number {
  // المحفوظ مقيس بالخط نفسه، فلا يُسأل عن الخط ثانية (السؤال أبطأ من القياس)
  const key = `${font}|${text}`
  const known = cache.get(key)
  if (known != null) return known
  if (typeof document === 'undefined' || !document.fonts?.check(font, text)) return estimate(text, font)
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return estimate(text, font)
  ctx.font = font
  const w = ctx.measureText(text).width / 100
  cache.set(key, w)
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

const split = (text: string, font: FitFont) => ({
  // المسافة غير القابلة للكسر جزء من كلمتها
  words: text.split(/[ \n]+/).filter(Boolean).map((w) => textWidth(w, font)),
  space: textWidth(' ', font),
})

/** أضيق عرض يتسع به النص في سطر واحد، ثم في سطرين (نسبةً إلى مقاس الخط) */
export function spans(text: string, font: FitFont): [one: number, two: number] {
  const { words, space } = split(text, font)
  const line = (from: number, to: number) => words.slice(from, to).reduce((a, w) => a + w, 0) + space * Math.max(0, to - from - 1)
  const one = line(0, words.length)
  let two = one
  for (let i = 1; i < words.length; i++) two = Math.min(two, Math.max(line(0, i), line(i, words.length)))
  return [one, two]
}

/** عدد الأسطر التي يشغلها نص في عرض معلوم (مم) بمقاس معلوم، كما يكسره المتصفح بين الكلمات */
export function lineCount(text: string, width: number, size: number, font: FitFont): number {
  const { words, space } = split(text, font)
  return wrapped(words, space, width / (size * PT * 1.03))
}

/** يُبقي الرقم الأخير مع الكلمة قبله: «التخدير 2»، وبالإنكليزية «Terminology (2)» إذا كان tail = 3 */
export const keepNumber = (name: string, tail: 2 | 3 = 2) => name.replace(tail === 2 ? /\s+(\S{1,2})$/ : /\s+(\S{1,3})$/, '\u00a0$1')

export function fitText(text: string, width: number, lines: number, max: number, font: FitFont = FONT.plexBold, min = 5.5): number {
  const { words, space } = split(text, font)
  for (let size = max; size > min; size = Math.round((size - 0.1) * 10) / 10) {
    // هامش أمان 3% لاختلاف القياس بين الشاشة والطابعة
    if (wrapped(words, space, width / (size * PT * 1.03)) <= lines) return size
  }
  return min
}
