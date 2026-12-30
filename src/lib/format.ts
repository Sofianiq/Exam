import { roundHalfUp } from './calc'
import { SHIFT_LABEL, stageLabel } from './labels'
import type { Department, Profile, Shift } from './types'

export function fmtNum(n: number | null | undefined, digits = 2): string {
  if (n == null || Number.isNaN(n)) return ''
  return roundHalfUp(n, digits).toString()
}

/** النسبة المئوية لمنزلة عشرية واحدة بالتقريب المعتاد (CLAUDE.md القسم 6) */
export const fmtPct = (r: number | null | undefined) => (r == null ? '—' : `${roundHalfUp(r * 100, 1).toFixed(1)}%`)

const dateFmt = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit' })
const timeFmt = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { hour: '2-digit', minute: '2-digit' })
const dateTimeFmt = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export const fmtDate = (iso: string | Date | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '')
export const fmtTime = (iso: string | Date | null | undefined) => (iso ? timeFmt.format(new Date(iso)) : '')
export const fmtDateTime = (iso: string | Date | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : '')

export function displayName(p: Pick<Profile, 'full_name' | 'title'> | null | undefined): string {
  if (!p) return ''
  return p.title ? `${p.title} ${p.full_name}` : p.full_name
}

export function classLabel(dept: Pick<Department, 'name'> | undefined, stage: number, shift: Shift) {
  return `${dept?.name ?? ''} — ${stageLabel(stage)} — ${SHIFT_LABEL[shift]}`
}

/** يعرض السنة بالترتيب الصحيح داخل النص العربي (عزل اتجاه النص) */
export const yearLabel = (label: string | undefined) => (label ? `\u2066${label.replace('-', ' - ')}\u2069` : '')
/** نص فيه سنوات دراسية (2025-2026): تُعرض كل سنة منه كما في yearLabel، ويبقى النص المخزون كما هو */
export const withYears = (text: string) => text.replace(/\d{4}-\d{4}/g, (y) => yearLabel(y))

/** العدد مع المعدود بصيغة عربية سليمة: 1 ← one، 2 ← two، 3–10 ← few، وغيرها ← many */
export const counted = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : `${fmtNum(n)} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`
export const marksText = (n: number) => counted(n, 'درجة واحدة', 'درجتان', 'درجات', 'درجة')
export const studentsText = (n: number) => counted(n, 'طالب واحد', 'طالبان', 'طلبة', 'طالباً')
/** المعدود «مادة»: مادة واحدة، مادتان، 3 مواد، 11 مادة */
export const subjectsText = (n: number) => counted(n, 'مادة واحدة', 'مادتان', 'مواد', 'مادة')
/** بعد فعل أو حرف جر: «تمت إضافة مادتين»، «درجات 3 طلبة» */
export const ofSubjects = (n: number) => counted(n, 'مادة واحدة', 'مادتين', 'مواد', 'مادة')
export const ofStudents = (n: number) => counted(n, 'طالب واحد', 'طالبين', 'طلبة', 'طالباً')
export const accountsText = (n: number) => counted(n, 'حساب واحد', 'حسابان', 'حسابات', 'حساباً')
export const ofAccounts = (n: number) => counted(n, 'حساب واحد', 'حسابين', 'حسابات', 'حساباً')

/** عدد الوحدات بصيغة عربية سليمة: وحدة واحدة، وحدتان، 3 وحدات، 11 وحدة */
export function unitsLabel(n: number | null | undefined): string {
  if (n == null) return ''
  if (n === 1) return 'وحدة واحدة'
  if (n === 2) return 'وحدتان'
  return n >= 3 && n <= 10 ? `${n} وحدات` : `${n} وحدة`
}
