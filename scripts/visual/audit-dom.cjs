// تدقيق حيّ للواجهة من الأنماط المحسوبة في المتصفح (الوضع التجريبي): أحجام الخط وأوزانه والألوان والحواف والظلال،
// البطاقات المتداخلة ونمط «أيقونة في مربع + رقم»، الشارات، تباين النص (WCAG)، وأهداف اللمس على الهاتف.
//   node scripts/visual/audit-dom.cjs --out <مجلد> [--roles admin,teacher] [--widths 1440,390] [--themes light,dark]
'use strict'
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const { BASE, ROLES, VIEWPORTS, newContext, settle, login, routesFor, pool } = require('./lib.cjs')

const argv = process.argv.slice(2)
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def
}
const OUT = path.resolve(opt('out', path.join(__dirname, '..', '..', 'test-results', 'visual')))
const pick = (list, csv, key = (x) => String(x)) => (csv ? list.filter((x) => csv.split(',').includes(key(x))) : list)
const roles = pick(ROLES, opt('roles', 'admin,teacher'), (r) => r.key)
const widths = pick(Object.keys(VIEWPORTS), opt('widths', '1440,390'))
const themes = pick(['light', 'dark'], opt('themes', 'light,dark'))

/** يُنفَّذ داخل الصفحة: مقاييس الصفحة الحالية */
function measure() {
  const AR = /[؀-ۿ]/
  const parse = (c) => {
    if (!c || c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    let m = c.match(/^rgba?\(([^)]+)\)$/)
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
    }
    m = c.match(/^color\(srgb\s+([^)]+)\)$/)
    if (m) {
      const [rgb, alpha] = m[1].split('/')
      const p = rgb.trim().split(/\s+/).map(Number)
      return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: alpha ? Number(alpha) : 1 }
    }
    return null
  }
  const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 })
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
  const lum = (c) => {
    const f = (v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }
  const bgCache = new Map()
  const bgOf = (el) => {
    if (bgCache.has(el)) return bgCache.get(el)
    const chain = []
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e)
      let c = parse(cs.backgroundColor)
      if ((!c || c.a === 0) && cs.backgroundImage.includes('gradient')) {
        const m = cs.backgroundImage.match(/rgba?\([^)]+\)|color\(srgb[^)]+\)/)
        if (m) c = parse(m[0])
      }
      if (c && c.a > 0) {
        chain.push(c)
        if (c.a >= 1) break
      }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base)
    bgCache.set(el, base)
    return base
  }
  const visible = (el) => {
    if (el.closest('.print-only, script, style, noscript')) return false
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return false
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && cs.display !== 'none'
  }

  const sizes = new Map()
  const weights = new Map()
  const families = new Map()
  const colors = new Set()
  const fails = []
  let texts = 0
  let arabicTracking = 0
  const seen = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.nodeValue.trim()
    const el = n.parentElement
    if (!t || !el || seen.has(el) || el.closest('svg') || !visible(el)) continue
    seen.add(el)
    texts++
    const cs = getComputedStyle(el)
    const size = parseFloat(cs.fontSize)
    const weight = Number(cs.fontWeight)
    sizes.set(size, (sizes.get(size) ?? 0) + 1)
    weights.set(weight, (weights.get(weight) ?? 0) + 1)
    const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()
    families.set(fam, (families.get(fam) ?? 0) + 1)
    if (AR.test(t) && cs.letterSpacing !== 'normal' && parseFloat(cs.letterSpacing) !== 0) arabicTracking++
    let op = 1
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity)
    const fg0 = parse(cs.color)
    if (!fg0) continue
    const bg = bgOf(el)
    const fg = over({ ...fg0, a: fg0.a * op }, bg)
    colors.add(hex(fg))
    if (el.closest(':disabled, [aria-disabled="true"]')) continue
    const large = size >= 24 || (size >= 18.66 && weight >= 700)
    const r = ratio(fg, bg)
    if (r < (large ? 3 : 4.5)) fails.push({ text: t.slice(0, 36), ratio: Math.round(r * 100) / 100, fg: hex(fg), bg: hex(bg), size })
  }

  const radii = new Map()
  let shadows = 0
  const bgs = new Set()
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el)) continue
    const cs = getComputedStyle(el)
    if (cs.borderTopLeftRadius !== '0px' && !el.closest('svg')) radii.set(cs.borderTopLeftRadius, (radii.get(cs.borderTopLeftRadius) ?? 0) + 1)
    if (cs.boxShadow !== 'none') shadows++
    const b = parse(cs.backgroundColor)
    if (b && b.a > 0) bgs.add(hex(over(b, { r: 255, g: 255, b: 255, a: 1 })) + (b.a < 1 ? `@${Math.round(b.a * 100)}` : ''))
  }

  const vw = window.innerWidth
  const targets = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=tab], [role=switch], [role=menuitem]')]
    .filter(visible)
    .map((el) => el.getBoundingClientRect())
  const small44 = targets.filter((r) => r.width < 44 || r.height < 44).length
  const small24 = targets.filter((r) => r.width < 24 || r.height < 24).length
  const main = document.querySelector('main')
  const h1 = document.querySelector('main h1, h1')
  const sorted = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v])
  return {
    texts,
    fontSizes: sorted(sizes),
    fontWeights: sorted(weights),
    fontFamilies: sorted(families),
    textColors: colors.size,
    bgColors: bgs.size,
    radii: sorted(radii),
    shadows,
    cards: document.querySelectorAll('.card').length,
    nestedCards: document.querySelectorAll('.card .card').length,
    iconTiles: document.querySelectorAll('.card > .size-10, .card .size-10.rounded-lg, .card .size-11.rounded-xl').length,
    badges: [...document.querySelectorAll('span.rounded-full')].filter((e) => visible(e) && parseFloat(getComputedStyle(e).fontSize) <= 12.5).length,
    icons: document.querySelectorAll('svg.lucide').length,
    navLinks: document.querySelectorAll('aside nav a').length,
    arabicTracking,
    indicDigits: /[٠-٩۰-۹]/.test(document.body.innerText),
    exclamations: (document.body.innerText.match(/[؀-ۿ][^\n!]{0,30}!/g) || []).length,
    contrastFails: fails.length,
    contrastSamples: fails.sort((a, b) => a.ratio - b.ratio).slice(0, 6),
    targets: targets.length,
    targetsUnder44: small44,
    targetsUnder24: small24,
    contentTop: main ? Math.round(main.getBoundingClientRect().top + window.scrollY) : null,
    h1Top: h1 ? Math.round(h1.getBoundingClientRect().top + window.scrollY) : null,
    h1Size: h1 ? parseFloat(getComputedStyle(h1).fontSize) : null,
    pageHeight: document.documentElement.scrollHeight,
    viewport: vw,
  }
}

