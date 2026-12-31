// درجات القرار (CLAUDE.md القسم 3-ج): كم ينقص كل مادة، وكيف يُوزَّع الحد على مواد الطالب، وما يمنع قبول درجات في مادة.
// الدرجة نفسها تُحسب في calc.ts. تستعمل هذه القواعد الشاشة والنسخة التجريبية، وتطابقها decision_grant_error في قاعدة البيانات.
import { computeRow, type CalcSettings } from './calc'
import { fmtNum, marksText } from './format'
import { SPECIAL_LABEL } from './labels'
import type { DecisionGrant, Grade, GrantInput, MarkDecision, SpecialCode, Student, Subject } from './types'

type Rule = Pick<MarkDecision, 'round' | 'scope'>

/** لماذا لا تُضاف إلى المادة درجات قرار */
export type NeedBlock = 'scope' | 'unapproved' | 'missing' | 'waiting_r2' | 'fixed' | 'granted' | 'passed' | 'special' | 'round2' | 'exam' | 'barred'

export interface SubjectNeed {
  /** الدرجة قبل القرار في دوره */
  before: number | null
  /** ما ينقصها إلى درجة النجاح؛ null إن كان لا يشملها القرار */
  need: number | null
  block: NeedBlock | null
  special: SpecialCode | null
  exam: number | null
}

export const isMinisterial = (s: Pick<Subject, 'ministerial' | 'final_min'>) => s.ministerial || s.final_min != null
const inScope = (s: Subject, scope: MarkDecision['scope']) => scope === 'all' || isMinisterial(s) === (scope === 'ministerial')

/** ما ينقص المادة لتبلغ درجة النجاح في دور القرار، أو سبب عدم شمولها */
export function subjectNeed(subject: Subject, grade: Grade | undefined, rule: Rule, settings: CalcSettings): SubjectNeed {
  const n = needInRound(subject, grade, rule.round, settings)
  // «خارج المواد المشمولة» تُذكر لمادة تحتاج درجات فعلاً، لا لكل مادة غير مشمولة
  return inScope(subject, rule.scope) || n.block === 'passed' || n.block === 'granted' || n.block === 'unapproved' ? n : { ...n, need: null, block: 'scope' }
}

/** الراسب في الدور الأول لا دور ثانياً له (القسم 3-ب)، فلا يشمله قرار الدور الثاني */
export const ifBarred = (n: SubjectNeed, barred: boolean): SubjectNeed =>
  barred && n.block !== 'passed' && n.block !== 'granted' && n.block !== 'unapproved' ? { ...n, need: null, block: 'barred' } : n

function needInRound(subject: Subject, grade: Grade | undefined, round: MarkDecision['round'], settings: CalcSettings): SubjectNeed {
  const second = round === 2
  const r = computeRow(subject, grade, settings)
  const before = second ? r.r2Total : r.total
  const exam = second ? r.r2FinalSum : r.finalSum
  const special = second ? r.r2Special : r.special
  const out = (block: NeedBlock | null, need: number | null = null): SubjectNeed => ({ before, need, block, special, exam })
  if (subject.status !== 'approved') return out('unapproved')
  // اجتازها (في أي دور معتمد): بدرجته، أو بقرار سابق
  if (subject.r2_status === 'approved' ? r.finalPassed : r.passed) return out((second ? grade?.r2_decision : grade?.decision) ? 'granted' : 'passed')
  if (r.kept) return out('passed')
  if (r.overridden) return out('fixed')
  if (second) {
    if (!r.complete) return out('missing')
    if (subject.r2_status !== 'approved') return out('waiting_r2')
    if (special) return out('special')
    if (before == null) return out('waiting_r2')
  } else {
    if (special) return out('special')
    if (before == null) return out('missing')
  }
  if (second ? grade?.r2_decision : grade?.decision) return out('granted')
  // الامتحان التقويمي أولاً: القرار يُضاف إلى المجموع ولا يرفع درجة الامتحان
  if (subject.final_min != null && (exam ?? 0) < subject.final_min) return out('exam')
  if (!second && (r.r2Complete || r.r2FinalSum != null || grade?.r2_final_practical != null || grade?.r2_final_theory != null)) return out('round2')
  return out(null, settings.pass_mark - before)
}

