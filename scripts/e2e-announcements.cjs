// اختبار إعلانات بوابة الطالب في الوضع التجريبي: نص «رسالة للطلبة» يصير جدول امتحانات، ومراجعته ومعاينته ونشره،
// ثم تغيير موعد وتأجيل ونشر في وقت محدد، ومقرر القسم لقسمه، والهاتف
// التشغيل بعد: npm run build && npx vite preview --port 4173      node scripts/e2e-announcements.cjs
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

// التواريخ نسبة إلى اليوم، فيبقى الاختبار صالحاً في كل وقت
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']
const today = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format()}T00:00:00Z`)
const day = (n) => new Date(today.getTime() + n * 864e5)
const iso = (n) => day(n).toISOString().slice(0, 10)
const slash = (n) => `${day(n).getUTCDate()}/${day(n).getUTCMonth() + 1}/${day(n).getUTCFullYear()}`
const long = (n) => `${DAYS[day(n).getUTCDay()]} ${day(n).getUTCDate()} ${MONTHS[day(n).getUTCMonth()]}`
const NOTICE = `امتحانات يوم ${DAYS[day(2).getUTCDay()]} ${slash(2)}
الساعة 9:00 صباحاً

المرحلة الثانية
• صحة المجتمع: تعزيز الصحة
• الأشعة: الفيزياء الشعاعية
المرحلة الأولى
• التخدير: الكيمياء العامة
• المختبرات: أحياء