async function auditRole(browser, role, theme, out) {
  const ctx = await newContext(browser, theme)
  const page = await ctx.newPage()
  await login(page, role.user)
  const { routes } = await routesFor(page, role)
  for (const r of routes) {
    await page.goto(BASE + '#' + r.path)
    await settle(page, 600)
    for (const w of widths) {
      await page.setViewportSize(VIEWPORTS[w])
      await settle(page, 300)
      out.push({ role: role.key, theme, width: Number(w), page: r.slug, ...(await page.evaluate(measure)) })
    }
  }
  await ctx.close()
  console.log(`✔ ${role.key} / ${theme}`)
}

async function auditLogin(browser, theme, out) {
  const ctx = await newContext(browser, theme)
  const page = await ctx.newPage()
  await page.goto(BASE)
  await page.waitForSelector('input[autocomplete="username"]')
  await settle(page, 600)
  for (const w of widths) {
    await page.setViewportSize(VIEWPORTS[w])
    await settle(page, 300)
    out.push({ role: 'public', theme, width: Number(w), page: 'login', ...(await page.evaluate(measure)) })
  }
  await ctx.close()
}

async function main() {
  const browser = await chromium.launch()
  const out = []
  const tasks = []
  for (const theme of themes) {
    tasks.push(() => auditLogin(browser, theme, out))
    for (const role of roles) tasks.push(() => auditRole(browser, role, theme, out))
  }
  await pool(tasks, 4)
  await browser.close()
  out.sort((a, b) => a.role.localeCompare(b.role) || a.theme.localeCompare(b.theme) || a.width - b.width || a.page.localeCompare(b.page))
  await fs.promises.mkdir(OUT, { recursive: true })
  await fs.promises.writeFile(path.join(OUT, 'audit-dom.json'), JSON.stringify(out, null, 1))

  // خلاصة مجمّعة
  const union = (key) => {
    const m = new Map()
    for (const r of out) for (const [k, v] of r[key]) m.set(k, (m.get(k) ?? 0) + v)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  const sum = (key, f = () => true) => out.filter(f).reduce((a, r) => a + r[key], 0)
  const desk = (r) => r.width === 1440
  const phone = (r) => r.width === 390
  const summary = {
    pagesMeasured: out.length,
    fontSizes: union('fontSizes'),
    fontWeights: union('fontWeights'),
    fontFamilies: union('fontFamilies'),
    radii: union('radii'),
    maxTextColorsOnOnePage: Math.max(...out.map((r) => r.textColors)),
    maxBgColorsOnOnePage: Math.max(...out.map((r) => r.bgColors)),
    nestedCardsPages: out.filter((r) => desk(r) && r.nestedCards > 0).map((r) => `${r.role}/${r.theme}/${r.page}:${r.nestedCards}`),
    iconTilesTotalDesktopLight: sum('iconTiles', (r) => desk(r) && r.theme === 'light'),
    badgesTotalDesktopLight: sum('badges', (r) => desk(r) && r.theme === 'light'),
    contrastFailsLight: sum('contrastFails', (r) => desk(r) && r.theme === 'light'),
    contrastFailsDark: sum('contrastFails', (r) => desk(r) && r.theme === 'dark'),
    worstContrast: out
      .filter(desk)
      .flatMap((r) => r.contrastSamples.map((s) => ({ ...s, page: `${r.role}/${r.theme}/${r.page}` })))
      .sort((a, b) => a.ratio - b.ratio)
      .slice(0, 15),
    phoneTargetsUnder44: sum('targetsUnder44', phone),
    phoneTargetsUnder24: sum('targetsUnder24', phone),
    phoneTargets: sum('targets', phone),
    arabicTracking: sum('arabicTracking'),
    indicDigitsPages: out.filter((r) => r.indicDigits).map((r) => r.page),
    exclamations: sum('exclamations'),
  }
  await fs.promises.writeFile(path.join(OUT, 'audit-dom-summary.json'), JSON.stringify(summary, null, 1))
  console.log(JSON.stringify({ ...summary, worstContrast: summary.worstContrast.slice(0, 6) }, null, 1))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
