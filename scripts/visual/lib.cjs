// أدوات مشتركة لسكربتات اللقطات والتدقيق البصري: سياق حتمي (ساعة ثابتة وعشوائية مبذورة)، والدخول، ومسارات كل دور.
'use strict'
const fs = require('fs')
const path = require('path')

const BASE = process.env.BASE_URL || 'http://localhost:4173/'
const NOW = '2026-12-16T10:00:00+03:00'
const PASSWORD = '123456'

const ROLES = [
  { key: 'admin', user: 'admin', label: 'مدير النظام' },
  { key: 'dean', user: 'dean', label: 'العميد' },
  { key: 'vice', user: 'vice', label: 'معاون العميد' },
  { key: 'committee', user: 'committee', label: 'اللجنة الامتحانية' },
  { key: 'head', user: 'cht.head', label: 'مقرر القسم' },
  { key: 'teacher', user: 'rad01', label: 'تدريسي' },
]
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 768: { width: 768, height: 1024 }, 390: { width: 390, height: 844 } }
// عشوائية مبذورة بدل Math.random و crypto (معرّفات البيانات التجريبية، ورموز البوابة، وكلمات المرور المؤقتة)
const SEED_SCRIPT = `(() => {
  let s = 0x9e3779b9 >>> 0
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s }
  Math.random = () => next() / 4294967296
  const fill = (a) => { for (let i = 0; i < a.length; i++) a[i] = next(); return a }
  try { Object.defineProperty(crypto, 'getRandomValues', { value: fill, configurable: true }) } catch (e) {}
  try {
    Object.defineProperty(crypto, 'randomUUID', {
      configurable: true,
      value: () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = next() & 15; return (c === 'x' ? r : (r & 3) | 8).toString(16) }),
    })
  } catch (e) {}
})()`

async function newContext(browser, theme = 'light', viewport = VIEWPORTS[1440]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'ar', timezoneId: 'Asia/Baghdad', serviceWorkers: 'block', colorScheme: theme === 'dark' ? 'dark' : 'light' })
  await ctx.addInitScript(SEED_SCRIPT)
  await ctx.addInitScript(`try { localStorage.setItem('exam.theme', '${theme}') } catch (e) {}`)
  await ctx.clock.setFixedTime(new Date(NOW))
  return ctx
}

async function settle(page, ms = 450) {
  await page.waitForFunction(() => !document.body.innerText.includes('جارٍ التحميل'), null, { timeout: 15000 }).catch(() => {})
  await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {})
  await page.waitForTimeout(ms)
}

async function login(page, user) {
  await page.goto(BASE)
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 20000 })
  await page.fill('input[autocomplete="username"]', user)
  await page.fill('input[autocomplete="current-password"]', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForSelector('aside nav', { timeout: 20000 })
  await settle(page, 600)
}

/** معرّفات ثابتة من البيانات التجريبية: مادة معتمدة فيها طلبة دور ثانٍ، ومادة قيد الإدخال، وطالب، ورمز تحقق */
async function demoInfo(page) {
  return page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('exam.demo.db'))
    const y = db.settings.current_year_id
    const me = db.profiles.find((p) => p.id === db.sessionUserId) ?? null
    const order = (a, b) => a.department_id.localeCompare(b.department_id) || a.stage - b.stage || a.shift.localeCompare(b.shift) || a.term - b.term || a.sort - b.sort
    const subs = db.subjects.filter((x) => x.year_id === y).sort(order)
    const inClass = (x) => x.department_id === 'd-cht' && x.stage === 2 && x.shift === 'morning'
    const mine = me && me.role === 'teacher' ? subs.filter((x) => x.teacher_ids.includes(me.id)) : subs.filter(inClass)
    const weak = (id) =>
      db.grades.filter((g) => g.subject_id === id && (g.special || (g.cw_theory ?? 0) + (g.cw_practical ?? 0) + (g.final_practical ?? 0) + (g.final_theory ?? 0) < 50)).length
    const approved = mine.filter((x) => x.status === 'approved').sort((a, b) => weak(b.id) - weak(a.id) || order(a, b))[0]
    const editable = mine.find((x) => x.status === 'draft' || x.status === 'returned') ?? mine.find((x) => x.status !== 'approved')
    const student = db.students
      .filter((s) => s.year_id === y && s.department_id === 'd-cht' && s.stage === 2 && s.shift === 'morning' && s.status === 'active')
      .sort((a, b) => a.seq - b.seq)[0]
    return { role: me?.role ?? null, approved: approved?.id ?? null, approvedHasR2: approved ? weak(approved.id) > 0 : false, editable: editable?.id ?? null, student: student?.id ?? null, verify: student?.verify_code ?? null }
  })
}

async function routesFor(page, role) {
  const nav = await page.$$eval('aside nav a[href]', (as) => as.map((a) => a.getAttribute('href')))
  const info = await demoInfo(page)
  const routes = []
  const add = (p, slug, label) => {
    if (!p || routes.some((r) => r.path === p)) return
    routes.push({ path: p, slug: slug ?? (p === '/' ? 'dashboard' : p.replace(/^\//, '').replace(/[/?&=]+/g, '_')), label: label ?? p })
  }
  let teacherSubjects = 0
  for (const href of nav) {
    const p = href.replace(/^#/, '')
    if (p.startsWith('/subjects/')) {
      if (teacherSubjects < 2) add(p, `teacher-subject-${++teacherSubjects}`)
    } else add(p)
  }
  if (role.key === 'teacher') {
    if (info.approved && info.approvedHasR2) add(`/subjects/${info.approved}?round=2`, 'subject-approved_round-2')
  } else {
    add('/departments/d-cht', 'departments_d-cht')
    add('/departments/d-cht/plan', 'departments_d-cht_plan')
    add('/class/d-cht/2/morning', 'class_subjects')
    add('/class/d-cht/2/morning?tab=students', 'class_students')
    add('/class/d-cht/2/morning?tab=master&term=1', 'class_master_term-1')
    add('/class/d-cht/2/morning?tab=master&term=0', 'class_master_annual')
    add(info.approved && `/subjects/${info.approved}`, 'subject-approved')
    add(info.approved && `/subjects/${info.approved}?round=2`, 'subject-approved_round-2')
    add(info.editable && `/subjects/${info.editable}`, 'subject-editable')
    add(info.student && `/student/${info.student}`, 'student-profile')
    add('/results?dept=d-cht&stage=2&shift=morning&term=1', 'results_d-cht_2_term-1')
    add('/results?dept=d-cht&stage=2&shift=morning&term=0', 'results_d-cht_2_annual')
  }
  if (role.key === 'admin') add('/this-page-does-not-exist', 'not-found')
  return { routes, info }
}

async function shot(page, file, fullPage = true) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  await page.evaluate(() => window.scrollTo(0, 0))
  const vp = page.viewportSize()
  const h = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight))
  const max = 9000
  const o = { path: file, type: 'jpeg', quality: 80, fullPage, animations: 'disabled', caret: 'hide' }
  if (fullPage && h > max) o.clip = { x: 0, y: 0, width: vp.width, height: max }
  await page.screenshot(o)
}

async function pool(tasks, n) {
  const queue = [...tasks]
  await Promise.all(
    Array.from({ length: Math.min(n, queue.length) }, async () => {
      while (queue.length) await queue.shift()()
    }),
  )
}


module.exports = { BASE, NOW, PASSWORD, ROLES, VIEWPORTS, SEED_SCRIPT, newContext, settle, login, demoInfo, routesFor, shot, pool }
