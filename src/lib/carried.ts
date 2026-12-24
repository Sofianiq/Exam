// امتحان المواد المحمل بها (CLAUDE.md القسم 3-أ): قواعد مشتركة بين محرك النتائج والواجهة والوضع التجريبي،
// مطابقة للدالة save_carried_grade في supabase/schema.sql. الاحتساب نفسه في calc.ts وحده.
import { componentsOf, computeRow, roundGrade, summarizeStudent, R2_OF, type CalcSettings, type RowResult } from './calc'
import { fmtNum } from './format'
import { SPECIAL_LABEL } from './labels'
import type { CarriedGrade, CarriedKey, CarriedValues, Grade, GradeValues, R2Component, Settings, Subject, YearCarried } from './types'

/** علامة الدرجة التي حُدّثت بامتحان تحميل، ومفتاحها في الماستر شيت */
export const CARRIED_MARK = 'ت'
export const CARRIED_LEGEND = 'ت = كان محملاً بالمادة وحُدّثت درجته بامتحان التحميل'
/** الدرجة أو الحالة الخاصة نصاً */
export const markText = (total: number | null, special: GradeValues['special'] | string | null) =>
  special ? (SPECIAL_LABEL[special as keyof typeof SPECIAL_LABEL] ?? String(special)) : fmtNum(total) || '—'
/** تفصيل العلامة: الدرجة السابقة وسنة الامتحان الذي حدّثها (فارغ لدرجة لم تُحدَّث) */
export function carriedNote(r: RowResult): string {
  if (!r.carried) return ''
  const { before, year } = r.carried
  return `كان محملاً بالمادة: درجته السابقة ${markText(before.finalTotal, before.finalSpecial)}، وحُدّثت بامتحان التحميل في ${year}${r.finalRound === 2 ? ' (الدور الثاني)' : ''}`
}

export const EMPTY_CARRIED: CarriedValues = {
  cw_theory: null,
  cw_practical: null,
  final_practical: null,
  final_theory: null,
  special: null,
  r2_final_practical: null,
  r2_final_theory: null,
  r2_special: null,
  note: null,
}
const FIELDS = Object.keys(EMPTY_CARRIED) as (keyof CarriedValues)[]
const ROUND_1 = ['cw_theory', 'cw_practical', 'final_practical', 'final_theory', 'special'] as const

export const carriedKey = (c: CarriedKey): CarriedKey => ({ subject_id: c.subject_id, student_id: c.student_id, exam_year_id: c.exam_year_id })
export const sameCarried = (a: CarriedKey, b: CarriedKey) => a.subject_id === b.subject_id && a.student_id === b.student_id && a.exam_year_id === b.exam_year_id

/** ما أُدخل من درجات وحالات وملاحظة، دون بيانات الاعتماد */
export const carriedValues = (c: CarriedValues): CarriedValues => Object.fromEntries(FIELDS.map((f) => [f, c[f] ?? null])) as unknown as CarriedValues

export const hasRound2 = (v: Pick<CarriedValues, 'r2_final_practical' | 'r2_final_theory' | 'r2_special'>) =>
  v.r2_final_practical != null || v.r2_final_theory != null || v.r2_special != null

/** مادة امتحان التحميل: قواعد المادة نفسها، وخصم الدور الثاني العام (المواد المرحّلة خصمها صفر لأن درجاتها نهائية) */
export const carriedSubject = (s: Subject): Subject => ({ ...s, r2_deduction: null })

/** نتيجة درجات التحميل بقواعد المادة نفسها */
export const carriedResult = (subject: Subject, v: CarriedValues, settings: CalcSettings): RowResult => computeRow(carriedSubject(subject), v, settings)

/** درجات امتحان التحميل المعتمدة وحدها (الدور الثاني بعد اعتماده) */
export const approvedCarried = (c: CarriedGrade): GradeValues => ({
  ...carriedValues(c),
  ...(c.approved_round === 2 ? {} : { r2_final_practical: null, r2_final_theory: null, r2_special: null }),
  decision: null,
  r2_decision: null,
  final_override: null,
})

/** آخر امتحان معتمد: هو الساري في سجل الطالب */
export const latestApproved = (rows: YearCarried[]): YearCarried | null =>
  rows.filter((r) => r.approved_round > 0).sort((a, b) => b.exam_year.localeCompare(a.exam_year))[0] ?? null

/** يضيف إلى كل درجة آخر امتحان تحميل معتمد في مادتها */
export function attachCarried(grades: Grade[], rows: YearCarried[]): Grade[] {
  if (!rows.length) return grades
  const byKey = new Map<string, YearCarried[]>()
  for (const r of rows) byKey.set(`${r.subject_id}|${r.student_id}`, [...(byKey.get(`${r.subject_id}|${r.student_id}`) ?? []), r])
  return grades.map((g) => {
    const last = latestApproved(byKey.get(`${g.subject_id}|${g.student_id}`) ?? [])
    return last ? { ...g, carried: last } : g
  })
}

