import { roundGrade } from './calc'
import type { SpecialCode } from './types'

const toLatinDigits = (s: string) =>
  s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

export const collapseSpaces = (s: string) => s.replace(/[\s\u00a0\u200e\u200f]+/g, ' ').trim()

/** تطبيع الاسم العربي لاكتشاف التكرار (لا يغيّر الاسم المحفوظ) */
export function normalizeArabic(s: string): string {
  return collapseSpaces(
    s
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // التشكيل والتطويل
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي'),
  )
}

/** تطبيع الاسم للمقارنة: «عبد الله» = «عبدالله»، والهمزات والتاء المربوطة والألف المقصورة موحّدة */
export function nameKey(s: string): string {
  return String(s ?? '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^| )(عبد|ابو) /g, '$1$2')
}

/** الاسم كما يُحفظ: ترميز موحّد (NFC) ومسافة واحدة بين الكلمات */
export const cleanName = (s: string) => collapseSpaces(s.normalize('NFC'))

const MARKS = '[\u064B-\u0655\u0670\u0640]*'
const VARIANTS: Record<string, string> = { ا: '[اأإآٱ]', ه: '[هة]', ي: '[يىئ]', و: '[وؤ]' }
/**
 * نمط بحث (تعبير نمطي يصلح لقاعدة البيانات وللمتصفح) يجد الاسم مهما كُتبت همزاته وتاؤه المربوطة ومسافاته:
 * «احمد عبدالله» يجد «أحمد عبد الله». يعيد نصاً فارغاً إن لم يبقَ في الطلب حرف أو رقم.
 */
export function arabicPattern(query: string): string {
  const words = normalizeArabic(query.normalize('NFC').replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' '))
    // «عبدالله» و«ابوبكر» تُكتبان متصلتين ومنفصلتين
    .replace(/(^| )(عبد|ابو)(?=[^ ])/g, '$1$2 ')
  return [...words].map((ch) => (ch === ' ' ? ' *' : (VARIANTS[ch] ?? ch) + MARKS)).join('')
}

export type Gender = 'male' | 'female'
const GENDER_WORDS: Record<string, Gender> = { ذكر: 'male', ذ: 'male', male: 'male', m: 'male', انثي: 'female', انثا: 'female', ا: 'female', ث: 'female', female: 'female', f: 'female' }
/** الجنس كما يُكتب في الملفات؛ «أنثى» بأي ترميز أو همزة (T20). null إن لم تكن الكلمة جنساً */
export const parseGender = (raw: string): Gender | null => GENDER_WORDS[normalizeArabic(raw).toLowerCase()] ?? null

const HAS_LETTERS = /[\p{L}]/u
const HEADER_WORDS = new Set(['ت', 'التسلسل', 'الاسم', 'الأسماء', 'اسم الطالب', 'اسم الطالبة', 'الاسم الرباعي', 'اسم الطالب الرباعي', 'الجنس', 'الرقم الجامعي', 'رقم الطالب', 'الحالة', 'ملاحظات', 'الملاحظات', 'name'])
const LEADING_NUMBER = /^[\s\d٠-٩۰-۹]+[\s.\-–)\]:،]*/

export interface StudentRow {
  name: string
  gender: Gender | null
  student_no: string | null
}

/**
 * يحوّل نصاً ملصوقاً (من Excel أو Word أو Google Sheets) إلى صفوف طلبة مع الحفاظ على الترتيب كما هو.
 * يقبل عمود الأسماء وحده، أو معه بأي ترتيب: التسلسل، والجنس (ذكر/أنثى)، والرقم الجامعي (5 أرقام فأكثر).
 */
export function parseStudentRows(text: string): StudentRow[] {
  const out: StudentRow[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const cells = rawLine.split('\t').map(cleanName).filter(Boolean)
    const gender = cells.length > 1 ? (cells.map(parseGender).find(Boolean) ?? null) : null
    const rest = cells.length > 1 ? cells.filter((c) => !parseGender(c)) : cells
    const named = rest.filter((c) => HAS_LETTERS.test(c))
    if (named.length === 0) continue
    let name = named.reduce((a, b) => (b.length > a.length ? b : a))
    name = collapseSpaces(name.replace(LEADING_NUMBER, ''))
    if (!name || !HAS_LETTERS.test(name) || HEADER_WORDS.has(name.toLowerCase())) continue
    const no = rest.map((c) => toLatinDigits(c)).find((c) => /^\d{5,}$/.test(c)) ?? null
    out.push({ name, gender, student_no: no })
  }
  return out
}

/** الأسماء وحدها من النص الملصوق */
export const parseNameList = (text: string): string[] => parseStudentRows(text).map((r) => r.name)

