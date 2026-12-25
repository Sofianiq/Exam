// لقطات مرجعية حتمية لواجهة النظام ومطبوعاته (الوضع التجريبي) — مرجع «قبل/بعد» لإعادة التصميم.
// ساعة ثابتة وعشوائية مبذورة: البيانات التجريبية والتواريخ والرموز هي نفسها في كل تشغيل، فتُقارن اللقطات والملفات بدقة.
//
// التشغيل (دون متغيرات Supabase):
//   npm run build && npx vite preview --port 4173
//   node scripts/visual/snapshot.cjs screens --out <مجلد> [--roles admin,dean] [--widths 1440,768,390] [--themes light,dark]
//   node scripts/visual/snapshot.cjs prints  --out <مجلد> [--only 01,04]
//
// المخرجات:
//   screens/<الدور>/<الوضع>/<العرض>/<الصفحة>.jpg  (صفحة كاملة، deviceScaleFactor 2)
//   prints/<المطبوع>.pdf
//   manifest.json: المسارات لكل دور، وأخطاء console لكل صفحة، وما تعذّر التقاطه
'use strict'
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const { BASE, NOW, ROLES, VIEWPORTS, newContext, settle, login, demoInfo, routesFor, shot, pool } = require('./lib.cjs')
const argv = process.argv.slice(2)
const MODE = argv[0]
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def
}
const OUT = path.resolve(opt('out', path.join(__dirname, '..', '..', 'test-results', 'visual')))
const pick = (list, csv, key = (x) => String(x)) => (csv ? list.filter((x) => csv.split(',').includes(key(x))) : list)
const roles = pick(ROLES, opt('roles'), (r) => r.key)
const widths = pick(Object.keys(VIEWPORTS), opt('widths'))
const themes = pick(['light', 'dark'], opt('themes'))
const CONCURRENCY = Number(opt('jobs', '4'))

const manifest = { base: BASE, now: NOW, startedAt: new Date().toISOString(), roles: {}, errors: [], failures: [], prints: [] }

function watchConsole(page, where) {
  page.on('console', (m) => m.type() === 'error' && manifest.errors.push({ ...where(), text: m.text() }))
  page.on('pageerror', (e) => manifest.errors.push({ ...where(), text: `PAGEERROR ${e.message}` }))
}

const file = (...p) => path.join(OUT, 'screens', ...p)

async function captureRole(browser, role, theme) {
  const ctx = await newContext(browser, theme)
  const page = await ctx.newPage()
  let current = { route: 'login' }
  watchConsole(page, () => ({ role: role.key, theme, ...current }))
  await login(page, role.user)
  const { routes, info } = await routesFor(page, role)
  manifest.roles[role.key] = { user: role.user, label: role.label, info, routes: routes.map((r) => ({ slug: r.slug, path: r.path })) }
  for (const r of routes) {
    current = { route: r.slug }
    try {
      await page.goto(BASE + '#' + r.path)
      await settle(page, 700)
      for (const w of widths) {
        await page.setViewportSize(VIEWPORTS[w])
        await settle(page, 350)
        await shot(page, file(role.key, theme, w, `${r.slug}.jpg`))
      }
    } catch (e) {
      manifest.failures.push({ role: role.key, theme, route: r.slug, error: String(e.message || e).slice(0, 300) })
    }
  }
  if (role.key === 'admin') await captureOverlays(page, role, theme, (c) => (current = c))
  await ctx.close()
  console.log(`✔ ${role.key} / ${theme}: ${routes.length} صفحات`)
}

/** حالات طافية: قائمة الحساب، نافذة تغيير كلمة المرور، والقائمة الجانبية على الهاتف */
async function captureOverlays(page, role, theme, setCurrent) {
  const steps = [
    {
      slug: 'overlay_user-menu',
      widths: ['1440', '390'],
      open: () => page.click('header button[aria-haspopup="menu"]'),
      close: () => page.mouse.click(5, 5),
    },
    {
      slug: 'overlay_change-password',
      widths: ['1440', '390'],
      open: async () => {
        await page.click('header button[aria-haspopup="menu"]')
        await page.click('[role="menuitem"]:has-text("تغيير كلمة المرور")')
        await page.waitForSelector('[role="dialog"]')
      },
      close: () => page.keyboard.press('Escape'),
    },
    {
      slug: 'overlay_mobile-drawer',
      widths: ['390', '768'],
      open: () => page.click('header button[aria-label="القائمة"]'),
      close: () => page.click('aside button[aria-label="إغلاق القائمة"]'),
    },
  ]
  await page.goto(BASE + '#/')
  await settle(page, 600)
  for (const st of steps) {
    for (const w of st.widths.filter((x) => widths.includes(x))) {
      setCurrent({ route: st.slug })
      try {
        await page.setViewportSize(VIEWPORTS[w])
        await settle(page, 300)
        await st.open()
        await page.waitForTimeout(450)
        await shot(page, file(role.key, theme, w, `${st.slug}.jpg`), false)
        await st.close()
        await page.waitForTimeout(300)
      } catch (e) {
        manifest.failures.push({ role: role.key, theme, route: st.slug, width: w, error: String(e.message || e).slice(0, 300) })
      }
    }
  }
}