/** سبب عدم شمول المادة كما يُقرأ في الشاشة والمطبوع */
export function needText(n: SubjectNeed, subject: Subject, left: number): string {
  switch (n.block) {
    case 'scope':
      return 'خارج المواد المشمولة'
    case 'unapproved':
      return 'القائمة غير معتمدة'
    case 'missing':
      return 'درجة غير مُدخلة'
    case 'waiting_r2':
      return 'لم تُعتمد درجة الدور الثاني'
    case 'fixed':
      return 'درجة مثبتة'
    case 'granted':
      return 'لها درجة قرار'
    case 'passed':
      return 'مجتازة'
    case 'special':
      return SPECIAL_LABEL[n.special!]
    case 'round2':
      return 'أدى فيها الدور الثاني'
    case 'barred':
      return 'راسب في الدور الأول ولا دور ثانياً له'
    case 'exam':
      return `الامتحان التقويمي ${fmtNum(n.exam)} أقل من ${fmtNum(subject.final_min)}`
    default:
      return `تحتاج ${fmtNum(n.need)} والمتاح ${fmtNum(left)}`
  }
}

/**
 * يوزّع الحد على المواد من الأقل حاجة، فينجح الطالب في أكبر عدد ممكن منها بأقل الدرجات.
 * لا تُمنح درجات لا تكفي لبلوغ 50. وللقرار الممنوح لكل مادة: كل مادة ينقصها الحد أو أقل.
 */
export function distribute<T extends { need: number }>(items: T[], left: number, basis: MarkDecision['basis']): T[] {
  if (basis === 'subject') return items.filter((x) => x.need <= left)
  let rest = left
  return [...items]
    .sort((a, b) => a.need - b.need)
    .filter((x) => {
      if (x.need > rest) return false
      rest -= x.need
      return true
    })
}

/** القرار ثم ما يُجمع معه من قرارات سابقة */
export function chainOf(d: MarkDecision, all: MarkDecision[]): MarkDecision[] {
  const out = [d]
  for (let at = d; at.adds_to; ) {
    const prev = all.find((x) => x.id === at.adds_to)
    if (!prev || out.includes(prev)) break
    out.push((at = prev))
  }
  return out
}

/** الحد الأعلى للقرار مع ما يُجمع معه (5 ثم 5 = 10) */
export const capOf = (d: MarkDecision, all: MarkDecision[]) => chainOf(d, all).reduce((a, x) => a + x.marks, 0)

const usedIn = (chain: MarkDecision[], grants: DecisionGrant[], studentId: string) =>
  grants.reduce((a, g) => (g.student_id === studentId && chain.some((d) => d.id === g.decision_id) ? a + g.marks : a), 0)

/** ما استخدمه الطالب من حد القرار (ومما يُجمع معه)، مقترحاً أو معتمداً */
export const usedOf = (d: MarkDecision, all: MarkDecision[], grants: DecisionGrant[], studentId: string) => usedIn(chainOf(d, all), grants, studentId)

/** المتاح للطالب من القرار. ولا يتجاوز حد قرار لاحق أُشّر جمعه مع هذا القرار واستُخدم منه */
export function leftFor(d: MarkDecision, all: MarkDecision[], grants: DecisionGrant[], studentId: string): number {
  if (d.basis === 'subject') return capOf(d, all)
  let left = Infinity
  for (let at: MarkDecision | undefined = d; at; at = all.find((x) => x.adds_to === at!.id)) left = Math.min(left, capOf(at, all) - usedOf(at, all, grants, studentId))
  return Math.max(0, left)
}

