import type { AcademicYear, GradeBand, GradeComponent, GradeValues, R2Component, Round1Rules, Settings, SpecialCode, Subject, Term } from './types'

export type Scheme = Pick<Subject, 'coursework_max' | 'cw_practical_max' | 'practical_max' | 'final_max'> & Partial<Pick<Subject, 'final_min' | 'r2_deduction'>>

export interface ComponentDef {
  key: GradeComponent
  label: string
  group: 'coursework' | 'final'
  max: number
}

export const cwTheoryMax = (s: Scheme) => round2(s.coursework_max - s.cw_practical_max)

/** المكونات الفعالة لمادة ما بالترتيب المعروض في الجدول */
export function componentsOf(s: Scheme): ComponentDef[] {
  const out: ComponentDef[] = []
  const split = s.cw_practical_max > 0
  if (cwTheoryMax(s) > 0) {
    out.push({ key: 'cw_theory', label: split ? 'السعي النظري' : 'السعي الفصلي', group: 'coursework', max: cwTheoryMax(s) })
  }
  if (split) out.push({ key: 'cw_practical', label: 'السعي العملي', group: 'coursework', max: s.cw_practical_max })
  if (s.practical_max > 0) {
    out.push({ key: 'final_practical', label: 'العملي النهائي', group: 'final', max: s.practical_max })
  }
  if (s.final_max > 0) {
    out.push({
      key: 'final_theory',
      label: s.practical_max > 0 ? 'النظري النهائي' : 'الامتحان النهائي',
      group: 'final',
      max: s.final_max,
    })
  }
  return out
}

/**
 * توزيع الدرجة المقترح من الخطة الدراسية: المادة التقويمية (الوزارية) ← 40/60 بشرط 30 من 60 في الامتحان النهائي،
 * مادة فيها ساعات عملية ← 40/25/35، وإلا ← نظري فقط 30/70
 */
export function schemeForPlan(c: { practical_hours: number; ministerial?: boolean }) {
  if (c.ministerial) return { coursework_max: 40, cw_practical_max: 0, practical_max: 0, ministerial: true, final_min: 30, label: 'تقويمية (وزارية) — 40/60' }
  return c.practical_hours > 0
    ? { coursework_max: 40, cw_practical_max: 15, practical_max: 25, ministerial: false, final_min: null, label: 'نظري وعملي — 40/25/35' }
    : { coursework_max: 30, cw_practical_max: 0, practical_max: 0, ministerial: false, final_min: null, label: 'نظري فقط — 30/70' }
}

export const finalMaxOf = (coursework: number, practical: number) => round2(100 - coursework - practical)

/**
 * التقريب المعتاد (ROUND_HALF_UP) لعدد منازل: النصف يُقرَّب للأعلى دائماً (CLAUDE.md القسم 6).
 * القيمة مثل 64.225 تُخزَّن ثنائياً 64.22499…، فيُزال فرق التمثيل أولاً (14 رقماً معنوياً) ثم تُقرَّب.
 */
export function roundHalfUp(x: number, digits: number): number {
  const f = 10 ** digits
  const v = Number((Math.abs(x) * f).toPrecision(14))
  return (Math.sign(x) * Math.round(v)) / f
}

export const round2 = (x: number): number => roundHalfUp(x, 2)

/** جبر الكسور: كل درجة عدد صحيح، ونصف الدرجة فأكثر تُجبر إلى الأعلى (49.5 ← 50، 49.4 ← 49). CLAUDE.md القسم 2 البند 2 */
export const roundGrade = (x: number): number => roundHalfUp(round2(x), 0)

export function gradeLabel(total: number | null, scale: GradeBand[]): string | null {
  if (total == null) return null
  const sorted = [...scale].sort((a, b) => b.min - a.min)
  for (const band of sorted) if (total >= band.min) return band.label
  return sorted[sorted.length - 1]?.label ?? null
}

/** أدنى تقدير في الجدول (يُعطى للراسب) */
export function lowestLabel(scale: GradeBand[]): string | null {
  const sorted = [...scale].sort((a, b) => a.min - b.min)
  return sorted[0]?.label ?? null
}