/** صفحات عامة دون تسجيل دخول: الدخول، والتحقق من النتيجة (رمز صحيح وخاطئ) */
async function capturePublic(browser, theme) {
  const ctx = await newContext(browser, theme)
  const page = await ctx.newPage()
  let current = { route: 'login' }
  watchConsole(page, () => ({ role: 'public', theme, ...current }))
  await page.goto(BASE)
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 20000 })
  await settle(page, 600)
  const code = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('exam.demo.db') || 'null')
    if (!db) return null
    const y = db.settings.current_year_id
    const st = db.students.filter((s) => s.year_id === y && s.department_id === 'd-cht' && s.stage === 2 && s.shift === 'morning' && s.status === 'active').sort((a, b) => a.seq - b.seq)[0]
    return st?.verify_code ?? null
  })
  const pages = [
    { slug: 'login', hash: '' },
    ...(code ? [{ slug: 'verify', hash: `#/verify/${code}` }] : []),
    { slug: 'verify-invalid', hash: '#/verify/ZZZZZZZZZZZZZZZZ' },
  ]
  manifest.roles.public = { label: 'دون تسجيل دخول', routes: pages.map((p) => ({ slug: p.slug, path: p.hash || '/' })) }
  for (const p of pages) {
    current = { route: p.slug }
    try {
      await page.goto(BASE + p.hash)
      if (p.hash) await page.reload()
      await settle(page, 800)
      for (const w of widths) {
        await page.setViewportSize(VIEWPORTS[w])
        await settle(page, 350)
        await shot(page, file('public', theme, w, `${p.slug}.jpg`))
      }
    } catch (e) {
      manifest.failures.push({ role: 'public', theme, route: p.slug, error: String(e.message || e).slice(0, 300) })
    }
  }
  await ctx.close()
  console.log(`✔ public / ${theme}`)
}

async function screens() {
  const browser = await chromium.launch()
  const tasks = []
  for (const theme of themes) {
    tasks.push(() => capturePublic(browser, theme))
    for (const role of roles) tasks.push(() => captureRole(browser, role, theme))
  }
  await pool(tasks, CONCURRENCY)
  await browser.close()
}

// ---------------------------------------------------------------------------
// المطبوعات: لكل مطبوع زر الطباعة نفسه في الواجهة (نافذة الطباعة معطلة)، ثم PDF بوسائط الطباعة
// ---------------------------------------------------------------------------

const printButton = (page, name) => page.getByRole('button', { name, exact: true }).first().click()

