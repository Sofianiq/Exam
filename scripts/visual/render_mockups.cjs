// يصيّر نماذج المرحلة 1 (docs/redesign/mockups) إلى صور: كل اتجاه × (الدخول، لوحة المتابعة، جدول الدرجات) × (فاتح، ليلي)،
// بعرض 1440×900 و deviceScaleFactor 2، وإطار هاتف 390 لجدول الدرجات ولوحة المتابعة.
//   node scripts/visual/render_mockups.cjs --data <mockup-data.json> --fonts <مجلد فيه node_modules/@fontsource> --out <مجلد> [--only sijill]
// الخطوط تُحمَّل من حزم @fontsource المثبتة (خارج المشروع في هذه المرحلة) فلا تُضاف أي اعتمادية إلى package.json.
'use strict'
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const argv = process.argv.slice(2)
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}
const ROOT = path.join(__dirname, '..', '..')
const MOCK = path.join(ROOT, 'docs', 'redesign', 'mockups')
const OUT = path.resolve(opt('out', path.join(ROOT, 'test-results', 'mockups')))
const FONTS = [opt('fonts'), ROOT].filter(Boolean).map((p) => path.join(path.resolve(p), 'node_modules', '@fontsource'))

const FONT_SETS = {
  sijill: { 'markazi-text': [500, 600], 'ibm-plex-sans-arabic': [400, 500, 600], 'ibm-plex-mono': [400, 500] },
  diwan: { 'reem-kufi': [500, 600], 'readex-pro': [400, 500, 600], 'ibm-plex-mono': [400] },
  mistara: { alexandria: [400, 500, 600], 'ibm-plex-mono': [400, 500] },
}

// أيقونات lucide المستعملة في النماذج (من حزمة lucide-react نفسها في المشروع)
const ICONS = ['layout-dashboard', 'megaphone', 'rotate-ccw', 'book-open-check', 'building-2', 'clipboard-check', 'award', 'users-round', 'message-square-warning', 'user-search', ['file-chart-column', 'file-bar-chart-2'], ['chart-column', 'bar-chart-3'], 'shield-check', 'smartphone', 'lock', 'lock-open', 'users', 'history', 'settings', 'circle', 'panel-right-close', 'menu', 'chevron-down', 'chevron-left', 'chevron-right', 'search', 'bell', 'x', 'printer', 'file-spreadsheet', 'send', 'eye', 'flask-conical', 'sun', 'moon', 'keyboard', 'ellipsis', 'arrow-left', 'check', 'database-backup', 'log-in', 'list-filter', 'calendar', 'house', 'graduation-cap', 'plus', 'rows-3', 'table-2']

function buildIcons() {
  const dir = path.join(ROOT, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons')
  const out = {}
  for (const entry of ICONS) {
    const names = Array.isArray(entry) ? entry : [entry]
    const file = names.map((n) => path.join(dir, `${n}.mjs`)).find((f) => fs.existsSync(f))
    if (!file) {
      console.warn('أيقونة غير موجودة:', names.join('/'))
      continue
    }
    let src = fs.readFileSync(file, 'utf8')
    // بعض الأسماء بدائل تعيد تصدير أيقونة أخرى
    for (let hop = 0; hop < 3; hop++) {
      const re = src.match(/export \{ default \} from '\.\/([^']+)'/)
      if (!re) break
      src = fs.readFileSync(path.join(dir, re[1]), 'utf8')
    }
    const m = src.match(/const __iconData = (\{[\s\S]*?\n\});/)
    if (!m) {
      console.warn('تعذّرت قراءة الأيقونة:', names[0])
      continue
    }
    out[names[0]] = new Function(`return ${m[1]}`)().node
  }
  fs.writeFileSync(path.join(MOCK, 'icons.js'), `// مُولَّد من lucide-react (ISC) بسكربت scripts/visual/render_mockups.cjs\nwindow.ICONS = ${JSON.stringify(out)}\n`)
}

function fontLinks(key) {
  const links = []
  for (const [pkg, weights] of Object.entries(FONT_SETS[key])) {
    const base = FONTS.map((f) => path.join(f, pkg)).find((p) => fs.existsSync(p))
    if (!base) throw new Error(`الخط غير مثبت: @fontsource/${pkg}`)
    for (const w of weights) links.push('file://' + path.join(base, `${w}.css`))
  }
  return links
}

