// قراءة جدول الامتحانات من النص كما تكتبه اللجنة في إعلاناتها، أو كما يُلصق من Word وExcel، ليُراجع في الجدول قبل نشره.
// ما لا يُفهم لا يُخمَّن: يبقى الصف بلا قسم أو مرحلة أو تاريخ ومعه سببه، وما ليس من الجدول يعود نصاً (تعليمات).
import { collapseSpaces, normalizeArabic, toLatinDigits } from './parse'
import { dateText, daysBetween, isDate, sortSessions, toDate, weekday } from './schedule'
import type { Department, ExamRow, ScheduleSession, Shift } from './types'

export interface ParseIssue {
  text: string
  /** السطر الذي ورد فيه */
  line: string
}
export interface ParsedExams {
  /** d فارغ: لم يُكتب التاريخ. dept فارغ أو stage صفر: لم يُعرف القسم أو المرحلة */
  sessions: ScheduleSession[]
  title: string | null
  /** أسطر ليست من الجدول: تُنقل إلى نص الإعلان */
  rest: string[]
  issues: ParseIssue[]
}
type Depts = Pick<Department, 'id' | 'name'>[]

const norm = (s: string) => normalizeArabic(s).toLowerCase()
const L = '(?<![\\p{L}\\p{M}\\p{N}])'
const R = '(?![\\p{L}\\p{M}\\p{N}])'

// ---------- التاريخ واليوم ----------
const MONTH_WORDS: [string, number][] = [
  ['كانون (?:ال)?ثاني|يناير', 1], ['شباط|فبراير', 2], ['[آا]ذار|مارس', 3], ['نيسان|[أا]بريل', 4], ['[أا]يار|مايو', 5], ['حزيران|يونيو', 6],
  ['تموز|يوليو', 7], ['[آا]ب|[أا]غسطس', 8], ['[أا]يلول|سبتمبر', 9], ['تشرين (?:ال)?[أا]ول|[أا]كتوبر', 10], ['تشرين (?:ال)?ثاني|نوفمبر', 11], ['كانون (?:ال)?[أا]ول|ديسمبر', 12],
]
const DAY = new RegExp(`${L}(?:ليوم\\s+|يوم\\s+)?(السبت|ال[أا]حد|ال[إأا]ثنين|الثلاثا[ءا]?|ال[أا]ربعا[ءا]?|الخميس|الجمع[ةه])${R}`, 'u')
const SEP = '\\s*[/\\\\.\\-–]\\s*'
const YMD = new RegExp(`(?<!\\d)(\\d{4})${SEP}(\\d{1,2})${SEP}(\\d{1,2})(?!\\d)`, 'u')
const DMY = new RegExp(`(?<!\\d)(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{4}|\\d{2})(?!\\d)`, 'u')
const DM = /(?<![\d/])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/])/u
const DMONTH = new RegExp(`(?<!\\d)(\\d{1,2})\\s+(${MONTH_WORDS.map(([w]) => w).join('|')})${R}(?:\\s+(\\d{4}))?`, 'u')

