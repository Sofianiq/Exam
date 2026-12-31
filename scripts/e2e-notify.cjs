// اختبار إشعار الطلبة بما يُنشر وبرد اللجنة في الوضع التجريبي: الخيار في نوافذ النشر، ومتى يكون مؤشَّراً، ولمن، وما يُقال بعد النشر
// التشغيل بعد: npm run build && npx vite preview --port 4173      node scripts/e2e-notify.cjs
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
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`))
  const text = async (l) => (await l.innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()
  const dialog = page.getByRole('dialog')
  const box = dialog.locator('input[type=checkbox]')
  const portal = async () => {
    await page.reload()
    await page.waitForSelector('text=الصفوف الدراسية')
    await page.waitForSelector('main tbody tr')
  }
  const edit = (fn, arg) => page.evaluate(([f, a]) => {
    const db = JSON.parse(localStorage.getItem('exam.demo.db'))
    new Function('db', 'a', f)(db, a)
    localStorage.setItem('exam.demo.db', JSON.stringify(db))
  }, [fn, arg])
  /** حالة ربط الإشعارات، كما يتركها «إشعارات الهاتف» في الصفحة نفسها */
  const link = async (o) => {
    await edit('db.push = { ready: true, opened: false, test_login: null, sent: {}, ...a }', o)
    await portal()
  }
  const toast = async (t) => {
    const x = page.locator('[aria-live=polite] > *', { hasText: t }).last()
    await x.waitFor()
    return text(x)
  }
  /** بعد أن تستقر حركة النافذة */
  const shot = async (n) => {
    await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect.getTiming().iterations !== Infinity).map((x) => x.finished.catch(() => null))))
    await page.screenshot({ path: path.join(OUT, `notify-${n}.png`) })
  }
  const close = async () => {
    await dialog.getByRole('button', { name: 'إلغاء' }).click()
    await dialog.waitFor({ state: 'detached' })
  }
  /** السعي المعتمد لصف له درجات: أول زر نشر في صفه */
  const row = page.locator('main tbody tr', { hasText: 'تقنيات صحة المجتمع' }).filter({ hasText: 'المرحلة الثانية' }).first()
  const cell = () => row.locator('button:has-text("نشر"), button:has-text("تحديث")').first()

  await page.goto(BASE)
  await page.fill('input[autocomplete="username"]', 'admin')
  await page.fill('input[autocomplete="current-password"]', '123456')
  await page.click('button[type="submit"]')
  await page.waitForSelector('aside nav')
  await page.goto(`${BASE}#/portal`)
  await page.waitForSelector('main tbody tr')
  await page.click('button:has-text("إنشاء الحسابات الناقصة")')
  await page.waitForSelector('text=/أُنشئ .*حساب/')

  // ===== لم تُربط: لا خيار ولا وعد =====
  await cell().click()
  await dialog.waitFor()
  assert((await box.count()) === 0 && !(await text(dialog)).includes('إشعار'), 'no option before notifications are linked')
  await close()
  // ===== رُبطت لرقم التجربة وحده =====
  await link({ test_login: '1234567' })
  await cell().click()
  await dialog.waitFor()
  assert((await text(dialog)).includes('إشعار على هاتف التجربة وحده (لم تُفتح لكل الطلبة)') && (await box.isChecked()), 'the trial phone only')
  await close()
  log('the option appears only when notifications are linked, and says who gets it')

  // ===== السعي =====
  await link({ opened: true })
  await cell().click()
  await dialog.waitFor()
  assert((await text(dialog)).includes('إشعار على هواتف الطلبة باسم المادة التي نُشر سعيها، بلا الدرجة') && (await box.isChecked()), 'coursework: the subject, not the mark')
  await shot('1-coursework')
  await dialog.getByRole('button', { name: 'نشر للطلبة' }).click()
  assert((await toast('نُشر سعي')).includes('ويصل إشعار إلى هاتف واحد'), 'says how many phones')
  await row.locator('text=منشور').first().waitFor()
  await dialog.waitFor({ state: 'detached' })
  // من ألغى الخيار: يُنشر بلا إشعار
  await page.reload()
  await page.waitForSelector('main tbody tr')
  await cell().click()
  await dialog.waitFor()
  await box.uncheck()
  await dialog.getByRole('button', { name: 'تحديث النشر' }).click()
  assert(!(await toast('نُشر سعي')).includes('إشعار'), 'unticked: no notification')
  log('coursework is published with a notification naming the subject, or without one')

  // ===== النتائج الجاهزة، وإعادة الاحتساب =====
  await page.reload()
  await page.waitForSelector('main tbody tr')
  await page.click('button:has-text("نشر النتائج الجاهزة")')
  await dialog.waitFor()
  assert((await text(dialog)).includes('إشعار على هواتف الطلبة بأن النتيجة جاهزة للعرض، بلا ذكر الحالة') && (await box.isChecked()), 'results: ready to view, not the outcome')
  await shot('2-results')
  await dialog.getByRole('button', { name: 'نشر الكل' }).click()
  assert(/ويصل إشعار إلى/.test(await toast('للطلبة')), 'results: phones')
  await page.waitForSelector('button:has-text("نشر النتائج الجاهزة")', { state: 'detached' })
  await page.click('button:has-text("إعادة احتساب المنشور")')
  await dialog.waitFor()
  assert((await text(dialog)).includes('الذين تغيّر لهم شيء وحدهم') && !(await box.isChecked()), 'recalculating everything is silent unless asked')
  await close()
  log('ready results notify; recalculating what was published is silent unless ticked')

  // ===== سنة سابقة: غير مؤشَّر =====
  const years = page.locator('select[aria-label="السنة الدراسية"]')
  const now = await years.inputValue()
  const past = await years.evaluate((s, cur) => [...s.options].map((o) => o.value).filter((v) => v !== cur).at(0), now)
  if (past) {
    await years.selectOption(past)
    const any = page.locator('main tbody button:has-text("نشر"):not([disabled])').first()
    await page.waitForSelector('main tbody tr')
    if (await any.count()) {
      await any.click()
      await dialog.waitFor()
      assert(!(await box.isChecked()), 'an earlier year does not ring by default')
      await close()
      log('an earlier year: not ticked by default')
    }
    await years.selectOption(now)
  }

  // ===== رد اللجنة، ورفع الحجب =====
  await page.goto(`${BASE}#/appeals`)
  await page.click('button:has-text("الكل (")')
  const appeal = page.locator('[data-appeal=pending]').first()
  await appeal.getByRole('button', { name: 'الرد' }).click()
  await dialog.waitFor()
  await dialog.getByText('قيد المراجعة', { exact: true }).click()
  assert((await text(dialog)).includes('يصل إلى هاتف الطالب أن الطلب قيد المراجعة'), 'under review')
  await dialog.getByText('قبول', { exact: true }).click()
  assert((await text(dialog)).includes('يصل إلى هاتف الطالب أن الرد وصل، بلا ذكر القبول أو الرفض'), 'answered, not how')
  await shot('3-appeal')
  await dialog.locator('textarea').fill('رُوجعت ورقة الإجابة.')
  await dialog.getByRole('button', { name: 'حفظ الرد' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.goto(`${BASE}#/student/st-den-3`)
  await page.click('button:has-text("حجب النتيجة")')
  await dialog.locator('textarea').fill('راجع اللجنة')
  await dialog.getByRole('button', { name: 'حجب النتيجة' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.click('button:has-text("رفع الحجب")')
  await dialog.waitFor()
  assert((await text(dialog)).includes('ويصل إلى هاتفه أنها جاهزة للعرض'), 'released: told on the phone')
  await dialog.getByRole('button', { name: 'رفع الحجب' }).click()
  await dialog.waitFor({ state: 'detached' })
  log('an answer to an appeal and a released result say what reaches the phone')

  // ===== الهاتف =====
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(`${BASE}#/portal`)
  await page.waitForSelector('main tbody tr')
  await cell().click()
  await dialog.waitFor()
  assert(await dialog.evaluate((d) => [...d.querySelectorAll('input, label, button')].every((e) => !e.offsetParent || (e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().left >= 0))), 'fits a phone')
  assert((await dialog.locator('label:has(input[type=checkbox])').first().evaluate((l) => l.getBoundingClientRect().height)) >= 44, 'a comfortable touch target')
  await shot('4-phone')
  log('the option fits a phone')

  assert(!errors.length, `console errors: ${errors.join(' | ')}`)
  await browser.close()
  console.log(`\nALL NOTIFY CHECKS PASSED (${step})`)
}
main().catch((e) => {
  console.error(e.message.slice(0, 1200))
  process.exit(1)
})