async function shoot(browser, key, screen, theme, view) {
  const vp = view === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 2, locale: 'ar', timezoneId: 'Asia/Baghdad' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`file://${path.join(MOCK, key + '.html')}?theme=${theme}&view=${view}#${screen}`)
  for (const url of fontLinks(key)) await page.addStyleTag({ url })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  await page.evaluate(() => document.fonts.ready)
  const dir = path.join(OUT, key)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${screen}-${theme}${view === 'phone' ? '-phone' : ''}.png`)
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  if (screen === 'login') await page.screenshot({ path: file })
  else {
    // إطار طويل: نمدّ ارتفاع نافذة العرض نفسها (حتى 1700) فتمتد القائمة الجانبية الثابتة بطول الصورة،
    // وتستقر الأشرطة الثابتة أسفل إطار الهاتف كما تظهر على الجهاز
    await page.setViewportSize({ width: vp.width, height: Math.min(h, 1700) })
    await page.waitForTimeout(150)
    await page.screenshot({ path: file })
  }
  await page.close()
  if (errors.length) console.warn(`  ${key}/${screen}/${theme}: ${errors.join(' | ')}`)
  return file
}

/** حجم ملفات الخطوط الجديدة (woff2 للعربية واللاتينية بالأوزان المستعملة) — IBM Plex Sans Arabic موجود أصلاً في المشروع */
function payloadText(key) {
  const parts = []
  let total = 0
  for (const [pkg, weights] of Object.entries(FONT_SETS[key])) {
    if (pkg === 'ibm-plex-sans-arabic') continue
    const base = FONTS.map((f) => path.join(f, pkg, 'files')).find((p) => fs.existsSync(p))
    let size = 0
    for (const w of weights) for (const sub of ['arabic', 'latin']) {
      const f = path.join(base, `${pkg}-${sub}-${w}-normal.woff2`)
      if (fs.existsSync(f)) size += fs.statSync(f).size
    }
    total += size
    parts.push(`${pkg} ${Math.round(size / 1024)} KB`)
  }
  return `الخطوط المضافة (woff2، عربي + لاتيني، بالأوزان المستعملة فقط): ${parts.join(' + ')} = ${Math.round(total / 1024)} KB. يبقى IBM Plex Sans Arabic الحالي محمّلاً لأن المطبوعات الرسمية تبقى عليه دون تغيير.`
}

async function board(browser, key) {
  const page = await browser.newPage({ viewport: { width: 1680, height: 900 }, deviceScaleFactor: 1, locale: 'ar' })
  const params = new URLSearchParams({ key, img: OUT, payload: payloadText(key) })
  await page.goto(`file://${path.join(MOCK, 'board.html')}?${params}`)
  for (const url of fontLinks(key)) await page.addStyleTag({ url })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))
  await page.waitForTimeout(200)
  const file = path.join(OUT, `board-${key}.jpg`)
  await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 88 })
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.close()
  console.log(`  لوحة ${key}: 1680×${h}`)
}

async function main() {
  const data = opt('data')
  if (data) fs.writeFileSync(path.join(MOCK, 'data.js'), `// مُستخرج من الوضع التجريبي بسكربت scripts/visual/mockup-data.cjs — لا بيانات مختلقة\nwindow.DATA = ${fs.readFileSync(data, 'utf8')}\n`)
  buildIcons()
  const only = opt('only')
  const keys = Object.keys(FONT_SETS).filter((k) => !only || only.split(',').includes(k))
  const browser = await chromium.launch()
  for (const key of keys) {
    if (!fs.existsSync(path.join(MOCK, key + '.html'))) continue
    for (const screen of ['login', 'dashboard', 'grades']) for (const theme of ['light', 'dark']) await shoot(browser, key, screen, theme, 'desktop')
    await shoot(browser, key, 'grades', 'light', 'phone')
    await shoot(browser, key, 'dashboard', 'light', 'phone')
    await board(browser, key)
    console.log(`✔ ${key}`)
  }
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