interface Dated {
  /** undefined: لا تاريخ في السطر. فارغ: تاريخ غير صالح، أو يوم بلا تاريخ */
  d?: string
  issue?: string
  rest: string
}
function takeDate(s: string, today: string): Dated {
  const day = DAY.exec(s)
  const cut = (m: RegExpExecArray) => (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(DAY, ' ')
  let m: RegExpExecArray | null
  let ymd: [number, number, number] | null = null
  let guessed = false
  const year = (y: string | undefined, mo: number, d: number) => {
    if (y) return y.length === 2 ? 2000 + Number(y) : Number(y)
    // السنة غير مكتوبة: أقرب تاريخ إلى اليوم
    guessed = true
    const base = Number(today.slice(0, 4))
    return [base - 1, base, base + 1].reduce((a, b) => (Math.abs(daysBetween(today, toDate(b, mo, d))) < Math.abs(daysBetween(today, toDate(a, mo, d))) ? b : a))
  }
  if ((m = YMD.exec(s))) ymd = [Number(m[1]), Number(m[2]), Number(m[3])]
  else if ((m = DMY.exec(s))) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    ymd = b > 12 && a <= 12 ? [year(m[3], a, b), a, b] : [year(m[3], b, a), b, a]
  } else if ((m = DMONTH.exec(s))) {
    const mo = MONTH_WORDS.find(([w]) => new RegExp(`^(?:${w})$`, 'u').test(m![2]))![1]
    ymd = [year(m[3], mo, Number(m[1])), mo, Number(m[1])]
  } else if (day && (m = DM.exec(s))) ymd = [year(undefined, Number(m[2]), Number(m[1])), Number(m[2]), Number(m[1])]
  if (!m || !ymd) return day ? { d: '', issue: `لم يُكتب تاريخ «${day[1]}»`, rest: s.replace(DAY, ' ') } : { rest: s }
  const d = toDate(...ymd)
  if (!isDate(d)) return { d: '', issue: `التاريخ «${m[0].trim()}» غير موجود`, rest: cut(m) }
  const real = weekday(d)
  const wrong = day && norm(day[1]).replace(/ا$/, 'اء') !== norm(real)
  return { d, issue: wrong ? `كُتب «${day[1]}» والتاريخ ${dateText(d, true)} يوم ${real}` : guessed && !day ? `السنة غير مكتوبة: فُهم ${dateText(d, true)}` : undefined, rest: cut(m) }
}

// ---------- الوقت ----------
const HOURS = ['الواحدة', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة', 'الحادية عشرة?', 'الثانية عشرة?'].map((x) => x.replace(/ة$/, '[ةه]').replace(/ية /, 'ي[ةه] '))
const PART = '(صباح[\\u064Bا]*|ظهر[\\u064Bا]*|عصر[\\u064Bا]*|مسا[\\u064Bءا]*|بعد الظهر|ص|م|am|pm)'
const CLOCK = '(\\d{1,2})(?:\\s*[:٫.]\\s*(\\d{2}))?'
const AT = '(?:في\\s+)?(?:تمام\\s+)?(?:ال)?ساع[ةه]\\s*:?\\s*'
const TIMES = [
  new RegExp(`${L}${AT}${CLOCK}(?:\\s*${PART}${R})?`, 'iu'),
  new RegExp(`${L}${AT}(${[...HOURS].reverse().join('|')})(\\s+والنصف|\\s+والربع)?(?:\\s*${PART}${R})?`, 'iu'),
  new RegExp(`(?<![\\d/.])${CLOCK}\\s*${PART}${R}`, 'iu'),
  /(?<![\d/.])(\d{1,2}):(\d{2})(?!\d)/u,
]
function takeTime(s: string): { t: string | null; rest: string } {
  for (const [i, re] of TIMES.entries()) {
    const m = re.exec(s)
    if (!m) continue
    let h = i === 1 ? HOURS.findIndex((w) => new RegExp(`^${w}$`, 'u').test(m[1])) + 1 : Number(m[1])
    const min = i === 1 ? (m[2] ? (m[2].includes('نصف') ? 30 : 15) : 0) : Number(m[2] ?? 0)
    const p = m[3]?.toLowerCase()
    if (h > 23 || min > 59) continue
    if (p && /^(ص|am)/.test(p)) h %= 12
    else if (p && /^(ظهر)/.test(p)) h = h < 6 ? h + 12 : h
    else if (p) h = (h % 12) + 12
    // بلا بيان: لا امتحان بين الواحدة والسادسة صباحاً
    else if (h >= 1 && h <= 6) h += 12
    return { t: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, rest: s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length) }
  }
  return { t: null, rest: s }
}