الحضور قبل الموعد بنصف ساعة`

async function main() {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar', permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await ctx.newPage()
  page.setDefaultTimeout(12000)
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
  const shot = (n) => page.screenshot({ path: path.join(OUT, `ann-${n}.png`) })
  const dialog = page.getByRole('dialog')
  const text = async (l) => (await l.innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()
  const has = async (l, ...parts) => {
    const t = await text(l)
    for (const p of parts) assert(t.includes(p), `«${p}» في: ${t.slice(0, 400)}`)
  }
  const saved = (title) => page.evaluate((x) => JSON.parse(localStorage.getItem('exam.demo.db')).announcements.find((a) => a.title === x), title)
  const publish = async (label = 'نشر الإعلان') => {
    await dialog.getByRole('button', { name: label, exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
  }
  const card = (title) => page.locator('[data-announcement]', { hasText: title })

  await page.goto(BASE)
  await login('admin')

  // ===== حسابات البوابة، ثم النص القديم =====
  await page.goto(`${BASE}#/portal`)
  await page.click('button:has-text("إنشاء الحسابات الناقصة")')
  await page.waitForSelector('text=/أُنشئ .*حساب/')
  const notice = page.locator('main textarea').first()
  await notice.fill(NOTICE)
  await page.waitForSelector('text=في النص 4 امتحانات')
  await page.click('main button:has-text("حفظ")')
  await page.waitForSelector('text=حُفظت إعدادات البوابة')
  await shot('1-notice')
  await page.click('button:has-text("تحويله إلى جدول امتحانات")')
  await dialog.waitFor()
  await has(dialog, 'لم يُعرف القسم «المختبرات»', long(2), '4 امتحانات')
  assert((await dialog.locator('textarea').last().inputValue()) === 'الحضور قبل الموعد بنصف ساعة', 'the rest of the text becomes the instructions')
  assert((await dialog.getByLabel('صحة المجتمع، المرحلة الثانية', { exact: true }).inputValue()) === 'تعزيز الصحة', 'each exam in its class')
  assert((await dialog.locator('[data-session] input[type=time]').inputValue()) === '09:00' && (await dialog.locator('[data-session] input[type=date]').inputValue()) === iso(2), 'day and time')
  log('the old notice text opens as an exam table, with what was not understood')

  // ===== ما لم يُعرف لا يُنشر، والمعاينة بعين كل صف =====
  await dialog.getByRole('button', { name: 'نشر الإعلان', exact: true }).click()
  await has(dialog, 'حدد القسم والمرحلة: أحياء')
  await dialog.locator('[data-loose] select[aria-label="القسم"]').selectOption({ label: 'صناعة الأسنان' })
  await dialog.locator('[data-loose]').waitFor({ state: 'detached' })
  assert((await dialog.getByLabel('صناعة الأسنان، المرحلة الأولى', { exact: true }).inputValue()) === 'أحياء', 'the completed row moves to its cell')
  const preview = dialog.locator('[data-preview]')
  const eye = dialog.locator('select[aria-label="المعاينة لصف"]')
  const optionFor = (t) => eye.locator('option', { hasText: t }).first().getAttribute('value')
  await eye.selectOption(await optionFor('صحة المجتمع، المرحلة الثانية'))
  await has(preview, 'جدول جديد', 'تعزيز الصحة', 'بعد غد', '9:00 صباحاً')
  await eye.selectOption(await optionFor('التخدير، المرحلة الأولى'))
  await has(preview, 'الكيمياء العامة')
  assert(!(await text(preview)).includes('تعزيز الصحة'), 'a student sees the exams of the own stage only')
  await dialog.locator('[role=tab]:has-text("عند فتحه")').click()
  await has(preview, 'المرحلة الأولى', 'الحضور قبل الموعد بنصف ساعة')
  await has(dialog.locator('[data-reach]'), 'يصل إلى', 'لهم امتحان في الجدول')
  // Enter في خانة لا ينشر
  await dialog.getByLabel('التخدير، المرحلة الأولى', { exact: true }).press('Enter')
  assert(await dialog.isVisible(), 'enter in a cell does not publish')
  await shot('2-editor')
  await publish()
  await page.waitForSelector('text=تم نشر الإعلان')
  const title = `امتحانات ${long(2)}`
  const a1 = await saved(title)
  assert(a1.kind === 'exams' && a1.schedule.length === 1 && a1.schedule[0].rows.length === 4 && a1.body === 'الحضور قبل الموعد بنصف ساعة', 'saved as a table with an automatic title')
  assert(a1.expires_at === new Date(`${iso(2)}T23:59:59+03:00`).toISOString(), 'it disappears after the last day')
  assert(await page.evaluate(() => JSON.parse(localStorage.getItem('exam.demo.db')).portal.settings.notice === null), 'the old notice is cleared, so nobody reads it twice')
  await has(card(title), '4 امتحانات', '9:00 صباحاً', 'اطّلع عليه 0 من')
  await card(title).locator('button[aria-expanded]').click()
  await has(card(title), 'المرحلة الثانية', 'صحة المجتمع: تعزيز الصحة')
  await shot('3-list')
  log('incomplete rows block publishing; the preview follows the chosen class; published with an automatic title and end')

  // ===== النسخ للمجموعات، وإعادة لصقه =====
  await card(title).locator('button:has-text("نسخ النص")').click()
  await page.waitForSelector('text=نُسخ نص الإعلان')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert(copied.startsWith(title) && copied.includes('• صحة المجتمع: تعزيز الصحة') && copied.includes('المرحلة الثانية'), 'text for the student groups')
  log('the announcement is copied as text for the student groups')

  // ===== تغيير موعد، ثم تأجيل =====
  await card(title).locator('button[aria-label="تعديل"]').click()
  await dialog.waitFor()
  const alert = dialog.getByLabel(/تنبيه الطلبة إلى التعديل/)
  assert(!(await alert.isChecked()), 'no alert before a change')
  await dialog.locator('textarea').last().fill('الحضور قبل الموعد بساعة')
  assert(!(await alert.isChecked()), 'nor for the instructions alone')
  await dialog.locator('[data-session] input[type=date]').fill(iso(4))
  assert(await alert.isChecked(), 'a new date alerts the students')
  await has(dialog, 'ويظهر الموعد السابق لـ 4 امتحانات')
  await dialog.locator('[role=tab]:has-text("الرئيسية")').click()
  await has(preview, 'جدول معدّل', `تغيّر الموعد: كان ${long(2)}`, 'بعد 4 أيام')
  await shot('4-moved')
  await publish('حفظ')
  // العنوان التلقائي يتبع الموعد الجديد
  const moved = `امتحانات ${long(4)}`
  assert(!(await saved(title)), 'the automatic title follows the new date')
  const a2 = await saved(moved)
  assert(a2.revision === 2 && a2.schedule[0].d === iso(4) && a2.schedule[0].rows.every((r) => r.was.d === iso(2) && r.was.t === '09:00') && a2.expires_at > a1.expires_at, 'moved, with the previous date on every exam')
  await card(moved).locator('button[aria-label="تعديل"]').click()
  await dialog.getByRole('button', { name: 'تأجيل', exact: true }).click()
  await has(preview, 'أُجّل إلى إشعار آخر')
  await publish('حفظ')
  const a3 = await saved(moved)
  assert(a3.revision === 3 && a3.schedule[0].off === true && a3.expires_at === null, 'postponed until further notice: it stays until a new date')
  await page.goto(`${BASE}#/audit`)
  const entry = page.locator('main li', { hasText: `تعديل إعلان: ${moved}` }).last()
  await entry.locator('button:has-text("التفاصيل")').click()
  await has(entry, 'الجدول:', `${iso(2)} 09:00`, `${iso(4)} 09:00`, 'نُبّهوا إلى التعديل')
  log('a moved exam alerts the students and keeps its previous date; a postponed day waits for a new one; the log says what changed')

  // ===== موعد، ونشر في وقت محدد =====
  await page.goto(`${BASE}#/announcements`)
  await page.click('button:has-text("إعلان جديد")')
  await dialog.locator('[role=radio]:has-text("موعد")').click()
  await dialog.getByRole('button', { name: 'نشر الإعلان', exact: true }).click()
  await has(dialog, 'حدد تاريخ الموعد')
  await dialog.getByLabel('العنوان').fill('ندوة تجريبية')
  await dialog.getByLabel('التاريخ', { exact: true }).fill(iso(6))
  await dialog.getByLabel('الساعة', { exact: true }).fill('10:00')
  await dialog.getByLabel('المكان (اختياري)').fill('القاعة الكبرى')
  await dialog.getByLabel('رابط (اختياري)').fill('example.com/form')
  await dialog.getByLabel('اسم الرابط').fill('التسجيل')
  await dialog.locator('[role=group][aria-label="المراحل"] button:has-text("الأولى")').click()
  await has(preview, 'ندوة تجريبية', 'بعد 6 أيام', '10:00 صباحاً', 'القاعة الكبرى')
  await dialog.locator('[role=tab]:has-text("في وقت محدد")').click()
  await dialog.getByLabel('وقت النشر').fill(`${iso(1)}T08:00`)
  await publish('جدولة النشر')
  await page.waitForSelector('text=جُدول الإعلان')
  const a4 = await saved('ندوة تجريبية')
  assert(a4.publish_at === new Date(`${iso(1)}T08:00:00+03:00`).toISOString() && a4.link_url === 'https://example.com/form' && a4.stages.join() === '1' && a4.schedule[0].place === 'القاعة الكبرى', 'scheduled in the college time, for one stage')
  await has(page.locator('main section', { hasText: 'مجدولة للنشر' }).first(), 'ندوة تجريبية', 'يُنشر', 'المرحلة الأولى')
  // إغلاق دون حفظ يسأل
  await page.click('button:has-text("إعلان جديد")')
  await dialog.getByLabel('العنوان').fill('لن يُحفظ')
  await page.keyboard.press('Escape')
  await page.click('button:has-text("إغلاق دون حفظ")')
  await dialog.waitFor({ state: 'detached' })
  assert(!(await saved('لن يُحفظ')), 'closing asks before the text is lost')
  await shot('5-scheduled')
  log('an event with a link for one stage, scheduled for later; closing asks before losing the text')

  // ===== لصق من Word، ومقرر القسم لقسمه =====
  await logout()
  await login('cht.head')
  await page.goto(`${BASE}#/announcements`)
  await page.waitForSelector('main h1')
  assert((await page.locator('[data-announcement]').count()) === 0, 'a head does not manage the announcements of the administration')
  await page.click('button:has-text("إعلان جديد")')
  await dialog.locator('[role=radio]:has-text("جدول امتحانات")').click()
  await page.evaluate((t) => navigator.clipboard.writeText(t), `التاريخ\tالوقت\tالقسم\tالمرحلة\tالمادة\n${slash(3)}\t9:00\tصحة المجتمع\tالثانية\tتغذية\n\t\tالتخدير\tالثانية\tإنعاش\n${slash(5)}\t11:00\tصحة المجتمع\tالأولى\tأحياء`)
  await dialog.locator('[data-paste]').focus()
  await page.keyboard.press('Control+V')
  await dialog.locator('[data-session]').first().waitFor()
  assert((await dialog.locator('[data-session]').count()) === 2 && (await text(dialog)).includes('في النص امتحانات لأقسام أخرى لم تؤخذ: 1'), 'pasted from a Word table: own department only')
  await dialog.getByRole('button', { name: 'إضافة يوم' }).click()
  assert((await dialog.locator('[data-session]').count()) === 3, 'another day')
  await dialog.getByLabel('صحة المجتمع، المرحلة الأولى', { exact: true }).last().fill('حاسوب')
  await publish()
  const a5 = await page.evaluate(() => JSON.parse(localStorage.getItem('exam.demo.db')).announcements.at(-1))
  assert(a5.department_id === 'd-cht' && a5.schedule.length === 3 && a5.schedule.every((s) => s.rows.every((r) => r.dept === 'd-cht')), 'published for the own department')
  log('a head pastes the college table from Word and publishes the own department only')

  // ===== التدريسي لا يرى إعلانات الطلبة، ولا المجدول =====
  await logout()
  await login('cht01')
  await page.goto(`${BASE}#/announcements`)
  await page.waitForSelector('main h3')
  assert((await page.locator('[data-announcement], main [role=tablist]').count()) === 0 && !(await text(page.locator('main'))).includes('ندوة تجريبية'), 'teachers see staff announcements only')
  log('teachers see the staff announcements only')

  // ===== الهاتف =====
  await logout()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.fill('input[autocomplete="username"]', 'dean')
  await page.fill('input[autocomplete="current-password"]', '123456')
  await page.click('button[type="submit"]')
  await page.waitForSelector('main h1')
  await page.goto(`${BASE}#/announcements`)
  await card(moved).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the list fits a phone')
  await card(moved).locator('button[aria-label="إعلان جديد مثله"]').click()
  await dialog.waitFor()
  assert((await dialog.getByRole('button', { name: 'تأجيل', exact: true }).count()) === 1, 'the copy is not postponed')
  await has(dialog, 'للصف نفسه امتحان منشور في اليوم نفسه')
  await dialog.getByRole('button', { name: 'معاينة' }).click()
  assert((await preview.isVisible()) && !(await dialog.locator('[data-session]').first().isVisible()), 'the preview replaces the form on a phone')
  await shot('6-phone-preview')
  await dialog.getByRole('button', { name: 'متابعة الكتابة' }).click()
  assert(await dialog.evaluate((d) => d.scrollWidth <= innerWidth && [...d.querySelectorAll('input, select, textarea, button')].every((e) => !e.offsetParent || e.getBoundingClientRect().right <= innerWidth + 1)), 'the editor fits a phone')
  await shot('7-phone-editor')
  log('on a phone: the list, the editor and the preview fit; a copy warns about the same exam day')

  assert(!errors.length, `console errors: ${errors.join(' | ')}`)
  await browser.close()
  console.log(`\nALL ANNOUNCEMENT CHECKS PASSED (${step})`)
}
main().catch((e) => {
  console.error(e.message.slice(0, 1200))
  process.exit(1)
})