/**
 * الدرجات الرسمية فقط (كما تظهر في صفحة التحقق العامة): درجات الدور الأول بعد اعتماد القائمة،
 * ودرجات الدور الثاني بعد اعتماد قائمته
 */
export function officialGrade(subject: Subject, grade: Grade | undefined): Grade | undefined {
  if (!grade || subject.status !== 'approved') return undefined
  if (subject.r2_status === 'approved') return grade
  return { ...grade, r2_final_practical: null, r2_final_theory: null, r2_special: null }
}

/** هل الطالب «ناجح بالتحميل» في نتيجة سنته المعتمدة؟ (مواد صفه للفصلين، ودرجته الأصلية في كل منها) */
export function carriedAtYearEnd(subjects: Subject[], gradeOf: (subjectId: string) => Grade | undefined, settings: Settings): boolean {
  const results = subjects.map((x) => computeRow(x, officialGrade(x, gradeOf(x.id)), settings))
  return summarizeStudent(subjects, results, settings, 'annual', subjects[0]?.stage).status === 'pass_carry'
}

/** الدرجات كما كانت عند نهاية السنة (للإحصاءات والقوائم الرسمية: لا تغيّرها امتحانات التحميل اللاحقة) */
export const stripCarried = (grades: Grade[]): Grade[] => grades.map((g) => (g.carried ? { ...g, carried: null } : g))

/**
 * يطبّق تعديلاً على درجة تحميل، ويعتمدها إن طُلب (الدور الأول أولاً، ثم الثاني لمن لم يجتز).
 * يعيد القيم بعد جبرها والدور المعتمد، أو سبب الرفض كما تكتبه قاعدة البيانات.
 */
export function nextCarried(
  subject: Subject,
  old: CarriedGrade | null,
  patch: Partial<CarriedValues>,
  settings: CalcSettings,
  { approve = false, name = 'الطالب' }: { approve?: boolean; name?: string } = {},
): { values: CarriedValues; approved_round: 0 | 1 | 2 } | { error: string } {
  const round = old?.approved_round ?? 0
  if (round === 2) return { error: `درجة ${name} معتمدة. ألغِ الاعتماد قبل تعديلها` }
  const before = old ? carriedValues(old) : EMPTY_CARRIED
  const v = { ...before, ...Object.fromEntries(FIELDS.filter((f) => f in patch).map((f) => [f, patch[f] ?? null])) } as CarriedValues
  v.note = v.note?.trim() || null

  // كل درجة عدد صحيح، والمكونات غير المستخدمة في المادة تُهمل، والحالة الخاصة بلا درجة امتحان
  const comps = componentsOf(subject)
  const cell = (key: keyof CarriedValues, max: number | undefined, label: string, blocked = false): string | null => {
    const raw = v[key] as number | null
    const x = max == null || blocked || raw == null ? null : roundGrade(raw)
    ;(v[key] as number | null) = x
    return x != null && (x < 0 || x > max!) ? `درجة ${label} يجب أن تكون بين 0 و ${max}` : null
  }
  for (const key of ['cw_theory', 'cw_practical', 'final_practical', 'final_theory'] as const) {
    const c = comps.find((x) => x.key === key)
    const exam = key.startsWith('final')
    const r2 = R2_OF[key] as R2Component | undefined
    const label = { cw_theory: 'السعي (النظري)', cw_practical: 'السعي (العملي)', final_practical: 'العملي النهائي', final_theory: 'الامتحان النهائي' }[key]
    const error = cell(key, c?.max, label, exam && v.special != null) ?? (r2 ? cell(r2, c?.max, `${label} (الدور الثاني)`, v.r2_special != null) : null)
    if (error) return { error }
  }

  if (round === 1 && ROUND_1.some((f) => (v[f] ?? null) !== (before[f] ?? null))) return { error: 'درجات الدور الأول معتمدة. ألغِ الاعتماد قبل تعديلها' }
  const r = carriedResult(subject, v, settings)
  const r2 = hasRound2(v)
  if (r2 && round === 0) return { error: 'اعتمد درجة الدور الأول قبل إدخال درجة الدور الثاني' }
  if (r2 && r.passed) return { error: 'الطالب مجتاز في الدور الأول ولا يحتاج إلى دور ثانٍ' }
  if (!approve) {
    if (round === 0 && ROUND_1.every((f) => v[f] == null) && !v.note) return { error: 'أدخل درجة أو حالة واحدة على الأقل' }
    return { values: v, approved_round: round }
  }
  if (round === 0) return r.complete ? { values: v, approved_round: 1 } : { error: `أكمل درجات ${name} قبل اعتمادها` }
  if (r.passed) return { error: `درجة ${name} معتمدة مسبقاً` }
  return r2 && r.r2Complete ? { values: v, approved_round: 2 } : { error: `أكمل درجات الدور الثاني لـ ${name} قبل اعتمادها` }
}