// ---------- القسم والمرحلة والدراسة ----------
const ORDINAL: Record<string, number> = { اولي: 1, ثانيه: 2, ثالثه: 3, رابعه: 4, خامسه: 5, سادسه: 6 }
const ORD = `(?:ال)?(${Object.keys(ORDINAL).join('|')}|[1-6])`
const STOP = new Set(['قسم', 'القسم', 'فرع', 'تقنيات', 'طلبه', 'طلاب', 'مرحله', 'المرحله', 'دراسه', 'الدراسه', 'في'])
const words = (n: string) => n.replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean)
const stem = (w: string) => w.replace(/^و?ال(?=.{2})/, '')

/** القسم من اسمه المختصر: كل كلمة فيه من اسم القسم، ولا يُختار من قسمين يحتملهما */
function findDept(label: string[], depts: Depts): string | null {
  const want = label.map(stem)
  if (!want.length) return null
  const hits = depts.flatMap((d) => {
    const has = words(norm(d.name)).filter((w) => !STOP.has(w)).map(stem)
    const ok = want.every((w) => has.some((h) => h === w || (w.length >= 4 && h.startsWith(w)) || (h.length >= 4 && w.startsWith(h) && w.length - h.length <= 2)))
    return ok ? [{ id: d.id, score: want.length / has.length }] : []
  })
  const best = Math.max(...hits.map((h) => h.score), 0)
  const top = hits.filter((h) => h.score === best)
  return top.length === 1 ? top[0].id : null
}

interface Label {
  stage: number | null
  dept: string | null
  shift: Shift | null
  /** كلمات لم تُفهم */
  left: string[]
}
function readLabel(raw: string, depts: Depts): Label {
  let n = ` ${words(norm(raw)).join(' ')} `
  let shift: Shift | null = null
  // «صباحي ومسائي»: الدراستان معاً، فلا تُحدَّد واحدة
  n = n.replace(/ (?:ال)?(صباحي|مسايي)ه? و(?:ال)?(?!\1)(صباحي|مسايي)ه?(?= )/, '')
  n = n.replace(/ (?:ال)?(صباحي|مسايي)ه?(?= )/, (_, w: string) => ((shift = w === 'صباحي' ? 'morning' : 'evening'), ''))
  let stage: number | null = null
  const take = (_: string, o: string) => ((stage = ORDINAL[o] ?? Number(o)), ' ')
  n = n.replace(new RegExp(` (?:ال)?مرحله ${ORD}(?= )`), take)
  if (stage == null) n = n.replace(new RegExp(` (?:ال)?(${Object.keys(ORDINAL).join('|')})(?= )`), take)
  const left = words(n).filter((w) => !STOP.has(w))
  const dept = findDept(left, depts)
  return { stage, dept, shift, left: dept ? [] : left }
}
const found = (l: Label) => l.stage != null || !!l.dept || !!l.shift

