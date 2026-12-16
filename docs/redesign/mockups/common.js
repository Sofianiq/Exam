// مساعدات مشتركة لنماذج المرحلة 1 (عرض فقط، خارج التطبيق).
// كل الأرقام والأسماء من window.DATA المستخرجة من الوضع التجريبي (scripts/visual/mockup-data.cjs)، لا شيء مختلق.
/* global DATA, ICONS */
;(() => {
  const q = new URLSearchParams(location.search)
  const theme = q.get('theme') === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.view = q.get('view') === 'phone' ? 'phone' : 'desktop'

  const D = DATA.dashboard
  const S = DATA.sheet

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const dt = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  const tm = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { hour: '2-digit', minute: '2-digit' })
  const dd = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit' })
  const LRI = '⁦'
  const PDI = '⁩'

  /** أيقونة lucide بسماكة 1.5 */
  function icon(name, size = 16, cls = '') {
    const node = ICONS[name]
    if (!node) return ''
    const inner = node
      .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`)
      .join('')
    return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
  }

  /** شكل الحالة (لا يعتمد الفهم على اللون وحده) */
  function shape(kind, size = 10) {
    const s = size
    const h = s / 2
    const k = {
      approved: `<circle cx="${h}" cy="${h}" r="${h - 0.5}" fill="currentColor"/>`,
      submitted: `<circle cx="${h}" cy="${h}" r="${h - 1}" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M${h} 1 A${h - 1} ${h - 1} 0 0 1 ${h} ${s - 1} Z" fill="currentColor"/>`,
      returned: `<path d="M${h} 1 L${s - 1} ${s - 1} L1 ${s - 1} Z" fill="currentColor"/>`,
      draft: `<circle cx="${h}" cy="${h}" r="${h - 1}" fill="none" stroke="currentColor" stroke-width="1.5"/>`,
      diamond: `<path d="M${h} 0.5 L${s - 0.5} ${h} L${h} ${s - 0.5} L0.5 ${h} Z" fill="currentColor"/>`,
      square: `<rect x="1" y="1" width="${s - 2}" height="${s - 2}" fill="currentColor"/>`,
      dashed: `<circle cx="${h}" cy="${h}" r="${h - 1}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 1.6"/>`,
    }[kind]
    return `<svg class="shape" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" aria-hidden="true">${k}</svg>`
  }

  // حالات القوائم بأسماء النظام الرسمية (STATUS_LABEL)
  const LIST = [
    { key: 'approved', label: 'معتمدة' },
    { key: 'submitted', label: 'بانتظار التدقيق' },
    { key: 'returned', label: 'معادة للتعديل' },
    { key: 'draft', label: 'مسودة' },
  ]

  const deptCode = (d) => String(d.code || '').toLowerCase()
  const stat = (label) => D.stats.find((x) => x.label === label)
  const completion = stat('نسبة إنجاز الإدخال')?.value ?? ''
  const year = (label = D.year) => `${LRI}${label.replace('-', '–')}${PDI}`

  // الأقسام بالأرقام كما في لوحة المتابعة
  const departments = D.departments.map((d) => {
    const st = d.status ?? { draft: 0, submitted: 0, returned: 0, approved: 0 }
    const total = st.draft + st.submitted + st.returned + st.approved
    return { ...d, st, total, pct: parseInt(d.percent, 10) || 0 }
  })

  // ما يتطلب انتباهاً بالأولوية: قوائم بانتظار التدقيق، فالمعادة، فطلبات إعادة النظر، فالنسخة الاحتياطية، فالمواد التي لم يبدأ إدخالها
  const shortDept = (name) => name.replace(/^تقنيات /, '')
  const attention = [
    ...D.attention.items.filter((x) => x.status === 'بانتظار التدقيق').map((x) => ({ kind: 'submitted', title: x.name, meta: `${shortDept(x.dept)} · ${x.status}`, action: 'تدقيق' })),
    ...D.attention.items.filter((x) => x.status !== 'بانتظار التدقيق').map((x) => ({ kind: 'returned', title: x.name, meta: `${shortDept(x.dept)} · ${x.status}`, action: 'فتح' })),
    ...(D.navCounts.appeals ? [{ kind: 'diamond', title: `طلبات إعادة النظر: ${D.navCounts.appeals} جديد`, meta: 'من بوابة الطالب · بانتظار رد اللجنة', action: 'الرد' }] : []),
    ...(D.backup ? [{ kind: 'dashed', title: 'لم تُنزَّل أي نسخة احتياطية بعد', meta: 'قاعدة البيانات المجانية لا تحتفظ بنسخ تلقائية', action: 'تنزيل' }] : []),
    { kind: 'draft', title: D.attention.subtitle.replace('مادة لم يبدأ إدخال درجاتها بعد', 'مادة لم يبدأ إدخال درجاتها'), meta: 'تقرير الإنجاز حسب المادة', action: 'عرض' },
  ]

  const announcement = D.announcements.find((a) => a.pinned) ?? D.announcements[0]
  const unread = Number(D.navCounts.announcements || 0)
  const notifications = unread + (D.backup ? 1 : 0)
  // التدريسي يرى عداداته هو: إعلاناته غير المقروءة فقط (تذكير النسخة الاحتياطية للمدير والعميد وحدهما)
  const teacherBadge = (label) => (S.navBadges ?? {})[label] ?? ''
  const bell = (user) => (user?.role === 'teacher' ? Number(teacherBadge('الإعلانات') || 0) : notifications)

  // جدول الدرجات كما يراه التدريسي
  const rows = S.rows.map((r) => ({
    seq: r[0].v,
    name: r[1].v,
    cw: [r[2].v, r[3].v],
    cwSum: r[4].v.replace(' من 40', '').replace('من 40', ''),
    fin: [r[5].v, r[6].v],
    finSum: r[7].v.replace(' من 60', '').replace('من 60', ''),
    total: r[8].v,
    label: r[9].v,
    special: r[10].v,
    note: r[11].v,
  }))
  const entered = rows.filter((r) => r.total !== '').length
  const bands = {}
  for (const r of rows) if (r.label) bands[r.label] = (bands[r.label] ?? 0) + 1
  const BAND_ORDER = ['امتياز', 'جيد جداً', 'جيد', 'متوسط', 'مقبول', 'ضعيف']
  const bandList = BAND_ORDER.filter((b) => bands[b]).map((b) => ({ label: b, n: bands[b] }))
  const sheetMeta = (() => {
    const [place, teacher] = S.subtitle.split('|')
    const p = place.split(' — ')
    return { dept: p[0], stage: p[1], shift: p[2], term: p[3], teacher: teacher.replace('التدريسي: ', '').trim() }
  })()
  const lastSaved = tm.format(new Date(S.lastUpdated))
  const lastSavedFull = dt.format(new Date(S.lastUpdated))

  /** حرف الاسم الأول للصورة الرمزية */
  const initial = (name) => name.trim().charAt(0)

  // ---------- زخارف SVG ----------

  /** وردة «guilloche» بخطوط ذهبية رفيعة (منحنيات hypotrochoid متراكبة) */
  function guilloche(size, color, opts = {}) {
    const c = size / 2
    const layers = opts.layers ?? [
      { R: 0.47, r: 0.071, d: 0.105, n: 1, w: 0.5, o: 0.95 },
      { R: 0.4, r: 0.083, d: 0.125, n: 1, w: 0.45, o: 0.8 },
      { R: 0.33, r: 0.055, d: 0.07, n: 1, w: 0.4, o: 0.7 },
    ]
    let paths = ''
    for (const L of layers) {
      const R = L.R * size
      const r = L.r * size
      const d = L.d * size
      const k = (R - r) / r
      const steps = 2400
      const turns = Math.round(r / gcd(Math.round(R), Math.round(r)))
      let p = ''
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2 * Math.max(turns, 1)
        const x = c + (R - r) * Math.cos(t) + d * Math.cos(k * t)
        const y = c + (R - r) * Math.sin(t) - d * Math.sin(k * t)
        p += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`
      }
      paths += `<path d="${p}" fill="none" stroke="${color}" stroke-width="${L.w}" opacity="${L.o}"/>`
    }
    // حلقتان رفيعتان
    paths += `<circle cx="${c}" cy="${c}" r="${size * 0.492}" fill="none" stroke="${color}" stroke-width="0.6"/>`
    paths += `<circle cx="${c}" cy="${c}" r="${size * 0.25}" fill="none" stroke="${color}" stroke-width="0.6"/>`
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">${paths}</svg>`
  }
  function gcd(a, b) {
    return b ? gcd(b, a % b) : a
  }

  /** نجمة ثمانية (خاتم): مربعان متراكبان بزاوية 45° */
  function octagram(cx, cy, r) {
    const pts = []
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI / 8) * i - Math.PI / 2
      const rr = i % 2 === 0 ? r : r * 0.7654
      pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`)
    }
    return pts.join(' ')
  }

  /** نمط هندسي إسلامي متكرر (نجوم ثمانية وصلبان) بخطوط رفيعة */
  function khatamPattern(id, cell, color, width = 0.6, opacity = 1) {
    const c = cell / 2
    const r = cell * 0.36
    const star = octagram(c, c, r)
    const inner = octagram(c, c, r * 0.56)
    const corners = [
      [0, 0],
      [cell, 0],
      [0, cell],
      [cell, cell],
    ]
      .map(([x, y]) => `<polygon points="${octagram(x, y, r * 0.5)}"/>`)
      .join('')
    return `<pattern id="${id}" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse"><g fill="none" stroke="${color}" stroke-width="${width}" opacity="${opacity}"><polygon points="${star}"/><polygon points="${inner}"/>${corners}<path d="M${c} 0 V${c - r} M${c} ${cell} V${c + r} M0 ${c} H${c - r} M${cell} ${c} H${c + r}"/></g></pattern>`
  }

  window.M = {
    theme,
    D,
    S,
    esc,
    dt,
    dd,
    tm,
    icon,
    shape,
    LIST,
    deptCode,
    stat,
    completion,
    year,
    departments,
    attention,
    announcement,
    unread,
    notifications,
    teacherBadge,
    bell,
    rows,
    entered,
    bandList,
    sheetMeta,
    lastSaved,
    lastSavedFull,
    initial,
    shortDept,
    guilloche,
    octagram,
    khatamPattern,
  }
})()
