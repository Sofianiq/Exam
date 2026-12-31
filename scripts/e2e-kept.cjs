// اختبار المواد المستوفاة للراسب المعيد وللعائد من تأجيل الفصل الثاني في الوضع التجريبي (CLAUDE.md القسمان 3-هـ و3-و): مستقل عن بقية الاختبارات، فيُشغَّل معها بالتوازي
const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')

const BASE = process.env.BASE_URL || 'http://localhost:4173/'
const OUT = process.env.SHOTS_DIR || path.join(__dirname, '..', 'test-results')
fs.mkdirSync(OUT, { recursive: true })
let step = 0
const log = (m) => console.log(`✔ ${++step}. ${m}`)
const assert = (cond, msg) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`)
}

// طلبة تجريبيون من التخدير المسائي: الأول ينتظر التثبيت، والثاني ثُبّتت مواده، والثالث أجّل الفصل الثاني (demoSeed.ts)
const FIRST = 'بنين محسن خليل محسن'
const OTHER = 'سجاد جاسم عبد الكريم رحيم'
const AWAY = 'زينب صالح نبيل قاسم'

async function main() {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`))
  const login = async (user) => {
    await page.fill('input[autocomplete="username"]', user)
    await page.fill('input[autocomplete="current-password"]', '123456')
    await page.click('button[type="submit"]')
    await page.waitForSelector('aside nav')
  }
  const logout = async () => {
    await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('exam.demo.db'))
      db.sessionUserId = null
      localStorage.setItem('exam.demo.db', JSON.stringify(db))
    })
    await page.goto(BASE)
    await page.reload()
    await page.waitForSelector('input[autocomplete="username"]')
  }
  const open = async () => {
    await page.click('aside a:has-text("ترحيل الطلبة")')
    await page.waitForSelector('[data-repeaters] [data-repeater]')
  }
  const text = async (l) => (await l.innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()
  const dialog = page.getByRole('dialog')
  const card = page.locator('[data-repeaters]')
  const row = (name) => page.locator('[data-repeater]', { hasText: name })
  const keep = card.locator('[data-keep]')
  const details = async (name) => {
    const b = row(name).getByRole('button', { name: `تفاصيل ${name}` })
    if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click()
    return text(row(name).locator('[data-repeater-details]'))
  }
  /** معرّف مادة من صفهم الجديد بالاسم */
  const subjectId = (name) => page.evaluate((n) => JSON.parse(localStorage.getItem('exam.demo.db')).subjects.find((x) => x.name === n && x.department_id === 'd-ans' && x.year_id === 'y-2026' && x.stage === 1).id, name)
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('exam.demo.db')).grades.filter((g) => g.kept_year).length)

  // ---------- اللجنة: التنبيه، ثم القائمة قبل أي تثبيت ----------
  await page.goto(BASE)
  await login('committee')
  const notice = page.locator('[data-repeaters-notice]')
  assert((await text(notice)).includes('مواد مستوفاة لم تُثبَّت لـ طالبين'), 'the dashboard says who waits')
  await notice.locator('a').click()
  await page.waitForSelector('[data-repeaters] [data-repeater]')
  assert((await text(card)).includes('المعيدون والعائدون من التأجيل (3)') && (await row(FIRST).innerText()).includes('تنتظر التثبيت: 11') && (await row(OTHER).innerText()).includes('مستوفاة: 12'), 'both repeaters, and what each still needs')
  assert((await text(row(FIRST))).includes('يعيد 5 مواد: التشريح 1، الكيمياء العامة، أساسيات الحاسوب، الفسلجة العامة 2، الكيمياء الحيوية'), `what he repeats is named (${await text(row(FIRST))})`)
  const list = await details(FIRST)
  assert(list.includes('تبقى درجتها (11)') && list.includes('يعيدها بكل درجاتها (5)') && /البايولوجي \(الفصل الأول\) أُدخل له هذه السنة: سعي \d+\. يُمسح عند التثبيت/.test(list), `every subject is shown before anything is kept (${list.slice(0, 300)})`)
  assert((await text(row(AWAY))).includes('تنتظر التثبيت: 8') && (await text(row(AWAY))).includes('مؤجل في 2025 - 2026. يؤدي 8 مواد'), `one who postponed the second term keeps the first (${await text(row(AWAY))})`)
  const away = await details(AWAY)
  assert(away.includes('تبقى درجتها (8)') && away.includes('يؤديها بكل درجاتها (8)') && !/تبقى درجتها \(8\).*الفصل الثاني.*يؤديها/.test(away), `and only the first (${away.slice(0, 400)})`)
  log('the dashboard leads to the repeaters and to who postponed the second term: what each keeps, what each takes, and what will be cleared')

  // ---------- مادة تغيّر اسمها، ثم التأكيد والتنفيذ ----------
  const link = card.locator('[data-kept-links] select')
  assert((await link.count()) === 1 && (await link.inputValue()) === '' && (await text(keep)) === 'تثبيت 19 مادة', 'a renamed subject is never matched by itself')
  await link.selectOption({ label: 'مبادئ الحاسوب (الفصل الأول)' })
  assert((await text(keep)) === 'تثبيت 22 مادة' && (await text(row(FIRST))).includes('يعيد 4 مواد') && (await details(FIRST)).includes('باسم «مبادئ الحاسوب» في 2025 - 2026'), 'the counterpart the user picks applies to the whole class')
  await row(OTHER).getByLabel(`تثبيت مواد ${OTHER}`).uncheck()
  assert((await text(keep)) === 'تثبيت 21 مادة', 'anyone may be left out for now')
  await row(OTHER).getByLabel(`تثبيت مواد ${OTHER}`).check()
  const before = await kept()
  await keep.click()
  const summary = await text(dialog)
  assert(summary.includes('تثبيت 22 مادة لـ 3 طلبة') && summary.includes('يُمسح ما أُدخل لهم فيها هذه السنة') && new RegExp(`${FIRST}، البايولوجي: سعي`).test(summary), `the confirmation names the marks that will be cleared (${summary})`)
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(OUT, '50-kept-confirm.png') })
  await dialog.getByRole('button', { name: 'إلغاء' }).click()
  assert((await kept()) === before, 'nothing happens before confirming')
  await keep.click()
  await dialog.getByRole('button', { name: 'تثبيت', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-repeaters="0"]'))
  assert((await kept()) === before + 22 && (await row(AWAY).innerText()).includes('مستوفاة: 9') && (await keep.count()) === 0 && (await row(FIRST).innerText()).includes('مستوفاة: 12') && (await row(OTHER).innerText()).includes('مستوفاة: 13'), 'all kept, nothing left to do')
  await page.screenshot({ path: path.join(OUT, '51-kept-done.png') })
  log('a renamed subject matched by the user, then all kept in one step after a confirmation')

  // ---------- أثرها: قائمة المادة، وصفحة الطالب، والماستر شيت، والتنبيه ----------
  await page.goto(`${BASE}#/subjects/${await subjectId('البايولوجي')}`)
  await page.waitForSelector('[data-kept]')
  assert((await page.locator('[data-kept]').count()) === 3 && (await text(page.locator('[data-kept]', { hasText: FIRST }))).includes('مستوفاة') && (await page.locator('[data-kept] input').count()) === 0, 'the grade sheet has no box for a satisfied student')
  await page.goto(`${BASE}#/promotion`)
  await page.waitForSelector('[data-repeaters] [data-repeater]')
  await row(FIRST).getByRole('link', { name: FIRST }).click()
  await page.waitForSelector('[data-kept-note]')
  assert((await text(page.locator('main'))).includes('مستوفاة: اجتازها في 2025 - 2026'), 'his page says where each mark came from')
  await page.goto(`${BASE}#/class/d-ans/1/evening?tab=master`)
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('س = مستوفاة'))
  await page.goto(`${BASE}#/`)
  await page.waitForFunction(() => document.querySelector('main h1')?.textContent.includes('لوحة المتابعة'))
  await page.waitForTimeout(400)
  assert((await notice.count()) === 0, 'and the notice is gone')
  log('shown in the grade sheet, the student page and the master sheet; the notice is gone')

  // ---------- إلغاء التثبيت بسبب، ثم التثبيت من جديد ----------
  await open()
  await details(OTHER)
  await row(OTHER).locator('[data-release]').click()
  const release = dialog.locator('[data-release-confirm]')
  await dialog.getByLabel(/البايولوجي/).check()
  assert(await release.isDisabled(), 'a reason is required')
  await dialog.locator('textarea').fill('عليه أن يعيدها')
  await release.click()
  await dialog.waitFor({ state: 'detached' })
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-repeater]')].some((x) => x.textContent.includes(n) && x.textContent.includes('كانت مثبتة وأُلغي تثبيتها')), OTHER)
  assert((await keep.count()) === 0 && (await row(OTHER).innerText()).includes('مستوفاة: 12'), 'what was released on purpose does not come back by itself')
  await page.goto(`${BASE}#/subjects/${await subjectId('البايولوجي')}`)
  // قد تظهر القائمة السابقة لحظةً قبل أن يصل الجديد
  await page.waitForFunction(() => document.querySelectorAll('[data-kept]').length === 2).catch(() => assert(false, 'he is again one of the subject’s students'))
  await page.goto(`${BASE}#/promotion`)
  await page.waitForSelector('[data-repeaters] [data-repeater]')
  await details(OTHER)
  await row(OTHER).getByRole('button', { name: 'تثبيتها من جديد' }).click()
  await dialog.getByRole('button', { name: 'تثبيت', exact: true }).click()
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-repeater]')].some((x) => x.textContent.includes(n) && x.textContent.includes('مستوفاة: 13')), OTHER)
  await page.goto(`${BASE}#/audit`)
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('إلغاء تثبيت مواد مستوفاة'))
  const entry = page.locator('main li', { hasText: 'إلغاء تثبيت مواد مستوفاة' }).first()
  await entry.locator('text=التفاصيل').click()
  const audit = await text(entry)
  assert(audit.includes('عليه أن يعيدها') && audit.includes('البايولوجي'), `the log keeps the subject and the reason (${audit})`)
  const keptEntry = page.locator('main li', { hasText: 'تثبيت مواد مستوفاة' }).filter({ hasText: FIRST }).first()
  await keptEntry.locator('text=التفاصيل').click()
  assert(/البايولوجي.*سعي/.test(await text(keptEntry)), `and what was cleared (${(await text(keptEntry)).slice(0, 400)})`)
  log('released with a reason, kept again by an explicit request, and both are in the log')

  // ---------- الصلاحيات والهاتف ----------
  await logout()
  await login('cht.head')
  await page.click('aside a:has-text("ترحيل الطلبة")')
  await page.waitForSelector('[data-promotion]')
  assert((await page.locator('[data-repeater]').count()) === 0, 'a head sees the repeaters of the own department only')
  await logout()
  await login('admin')
  await open()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await details(FIRST)
  await details(OTHER)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(wide <= 1, `no sideways scrolling on the phone (${wide})`)
  await row(OTHER).locator('[data-release]').click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(OUT, '52-kept-phone.png') })
  log('own department only, and the page fits the phone')

  assert(errors.length === 0, `no console errors: ${errors.slice(0, 3).join(' | ')}`)
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