/** تقدير مادة: من لم يجتزها وإن بلغ مجموعها درجة النجاح (الامتحان التقويمي دون حده) فتقديره الأدنى */
export const labelOf = (total: number | null, passed: boolean | null, s: Pick<Settings, 'pass_mark' | 'grade_scale'>): string | null =>
  total == null ? null : passed === false && total >= s.pass_mark ? lowestLabel(s.grade_scale) : gradeLabel(total, s.grade_scale)

/** مكوّن الدور الثاني المقابل لكل مكوّن من الامتحان النهائي */
export const R2_OF: Partial<Record<GradeComponent, R2Component>> = {
  final_practical: 'r2_final_practical',
  final_theory: 'r2_final_theory',
}

export interface RowResult {
  coursework: number | null
  finalSum: number | null
  /** مجموع الدور الأول */
  total: number | null
  complete: boolean
  missing: GradeComponent[]
  special: SpecialCode | null
  label: string | null
  passed: boolean | null
  /** رسوب بسبب عدم بلوغ الحد الأدنى لدرجة الامتحان النهائي (المواد التقويمية) رغم أن المجموع ≥ درجة النجاح */
  belowFinalMin: boolean
  /** الطالب غير ناجح في الدور الأول (رسوب أو حالة خاصة) فيحق له الدور الثاني */
  needsR2: boolean
  r2FinalSum: number | null
  r2Total: number | null
  r2Special: SpecialCode | null
  r2Complete: boolean
  /** النتيجة النهائية للمادة بعد الدور الثاني إن وُجد */
  finalTotal: number | null
  finalRound: 1 | 2
  finalSpecial: SpecialCode | null
  finalLabel: string | null
  finalPassed: boolean | null
  finalBelowMin: boolean
  /** درجات القرار المستخدمة في الدور الذي حُسمت به المادة */
  decision: number | null
  /** الدرجة النهائية لولا درجات القرار (48 في 48 + 2 = 50)؛ null إن لم يغيّرها قرار */
  beforeDecision: number | null
  /** نجح بقرار: لولا درجات القرار لما بلغ درجة النجاح */
  byDecision: boolean
  /** مجموع الدور الثاني قبل الخصم */
  r2Raw: number | null
  /** الدرجة النهائية مثبتة يدوياً (تسوية) */
  overridden: boolean
  /** كان الطالب محملاً بالمادة وحُدّثت درجته بامتحان لاحق: سنة الامتحان، والنتيجة قبل التحديث (CLAUDE.md القسم 3-أ) */
  carried?: { year: string; before: RowResult }
  /** مادة مستوفاة: اجتازها الراسب المعيد في هذه السنة السابقة ولم يؤدها في سنته (CLAUDE.md القسم 3-هـ) */
  kept?: string
}

export type CalcSettings = Pick<Settings, 'pass_mark' | 'grade_scale'> & Partial<Pick<Settings, 'second_round_cap' | 'second_round_deduction'>>