/** هل تقبل المادة هذه الدرجات من هذا القرار؟ يعيد سبب الرفض، أو null. grants = درجات القرارات الأخرى المسجلة للطالب، وbarred = راسب في الدور الأول (barredFromRound2) */
export function grantError(x: {
  decision: MarkDecision
  all: MarkDecision[]
  grants: DecisionGrant[]
  subject: Subject
  student: Student
  grade: Grade | undefined
  item: Pick<GrantInput, 'marks' | 'before'>
  settings: CalcSettings
  barred?: boolean
}): string | null {
  const { decision: d, subject, student, item } = x
  const who = `${student.full_name} — ${subject.name}`
  if (student.status !== 'active') return `${student.full_name}: طالب غير مستمر`
  if (subject.year_id !== d.year_id || student.year_id !== subject.year_id || student.department_id !== subject.department_id || student.stage !== subject.stage || student.shift !== subject.shift)
    return `${who}: الطالب لا ينتمي إلى صف هذه المادة`
  if (d.stages && !d.stages.includes(subject.stage)) return `${who}: المرحلة غير مشمولة بالقرار`
  const other = x.grants.find((g) => g.subject_id === subject.id && g.student_id === student.id && g.round === d.round)
  if (other) return `${who}: لها درجة قرار مسجلة`
  const n = ifBarred(subjectNeed(subject, x.grade, d, x.settings), d.round === 2 && !!x.barred)
  const left = leftFor(d, x.all, x.grants, student.id)
  if (n.block || n.need == null) return `${who}: ${needText(n, subject, left)}`
  if (n.before !== item.before) return `${who}: تغيّرت الدرجة من ${fmtNum(item.before)} إلى ${fmtNum(n.before)} بعد إعداد القائمة`
  if (n.need !== item.marks) return `${who}: تُكمَّل الدرجة إلى ${x.settings.pass_mark} بالضبط (${fmtNum(n.need)})`
  if (n.need > left) return `${who}: ${needText(n, subject, left)}`
  return null
}

/** درجات الطالب بعد إضافة درجات قرار إليها */
export function withGrants(grades: Grade[], items: (GrantInput & Pick<DecisionGrant, 'round'>)[]): Grade[] {
  if (!items.length) return grades
  return grades.map((g) => {
    const mine = items.filter((x) => x.subject_id === g.subject_id && x.student_id === g.student_id)
    return mine.reduce<Grade>((a, x) => ({ ...a, [x.round === 2 ? 'r2_decision' : 'decision']: x.marks }), g)
  })
}

/** درجات الطالب قبل درجات قرار معتمدة */
export function withoutGrants(grades: Grade[], items: Pick<DecisionGrant, 'subject_id' | 'student_id' | 'round'>[]): Grade[] {
  if (!items.length) return grades
  return grades.map((g) => {
    const mine = items.filter((x) => x.subject_id === g.subject_id && x.student_id === g.student_id)
    return mine.reduce<Grade>((a, x) => ({ ...a, [x.round === 2 ? 'r2_decision' : 'decision']: null }), g)
  })
}

/** «10 درجات للطالب»، «5 درجات لكل مادة» */
export const decisionTitle = (d: Pick<MarkDecision, 'marks' | 'basis'>) => `${marksText(d.marks)} ${d.basis === 'student' ? 'للطالب' : 'لكل مادة'}`
/** تاريخ الكتاب كما كُتب (بلا تحويل منطقة زمنية) */
export const letterDate = (d: string | null | undefined) => (d ?? '').slice(0, 10).replace(/-/g, '/')
/** «الكتاب 1234 في 2026/06/30»؛ فارغ إن لم يُسجَّل */
export const letterText = (d: Pick<MarkDecision, 'letter_no' | 'letter_date'>) => [d.letter_no && `الكتاب ${d.letter_no}`, d.letter_date && `في ${letterDate(d.letter_date)}`].filter(Boolean).join(' ')
/** لا يُعتمد شيء من القرار قبل تسجيل كتابه */
export const hasLetter = (d: Pick<MarkDecision, 'letter_no' | 'letter_date'>) => !!d.letter_no && !!d.letter_date
export const SCOPE_LABEL: Record<MarkDecision['scope'], string> = { all: 'كل المواد', regular: 'المواد غير الوزارية', ministerial: 'المواد الوزارية (التقويمية)' }
