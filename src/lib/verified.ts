// صفحة التحقق تتسلّم التقديرات دون الدرجات (الإصدار 16 من قاعدة البيانات، الدالة verified_result).
// هنا التحويل نفسه لقاعدة بيانات أقدم ترسل درجات (verify_result)، وللوضع التجريبي: فلا يصل إلى الصفحة إلا التقدير في كل حال.
import { gradeLabel, labelOf, roundGrade, round2 } from './calc'
import type { Settings, Term, VerifiedResult, VerifiedRounds, VerifiedSubject } from './types'

/** نتيجة مادة في دوريها بالدرجات */
export interface MarkedRounds extends Pick<VerifiedRounds, 'special' | 'passed' | 'r2_approved' | 'r2_special' | 'r2_passed'> {
  total: number | null
  r2_total: number | null
}
export interface MarkedSubject extends Omit<VerifiedSubject, 'label' | 'r2_label' | 'fixed' | 'carried'>, MarkedRounds {
  /** الدرجة النهائية المثبتة (بيانات مرحّلة) */
  override?: number | null
  carried?: (MarkedRounds & { year: string }) | null
}
export interface MarkedResult extends Omit<VerifiedResult, 'subjects' | 'averages'> {
  subjects: MarkedSubject[]
}

type Rules = Pick<Settings, 'pass_mark' | 'grade_scale'>

const rounds = (x: MarkedRounds, s: Rules): VerifiedRounds => ({
  special: x.special,
  label: labelOf(x.total, x.passed, s),
  passed: x.passed,
  r2_approved: x.r2_approved,
  r2_special: x.r2_special,
  r2_label: labelOf(x.r2_total, x.r2_passed, s),
  r2_passed: x.r2_passed,
})

/** الدرجة بعد الدور الثاني إن اعتُمد (فارغة للحالة الخاصة)، وهل اجتازها */
function finalOf(x: MarkedRounds): { mark: number | null; passed: boolean | null } {
  if (x.special == null && x.passed !== false) return { mark: x.total, passed: x.total == null ? null : true }
  if (x.r2_approved && x.r2_special != null) return { mark: null, passed: false }
  if (x.r2_approved && x.r2_total != null) return { mark: x.r2_total, passed: x.r2_passed }
  return { mark: x.total, passed: false }
}

/** تقدير المعدل الموزون بالوحدات لمواد الفصل، أو لمواد الفصلين معاً إن وُجدت (مطابق لـ summarizeStudent) */
function averages(subjects: MarkedSubject[], s: Rules): VerifiedResult['averages'] {
  const finals = subjects.map((x) => {
    if (!x.approved) return null
    if (x.override != null) return roundGrade(x.override)
    const own = finalOf(x)
    return own.passed === false && x.carried ? finalOf(x.carried).mark : own.mark
  })
  const out: VerifiedResult['averages'] = {}
  for (const scope of [0, 1, 2] as (0 | Term)[]) {
    if (scope === 0 && new Set(subjects.map((x) => x.term)).size < 2) continue
    let sum = 0
    let units = 0
    subjects.forEach((x, i) => {
      const mark = finals[i]
      if (mark == null || (scope && x.term !== scope)) return
      const u = x.units && x.units > 0 ? x.units : 1
      sum += mark * u
      units += u
    })
    if (units) out[scope] = gradeLabel(round2(sum / units), s.grade_scale)
  }
  return out
}

/** يحذف كل درجة، ويبقي تقديرها وهل اجتازها الطالب */
export function withoutMarks({ subjects, ...v }: MarkedResult): VerifiedResult {
  const s = v.settings
  return {
    ...v,
    averages: averages(subjects, s),
    subjects: subjects.map((x) => ({
      name: x.name,
      term: x.term,
      units: x.units,
      ministerial: x.ministerial,
      approved: x.approved,
      ...rounds(x, s),
      fixed: x.approved && x.override != null ? { label: gradeLabel(roundGrade(x.override), s.grade_scale)!, passed: roundGrade(x.override) >= s.pass_mark } : null,
      kept: x.kept ?? null,
      by_decision: x.by_decision,
      r2_by_decision: x.r2_by_decision,
      carried: x.carried ? { year: x.carried.year, ...rounds(x.carried, s) } : null,
    })),
  }
}