const PRINTS = [
  {
    id: '01',
    name: 'قائمة درجات مادة',
    file: '01-grade-sheet',
    path: (i) => `/subjects/${i.approved}`,
    trigger: (page) => printButton(page, 'طباعة / PDF'),
    ready: '.print-only table',
  },
  {
    id: '02',
    name: 'قائمة حضور الدور الثاني (مادة واحدة)',
    file: '02-attendance-single',
    path: (i) => `/subjects/${i.approved}?round=2`,
    trigger: (page) => page.click('button[data-attendance-print]'),
    ready: '.print-only [data-attendance]',
  },
  {
    id: '03',
    name: 'قوائم حضور الدور الثاني (كل المواد)',
    file: '03-attendance-bulk',
    path: () => '/round2',
    trigger: async (page) => {
      await page.click('[data-attendance-open]')
      await page.waitForSelector('[role="dialog"] [data-attendance-print]:not([disabled])', { timeout: 20000 })
      await page.click('[role="dialog"] [data-attendance-print]')
    },
    ready: '.print-only [data-attendance]',
  },
  {
    id: '04',
    name: 'الماستر شيت A3 — الفصل الأول (10 طلبة في الورقة، وورقة الخلاصة)',
    file: '04-master-a3-term1',
    path: () => '/class/d-cht/2/morning?tab=master&term=1',
    trigger: (page) => page.click('[data-master-print-button]'),
    ready: '.print-only .mp-sheet',
  },
  {
    id: '05',
    name: 'الماستر شيت A3 — المكملون وحدهم',
    file: '05-master-a3-filtered',
    path: () => '/class/d-cht/2/morning?tab=master&term=1',
    before: async (page) => {
      await page.click('button:has-text("المكملون (")')
      await page.waitForTimeout(200)
    },
    trigger: (page) => page.click('[data-master-print-button]'),
    ready: '.print-only .mp-sheet',
  },
  {
    id: '06',
    name: 'الماستر شيت A3 — النتيجة السنوية',
    file: '06-master-a3-annual',
    path: () => '/class/d-cht/2/morning?tab=master&term=0',
    trigger: (page) => page.click('[data-master-print-button]'),
    ready: '.print-only .mp-sheet',
  },
  {
    id: '07',
    name: 'النتيجة الرسمية لطالب (نسختان)',
    file: '07-student-result',
    path: (i) => `/student/${i.student}`,
    trigger: (page) => printButton(page, 'طباعة النتيجة'),
    ready: '.print-only [data-result-slip]',
  },
  {
    id: '08',
    name: 'نتائج صف (نتيجتان في الصفحة)',
    file: '08-results-batch',
    path: () => '/results?dept=d-cht&stage=2&shift=morning&term=1',
    trigger: (page) => page.click('[data-print-results]'),
    ready: '.print-only [data-result-slip]',
  },
  {
    id: '09',
    name: 'إحصائيات اللجنة الامتحانية',
    file: '09-statistics',
    path: () => '/statistics',
    trigger: (page) => printButton(page, 'طباعة / PDF'),
    ready: '.print-only table',
  },
  {
    id: '10',
    name: 'تقرير الإنجاز',
    file: '10-progress',
    path: () => '/progress',
    trigger: (page) => printButton(page, 'طباعة / PDF'),
    ready: '.print-only table',
  },
  {
    id: '11',
    name: 'قائمة طلبة صف',
    file: '11-students-list',
    path: () => '/class/d-cht/2/morning?tab=students',
    trigger: (page) => printButton(page, 'طباعة القائمة'),
    ready: '.print-only table',
  },
  {
    id: '12',
    name: 'الطلبة المحمّلون',
    file: '12-carried',
    path: () => '/carried',
    setup: async (page) => {
      // البيانات نفسها في اختبار E2E: طالب غير مجتاز لمادة واحدة بعد الدور الثاني وناجح في البقية (الفصلان معاً)
      await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('exam.demo.db'))
        const y = db.settings.current_year_id
        const cls = db.subjects.filter((x) => x.year_id === y && x.stage === 2 && x.shift === 'morning' && x.department_id === 'd-rad').sort((a, b) => a.term - b.term)
        const st = db.students.find((x) => x.department_id === 'd-rad' && x.stage === 2 && x.shift === 'morning' && x.year_id === y && x.status === 'active')
        cls.forEach((sub, i) => {
          // القائمة من الدرجات المعتمدة وحدها
          Object.assign(sub, { status: 'approved', r2_status: 'approved' })
          let g = db.grades.find((x) => x.subject_id === sub.id && x.student_id === st.id)
          if (!g) db.grades.push((g = { subject_id: sub.id, student_id: st.id, note: null, updated_at: new Date().toISOString(), updated_by: null }))
          const f = i === 0 ? 0.3 : 0.8
          const v = (m) => (m ? Math.round(m * f) : null)
          Object.assign(g, { special: null, r2_special: null, decision: null, final_override: null, cw_theory: v(sub.coursework_max - sub.cw_practical_max), cw_practical: v(sub.cw_practical_max), final_practical: v(sub.practical_max), final_theory: v(sub.final_max), r2_final_practical: i === 0 ? v(sub.practical_max) : null, r2_final_theory: i === 0 ? v(sub.final_max) : null })
        })
        localStorage.setItem('exam.demo.db', JSON.stringify(db))
      })
      await page.reload()
      await page.waitForSelector('aside nav')
    },
    before: async (page) => {
      await page.selectOption('select[aria-label="القسم"]', 'd-rad')
      await page.waitForSelector('[data-carried]', { timeout: 20000 })
    },
    trigger: (page) => printButton(page, 'طباعة / PDF'),
    ready: '.print-only table',
  },
  {
    id: '13',
    name: 'بطاقات دخول بوابة الطالب',
    file: '13-portal-cards',
    path: () => '/portal',
    before: async (page) => {
      await page.click('button:has-text("إنشاء الحسابات الناقصة")')
      await page.waitForSelector('text=حساب جديد', { timeout: 20000 })
      await page.locator('main tbody tr', { hasText: 'تقنيات صحة المجتمع' }).first().locator('button:has-text("البطاقات")').click()
      await page.waitForSelector('[role="dialog"] td', { timeout: 20000 })
    },
    trigger: async () => {},
    ready: '.print-only',
  },
  {
    id: '14',
    name: 'بيانات دخول حساب جديد',
    file: '14-user-credentials',
    user: 'admin',
    path: () => '/users',
    before: async (page) => {
      await page.click('button:has-text("حساب جديد")')
      await page.locator('[role="dialog"] input[placeholder^="الاسم الثلاثي"]').fill('تدريسي اختبار')
      await page.click('[role="dialog"] button:has-text("إنشاء الحساب")')
      await page.waitForSelector('text=بيانات الدخول', { timeout: 20000 })
    },
    trigger: async () => {},
    ready: '.print-only',
  },
  {
    id: '15',
    name: 'القوائم الرسمية (الكلية كلها)',
    file: '15-official-lists',
    path: () => '/official',
    setup: async (page) => {
      await page.evaluate(`(${require('../demo-complete.cjs')})(45)`)
      await page.reload()
      await page.waitForSelector('aside nav')
    },
    before: async (page) => {
      await page.waitForSelector('[data-verify="ok"]', { timeout: 20000 })
      await page.locator('[data-verify] input[type=checkbox]').check()
    },
    trigger: (page) => page.click('[data-print-official]'),
    ready: '.of-sheet',
  },
  {
    id: '16',
    name: 'درجات امتحان المواد المحمل بها',
    file: '16-carried-exams',
    path: () => '/carried?tab=exams',
    before: (page) => page.waitForSelector('[data-carried-exam]', { timeout: 20000 }),
    trigger: (page) => printButton(page, 'طباعة / PDF'),
    ready: '.print-only table',
  },
]

