// اختبار امتحان المواد المحمل بها في الوضع التجريبي: مستقل عن e2e.cjs، فيُشغَّلان معاً بالتوازي
const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')
const { paperOf, pageOf, differences } = require('./verify-paper.cjs')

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
  await page.goto(BASE)
  await page.fill('input[autocomplete="username"]', 'committee')
  await page.fill('input[autocomplete="current-password"]', '123456')
  await page.click('button[type="submit"]')
  await page.waitForSelector('aside nav')

  // امتحان المواد المحمل بها: إدخال ← نتيجة مباشرة ← اعتماد ← الدرجة الجديدة في سجل السنة السابقة مع العلامة، والقوائم الرسمية كما هي
  const pickYear = async (id) => {
    await page.selectOption('select[aria-label="السنة الدراسية"]', id)
    await page.waitForTimeout(300)
  }
  await page.click('aside a:has-text("الطلبة المحمّلون")')
  // تفتح على القائمة متى اعتُمدت مواد من الفصل الثاني، وفي البيانات التجريبية صف مكتمل
  await page.click('[role="tab"]:has-text("درجات امتحان التحميل")')
  await page.waitForSelector('[data-carried-exam="waiting"]')
  const stateOf = (st) => page.locator(`[data-carried-exam="${st}"]`).count()
  // صباحي المرحلة الأولى فيه الحالات الأربع، وفي المسائي ثلاث مواد لمحمّلَين تنتظر
  assert((await stateOf('waiting')) === 4 && (await stateOf('entered')) === 1 && (await stateOf('round2')) === 1 && (await stateOf('passed')) === 1, 'carried students of the previous year with the state of each exam')
  const examRow = page.locator('[data-carried-exam="waiting"]').first()
  const examName = await examRow.locator('a').innerText()
  await examRow.locator('button').click()
  const mark = (k) => page.locator(`[role="dialog"] input[data-mark="${k}"]`)
  await mark('cw_theory').fill('19.5')
  await page.keyboard.press('Enter')
  assert((await mark('cw_theory').inputValue()) === '20', 'a half mark is rounded up while typing')
  await mark('cw_practical').fill('12')
  await mark('final_practical').fill('26')
  await page.waitForSelector('[role="dialog"] >> text=الحد الأقصى 25')
  await mark('final_practical').fill('18')
  await mark('final_theory').fill('25')
  await page.waitForSelector('[role="dialog"] >> text=سعي 32 + امتحان 43')
  await shot('12b-carried-exam')
  await page.click('[role="dialog"] button:has-text("حفظ والتالي")')
  // التالي: من ينتظر الدور الثاني
  await mark('r2_final_theory').waitFor()
  await mark('r2_final_practical').fill('غ')
  await page.keyboard.press('Tab')
  assert((await page.locator('[role="dialog"] select').last().inputValue()) === 'absent', 'typing غ records an absence')
  await page.keyboard.press('Escape')
  await page.click('[role="dialog"] button:has-text("إغلاق دون حفظ")')
  await page.click('main button:has-text("اعتماد المُدخل (2)")')
  await page.click('[role="dialog"] button:has-text("اعتماد")')
  await page.waitForFunction(() => document.querySelectorAll('[data-carried-exam="passed"]').length === 3)
  await page.emulateMedia({ media: 'print' })
  const examPrint = await page.locator('.print-only').innerText()
  assert(examPrint.includes('درجات امتحان المواد المحمل بها') && examPrint.includes(examName) && examPrint.includes('رئيس اللجنة الامتحانية'), 'printable carried exam sheet')
  await page.emulateMedia({ media: 'screen' })
  await page.locator('[data-carried-exam] a', { hasText: examName }).first().click()
  await page.waitForSelector('[data-carried-note]')
  assert((await page.locator('[data-carried-note]').count()) === 2 && (await page.locator('main').innerText()).includes('درجته السابقة 38، وحُدّثت بامتحان التحميل في 2026-2027'), 'the student record shows the new grade, the old one and the exam year')
  assert((await page.locator('[data-result-slip]').first().textContent()).includes('ناجح (كان محملاً)'), 'the printed result says the student had been carried')
  // وصفحة التحقق تقول ما تقوله الورقة (في تبويب من المتصفح نفسه: بيانات الوضع التجريبي محفوظة فيه)
  const paper = await paperOf(page.locator('[data-result-slip]').first())
  const vpage = await page.context().newPage()
  await vpage.goto(`${BASE}#/verify/${paper.code}`)
  await vpage.waitForSelector('[data-verdict]')
  const verified = await pageOf(vpage)
  const differs = differences(paper, verified)
  assert(verified.status === 'ناجح (كان محملاً)' && differs.length === 0, `the verify page says the same (${verified.status}): ${differs.join(' | ')}`)
  await vpage.close()
  await pickYear('y-2025')
  await page.goto(BASE + '#/class/d-cht/1/morning?tab=master&term=0')
  await page.waitForSelector('table.ms')
  assert((await page.locator('table.ms sup', { hasText: 'ت' }).count()) >= 3 && (await page.locator('main').innerText()).includes('المحمّلون (3)'), 'master sheet marks the updated grades and keeps the year-end counts')
  await page.goto(BASE + '#/official')
  await page.waitForSelector('[data-verify="ok"]')
  const officialCarry = await page.locator('.of-sheet').evaluateAll((els) => els.map((e) => e.textContent).filter((t) => t.includes('الناجحين بالتحميل')).join(' '))
  assert(officialCarry.includes(examName) && officialCarry.includes('38'), 'official lists of the carry year keep the student as carried with the old grade')
  log('carried exams: entry with live result, bulk approval, new grade with its mark in the student record, official lists unchanged')

  assert(errors.length === 0, `no console errors: ${errors.slice(0, 3).join(' | ')}`)
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
