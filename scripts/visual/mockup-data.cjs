// يستخرج بيانات نماذج إعادة التصميم من التطبيق نفسه (الوضع التجريبي، سياق حتمي) حتى لا يظهر في أي نموذج رقم أو اسم مختلق.
//   node scripts/visual/mockup-data.cjs <ملف JSON>
'use strict'
const { chromium } = require('playwright')
const fs = require('fs')
const { BASE, newContext, login, settle } = require('./lib.cjs')

const out = process.argv[2] || 'mockup-data.json'
// تسميات العمليات كما في النظام (src/lib/labels.ts)
const LABELS = Object.fromEntries(
  [...fs.readFileSync(require('path').join(__dirname, '..', '..', 'src', 'lib', 'labels.ts'), 'utf8').matchAll(/'([a-z0-9_.]+)': '([^']+)'/g)].map((m) => [m[1], m[2]]),
)

async function main() {
  const browser = await chromium.launch()
  const ctx = await newContext(browser, 'light')
  const page = await ctx.newPage()

  // الدخول: الحسابات التجريبية كما تعرضها صفحة الدخول
  await page.goto(BASE)
  await page.waitForSelector('input[autocomplete="username"]')
  await settle(page, 400)
  const loginData = await page.evaluate(() => ({
    accounts: [...document.querySelectorAll('button[type="button"]')]
      .filter((b) => b.querySelector('.text-sm.font-semibold'))
      .map((b) => ({ role: b.querySelector('.text-sm.font-semibold').textContent.trim(), hint: b.querySelector('.text-muted')?.textContent.trim() ?? '' })),
  }))

  // لوحة متابعة العميد
  await login(page, 'dean')
  await settle(page, 800)
  const dash = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('exam.demo.db'))
    const y = db.settings.current_year_id
    const me = db.profiles.find((p) => p.id === db.sessionUserId)
    const year = db.years.find((x) => x.id === y)
    const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')
    const cardByTitle = (t) => [...document.querySelectorAll('main .card')].find((c) => text(c.querySelector('h3')) === t)
    const stats = [...document.querySelectorAll('main .card.flex.items-start')].map((c) => ({
      label: text(c.querySelector('.text-xs.font-medium')),
      value: text(c.querySelector('.text-2xl')),
      hint: text(c.querySelector('.text-2xl + div')),
    }))
    const depts = [...document.querySelectorAll('main a[href^="#/departments/d-"]')].map((a) => ({
      id: a.getAttribute('href').split('/').pop(),
      name: text(a.querySelector('.font-medium')),
      badges: [...a.querySelectorAll('span.rounded-full')].map(text),
      percent: text(a.querySelector('.w-12')),
    }))
    const attention = cardByTitle('يتطلب انتباهك')
    const activity = cardByTitle('آخر العمليات')
    const subjects = db.subjects.filter((s) => s.year_id === y)
    const byStatus = {}
    for (const s of subjects) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1
    const deptStatus = {}
    for (const s of subjects) {
      deptStatus[s.department_id] ??= { draft: 0, submitted: 0, returned: 0, approved: 0 }
      deptStatus[s.department_id][s.status]++
    }
    return {
      user: { name: me.full_name, title: me.title, role: me.role },
      topbar: text(document.querySelector('header')),
      year: year.label,
      years: db.years.map((x) => x.label),
      entryOpen: db.settings.entry_open,
      college: db.settings.college_name,
      university: db.settings.university_name,
      stats,
      departments: depts.map((d) => ({ ...d, status: deptStatus[d.id] ?? null, stages: db.departments.find((x) => x.id === d.id)?.stages, code: db.departments.find((x) => x.id === d.id)?.code })),
      subjectsByStatus: byStatus,
      subjectsTotal: subjects.length,
      attention: attention
        ? {
            subtitle: text(attention.querySelector('h3 + p')),
            items: [...attention.querySelectorAll('li a')].map((a) => ({ name: text(a.querySelector('.font-medium')), dept: text(a.querySelector('.text-xs')), status: text(a.querySelector('span.rounded-full')) })),
          }
        : null,
      activity: activity ? [...activity.querySelectorAll('li')].slice(0, 8).map((li) => text(li)) : [],
      announcements: db.announcements.map((a) => ({ title: a.title, body: a.body, level: a.level, pinned: a.pinned, author: a.created_by_name, at: a.created_at, department: db.departments.find((d) => d.id === a.department_id)?.name ?? null, audience: a.audience })),
      backup: !db.audit.some((x) => x.action === 'backup.export'),
      audit: [...db.audit].sort((a, b) => b.id - a.id).slice(0, 8).map((a) => ({ action: a.action, at: a.at, user: a.user_name, summary: a.summary })),
      navCounts: { review: document.querySelector('aside a[href="#/review"]')?.textContent.replace(/\D+/g, '') || '', appeals: document.querySelector('aside a[href="#/appeals"]')?.textContent.replace(/\D+/g, '') || '', announcements: document.querySelector('aside a[href="#/announcements"]')?.textContent.replace(/\D+/g, '') || '' },
    }
  })

  // القائمة الجانبية كما يراها العميد (المجموعات والروابط والعدادات)
  const nav = await page.evaluate(() => {
    const items = []
    for (const el of document.querySelectorAll('aside nav > *')) {
      if (el.tagName === 'DIV' && !el.querySelector('a')) items.push({ section: el.textContent.trim() })
      for (const a of el.tagName === 'A' ? [el] : el.querySelectorAll(':scope > a')) {
        const badge = a.querySelector('span.rounded-full')
        items.push({ label: a.querySelector('span.flex-1')?.textContent.trim() ?? a.textContent.trim(), href: a.getAttribute('href'), badge: badge ? badge.textContent.trim() : '' })
      }
    }
    return items
  })
  dash.nav = nav
  for (const a of dash.audit) a.label = LABELS[a.action] ?? a.action

  // جدول درجات قيد الإدخال: مادة مسودة بتوزيع درجة كامل (سعي نظري وعملي، ونهائي عملي ونظري) أُدخل نصف طلبتها،
  // تُفتح بحساب تدريسيّها نفسه كما يراها هو
  const pick = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('exam.demo.db'))
    const y = db.settings.current_year_id
    const list = db.subjects
      .filter((s) => s.year_id === y && s.status === 'draft' && s.cw_practical_max > 0 && s.practical_max > 0)
      .map((s) => {
        const n = db.students.filter((x) => x.year_id === y && x.department_id === s.department_id && x.stage === s.stage && x.shift === s.shift && x.status === 'active').length
        const g = db.grades.filter((x) => x.subject_id === s.id)
        const last = g.map((x) => x.updated_at).sort().pop() ?? null
        return { id: s.id, n, g: g.length, last, teacher: db.profiles.find((p) => s.teacher_ids.includes(p.id))?.username ?? null }
      })
      .filter((x) => x.g > 0 && x.g < x.n)
      .sort((a, b) => b.n - a.n)
    return list[0] ?? null
  })
  const ctxT = await newContext(browser, 'light')
  const sp = await ctxT.newPage()
  let sheetUser = pick?.teacher ?? 'dean'
  try {
    await login(sp, sheetUser)
  } catch {
    sheetUser = 'dean'
    await login(sp, 'dean')
  }
  await sp.goto(BASE + '#/subjects/' + pick.id)
  await settle(sp, 900)
  const sheet = await sp.evaluate(() => {
    const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')
    const t = document.querySelector('table.grade-grid')
    const head = [...t.querySelectorAll('thead tr')].map((tr) => [...tr.children].map((th) => ({ text: text(th), colSpan: th.colSpan, rowSpan: th.rowSpan })))
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((td) => {
        const input = td.querySelector('input.cell-input')
        const select = td.querySelector('select')
        return { v: input ? input.value : select ? (select.selectedOptions[0]?.textContent.trim() ?? '') : text(td), input: !!input }
      }),
    )
    const h1 = document.querySelector('main h1')
    const db = JSON.parse(localStorage.getItem('exam.demo.db'))
    const me = db.profiles.find((p) => p.id === db.sessionUserId)
    return {
      title: text(h1),
      crumbs: [...(h1?.parentElement?.querySelector('div')?.querySelectorAll('a, span') ?? [])].map(text).filter(Boolean),
      subtitle: text(h1?.nextElementSibling),
      distribution: [...document.querySelectorAll('main .card span.rounded-full')].slice(0, 6).map(text),
      save: text(document.querySelector('[data-save-state]')),
      hint: text([...document.querySelectorAll('main span, main p')].find((e) => e.textContent.includes('Ctrl+S'))),
      head,
      rows,
      user: { name: me.full_name, title: me.title, role: me.role, username: me.username },
      teaching: [...document.querySelectorAll('[data-teaching-nav] a')].map((a) => ({ name: text(a.querySelector('span')), meta: text(a.querySelector('span + span')), active: a.classList.contains('bg-white/12') })),
      teachingDepts: [...document.querySelectorAll('[data-teaching-nav] .truncate')].map(text).filter((x) => x.startsWith('قسم')),
      nav: [...document.querySelectorAll('aside nav > a')].map((a) => a.querySelector('span.flex-1')?.textContent.trim() ?? text(a)),
      // عدادات القائمة كما يراها التدريسي نفسه (تختلف عن عدادات العميد)
      navBadges: Object.fromEntries([...document.querySelectorAll('aside nav > a')].map((a) => [a.querySelector('span.flex-1')?.textContent.trim() ?? text(a), a.querySelector('span.rounded-full')?.textContent.trim() ?? ''])),
    }
  })
  sheet.lastUpdated = pick.last
  sheet.counts = { students: pick.n, entered: pick.g }
  await browser.close()
  fs.writeFileSync(out, JSON.stringify({ capturedFrom: BASE, login: loginData, dashboard: dash, sheet }, null, 1))
  console.log(`✔ ${out}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
