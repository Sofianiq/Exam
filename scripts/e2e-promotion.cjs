// اختبار ترحيل الطلبة إلى السنة الجديدة في الوضع التجريبي (CLAUDE.md القسم 3-د): مستقل عن بقية الاختبارات، فيُشغَّل معها بالتوازي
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

async function main() {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`))
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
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
    await page.waitForSelector('[data-promotion]')
  }
  const text = async (l) => (await l.innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()
  const dialog = page.getByRole('dialog')
  const bar = page.locator('[data-promotion-bar]')
  const ask = (name) => page.locator('[data-ask]', { hasText: name })
  const evening = page.locator('[data-promotion-class="d-cht|1|evening"]')
  /** أرقام الشريط: طلبة السنة، ينتقلون، يبقون، بانتظار القرار، مخالفون، مسجلون، لم تُحسم، أنهوا أو انسحبوا */
  const figures = () => page.locator('[data-promotion] dl dd').allInnerTexts().then((x) => x.map(Number).join(' '))
  const names = () => page.locator('main table.table-base tbody td:nth-child(2)').allInnerTexts()
  const openClass = async (stage) => {
    await page.goto(`${BASE}#/class/d-cht/${stage}/evening?tab=students`)
    await page.waitForSelector('main table.table-base tbody tr')
    return names()
  }

  // ---------- مقرر القسم: القائمة قبل أي اختيار ----------
  await page.goto(BASE)
  await login('cht.head')
  await open()
  assert((await figures()) === '32 9 1 3 1 17 0 1', `every student of the finished year is accounted for (${await figures()})`)
  assert((await page.locator('[data-ask]').count()) === 3 && (await page.locator('[data-ask] [aria-pressed="true"]').count()) === 0, 'nothing is chosen in advance for those the rules do not settle')
  assert((await text(ask('عباس لطيف سعد ناصر'))).includes('لم تُرصد له أي درجة في الفصل الثاني'), 'each of them carries the reason')
  assert((await text(ask('غدير جبار نبيل نبيل'))).includes('يُسجَّل في المرحلة الأولى'), 'a postponed student may only be registered in the same stage')
  const near = await text(ask('هبة حامد عبد').or(ask('نور سعد فلاح')).first())
  assert(near.includes('اسم قريب') && near.includes('تعديل الاسم'), `a similar name in the new year is shown, with a way to correct it (${near})`)
  assert((await text(page.locator('[data-conflict]'))).includes('راسب في 2025 - 2026، ومسجل في المرحلة الثانية'), 'a student registered against the result is shown for correction')
  assert((await text(bar)).includes('9 إلى المرحلة التالية، و1 في مرحلتهم. بلا قرار: 3') && (await text(bar)).includes('ترحيل 10 طلبة'), `what the rules settle is ticked (${await text(bar)})`)
  await shot('40-promotion')
  log('the plan: who moves up, who repeats, and who waits for a decision with its reason')

  // ---------- القرار والاستثناء ----------
  await ask('عباس لطيف سعد ناصر').locator('[data-move="stay"]').click()
  assert((await text(bar)).includes('ترحيل 11 طالباً') && (await text(bar)).includes('بلا قرار: 2'), 'a decision adds the student')
  await ask('عباس لطيف سعد ناصر').locator('[data-move="stay"]').click()
  assert((await text(bar)).includes('ترحيل 10 طلبة'), 'and the same button takes it back')
  await ask('عباس لطيف سعد ناصر').locator('[data-move="stay"]').click()
  await evening.locator('button').first().click()
  await evening.getByLabel('ترحيل احمد عادل قاسم عبد الكريم').uncheck()
  assert((await text(bar)).includes('8 إلى المرحلة التالية، و2 في مرحلتهم'), `one student left out for now (${await text(bar)})`)
  assert((await text(evening.locator('[data-state="next"]'))).includes('(8 من 9)'), 'the class says how many are chosen')
  log('decisions are taken and withdrawn, and any student can be left out')

  // ---------- التنفيذ ----------
  await bar.locator('[data-promote]').click()
  const summary = await text(dialog)
  assert(summary.includes('ترحيل 10 طلبة إلى 2026 - 2027') && summary.includes('باقون في مرحلتهم: 2') && summary.includes('من المرحلة الأولى: 8') && summary.includes('بلا قرار: 2'), `the confirmation lists each new class (${summary})`)
  await page.waitForTimeout(250) // ظهور النافذة
  await shot('41-promotion-confirm')
  await dialog.getByRole('button', { name: 'إلغاء' }).click()
  assert((await figures()) === '32 9 1 3 1 17 0 1', 'nothing happens before confirming')
  await bar.locator('[data-promote]').click()
  await dialog.getByRole('button', { name: 'ترحيل', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-promotion]')?.textContent.includes('أُضيف 10 طلبة'))
  assert((await figures()) === '32 1 0 2 1 27 0 1', `the ten are now registered, the rest still wait (${await figures()})`)
  assert((await text(bar)).includes('لم تختر أحداً') && (await bar.locator('[data-promote]').isDisabled()), 'and the one left out stays left out')
  assert((await page.evaluate(() => scrollY)) === 0, 'and the next steps are in view at the top')
  await shot('42-promotion-done')
  const second = await openClass(2)
  assert(second.length === 8 && second[0] === 'احمد فلاح جبار رزاق' && !second.includes('احمد عادل قاسم عبد الكريم'), `the second stage, in last year's order (${second})`)
  const first = await openClass(1)
  assert(first.includes('سجاد لطيف عبد الكريم ستار') && first.includes('عباس لطيف سعد ناصر'), `those who repeat stay in the first stage (${first})`)
  log('ten students added to their new classes in one step')

  // ---------- طلبة جدد في الصف نفسه، ثم الترتيب الهجائي ----------
  const sortButton = page.locator('main').getByRole('button', { name: 'ترتيب هجائي' })
  assert((await sortButton.count()) === 0, 'no sorting offered to a class already in order')
  await page.click('main button:has-text("إضافة طلبة (نسخ ولصق)")')
  await dialog.locator('textarea').fill('تقى صباح غازي مزهر\nأسيل ثامر شهاب وهيب')
  await dialog.getByRole('button', { name: /^إضافة/ }).click()
  await dialog.waitFor({ state: 'detached' })
  await sortButton.click()
  await dialog.getByRole('button', { name: 'ترتيب هجائي' }).click()
  await sortButton.waitFor({ state: 'detached' })
  assert((await names()).join('، ') === 'أسيل ثامر شهاب وهيب، تقى صباح غازي مزهر، سجاد لطيف عبد الكريم ستار، عباس لطيف سعد ناصر', `new students and those who repeat, in one order (${await names()})`)
  log('new students pasted into the same class, then the whole class sorted by name')

  // ---------- التراجع ----------
  await open()
  assert((await page.locator('[data-promotion]').innerText()).includes('مسجلون من قبل'), 'back on the plan')
  await evening.locator('button').first().click()
  await evening.locator('[data-undo]').click()
  assert((await text(dialog)).includes('10 طلبة'), 'the confirmation says how many will be removed')
  await dialog.getByRole('button', { name: 'تراجع عن الترحيل' }).click()
  await page.waitForFunction(() => document.querySelector('[data-promotion-bar="10"]'))
  assert((await figures()) === '32 9 1 3 1 17 0 1', `everything is as it was (${await figures()})`)
  await page.goto(`${BASE}#/audit`)
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('التراجع عن ترحيل طلبة'))
  const entry = page.locator('main li', { hasText: 'ترحيل طلبة إلى السنة الجديدة' }).first()
  await entry.locator('text=التفاصيل').click()
  const audit = await text(entry)
  assert(audit.includes('عباس لطيف سعد ناصر — راسب — لم تُرصد له أي درجة في الفصل الثاني') && audit.includes('الأولى ← الثانية'), `the log keeps each student, the result and the reason (${audit.slice(0, 300)})`)
  log('a whole class is undone, and the log keeps both steps with the reasons')

  // ---------- السنة المختارة ----------
  await open()
  await page.locator('header select').first().selectOption({ index: 0 })
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('غير موجودة في النظام'))
  await page.getByRole('button', { name: /الترحيل إلى/ }).click()
  await page.waitForSelector('[data-promotion="2025-2026>2026-2027"]')
  log('with another year selected, the page says so and leads to the right one')

  // ---------- الصلاحيات والهاتف ----------
  await logout()
  await login('committee')
  await open()
  assert((await bar.count()) === 0 && (await page.locator('[data-ask] button').count()) === 0 && (await page.locator('[data-promotion]').innerText()).includes('للاطلاع فقط') && (await page.locator('[data-promotion]').innerText()).includes('يقرر لكل منهم من ينفّذ الترحيل'), 'the committee only views')
  await evening.locator('button').first().click()
  assert((await evening.locator('input, [data-undo]').count()) === 0, 'with nothing to tick')
  await logout()
  await login('rad01')
  assert((await page.locator('aside a:has-text("ترحيل الطلبة")').count()) === 0, 'not in the menu of a teacher')
  await page.goto(`${BASE}#/promotion`)
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('غير موجودة'))
  await logout()
  await login('admin')
  await open()
  assert((await bar.count()) === 1, 'the administration may do it as well')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400) // انزلاق القائمة الجانبية عند تغيّر العرض
  await evening.locator('button').first().click()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(wide <= 1, `no sideways scrolling on the phone (${wide})`)
  await shot('43-promotion-phone')
  log('the committee reads, a teacher has no access, and the page fits the phone')

  assert(errors.length === 0, `no console errors: ${errors.slice(0, 3).join(' | ')}`)
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