async function printJob(browser, job) {
  const ctx = await newContext(browser, 'light')
  const page = await ctx.newPage()
  watchConsole(page, () => ({ role: job.user ?? 'dean', print: job.file }))
  const rec = { id: job.id, name: job.name, file: `${job.file}.pdf` }
  try {
    await login(page, job.user ?? 'dean')
    const info = await demoInfo(page)
    if (job.setup) await job.setup(page)
    await page.goto(BASE + '#' + job.path(info))
    await settle(page, 700)
    if (job.before) await job.before(page)
    await page.evaluate(() => (window.print = () => {}))
    await job.trigger(page)
    await page.emulateMedia({ media: 'print' })
    await page.waitForSelector(job.ready, { state: 'attached', timeout: 20000 })
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.waitForTimeout(800)
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
    await fs.promises.mkdir(path.join(OUT, 'prints'), { recursive: true })
    await fs.promises.writeFile(path.join(OUT, 'prints', rec.file), pdf)
    rec.bytes = pdf.length
    console.log(`✔ ${job.file}.pdf`)
  } catch (e) {
    rec.error = String(e.message || e).slice(0, 300)
    console.log(`✘ ${job.file}: ${rec.error}`)
  }
  manifest.prints.push(rec)
  await ctx.close()
}

async function prints() {
  const browser = await chromium.launch()
  const only = opt('only')
  const jobs = only ? PRINTS.filter((j) => only.split(',').includes(j.id)) : PRINTS
  await pool(
    jobs.map((j) => () => printJob(browser, j)),
    CONCURRENCY,
  )
  manifest.prints.sort((a, b) => a.id.localeCompare(b.id))
  await browser.close()
}

async function main() {
  if (MODE !== 'screens' && MODE !== 'prints') {
    console.error('الاستعمال: node scripts/visual/snapshot.cjs screens|prints --out <مجلد>')
    process.exit(2)
  }
  await fs.promises.mkdir(OUT, { recursive: true })
  if (MODE === 'screens') await screens()
  else await prints()
  manifest.finishedAt = new Date().toISOString()
  await fs.promises.writeFile(path.join(OUT, `manifest-${MODE}.json`), JSON.stringify(manifest, null, 2))
  console.log(`\nأخطاء console: ${manifest.errors.length} — تعذّر: ${manifest.failures.length + manifest.prints.filter((p) => p.error).length}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
