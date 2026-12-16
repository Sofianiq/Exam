// تدقيق ثابت لأنماط الواجهة في الشيفرة: الألوان والحواف والظلال وأحجام الخط وأوزانه والمسافات والأيقونات والمكوّنات المكررة.
// يُشغَّل قبل إعادة التصميم وبعدها للمقارنة: node scripts/visual/audit-code.cjs [--json]
'use strict'
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..', '..')
const SRC = path.join(ROOT, 'src')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = walk(SRC).filter((f) => /\.(tsx|ts|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
const rel = (f) => path.relative(ROOT, f)
const read = (f) => fs.readFileSync(f, 'utf8')
const tsx = files.filter((f) => f.endsWith('.tsx'))
const css = files.filter((f) => f.endsWith('.css'))

/** عدّ كل مطابقة للتعبير في الملفات مع أكثر الملفات استعمالاً */
function tally(list, re, group = 0) {
  const total = new Map()
  const byFile = new Map()
  for (const f of list) {
    const text = read(f)
    for (const m of text.matchAll(re)) {
      const k = m[group]
      total.set(k, (total.get(k) ?? 0) + 1)
      byFile.set(rel(f), (byFile.get(rel(f)) ?? 0) + 1)
    }
  }
  const sorted = [...total].sort((a, b) => b[1] - a[1])
  return { distinct: sorted.length, uses: sorted.reduce((a, [, n]) => a + n, 0), values: sorted, topFiles: [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 8) }
}

const CLS = (re) => new RegExp(`(?<![\\w-])(${re})(?![\\w-])`, 'g')
const R = {}

// الألوان
R.hexInTsx = tally(tsx, /#[0-9a-fA-F]{3,8}\b/g)
R.hexInCss = tally(css, /#[0-9a-fA-F]{3,8}\b/g)
R.tailwindPalette = tally(
  tsx,
  CLS('(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}(?:/\\d+)?'),
)
R.blackWhite = tally(tsx, CLS('(?:bg|text|border|ring|from|to)-(?:black|white)(?:/\\d+)?'))
R.arbitraryColors = tally(tsx, /(?:bg|text|border|from|to|ring|fill|stroke)-\[(?:#|rgb|var\(--|color-mix)[^\]]*\]/g)
R.tokens = tally(tsx, CLS('(?:bg|text|border)-(?:surface(?:-[23])?|bg|ink|muted|faint|line(?:-strong)?|primary(?:-soft|-text|-hover)?|on-primary|gold(?:-soft|-text)?|danger(?:-soft)?|warning(?:-soft)?|success(?:-soft)?|info(?:-soft)?)(?:/\\d+)?'))
R.gradients = tally([...tsx, ...css], /bg-gradient-to-\w+|linear-gradient|radial-gradient/g)
R.blur = tally(tsx, CLS('backdrop-blur(?:-\\w+|-\\[[^\\]]+\\])?'))
// الشكل
R.radius = tally(tsx, CLS('rounded(?:-(?:none|sm|md|lg|xl|2xl|3xl|full|t-2xl|b-2xl|s-full|e-full|\\[[^\\]]+\\]))?'))
R.shadow = tally(tsx, CLS('shadow(?:-(?:sm|md|lg|xl|2xl|inner|none|card|pop|\\[[^\\]]+\\]))?'))
R.cardClass = tally(tsx, /className=(?:"|\{cx\(\s*')(?:[^"']*\s)?card(?:\s|"|')/g)
// الطباعة على الشاشة
R.fontSize = tally(tsx, CLS('text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|\\[[0-9.]+(?:rem|px|em)\\])'))
R.fontWeight = tally(tsx, CLS('font-(?:thin|light|normal|medium|semibold|bold|extrabold|black)'))
R.tracking = tally(tsx, CLS('tracking-(?:tighter|tight|normal|wide|wider|widest|\\[[^\\]]+\\])'))
R.leading = tally(tsx, CLS('leading-(?:none|tight|snug|normal|relaxed|loose|\\d+|\\[[^\\]]+\\])'))
// المسافات
R.padding = tally(tsx, CLS('p[xytrblse]?-(?:\\d+(?:\\.\\d)?|px|\\[[^\\]]+\\])'))
R.gap = tally(tsx, CLS('(?:gap|gap-x|gap-y|space-y|space-x)-(?:\\d+(?:\\.\\d)?|px)'))
// الأيقونات
R.iconSize = tally(tsx, CLS('size-(?:2\\.5|3\\.5|4\\.5|5\\.5|16|14|12|11|10|2|3|4|5|6|7|8|9)'))
R.lucideIcons = tally(tsx, /<([A-Z][A-Za-z0-9]+) className="size-/g, 1)
// المكوّنات
R.components = tally(tsx, /<(Button|IconButton|Badge|StatusBadge|StatCard|Card|CardHeader|PageHeader|Callout|EmptyState|LoadingBlock|Spinner|Modal|Segmented|ProgressBar|Field|Input|Select|Textarea|Checkbox|Switch)\b/g, 1)
R.rawButtons = tally(tsx.filter((f) => !f.endsWith('ui.tsx')), /<button\b/g)
R.rawTables = tally(tsx, /<table\b[^>]*className=["{]([^"}]*)/g, 1)
R.inlineStyle = tally(tsx, /style=\{\{/g)
// خرائط الحالة المكررة (لون/نص الحالة معرّف في أكثر من مكان)
R.statusMaps = tally(tsx, /(?:const|export const)\s+(STATUS_[A-Z_]+|[A-Z_]*TONE[A-Z_]*|[A-Z_]*_LABEL)\s*[:=]/g, 1)
// النصوص
R.exclamation = tally(tsx, /[؀-ۿ][^'"`<>{}\n]{0,40}!(?=['"`<\s])/g)
R.latinComma = tally(tsx, /[؀-ۿ], [؀-ۿ]/g)
R.greetings = tally(tsx, /صباح الخير|مساء الخير|مرحباً|أهلاً/g)
R.emoji = tally(tsx, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu)
R.indicDigits = tally(tsx, /[٠-٩۰-۹]/g)
R.localeFormat = tally([...tsx, ...files.filter((f) => f.endsWith('.ts'))], /toLocale(?:Date|Time)?String\([^)]*\)|new Intl\.(?:DateTimeFormat|NumberFormat)\([^)]*\)/g)

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(R, null, 2))
} else {
  const short = (v, n = 14) =>
    v
      .slice(0, n)
      .map(([k, c]) => `${k}×${c}`)
      .join('، ')
  for (const [k, v] of Object.entries(R)) {
    console.log(`\n## ${k}: ${v.distinct} قيمة مختلفة، ${v.uses} استعمالاً`)
    if (v.values.length) console.log('   ', short(v.values))
    if (v.topFiles.length) console.log('    الملفات:', v.topFiles.slice(0, 5).map(([f, c]) => `${f.replace('src/', '')} (${c})`).join('، '))
  }
}