export function computeRow(subject: Scheme, v: Partial<GradeValues> | undefined, settings: CalcSettings): RowResult {
  // المستوفاة: درجتها من سنة اجتيازها، ولا سعي لها ولا امتحان في هذه السنة فلا ينقصها شيء (ولا تصل درجتها إلى التدريسي)
  if (v?.kept_year) return { ...computeRow(subject, { final_override: v.final_override }, settings), complete: true, missing: [], kept: v.kept_year }
  const comps = componentsOf(subject)
  const val = (k: GradeComponent | R2Component) => (v?.[k] ?? null) as number | null
  const missing = comps.filter((c) => val(c.key) == null).map((c) => c.key)
  const sumGroup = (g: 'coursework' | 'final', round: 1 | 2 = 1) => {
    const parts = comps.filter((c) => c.group === g)
    if (parts.length === 0) return 0
    const key = (c: ComponentDef) => (round === 2 ? (R2_OF[c.key] as R2Component) : c.key)
    if (parts.some((c) => val(key(c)) == null)) return null
    return round2(parts.reduce((acc, c) => acc + (val(key(c)) as number), 0))
  }
  const coursework = sumGroup('coursework')
  const finalSum = sumGroup('final')
  const special = v?.special ?? null
  const complete = special != null || missing.length === 0
  const dec1 = v?.decision ?? 0
  const dec2 = v?.r2_decision ?? 0
  let total: number | null = null
  if (special == null && missing.length === 0 && coursework != null && finalSum != null) {
    total = roundGrade(coursework + finalSum + dec1)
  }
  // المادة التقويمية (الوزارية): يُشترط بلوغ الحد الأدنى في الامتحان النهائي إضافة إلى درجة النجاح
  const minOk = (fin: number | null) => subject.final_min == null || (fin ?? 0) >= subject.final_min
  const belowFinalMin = total != null && total >= settings.pass_mark && !minOk(finalSum)
  const passed = total != null ? total >= settings.pass_mark && !belowFinalMin : special != null ? false : null

  // الدور الثاني: السعي ثابت ويُعاد الامتحان النهائي فقط
  const needsR2 = special != null || (total != null && !passed)
  const r2Special = v?.r2_special ?? null
  const r2FinalSum = sumGroup('final', 2)
  const hasR2Values = comps.some((c) => c.group === 'final' && val(R2_OF[c.key] as R2Component) != null)
  let r2Total: number | null = null
  let r2Raw: number | null = null
  let r2Undecided: number | null = null
  if (r2Special == null && coursework != null && r2FinalSum != null && hasR2Values) {
    // المؤجل بعذر: دوره الثاني يُعد دوراً أول فلا خصم ولا سقف
    const postponed = special === 'postponed'
    const cap = postponed ? 100 : (settings.second_round_cap ?? 100)
    const deduction = postponed ? 0 : (subject.r2_deduction ?? settings.second_round_deduction ?? 0)
    // يُخصم من الناجح في الدور الثاني فقط، على ألا تقل درجته عن درجة النجاح
    const settle = (raw: number) => {
      const passes = raw >= settings.pass_mark && minOk(r2FinalSum)
      return Math.min(passes && deduction > 0 ? Math.max(settings.pass_mark, roundGrade(raw - deduction)) : raw, cap)
    }
    r2Raw = roundGrade(coursework + r2FinalSum + dec2)
    r2Total = settle(r2Raw)
    r2Undecided = settle(roundGrade(coursework + r2FinalSum))
  }
  const r2Complete = r2Special != null || r2Total != null
  const useR2 = needsR2 && r2Complete
  const override = v?.final_override == null ? null : roundGrade(v.final_override)
  const finalTotal = override != null ? override : useR2 ? r2Total : total
  const finalSpecial = override != null ? null : useR2 ? r2Special : special
  const r2BelowMin = r2Raw != null && r2Raw >= settings.pass_mark && !minOk(r2FinalSum)
  const finalBelowMin = override != null ? false : useR2 ? r2BelowMin : belowFinalMin
  const finalPassed = finalTotal != null ? finalTotal >= settings.pass_mark && !finalBelowMin : finalSpecial != null ? false : null
  const usedDecision = useR2 ? dec2 : dec1
  const undecided = useR2 ? r2Undecided : total != null ? roundGrade(coursework! + finalSum!) : null
  return {
    coursework: comps.some((c) => c.group === 'coursework') ? coursework : null,
    finalSum: comps.some((c) => c.group === 'final') ? finalSum : null,
    total,
    complete,
    missing: special != null ? [] : missing,
    special,
    label: labelOf(total, passed, settings),
    passed,
    belowFinalMin,
    needsR2,
    r2FinalSum: hasR2Values ? r2FinalSum : null,
    r2Total,
    r2Special,
    r2Complete,
    finalTotal,
    finalRound: useR2 ? 2 : 1,
    finalSpecial,
    finalLabel: labelOf(finalTotal, finalPassed, settings),
    finalPassed,
    finalBelowMin,
    decision: usedDecision || null,
    beforeDecision: override == null && usedDecision && finalTotal != null && undecided !== finalTotal ? undecided : null,
    byDecision: finalPassed === true && usedDecision > 0,
    r2Raw,
    overridden: override != null,
  }
}

