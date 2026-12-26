// اختبار درجات القرار في الوضع التجريبي: مستقل عن e2e.cjs وe2e-carried.cjs، فتُشغَّل معاً بالتوازي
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
    await page.click('aside a:has-text("درجات القرار")')
    await page.waitForSelector('[data-decision]')
  }
  const dialog = page.getByRole('dialog')
  const tab = (t) => page.click(`[data-decision-tab="${t}"]`)
  const row = (name) => page.locator('[data-decision-row]', { hasText: name })
  const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim()

  // ---------- اللجنة: تسجيل القرار ومعاينة أثره ----------
  await page.goto(BASE)
  await login('committee')
  await open()
  assert((await page.locator('[data-decision-tab="approved"]').innerText()).includes('3'), 'the earlier decision shows its three approved students')
  await page.click('main button:has-text("تسجيل قرار")')
  await page.waitForSelector('[data-impact]')
  const bars = await page.locator('[data-impact] [role="group"] button').evaluateAll((b) => b.map((x) => Number(x.firstElementChild.textContent)))
  assert(bars.length === 10 && bars.every((n, i) => i === 0 || n >= bars[i - 1]) && bars[9] > bars[0], `more marks never help fewer students (${bars})`)
  await dialog.getByRole('button', { name: '5', exact: true }).first().click()
  const five = await text(page.locator('[data-impact] p').first())
  await dialog.getByRole('button', { name: '10', exact: true }).first().click()
  const ten = await text(page.locator('[data-impact] p').first())
  assert(five.startsWith('5 درجات') && ten.startsWith('10 درجات: يستفيد 12 طالباً'), `the effect follows the limit (${five} / ${ten})`)
  await shot('30-decision-dialog')
  await dialog.getByRole('button', { name: 'حفظ' }).click()
  await dialog.waitFor({ state: 'detached' })
  // تُفتح مساحة القرار الجديد بدل السابق
  await page.waitForFunction(() => document.querySelector('[data-decision-tab="candidates"]')?.textContent.includes('12'))
  assert((await page.locator('[data-decision-row]').count()) === 12, 'every student who can benefit is listed')
  log('decision registered, with the effect of each limit from 1 to 10 before saving')

  // ---------- مثال القواعد: 47 و48 و48 ← 7 من 10 ----------
  const example = row('بنين عبد الكريم عدنان هادي')
  const cells = await example.locator('[data-lines] li').evaluateAll((l) => l.map((x) => [...x.querySelectorAll('.ms-decided, bdi')].map((y) => y.textContent.replace(/\s+/g, ' ').trim()).join(' ')))
  assert(JSON.stringify([...cells].sort()) === JSON.stringify(['4750 +3', '4850 +2', '4850 +2']), `each grade before the decision, and what was added (${cells})`)
  const all = await text(example)
  assert(all.includes('7 من 10') && all.includes('مكمل') && all.includes('ناجح') && all.includes('غير المجتازة: 3 ← 0'), `7 of 10 used and the student passes (${all})`)
  // توزيع آخر ضمن الحد نفسه، ثم العودة إلى المقترح
  await example.locator('button').click()
  await page.waitForSelector('[data-picks-dialog]')
  await dialog.locator('input[type="checkbox"]').first().uncheck()
  assert((await text(dialog)).includes('المستخدم 5 من 10'), 'the committee may choose other subjects within the limit')
  await dialog.getByRole('button', { name: 'تطبيق' }).click()
  assert((await text(example)).includes('5 من 10'), 'the chosen distribution is applied')
  await example.locator('button').click()
  await dialog.getByRole('button', { name: 'التوزيع المقترح' }).click()
  assert((await text(example)).includes('7 من 10'), 'and the suggested one restored')
  // من لا يشمله القرار وسببه
  await tab('excluded')
  assert((await page.locator('[data-excluded]').innerText()).includes('غائب'), 'students left out are listed with the reason')
  await tab('candidates')
  log('the example of the rules: 47, 48 and 48 become 50 with 7 of 10 marks')

  // ---------- قائمة المصادقة: لا أثر قبل الاعتماد، واللجنة لا تعتمد ----------
  await row('سارة خليل سعد كريم').locator('input').uncheck()
  await page.click('button:has-text("إضافة إلى قائمة المصادقة")')
  await page.waitForSelector('[data-decision-tab="proposed"][aria-selected="true"]')
  assert((await page.locator('[data-decision-row]').count()) === 11 && (await page.getByRole('button', { name: 'اعتماد', exact: true }).count()) === 0, 'eleven proposed, and the committee cannot approve them')
  await page.goto(BASE + '#/class/d-den/1/morning?tab=master&term=0')
  await page.waitForSelector('table.ms')
  assert((await page.locator('table.ms .ms-decided').count()) === 0, 'a proposal changes nothing in the master sheet')
  await open()
  await tab('proposed')
  await page.click('text=معاينة الطباعة')
  await page.waitForSelector('[data-decision-verify="ok"]')
  const sheet = await page.locator('.of-scale .of-sheet').allInnerTexts()
  assert(sheet[0].includes('قائمة مقترحة بدرجات القرار لمصادقة مجلس الكلية') && sheet.at(-1).includes('صادق مجلس الكلية') && sheet.at(-1).includes('إعداد: م.م سفيان محمد'), 'the list for the college council')
  await shot('31-decision-proposed')
  log('list prepared for the college council, verified before printing, with no effect on any grade')

  // ---------- الإدارة: الكتاب ثم الاعتماد ----------
  await logout()
  await login('dean')
  // العدد المنتظر أمام العميد في القائمة الجانبية
  await page.waitForSelector('aside a:has-text("درجات القرار"):has-text("11")')
  await page.click('header button[aria-label^="الإشعارات"]')
  await page.waitForSelector('header a:has-text("درجات قرار بانتظار الاعتماد: 11 طالباً")')
  await page.keyboard.press('Escape')
  await open()
  assert(await page.getByRole('button', { name: 'اعتماد', exact: true }).isDisabled(), 'no approval before the letter number and date')
  await page.click('button:has-text("إكمال بيانات الكتاب")')
  await dialog.getByLabel('عدد الكتاب').fill('ت م 3/8120')
  await dialog.getByLabel('تاريخ الكتاب').fill('2027-06-30')
  await dialog.getByLabel('ملاحظات').fill('ورد بالبريد الرسمي')
  assert(await dialog.getByLabel('عدد الدرجات').isDisabled(), 'the terms are locked once marks are recorded')
  await dialog.getByRole('button', { name: 'حفظ' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'اعتماد', exact: true }).click()
  assert((await text(dialog)).includes('11 طالباً، 18 مادة، 47 درجة'), 'the confirmation states what will be added')
  await dialog.getByRole('button', { name: 'اعتماد' }).click()
  await page.waitForSelector('[data-decision-tab="approved"][aria-selected="true"]')
  await page.waitForSelector('[data-decision-row]')
  await page.click('text=معاينة الطباعة')
  await page.waitForSelector('[data-decision-verify="ok"]')
  const approved = (await page.locator('.of-scale .of-sheet').allInnerTexts()).join('\n')
  assert(approved.includes('قائمة الطلبة المستفيدين من درجات القرار') && approved.includes('ت م 3/8120') && approved.includes('2027/06/30') && approved.includes('ورد بالبريد الرسمي'), 'the printed list carries the letter number, its date and the notes')
  await page.emulateMedia({ media: 'print' })
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
  await page.emulateMedia({ media: 'screen' })
  assert((pdf.match(/\/Type\s*\/Page[^s]/g) || []).length === (await page.locator('.of-scale .of-sheet').count()), 'one A4 page per sheet')
  await shot('32-decision-approved')
  await tab('stats')
  const stats = await text(page.locator('[data-decision-stats="approved"]'))
  assert(stats.includes('الدرجات المستخدمة 47') && stats.includes('4 يصبح ناجحاً'), `statistics of the approved list (${stats.slice(0, 160)})`)
  log('approved with its letter: printed list, statistics and one page per sheet')

  // ---------- أثر الاعتماد في بقية النظام ----------
  await page.goto(BASE + '#/class/d-den/1/morning?tab=master&term=0')
  await page.waitForSelector('table.ms .ms-decided')
  const struck = await page.locator('table.ms tr', { hasText: 'بنين عبد الكريم عدنان هادي' }).locator('.ms-old').allInnerTexts()
  assert(JSON.stringify(struck.map((x) => x.trim()).sort()) === JSON.stringify(['47', '48', '48']), `struck grades in the master sheet (${struck})`)
  await page.goto(BASE + '#/student/st-den-3')
  await page.waitForSelector('[data-student-decisions]')
  const card = await text(page.locator('[data-student-decisions]'))
  assert(card.includes('استخدم 7 من 10') && card.includes('الكتاب ت م 3/8120 في 2027/06/30') && card.includes('اعتمدها'), `documented in the student record (${card.slice(0, 200)})`)
  assert((await page.locator('[data-result-slip]').first().innerText()).includes('ناجح بقرار'), 'the printed result says passed by decision')
  await shot('33-student-decisions')
  // درجة لها قرار لا تُعدَّل قبل إلغائه
  await page.goto(BASE + '#/health')
  await page.locator('[data-health]').first().waitFor()
  assert((await page.locator('[data-health="decision_record"]').count()) === 0, 'health check finds the records consistent')
  log('approved marks appear struck in the master sheet, in the student record and in the printed result')

  // ---------- الإلغاء بسبب ----------
  await open()
  await tab('approved')
  await row('بنين عبد الكريم عدنان هادي').locator('input').check()
  await page.click('button:has-text("إلغاء الدرجات")')
  await dialog.locator('input, textarea').first().fill('أُدرج خطأً')
  await dialog.getByRole('button', { name: 'إلغاء الدرجات' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-decision-row]').length === 10)
  await tab('candidates')
  assert((await row('بنين عبد الكريم عدنان هادي').count()) === 1, 'the student is a candidate again')
  await page.goto(BASE + '#/audit')
  await page.locator('main select').first().selectOption('decision.')
  await page.waitForFunction(() => document.querySelector('main').innerText.includes('إلغاء درجات قرار'))
  await page.locator('main li', { hasText: 'إلغاء درجات قرار' }).locator('text=التفاصيل').click()
  const audit = await text(page.locator('main li', { hasText: 'إلغاء درجات قرار' }))
  assert(audit.includes('السبب: أُدرج خطأً') && audit.includes('بنين عبد الكريم عدنان هادي'), `the reason and each grade are in the audit log (${audit.slice(0, 200)})`)
  log('approved marks revoked with a reason: the grade returns and the log keeps both')

  // ---------- مقرر القسم يطّلع فقط ----------
  await logout()
  await login('den.head')
  await open()
  assert((await page.locator('[data-decision-row] input').count()) === 0 && (await page.locator('main button:has-text("تسجيل قرار")').count()) === 0, 'the department head only views')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForSelector('[data-decision-card]')
  await page.waitForTimeout(400) // انزلاق القائمة الجانبية عند تغيّر العرض
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(wide <= 1, `no sideways scrolling on the phone (${wide})`)
  await shot('34-decisions-phone')
  log('department head: read only, and cards instead of a table on the phone')

  assert(errors.length === 0, `no console errors: ${errors.slice(0, 3).join(' | ')}`)
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