// ---------- بقية السطر ----------
const LINKING = new Set(['يوم', 'ليوم', 'اليوم', 'غد', 'غدا', 'الموافق', 'المصادف', 'بتاريخ', 'تاريخ', 'التاريخ', 'في', 'تمام', 'وقت', 'الوقت', 'موعد', 'توقيت', 'التوقيت', 'الساعه', 'امتحان', 'الامتحان', 'امتحانات', 'الامتحانات', 'جدول', 'و', 'من'])
const TITLE = /(^| )(ال|و)?(امتحان|جدول)/
const NOTE = /^(ملاحظ|تنبيه|تعليمات|هام|مهم|المكان|القاع|قاعه|التوقيت|المده|مده|يرجي|يمنع|للاستفسار|علما|الوقت|الزمن|الدوام|الحضور|يكون|علي )/
const NOTHING = /^(لا يوجد( امتحان)?|لا امتحان|بدون امتحان|بلا امتحان|لا شيء|عطله|[-–—.xX×/]+)$/
const PLACE = /[\s(،,–-]*(?:في\s+)?((?:ال)?قاع[ةه]\s+[^()]{1,40}?)\s*\)?\s*$/u
const BULLET = /^[\s•●▪◦‣∙·*✓✔►▶➤\-–—\p{Extended_Pictographic}\u{FE0F}\u{20E3}]+/u
const NUMBERED = /^\(?\d{1,2}\s*[.)\-–]\s*(?=\p{L})/u
const trimMarks = (s: string) => collapseSpaces(s).replace(/^[\s،,.:\-–—|()]+/, '').replace(/[\s،,.:\-–—|(]+$/, '').replace(/^([^(]*)\)$/, '$1').trim()

type Column = 'date' | 'day' | 'time' | 'dept' | 'stage' | 'shift' | 'name' | 'place' | 'skip' | Label
const COLUMN: [RegExp, Column][] = [
  [/^(اليوم والتاريخ|التاريخ|تاريخ الامتحان)$/, 'date'], [/^(اليوم|الايام)$/, 'day'], [/^(الوقت|الساعه|التوقيت|وقت الامتحان)$/, 'time'], [/^القسم$/, 'dept'], [/^المرحله$/, 'stage'],
  [/^(نوع )?الدراسه$/, 'shift'], [/^(اسم )?(الماده|المواد|الامتحان|الماده الامتحانيه)$/, 'name'], [/^(القاعه|المكان|القاعات)$/, 'place'], [/^(ت|م|#|التسلسل|الملاحظات|ملاحظات)?$/, 'skip'],
]

/** لمقرر القسم: امتحانات قسمه وحده من جدول الكلية، ويُذكر أن غيرها لم يؤخذ */
export function ownExams(r: ParsedExams, dept: string | null): ParsedExams {
  if (!dept) return r
  const other = r.sessions.reduce((n, s) => n + s.rows!.filter((x) => x.dept && x.dept !== dept).length, 0)
  if (!other) return r
  return {
    ...r,
    sessions: r.sessions.map((s) => ({ ...s, rows: s.rows!.filter((x) => !x.dept || x.dept === dept) })).filter((s) => s.rows.length),
    issues: [...r.issues, { text: `في النص امتحانات لأقسام أخرى لم تؤخذ: ${other}`, line: '' }],
  }
}

export function parseExams(text: string, depts: Depts, today: string): ParsedExams {
  const sessions = new Map<string, ScheduleSession>()
  const issues: ParseIssue[] = []
  const rest: string[] = []
  let title: string | null = null
  const note = (t: string, line: string) => {
    if (!issues.some((x) => x.text === t)) issues.push({ text: t, line })
  }

  // السياق: ما ذُكر في العناوين ويسري على ما تحتها
  const at = { d: '', dateIssue: null as ParseIssue | null, time: null as string | null, shift: null as Shift | null, stage: null as number | null, dept: null as string | null, headTime: null as string | null, headShift: null as Shift | null }
  // مرحلة ذُكرت تحت يوم تخصه وحده؛ ومرحلة ذُكرت قبل أيامها تسري عليها كلها. وكذلك القسم والدراسة
  const line = { n: 0, date: -1, firstDate: -1, stage: -1, dept: -1, shift: -1, time: -1, list: -9 }
  const nested = { stage: false, dept: false, shift: false }

  const add = (raw: string, r: { d?: string; issue?: string; t?: string | null; stage?: number | null; dept?: string | null; shift?: Shift | null; name: string; place?: string | null; unknown?: string }) => {
    const m = r.place === undefined ? PLACE.exec(r.name) : null
    const name = trimMarks(m ? r.name.slice(0, m.index) : r.name)
    if (!name || NOTHING.test(norm(name))) return
    const d = r.d ?? at.d
    const issue = r.d != null ? r.issue && { text: r.issue, line: raw } : at.dateIssue
    if (issue) note(issue.text, issue.line)
    else if (!d) note('حدد تاريخ الامتحان', raw)
    const stage = r.stage ?? at.stage
    const dept = r.unknown ? '' : (r.dept ?? at.dept ?? '')
    if (r.unknown) note(`لم يُعرف القسم «${r.unknown}»`, raw)
    else if (!dept) note(`لم يُذكر قسم «${name}»`, raw)
    if (!stage) note(`لم تُذكر مرحلة «${name}»`, raw)
    const [t, shift] = [r.t ?? at.headTime ?? at.time, r.shift ?? at.headShift ?? at.shift]
    const k = `${d}|${t ?? ''}|${shift ?? ''}`
    if (!sessions.has(k)) sessions.set(k, { d, t, ...(shift && { shift }), rows: [] })
    let place = m ? collapseSpaces(m[1]) : (r.place && collapseSpaces(r.place)) || null
    if (place && /^\d+$/.test(place)) place = `قاعة ${place}`
    const row: ExamRow = { dept, stage: stage ?? 0, name, ...(place && { place }) }
    const rows = sessions.get(k)!.rows!
    if (!rows.some((x) => JSON.stringify(x) === JSON.stringify(row))) rows.push(row)
    if (line.stage > line.date) nested.stage = true
    if (line.dept > line.date) nested.dept = true
    if (line.shift > line.date) nested.shift = true
    // وقت كُتب تحت يوم سابق: الأغلب أنه للأيام كلها، ويُنبَّه إليه
    if (r.d == null && !r.t && !at.headTime && at.time && line.firstDate >= 0 && line.time >= line.firstDate && line.time < line.date) note('لم يُكتب وقت بعض الأيام، فأُخذ من اليوم الذي قبلها', raw)
    line.list = line.n
  }
  const setDate = (d: string, issue: string | undefined, raw: string) => {
    at.d = d
    at.dateIssue = issue ? { text: issue, line: raw } : null
    at.headTime = at.headShift = null
    if (nested.stage) at.stage = null
    if (nested.dept) at.dept = null
    if (nested.shift) at.shift = null
    nested.stage = nested.dept = nested.shift = false
    line.date = line.n
    if (line.firstDate < 0) line.firstDate = line.n
  }
  const setHead = (l: Label, t: string | null) => {
    if (l.stage != null || l.dept) {
      if (l.stage != null) [at.stage, line.stage, nested.stage] = [l.stage, line.n, false]
      if (l.dept) [at.dept, line.dept, nested.dept] = [l.dept, line.n, false]
      at.headTime = t
      at.headShift = l.shift
    } else {
      if (l.shift) [at.shift, line.shift, nested.shift] = [l.shift, line.n, false]
      at.headShift = null
      if (t) [at.time, line.time] = [t, line.n]
    }
    line.list = line.n
  }

  // جدول ملصوق: ترويسته، وآخر قيمة لكل عمود (الخلايا المدمجة تصل فارغة)
  let table: { cols: Column[]; last: { d?: string; issue?: string; t: string | null; dept: string | null; stage: number | null; shift: Shift | null } } | null = null
  const tableLine = (raw: string) => {
    const cells = raw.split('\t').map(collapseSpaces)
    const dated = cells.map((c) => takeDate(c, today))
    if (!dated.some((x) => x.d != null && !x.issue?.startsWith('لم يُكتب'))) {
      const cols = cells.map((c): Column => {
        const known = COLUMN.find(([re]) => re.test(norm(c)))
        if (known) return known[1]
        const l = readLabel(c, depts)
        return found(l) && !l.left.length ? l : 'skip'
      })
      // في جدول سطر لكل امتحان، «الأشعة | الثالثة» قيم لا ترويسة
      if ((!table?.cols.includes('name') || cols.includes('name')) && (cols.some((c) => typeof c === 'object') ? cols.filter((c) => c !== 'skip').length > 1 : cols.includes('name'))) {
        table = { cols, last: { t: null, dept: null, stage: null, shift: null } }
        return
      }
    }
    if (!table) return void rest.push(collapseSpaces(raw.replace(/\t+/g, ' ')))
    const { cols, last } = table
    const by = (c: Column) => cells[cols.indexOf(c)] || ''
    const day = cells.map((c) => DAY.exec(c)?.[0]).find(Boolean) ?? ''
    const real = dated.findIndex((x) => x.d)
    if (real >= 0 || dated.some((x) => x.issue && !x.issue.startsWith('لم يُكتب'))) {
      const x = takeDate(`${DAY.test(cells[Math.max(real, 0)]) ? '' : day} ${real >= 0 ? cells[real] : cells.find((_, i) => dated[i].issue && !dated[i].issue!.startsWith('لم يُكتب'))}`, today)
      ;[last.d, last.issue] = [x.d, x.issue]
    }
    const time = takeTime(by('time') || cells.find((c, i) => typeof cols[i] !== 'object' && cols[i] !== 'name' && TIMES[3].test(c)) || '').t
    if (time) last.t = time
    const [dept, stage, shift] = [readLabel(by('dept'), depts), readLabel(by('stage'), depts), readLabel(by('shift'), depts)]
    if (by('dept')) last.dept = dept.dept
    const st = stage.stage ?? (/^[1-6]$/.test(by('stage')) ? Number(by('stage')) : null)
    if (st) last.stage = st
    if (shift.shift) last.shift = shift.shift
    cols.forEach((c, i) => {
      if (!cells[i]) return
      const base = { d: last.d, issue: last.issue, t: last.t, name: cells[i] }
      if (c === 'name') add(raw, { ...base, dept: last.dept, stage: last.stage, shift: last.shift, place: by('place') || null, unknown: by('dept') && !dept.dept ? by('dept') : undefined })
      else if (typeof c === 'object') add(raw, { ...base, dept: c.dept ?? last.dept, stage: c.stage ?? last.stage, shift: c.shift ?? last.shift })
    })
  }

  for (const source of toLatinDigits(text.normalize('NFC')).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').split(/\r?\n/)) {
    line.n++
    if (!source.trim()) continue
    if (source.includes('\t')) {
      tableLine(source)
      continue
    }
    table = null
    // علامات الخط العريض والمائل في واتساب وتيليغرام
    const raw = collapseSpaces(source.replace(/[*_~`]+/g, ''))
    if (!raw) continue
    const clean = raw.replace(BULLET, '').replace(NUMBERED, '')
    const date = takeDate(clean, today)
    const time = takeTime(date.rest)
    const body = collapseSpaces(time.rest).replace(/\(\s*\)/g, ' ').trim()
    const colon = /^([^:：]*)[:：]\s*(.*)$/u.exec(body)
    const whole = readLabel(body, depts)
    const plain = words(norm(body)).filter((w) => !LINKING.has(w) && !STOP.has(w))

    // عنوان: مرحلة أو قسم أو دراسة، ومعه وقت أو تاريخ أو بلا شيء («المرحلة: الثالثة» كذلك)
    if (found(whole) && !whole.left.filter((w) => !LINKING.has(w)).length && (!colon || !trimMarks(colon[2]) || !found(readLabel(colon[1], depts)))) {
      if (date.d != null) setDate(date.d, date.issue, raw)
      setHead(whole, time.t)
      if (date.d != null && line.stage === line.n) line.stage = line.dept = line.n - 1
      continue
    }
    // «القسم: المادة» أو «المرحلة: المادة» أو «التاريخ: المادة»، وبالشرطة إن عُرف ما قبلها
    let [label, value] = colon ? [trimMarks(colon[1]), trimMarks(colon[2])] : ['', '']
    if (!colon) {
      const dash = /^(.+?)\s*(?:[-–—=]|←|->)+\s*(.+)$/u.exec(body)
      const l = dash && readLabel(dash[1], depts)
      if (dash && l && found(l) && !l.left.length) [label, value] = [dash[1], dash[2]]
      else if (at.d && !plain.some((w) => /^(يرجي|علي|يمنع)$/.test(w))) {
        // «التخدير باطنية»: أطول بداية هي اسم قسم
        const w = body.split(' ')
        for (let i = Math.min(5, w.length - 1); i > 0 && !value; i--) {
          const head = readLabel(w.slice(0, i).join(' '), depts)
          if (head.dept && !head.left.length) [label, value] = [w.slice(0, i).join(' '), w.slice(i).join(' ')]
        }
      }
    }
    if (value) {
      let l = readLabel(label, depts)
      // «المرحلة الثالثة: التخدير: باطنية»
      for (let m = /^([^:：]+?)\s*[:：]\s*(.+)$/u.exec(value); m && found(l) && !l.left.length; m = /^([^:：]+?)\s*[:：]\s*(.+)$/u.exec(value)) {
        const more = readLabel(m[1], depts)
        if (!found(more) || more.left.length || (more.dept && l.dept) || (more.stage && l.stage)) break
        l = { stage: l.stage ?? more.stage, dept: l.dept ?? more.dept, shift: l.shift ?? more.shift, left: [] }
        value = trimMarks(m[2])
      }
      const mine = { ...(date.d != null && { d: date.d, issue: date.issue }), t: time.t, stage: l.stage, dept: l.dept, shift: l.shift, name: value }
      if (found(l) && !l.left.length) {
        add(raw, mine)
        continue
      }
      if (!label && date.d != null && (at.stage || at.dept)) {
        add(raw, mine)
        continue
      }
      // في قائمة امتحانات: قسم لم يُعرف
      if (label && !NOTE.test(norm(label)) && line.n - line.list <= 1 && at.stage && words(label).length <= 5) {
        add(raw, { ...mine, unknown: label })
        continue
      }
    }
    if (date.d != null) {
      // «السبت 2/1/2027 باطنية» تحت مرحلة وقسم معلومين
      if (!colon && plain.length && at.stage && at.dept && !TITLE.test(norm(body))) {
        add(raw, { d: date.d, issue: date.issue, t: time.t, name: body })
        continue
      }
      setDate(date.d, date.issue, raw)
      if (time.t) [at.time, line.time] = [time.t, line.n]
    } else if (time.t && !plain.length) {
      ;[at.time, line.time] = [time.t, line.n]
      line.list = line.n
      continue
    }
    if (TITLE.test(norm(body))) {
      // «جدول امتحانات قسم التخدير، المرحلة الأولى»
      const dept = /قسم (.+)$/.exec(norm(body))
      const w = dept ? words(dept[1]) : []
      let id: string | null = null
      for (let i = Math.min(5, w.length); i > 0 && !id; i--) id = findDept(w.slice(0, i), depts)
      const stage = new RegExp(`مرحله ${ORD}(?![\\p{L}\\p{N}])`, 'u').exec(norm(body))
      if (id) [at.dept, line.dept] = [id, line.n - 1]
      if (stage) [at.stage, line.stage] = [ORDINAL[stage[1]] ?? Number(stage[1]), line.n - 1]
      if (!title && !sessions.size) {
        if (plain.length || id) title = trimMarks(date.d != null || time.t ? body : clean) || null
        continue
      }
      if (!plain.length) continue
    } else if (date.d != null && !plain.length) continue
    // مادة وحدها في سطر تحت «المرحلة» ثم «القسم»
    if (!colon && date.d == null && !time.t && at.d && at.stage && at.dept && line.n - line.list <= 1 && Math.max(line.stage, line.dept) >= line.date && !NOTE.test(norm(body)) && plain.length <= 6) {
      add(raw, { name: body })
      continue
    }
    // يبقى الترقيم، وتُوحَّد علامة القائمة
    rest.push(/^[•●▪◦‣∙·✓✔►▶➤\-–—]/u.test(raw) ? `• ${clean}` : raw)
  }

  const out = sortSessions([...sessions.values()].filter((s) => s.rows!.length))
  if (!out.length) return { sessions: [], title: null, rest: text.split(/\r?\n/).map(collapseSpaces).filter(Boolean), issues: [] }
  return { sessions: out, title: title && title.length > 160 ? title.slice(0, 160) : title, rest, issues }
}