export interface SheetStats {
  count: number
  complete: number
  graded: number
  pass: number
  fail: number
  special: number
  max: number | null
  min: number | null
  avg: number | null
  passRate: number | null
}

export function sheetStats(results: RowResult[]): SheetStats {
  const totals = results.map((r) => r.total).filter((t): t is number => t != null)
  const pass = results.filter((r) => r.total != null && r.passed).length
  // الغائب والمحروم غير مجتازين (CLAUDE.md القسم 1)؛ والمؤجل لم يؤدِّ امتحانه بعد
  const judged = totals.length + results.filter((r) => r.special === 'absent' || r.special === 'banned').length
  return {
    count: results.length,
    complete: results.filter((r) => r.complete).length,
    graded: totals.length,
    pass,
    fail: totals.length - pass,
    special: results.filter((r) => r.special != null).length,
    max: totals.length ? Math.max(...totals) : null,
    min: totals.length ? Math.min(...totals) : null,
    avg: totals.length ? round2(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
    passRate: judged ? pass / judged : null,
  }
}

/** إحصاء الدرجات النهائية (بعد الدور الثاني والتسوية): يطابق عمود «الدرجة النهائية» في السجل المطبوع */
export const finalStats = (results: RowResult[]): SheetStats =>
  sheetStats(results.map((r) => ({ ...r, total: r.finalTotal, passed: r.finalPassed, special: r.finalSpecial })))

/** ترتيب تنافسي (1، 2، 2، 4) تنازلياً — القيم الفارغة بلا ترتيب */
export function rankDescending(values: (number | null)[]): (number | null)[] {
  return values.map((v) => (v == null ? null : values.filter((o) => o != null && o > v).length + 1))
}

export type ResultStatus = 'none' | 'incomplete' | 'pass' | 'pass_r2' | 'pass_carry' | 'carry' | 'fail'

/** آخر مرحلة يُسمح فيها بالتحميل (المراحل الأولى والثانية والثالثة فقط) */
export const LAST_CARRY_STAGE = 3

/** الحالات التي يدخل أصحابها في التسلسل (الترتيب) */
export const RANKED_STATUSES: ResultStatus[] = ['pass', 'pass_r2', 'pass_carry']

/** أول سنة تسري عليها تعليمات الامتحانات الجامعية رقم 11 لسنة 2026 (المادة 24) */
export const REGULATION_FROM = '2026-2027'

/** أحكام المادة 8 السارية في سنة، بعد استثناءاتها الوزارية. null = سنة سابقة للتعليمات */
export const round1Rules = (y: AcademicYear): Round1Rules | null => (y.label >= REGULATION_FROM ? { half: !y.allow_r2_over_half, absence: !y.allow_r2_absent } : null)

/** يضيف إلى الإعدادات أحكام الدور الأول لكل سنة، فتصل إلى كل موضع يُحسب فيه وضع الطالب */
export const withRound1Rules = (settings: Settings, years: AcademicYear[]): Settings => ({
  ...settings,
  round1_rules: Object.fromEntries(years.flatMap((y) => (round1Rules(y) ? [[y.id, round1Rules(y)!]] : []))),
})

/** سبب عدّ الطالب راسباً في الدور الأول فلا يدخل الدور الثاني: غياب بلا عذر، أو أكثر من نصف المواد */
export type Round1Bar = 'absence' | 'half'

/** لم تُحسم بالدور الأول: لم يجتزها أو هو مؤجل فيها (والدرجة المثبتة محسومة بقرار) */
const openAfterRound1 = (r: RowResult) => r.complete && r.needsR2 && !r.overridden
/** ما لم يجتزه في الدور الأول: المؤجل بعذر لا يُعدّ */
const failedRound1 = (r: RowResult) => openAfterRound1(r) && r.special !== 'postponed'

/**
 * هل يُعدّ الطالب راسباً في الدور الأول؟ (CLAUDE.md القسم 3-ب، المادة 8 من تعليمات 11 لسنة 2026)
 * تُمرَّر مواد الفصلين معاً؛ والنصف يُجبر لصالح الطالب. ولمواد فصل واحد يُطبَّق حكم الغياب وحده.
 */
export function round1Bar(results: RowResult[], rules: Round1Rules | null | undefined, scope: 'term' | 'annual' = 'annual'): Round1Bar | null {
  if (!rules) return null
  // امتحان تحميل لاحق لا يغيّر الدور الأول لسنته
  const first = results.map((r) => r.carried?.before ?? r)
  if (rules.absence && first.some((r) => r.special === 'absent' && !r.overridden)) return 'absence'
  if (rules.half && scope === 'annual' && first.filter(failedRound1).length > Math.ceil(first.length / 2)) return 'half'
  return null
}

export interface StudentSummary {
  /** مجموع الدرجات النهائية لكل المواد */
  sum: number | null
  /** مجموع الدرجات الموزون: Σ(الدرجة النهائية × وحدات المادة)؛ المعدل الموزون = هذا المجموع ÷ الوحدات */
  weightedSum: number | null
  /** المعدل: Σ(درجة × وحدات) ÷ Σ الوحدات */
  average: number | null
  averageLabel: string | null
  units: number
  passedCount: number
  /** المواد غير المجتازة في الدور الأول */
  r1Failed: string[]
  /** المواد غير المجتازة بعد الدور الثاني */
  finalFailed: string[]
  /** مواد ما زالت بانتظار نتيجة الدور الثاني */
  pendingR2: string[]
  /** المواد المجتازة بدرجات القرار */
  byDecision: string[]
  /** مواد كان محملاً بها واجتازها في امتحان لاحق */
  cleared: string[]
  missing: number
  /** راسب في الدور الأول: لا يدخل الدور الثاني */
  bar: Round1Bar | null
  status: ResultStatus
  statusText: string
}

/** الفصل الذي لا مواد له في النتيجة السنوية (null = الفصلان موجودان، أو لا يُعرف فصل المواد) */
export function lackingTerm(subjects: { term?: Term }[]): Term | null {
  const terms = new Set(subjects.map((x) => x.term).filter((t): t is Term => t != null))
  return terms.size !== 1 ? null : terms.has(1) ? 2 : 1
}

type SummarySettings = Pick<Settings, 'pass_mark' | 'grade_scale'> & Partial<Pick<Settings, 'max_failed_subjects' | 'round1_rules'>>

/**
 * المصدر الوحيد لحالة الطالب (CLAUDE.md القسم 3): تُحسب من الدرجات النهائية للمواد بعد الدور الثاني.
 * للنتيجة السنوية تُمرَّر مواد الفصلين معاً، ونتيجة الفصل الواحد وصفية بالعتبات نفسها (القسم 4).
 * - النتيجة السنوية تتطلب مواد الفصلين؛ ومواد فصل واحد فقط ← لا تُحتسب (الحالة T16)
 * - درجة غير مُدخلة ← «النتيجة غير مكتملة» (لا تُعامل صفراً)
 * - لا مادة غير مجتازة ← ناجح (من الدور الأول، أو من الدور الثاني إن دخله في أي مادة)
 * - من 2026-2027: الراسب في الدور الأول (round1Bar) ← راسب، ولا دور ثانياً له
 * - مادة أو أكثر ما زالت بانتظار دورها الثاني ← «مكمل» (ليست نتيجة نهائية)،
 *   إلا إذا ثبت الرسوب بعد الدور الثاني في 3 مواد فأكثر فالنتيجة «راسب» لأنها لا تتغير
 * - بعد الدور الثاني: 1 أو 2 مادة غير مجتازة ← ناجح بالتحميل (المراحل 1–3 فقط)، و3 فأكثر ← راسب
 * - المرحلة الرابعة: لا تحميل؛ أي مادة غير مجتازة بعد الدور الثاني ← راسب
 */
export function summarizeStudent(
  subjects: { name: string; units: number | null; term?: Term; year_id?: string }[],
  results: RowResult[],
  settings: SummarySettings,
  scope: 'term' | 'annual' = 'term',
  /** مرحلة الطالب؛ بدونها لا يُطبَّق منع التحميل في المرحلة الرابعة */
  stage?: number | null,
  /** لنتيجة فصل واحد: حكم الدور الأول على مستوى السنة، فلا يُعدّ «مكملاً» من لا دور ثانياً له (CLAUDE.md القسم 4) */
  yearBar?: Round1Bar | null,
): StudentSummary {
  const maxCarry = settings.max_failed_subjects ?? 2
  const lacking = scope === 'annual' ? lackingTerm(subjects) : null
  const nums: { v: number; u: number }[] = []
  results.forEach((r, i) => {
    if (r.finalTotal != null && !lacking) nums.push({ v: r.finalTotal, u: subjects[i]?.units && subjects[i].units! > 0 ? subjects[i].units! : 1 })
  })
  const sum = nums.length ? round2(nums.reduce((a, n) => a + n.v, 0)) : null
  const weightedSum = nums.length ? round2(nums.reduce((a, n) => a + n.v * n.u, 0)) : null
  let average: number | null = null
  let units = 0
  if (nums.length) {
    units = nums.reduce((a, n) => a + n.u, 0)
    // المعدل السنوي = Σ(الدرجة × الوحدات) ÷ Σ الوحدات لمواد الفصلين معاً، بمنزلتين ودون جبر (CLAUDE.md القسم 6)
    average = round2(nums.reduce((a, n) => a + n.v * n.u, 0) / units)
  }
  const name = (i: number) => subjects[i]?.name ?? ''
  const r1Failed = results.flatMap((r, i) => (r.complete && r.needsR2 ? [name(i)] : []))
  const missing = results.filter((r) => !r.complete && !r.overridden).length
  // لا حكم بالرسوب في الدور الأول قبل اكتمال درجاته
  const ownBar = missing > 0 || lacking ? null : round1Bar(results, settings.round1_rules?.[subjects[0]?.year_id ?? ''], scope)
  const bar = ownBar ?? (scope === 'term' && missing === 0 && yearBar && results.some(openAfterRound1) ? yearBar : null)
  const finalFailed = results.flatMap((r, i) => ((bar ? openAfterRound1(r) : (r.complete || r.overridden) && r.finalPassed === false) ? [name(i)] : []))
  // من ينتظر الدور الثاني لامتحان التحميل يبقى «ناجحاً بالتحميل» لا «مكملاً»
  const pendingR2 = bar ? [] : results.flatMap((r, i) => (r.complete && r.needsR2 && !r.r2Complete && !r.overridden && !r.carried ? [name(i)] : []))
  const byDecision = results.flatMap((r, i) => (r.byDecision ? [name(i)] : []))
  const passedCount = results.filter((r) => r.finalPassed === true).length
  const any = results.some((r) => r.complete || r.overridden)
  const passText = (fallback: string) => (byDecision.length ? 'ناجح بقرار' : fallback)
  // الرسوب الثابت: مواد غير مجتازة ولا تنتظر دوراً ثانياً (حُسم دورها الثاني أو لا دور ثانياً لها)
  const settledFailed = finalFailed.length - results.filter((r) => r.complete && r.finalPassed === false && r.needsR2 && !r.r2Complete && !r.overridden && !r.carried).length
  const cleared = results.flatMap((r, i) => (r.carried && r.finalPassed === true ? [name(i)] : []))
  const noCarry = stage != null && stage > LAST_CARRY_STAGE

  let status: ResultStatus = 'none'
  let statusText = ''
  if (!any) status = 'none'
  else if (lacking) {
    status = 'incomplete'
    statusText = `النتيجة السنوية غير محتسبة: لا مواد مسجلة ل${lacking === 1 ? 'لفصل الأول' : 'لفصل الثاني'}`
  } else if (missing > 0) {
    status = 'incomplete'
    statusText = `النتيجة غير مكتملة (${missing === 1 ? 'مادة واحدة' : missing === 2 ? 'مادتان' : `${missing} ${missing <= 10 ? 'مواد' : 'مادة'}`})`
  } else if (bar) {
    status = 'fail'
    const absent = results.flatMap((r, i) => ((r.carried?.before ?? r).special === 'absent' ? [name(i)] : []))
    statusText = !ownBar
      ? `راسب في الدور الأول (${bar === 'absence' ? 'غياب بلا عذر' : 'لم يجتز أكثر من نصف مواد السنة'})`
      : bar === 'absence'
        ? `راسب (غائب بلا عذر عن الدور الأول: ${absent.join('، ')})`
        : `راسب (لم يجتز ${results.filter(failedRound1).length} من ${results.length} ${results.length >= 3 && results.length <= 10 ? 'مواد' : 'مادة'} في الدور الأول)`
  } else if (finalFailed.length === 0) {
    status = r1Failed.length === 0 && cleared.length === 0 ? 'pass' : 'pass_r2'
    statusText = cleared.length ? `ناجح (كان محملاً بـ: ${cleared.join('، ')})` : passText(r1Failed.length === 0 ? 'ناجح' : 'ناجح (الدور الثاني)')
  } else if (pendingR2.length > 0 && (noCarry || settledFailed <= maxCarry)) {
    status = 'carry'
    statusText = `مكمل في: ${finalFailed.join('، ')}`
  } else if (pendingR2.length === 0 && finalFailed.length <= maxCarry && !noCarry) {
    status = 'pass_carry'
    statusText = `ناجح بالتحميل (${finalFailed.join('، ')})`
  } else {
    status = 'fail'
    statusText = noCarry ? `راسب (لا تحميل في المرحلة ${stage}: ${finalFailed.join('، ')})` : 'راسب'
  }
  return {
    sum,
    weightedSum,
    average,
    averageLabel: average != null ? gradeLabel(average, settings.grade_scale) : null,
    units,
    passedCount,
    r1Failed,
    finalFailed,
    pendingR2,
    byDecision,
    cleared,
    missing,
    bar,
    status,
    statusText,
  }
}

/** نتيجة السنة بعد حسمها: ناجح، أو ناجح بالتحميل، أو راسب */
export type AnnualOutcome = 'pass' | 'carry' | 'fail'
const SETTLED: Partial<Record<ResultStatus, AnnualOutcome>> = { pass: 'pass', pass_r2: 'pass', pass_carry: 'carry', fail: 'fail' }

/**
 * النتيجة السنوية المحسومة، وnull لما لم يُحسم: نتيجة ناقصة، ومكمل، وراسب ما زالت له مواد تنتظر دورها الثاني (مواده لم تكتمل)،
 * والمؤجل في الدور الثاني (لا يجوز تأجيله: المادة 9 من تعليمات 11 لسنة 2026).
 * عليها تُبنى القوائم الرسمية وترحيل الطلبة. تُمرَّر نتيجة مواد الفصلين معاً، من القوائم المعتمدة وحدها.
 */
export function annualOutcome(summary: StudentSummary, results: RowResult[]): AnnualOutcome | null {
  if (!summary.bar && (summary.pendingR2.length > 0 || results.some((r) => r.finalSpecial === 'postponed'))) return null
  return SETTLED[summary.status] ?? null
}

export function bandCounts(values: (number | null)[], scale: GradeBand[]) {
  const sorted = [...scale].sort((a, b) => b.min - a.min)
  return sorted.map((band, i) => {
    const upper = i === 0 ? Infinity : sorted[i - 1].min
    return {
      ...band,
      upper: i === 0 ? 100 : upper - 1,
      count: values.filter((v) => v != null && v >= band.min && v < upper).length,
    }
  })
}