/** يقسم القائمة إلى أسماء جديدة ومكررة (ضمن القائمة نفسها أو موجودة مسبقاً) */
export function splitDuplicates<T extends { name: string }>(rows: T[], existing: string[]) {
  const seen = new Set(existing.map(normalizeArabic))
  const fresh: T[] = []
  const dup: T[] = []
  for (const r of rows) {
    const key = normalizeArabic(r.name)
    if (seen.has(key)) dup.push(r)
    else {
      seen.add(key)
      fresh.push(r)
    }
  }
  return { fresh, dup }
}

const SPECIAL_WORDS: Record<string, SpecialCode> = {
  غ: 'absent',
  غائب: 'absent',
  غياب: 'absent',
  'غ.': 'absent',
  abs: 'absent',
  absent: 'absent',
  م: 'postponed',
  مؤجل: 'postponed',
  مؤجلة: 'postponed',
  ح: 'banned',
  محروم: 'banned',
  محرومة: 'banned',
}

export type CellParse =
  | { kind: 'empty' }
  | { kind: 'number'; value: number }
  | { kind: 'special'; code: SpecialCode }
  | { kind: 'error'; message: string }

export function parseGradeInput(raw: string, max: number): CellParse {
  const s = toLatinDigits(collapseSpaces(raw)).replace('٫', '.').replace(',', '.')
  if (s === '' || s === '-' || s === '—') return { kind: 'empty' }
  const sp = SPECIAL_WORDS[s.toLowerCase()]
  if (sp) return { kind: 'special', code: sp }
  if (!/^\d+(\.\d+)?$/.test(s)) return { kind: 'error', message: 'قيمة غير رقمية' }
  const value = Number(s)
  if (value > max) return { kind: 'error', message: `الحد الأقصى ${max}` }
  // كل درجة عدد صحيح: 19.5 تُسجَّل 20 و19.4 تُسجَّل 19 (CLAUDE.md القسم 2 البند 2)
  return { kind: 'number', value: Math.min(roundGrade(value), Math.floor(max)) }
}

/** يحوّل نص الحافظة (أعمدة مفصولة بـ Tab) إلى مصفوفة */
export function parseClipboardGrid(text: string): string[][] {
  const rows = text.replace(/\r\n?/g, '\n').split('\n')
  if (rows.length > 1 && rows[rows.length - 1] === '') rows.pop()
  return rows.map((r) => r.split('\t'))
}

export { toLatinDigits }

export interface ParsedPlanRow {
  name: string
  name_en: string | null
  category: string | null
  language: string | null
  theory_hours: number
  practical_hours: number
  units: number
  ministerial: boolean
}

const DASH = /^[-_–—]?$/
const num = (c: string) => {
  const v = toLatinDigits(c).trim()
  if (DASH.test(v)) return 0
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN
}
const ARABIC_LETTERS = /[\u0600-\u06FF]/
const LATIN_LETTERS = /[A-Za-z]/
const LANGS = new Set(['english', 'العربية', 'الانكليزية', 'الإنجليزية', 'الانجليزية', 'عربي', 'انكليزي'])
const CATEGORY = /تخصصي|عامة|اساسي|أساسي|مساعد|اختيارية|وزاري|تقويمي/

/**
 * يحوّل صفوف جدول الخطة الدراسية الملصوق من Word أو Excel
 * (ت | اسم المادة | Lecture name | نوعها | لغة التدريس | ن | ع | المجموع | الوحدات)
 */
export function parsePlanRows(text: string): ParsedPlanRow[] {
  const out: ParsedPlanRow[] = []
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const cells = line.split('\t').map((c) => collapseSpaces(c))
    while (cells.length && cells[cells.length - 1] === '') cells.pop()
    if (cells.length < 5) continue
    const tail = cells.slice(-4).map(num)
    if (tail.some((v) => Number.isNaN(v))) continue
    const [th, pr, , units] = tail
    const rest = cells.slice(0, -4).filter((c) => c !== '' && !/^\d+$/.test(toLatinDigits(c)))
    const language = rest.find((c) => LANGS.has(c.toLowerCase())) ?? null
    const category = rest.find((c) => CATEGORY.test(c)) ?? null
    const ministerial = rest.some((c) => /وزاري|تقويمي/.test(c))
    const name = rest.find((c) => ARABIC_LETTERS.test(c) && c !== language && c !== category && !/^(وزارية|تقويمية)$/.test(c))
    const name_en = rest.find((c) => LATIN_LETTERS.test(c) && !ARABIC_LETTERS.test(c) && c !== language) ?? null
    if (!name || units <= 0) continue
    out.push({ name, name_en, category, language, theory_hours: th, practical_hours: pr, units, ministerial })
  }
  return out
}
