import { cwTheoryMax, computeRow, lackingTerm, round2 } from '../lib/calc'
import { carriedAtYearEnd } from '../lib/carried'
import { fmtNum, ofStudents, studentsText, subjectsText } from '../lib/format'
import { nameKey } from '../lib/parse'
import { barredFromRound2 } from '../lib/round1'
import type { DecisionBook, Department, Grade, RepeaterAlert, Settings, Student, Subject } from '../lib/types'
import { approvedProblem } from './decisions'
import { noMarks } from './results'

/**
 * فحص سلامة البيانات: يكشف ما قد يؤثر في صحة النتائج قبل اعتمادها ونشرها، دون تعديل أي شيء.
 * دالة نقية تعمل على بيانات السنة الدراسية (المواد والطلبة والدرجات) وتُختبر بمعزل عن الواجهة.
 */

export type HealthLevel = 'error' | 'warning' | 'info'

export type HealthKind =
  | 'missing_grades'
  | 'missing_r2'
  | 'dup_name'
  | 'dup_no'
  | 'no_units'
  | 'ministerial_min'
  | 'override_below_min'
  | 'no_teacher'
  | 'class_no_subjects'
  | 'class_no_students'
  | 'rule_settings'
  | 'fractional'
  | 'out_of_range'
  | 'cw_range'
  | 'r2_postponed'
  | 'r2_barred'
  | 'term_absent'
  | 'single_term'
  | 'carried_orphan'
  | 'decision_record'
  | 'kept_waiting'
  | 'kept_stale'
  | 'short_name'
  | 'no_gender'

export interface HealthIssue {
  kind: HealthKind
  level: HealthLevel
  title: string
  detail: string
  /** فارغ للمشكلات العامة (الإعدادات) */
  department_id: string
  stage: number
  shift: Student['shift']
  /** رابط الإصلاح داخل النظام */
  link: string
  /** أسماء الطلبة المعنيين (للعرض المختصر) */
  names?: string[]
}

export interface HealthReport {
  issues: HealthIssue[]
  counts: Record<HealthLevel, number>
  checked: { subjects: number; students: number; grades: number }
}

export const LEVEL_ORDER: HealthLevel[] = ['error', 'warning', 'info']

const classKeyOf = (x: { department_id: string; stage: number; shift: Student['shift'] }) => `${x.department_id}|${x.stage}|${x.shift}`
const classLink = (x: { department_id: string; stage: number; shift: Student['shift'] }, tab: 'subjects' | 'students' | 'master' = 'subjects', term?: number) =>
  `/class/${x.department_id}/${x.stage}/${x.shift}?tab=${tab}${term ? `&term=${term}` : ''}`
const listNames = (names: string[], max = 6) => (names.length > max ? `${names.slice(0, max).join('، ')} و${names.length - max} آخرين` : names.join('، '))

/** قيم الإعدادات كما تنص عليها القواعد المعتمدة (CLAUDE.md القسمان 2 و3) */
export const RULE_PASS_MARK = 50
export const RULE_MAX_CARRY = 2
export const RULE_MINISTERIAL_MIN = 30
export const RULE_MINISTERIAL_MAX = 60

/** حقول الدرجات التي قد تحمل كسراً سُجّل قبل اعتماد جبر الكسور */
const MARK_FIELDS = ['cw_theory', 'cw_practical', 'final_practical', 'final_theory', 'r2_final_practical', 'r2_final_theory'] as const

export function runHealthCheck(input: { subjects: Subject[]; students: Student[]; grades: Grade[]; settings: Settings; departments?: Department[]; decisions?: DecisionBook | null; repeaters?: RepeaterAlert[] }): HealthReport {
  const { subjects, students, grades, settings } = input
  const issues: HealthIssue[] = []
  const gmap = new Map<string, Grade>()
  for (const g of grades) gmap.set(`${g.subject_id}|${g.student_id}`, g)
  const byClass = new Map<string, Student[]>()
  for (const st of students) {
    const k = classKeyOf(st)
    byClass.set(k, [...(byClass.get(k) ?? []), st])
  }
  const subjectsByClass = new Map<string, Subject[]>()
  for (const sub of subjects) {
    const k = classKeyOf(sub)
    subjectsByClass.set(k, [...(subjectsByClass.get(k) ?? []), sub])
  }

  // 0) إعدادات الاحتساب مقارنةً بالقواعد المعتمدة
  const general = { department_id: '', stage: 0, shift: 'morning' as const, link: '/settings' }
  if (settings.pass_mark !== RULE_PASS_MARK)
    issues.push({ kind: 'rule_settings', level: 'error', title: 'درجة النجاح في الإعدادات تخالف القواعد المعتمدة', detail: `الإعداد الحالي ${settings.pass_mark}، والقاعدة ${RULE_PASS_MARK}. كل النتائج تُحتسب بالإعداد الحالي.`, ...general })
  if (settings.max_failed_subjects !== RULE_MAX_CARRY)
    issues.push({
      kind: 'rule_settings',
      level: 'error',
      title: 'حد مواد التحميل في الإعدادات يخالف القواعد المعتمدة',
      detail: `الإعداد الحالي ${settings.max_failed_subjects}، والقاعدة ${RULE_MAX_CARRY} (3 مواد فأكثر = راسب). كل النتائج تُحتسب بالإعداد الحالي.`,
      ...general,
    })

  // الراسبون في الدور الأول (المادة 8): لا يُنتظر لهم دور ثانٍ
  const barred = barredFromRound2(subjects, students, grades, settings)

  // 1) المواد
  for (const sub of subjects) {
    const newRules = !!settings.round1_rules?.[sub.year_id]
    const where = { department_id: sub.department_id, stage: sub.stage, shift: sub.shift }
    const termText = sub.term === 1 ? 'الفصل الأول' : 'الفصل الثاني'
    const active = (byClass.get(classKeyOf(sub)) ?? []).filter((s) => s.status === 'active')
    const results = active.map((st) => ({ st, g: gmap.get(`${sub.id}|${st.id}`), r: computeRow(sub, gmap.get(`${sub.id}|${st.id}`), settings) }))

    if (sub.status === 'approved') {
      const missing = results.filter((x) => !x.r.complete && !x.r.overridden).map((x) => x.st.full_name)
      if (missing.length)
        issues.push({
          kind: 'missing_grades',
          level: 'error',
          title: `قائمة معتمدة فيها ${studentsText(missing.length)} بلا درجات مكتملة`,
          detail: `${sub.name} — ${termText}. النتيجة تبقى «غير مكتملة» لهؤلاء: ${listNames(missing)}`,
          ...where,
          link: `/subjects/${sub.id}`,
          names: missing,
        })
    }
    if (sub.r2_status === 'approved') {
      const pending = results.filter((x) => x.r.complete && x.r.needsR2 && !x.r.r2Complete && !x.r.overridden && !barred.has(x.st.id)).map((x) => x.st.full_name)
      if (pending.length)
        issues.push({
          kind: 'missing_r2',
          level: 'warning',
          title: `قائمة الدور الثاني معتمدة وفيها ${studentsText(pending.length)} بلا درجة دور ثانٍ`,
          detail: `${sub.name} — ${termText}. يبقون «مكملين» حتى تُرصد درجتهم أو حالتهم (غائب/محروم): ${listNames(pending)}`,
          ...where,
          link: `/subjects/${sub.id}`,
          names: pending,
        })
    }
    const delayed = newRules ? results.filter((x) => x.r.r2Special === 'postponed').map((x) => x.st.full_name) : []
    if (delayed.length)
      issues.push({
        kind: 'r2_postponed',
        level: 'error',
        title: `تأجيل الدور الثاني لـ ${ofStudents(delayed.length)}`,
        detail: `${sub.name} — ${termText}. لا يجوز تأجيل امتحان الدور الثاني (المادة 9 من تعليمات 11 لسنة 2026). سجّله غائباً أو أدخل درجته: ${listNames(delayed)}`,
        ...where,
        link: `/subjects/${sub.id}?round=2`,
        names: delayed,
      })
    // حُفظت قبل أن يُعدّ راسباً في الدور الأول (تعديل درجة أو حالة، أو إلغاء الاستثناء الوزاري): لا أثر لها في نتيجته
    const invalid = results.filter((x) => barred.has(x.st.id) && (x.g?.r2_final_practical != null || x.g?.r2_final_theory != null || x.g?.r2_special != null)).map((x) => x.st.full_name)
    if (invalid.length)
      issues.push({
        kind: 'r2_barred',
        level: 'error',
        title: `درجة دور ثانٍ لـ ${ofStudents(invalid.length)} لا يحق ${invalid.length === 1 ? 'له' : 'لهم'} الدور الثاني`,
        detail: `${sub.name} — ${termText}. راسبون في الدور الأول (المادة 8 من تعليمات 11 لسنة 2026): غياب بلا عذر، أو أكثر من نصف المواد. راجع حالتهم في الدور الأول أو الاستثناء الوزاري للسنة: ${listNames(invalid)}`,
        ...where,
        link: `/subjects/${sub.id}`,
        names: invalid,
      })
    if (newRules && !sub.legacy && (sub.coursework_max < 30 || sub.coursework_max > 50))
      issues.push({
        kind: 'cw_range',
        level: sub.coursework_max <= 0 ? 'error' : 'warning',
        title: sub.coursework_max <= 0 ? 'مادة بلا سعي: امتحانها من 100' : `السعي من ${fmtNum(sub.coursework_max)}`,
        detail:
          sub.coursework_max <= 0
            ? `${sub.name} — ${termText}. لا يجوز أداء الامتحان النهائي بدرجة 100% (المادة 3 من تعليمات 11 لسنة 2026).`
            : `${sub.name} — ${termText}. السعي بين 30 و50 من المئة (المادة 2 من تعليمات 11 لسنة 2026)، إلا المواد العملية والتطبيقية التي يحددها مجلس الجامعة.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
    if (!sub.units || sub.units <= 0)
      issues.push({
        kind: 'no_units',
        level: 'warning',
        title: 'مادة بلا وحدات',
        detail: `${sub.name} — ${termText}. المعدل الموزون يحتسبها بوحدة واحدة، فيتأثر مجموع الدرجات والمعدل.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
    if (sub.ministerial && sub.final_min == null)
      issues.push({
        kind: 'ministerial_min',
        level: 'error',
        title: 'مادة تقويمية بلا حد أدنى للامتحان النهائي',
        detail: `${sub.name} — ${termText}. لا يُطبَّق عليها شرط النجاح في الامتحان التقويمي (30 من 60)، فقد يظهر راسبٌ ناجحاً.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
    else if (sub.ministerial && (sub.final_min !== RULE_MINISTERIAL_MIN || round2(100 - sub.coursework_max) !== RULE_MINISTERIAL_MAX))
      issues.push({
        kind: 'ministerial_min',
        level: 'warning',
        title: 'شرط الامتحان التقويمي يختلف عن القاعدة',
        detail: `${sub.name} — ${termText}. المسجل ${fmtNum(sub.final_min)} من ${fmtNum(100 - sub.coursework_max)}، والقاعدة ${RULE_MINISTERIAL_MIN} من ${RULE_MINISTERIAL_MAX}.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
    else if (!sub.ministerial && sub.final_min != null)
      issues.push({
        kind: 'ministerial_min',
        level: 'error',
        title: 'شرط امتحان تقويمي على مادة غير مؤشرة وزارية',
        detail: `${sub.name} — ${termText}. يُشترط فيها ${fmtNum(sub.final_min)} في الامتحان النهائي رغم أنها غير وزارية. أشّرها وزارية أو أزل الشرط.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
    // درجات تتجاوز الحد الأعلى للمكوّن (تبقى بعد تغيير توزيع الدرجة أو من بيانات قديمة)
    const over = results
      .filter(({ g }) => {
        if (!g) return false
        const out = (v: number | null | undefined, max: number) => v != null && (v < 0 || v > max)
        return (
          out(g.cw_theory, cwTheoryMax(sub)) ||
          out(g.cw_practical, sub.cw_practical_max) ||
          out(g.final_practical, sub.practical_max) ||
          out(g.final_theory, sub.final_max) ||
          out(g.r2_final_practical, sub.practical_max) ||
          out(g.r2_final_theory, sub.final_max)
        )
      })
      .map((x) => x.st.full_name)
    if (over.length)
      issues.push({ kind: 'out_of_range', level: 'error', title: `درجات خارج الحد المسموح لـ ${ofStudents(over.length)}`, detail: `${sub.name} — ${termText}. درجة أعلى من الحد الأعلى لمكوّنها في توزيع الدرجة: ${listNames(over)}`, ...where, link: `/subjects/${sub.id}`, names: over })
    // درجات مخزونة بكسر (قبل اعتماد الجبر): المجموع يُجبر عند الاحتساب، أما الدرجة نفسها فتُجبر عند إعادة كتابتها
    const frac = results.flatMap(({ st, g }) => {
      const parts = MARK_FIELDS.filter((k) => g?.[k] != null && !Number.isInteger(g[k]))
      return parts.length ? [{ name: st.full_name, text: `${st.full_name} (${parts.map((k) => fmtNum(g![k])).join('، ')})` }] : []
    })
    if (frac.length)
      issues.push({
        kind: 'fractional',
        level: 'warning',
        title: `درجات مسجلة بكسر لـ ${ofStudents(frac.length)}`,
        detail: `${sub.name} — ${termText}. سُجّلت قبل اعتماد الأعداد الصحيحة. افتح القائمة وأعد كتابة الدرجة لتُجبر (49.5 ← 50، 49.4 ← 49): ${listNames(frac.map((x) => x.text))}`,
        ...where,
        link: `/subjects/${sub.id}`,
        names: frac.map((x) => x.name),
      })
    if (sub.final_min != null) {
      const below = results
        .filter(({ g }) => {
          if (g?.final_override == null || g.final_override < settings.pass_mark || g.kept_year) return false
          const r2 = g.r2_final_practical != null || g.r2_final_theory != null
          const exam = r2 ? (g.r2_final_practical ?? 0) + (g.r2_final_theory ?? 0) : (g.final_practical ?? 0) + (g.final_theory ?? 0)
          return exam < (sub.final_min ?? 0)
        })
        .map((x) => x.st.full_name)
      if (below.length)
        issues.push({
          kind: 'override_below_min',
          level: 'warning',
          title: below.length === 1 ? 'درجة مثبتة تُظهر الطالب ناجحاً رغم عدم بلوغ الحد الأدنى' : `درجات مثبتة تُظهر ${ofStudents(below.length)} ناجحين رغم عدم بلوغ الحد الأدنى`,
          detail: `${sub.name} — ${termText}. الامتحان النهائي أقل من ${sub.final_min} والدرجة المثبتة ناجحة: ${listNames(below)}`,
          ...where,
          link: `/subjects/${sub.id}`,
          names: below,
        })
    }
    if (!sub.legacy && sub.teacher_ids.length === 0)
      issues.push({
        kind: 'no_teacher',
        level: 'info',
        title: 'مادة غير مسندة إلى تدريسي',
        detail: `${sub.name} — ${termText}. لا يستطيع أحد غير الإدارة إدخال درجاتها.`,
        ...where,
        link: classLink(where, 'subjects', sub.term),
      })
  }

  // المعيدون والعائدون من التأجيل (CLAUDE.md القسمان 3-هـ و3-و): مواد اجتازوها ولم تُثبَّت، وما تغيّر أصله بعد تثبيته
  for (const [kind, level, pick, title, detail] of [
    ['kept_waiting', 'warning', (x: RepeaterAlert) => x.waiting, (n: number) => `مواد مستوفاة لم تُثبَّت لـ ${ofStudents(n)}`, 'اجتازوها في السنة السابقة ولا يعيدونها. تبقى نتائجهم غير مكتملة حتى تُثبَّت'],
    ['kept_stale', 'error', (x: RepeaterAlert) => x.stale > 0, (n: number) => `درجات مستوفاة تخالف أصلها لـ ${ofStudents(n)}`, 'تغيّرت درجاتهم في السنة السابقة بعد تثبيتها، أو لم تعد مجتازة. راجعها ثم ثبّتها من جديد أو ألغِ تثبيتها'],
  ] as const) {
    const byRepeaters = new Map<string, RepeaterAlert[]>()
    for (const x of (input.repeaters ?? []).filter(pick)) {
      const k = `${x.department_id}|${x.stage}|${x.shift}`
      byRepeaters.set(k, [...(byRepeaters.get(k) ?? []), x])
    }
    for (const list of byRepeaters.values()) {
      const names = list.map((x) => x.full_name)
      issues.push({ kind, level, title: title(names.length), detail: `${detail}: ${listNames(names)}`, department_id: list[0].department_id, stage: list[0].stage, shift: list[0].shift, link: '/promotion', names })
    }
  }

  // 2أ) الغياب عن فصل كامل: يبقى الطالب مشمولاً وموادّه غير مجتازة، ويُعرض للتأكد من وضعه الإداري (CLAUDE.md القسم 5)
  for (const [k, list] of byClass) {
    const subs = subjectsByClass.get(k) ?? []
    for (const term of [1, 2] as const) {
      const inTerm = subs.filter((x) => x.term === term)
      if (inTerm.length < 2) continue
      const absent = list
        .filter((st) => st.status === 'active' && inTerm.every((sub) => noMarks(computeRow(sub, gmap.get(`${sub.id}|${st.id}`), settings), gmap.get(`${sub.id}|${st.id}`))))
        .map((st) => st.full_name)
      if (absent.length) {
        const [department_id, stage, shift] = k.split('|')
        const where = { department_id, stage: Number(stage), shift: shift as Student['shift'] }
        issues.push({
          kind: 'term_absent',
          level: 'warning',
          title: `${studentsText(absent.length)} بلا أي درجة في ${term === 1 ? 'الفصل الأول' : 'الفصل الثاني'} كله`,
          detail: `غياب أو صفر في كل المواد (${subjectsText(inTerm.length)}) دون تأجيل مسجل، فتُعدّ كلها غير مجتازة. تأكد من الوضع الإداري: ${listNames(absent)}`,
          ...where,
          link: classLink(where, 'master', term),
          names: absent,
        })
      }
    }
  }

  // 2ب) سجلات ناقصة: اسم من كلمة واحدة أو بلا أحرف، وطلبة بلا جنس مسجل (تحتاجه القوائم الرسمية)
  for (const [k, list] of byClass) {
    const [department_id, stage, shift] = k.split('|')
    const where = { department_id, stage: Number(stage), shift: shift as Student['shift'] }
    const short = list.filter((st) => st.full_name.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w)).length < 2).map((st) => st.full_name)
    if (short.length)
      issues.push({ kind: 'short_name', level: 'warning', title: `اسم غير مكتمل لـ ${ofStudents(short.length)}`, detail: `سجل بلا اسم أو باسم من كلمة واحدة: ${listNames(short.map((n) => `«${n}»`))}`, ...where, link: classLink(where, 'students'), names: short })
    const noGender = list.filter((st) => st.status === 'active' && !st.gender)
    if (noGender.length)
      issues.push({
        kind: 'no_gender',
        level: 'info',
        title: `${studentsText(noGender.length)} بلا جنس مسجل`,
        detail: 'القوائم الرسمية والإحصاء حسب الجنس يحتاجان إليه. أكمله من «قائمة الطلبة».',
        ...where,
        link: classLink(where, 'students'),
      })
  }

  // 2ج) الطلبة: الأسماء المكررة في الصف، والرقم الجامعي المكرر في السنة
  for (const [k, list] of byClass) {
    const seen = new Map<string, Student[]>()
    for (const st of list) {
      const nk = nameKey(st.full_name)
      if (!nk) continue
      seen.set(nk, [...(seen.get(nk) ?? []), st])
    }
    for (const dup of seen.values())
      if (dup.length > 1) {
        const [department_id, stage, shift] = k.split('|')
        issues.push({
          kind: 'dup_name',
          level: 'error',
          title: 'اسم مكرر في الصف نفسه',
          detail: `«${dup[0].full_name}» مسجل ${dup.length} مرات. إن كان الطالب نفسه فاحذف التكرار، وإلا فميّز الاسمين بالاسم الرباعي.`,
          department_id,
          stage: Number(stage),
          shift: shift as Student['shift'],
          link: classLink({ department_id, stage: Number(stage), shift: shift as Student['shift'] }, 'students'),
          names: dup.map((d) => d.full_name),
        })
      }
  }
  const byNo = new Map<string, Student[]>()
  for (const st of students) {
    const no = st.student_no?.trim()
    if (no) byNo.set(no, [...(byNo.get(no) ?? []), st])
  }
  for (const [no, list] of byNo)
    if (list.length > 1)
      issues.push({
        kind: 'dup_no',
        level: 'error',
        title: 'رقم جامعي مكرر لأكثر من طالب',
        detail: `الرقم ${no} مسجل لـ: ${listNames(list.map((s) => s.full_name))}`,
        department_id: list[0].department_id,
        stage: list[0].stage,
        shift: list[0].shift,
        link: `/student/${list[0].id}`,
        names: list.map((s) => s.full_name),
      })

  // 3أ) صف بمواد فصل واحد بينما أُضيفت مواد الفصلين لغيره: لا تُحتسب نتيجته السنوية
  const lacking = [...subjectsByClass].map(([k, list]) => ({ k, term: lackingTerm(list) }))
  if (lacking.some((x) => x.term == null))
    for (const { k, term } of lacking) {
      if (term == null || !byClass.get(k)?.some((st) => st.status === 'active')) continue
      const [department_id, stage, shift] = k.split('|')
      const where = { department_id, stage: Number(stage), shift: shift as Student['shift'] }
      const t = term === 1 ? 'الفصل الأول' : 'الفصل الثاني'
      issues.push({ kind: 'single_term', level: 'warning', title: `صف بلا مواد في ${t}`, detail: `لا تُحتسب النتيجة السنوية لطلبته قبل إضافة مواد ${t}.`, ...where, link: classLink(where, 'subjects', term) })
    }

  // 3ب) امتحان تحميل معتمد لطالب تغيّرت درجاته الأصلية بعده فلم يعد «ناجحاً بالتحميل»
  for (const [k, list] of subjectsByClass) {
    const orphans = (byClass.get(k) ?? []).filter(
      (st) => list.some((x) => gmap.get(`${x.id}|${st.id}`)?.carried) && !(st.status === 'active' && carriedAtYearEnd(list, (id) => gmap.get(`${id}|${st.id}`), settings)),
    )
    if (!orphans.length) continue
    const [department_id, stage, shift] = k.split('|')
    const names = orphans.map((st) => st.full_name)
    issues.push({
      kind: 'carried_orphan',
      level: 'error',
      title: `امتحان تحميل معتمد لـ ${ofStudents(orphans.length)} لم تعد نتيجتهم «ناجح بالتحميل»`,
      detail: `تغيّرت درجة في سنة التحميل بعد اعتماد الامتحان: ${listNames(names)}. صحّح الدرجة الأصلية، أو ألغِ اعتماد امتحان التحميل من صفحة «الطلبة المحمّلون».`,
      department_id,
      stage: Number(stage),
      shift: shift as Student['shift'],
      link: `/student/${orphans[0].id}`,
      names,
    })
  }

  // 3ب-2) درجات القرار: كل درجة معتمدة تطابق سجل الطالب وتُبلغ المادة 50، ولا درجة قرار بلا كتاب (من السنوات التي تُسجَّل فيها القرارات)
  if (input.decisions) {
    const { decisions, grants } = input.decisions
    const byId = new Map(subjects.map((x) => [x.id, x]))
    const nameOf = new Map(students.map((x) => [x.id, x.full_name]))
    const documented = new Set(grants.filter((g) => g.approved_at).map((g) => `${g.subject_id}|${g.student_id}|${g.round}`))
    const wrong = new Map<string, string[]>()
    const add = (subjectId: string, text: string) => wrong.set(subjectId, [...(wrong.get(subjectId) ?? []), text])
    for (const g of grants) {
      const sub = byId.get(g.subject_id)
      const d = decisions.find((x) => x.id === g.decision_id)
      if (!sub || !d || !g.approved_at) continue
      const problem = approvedProblem(d, g, sub, gmap.get(`${g.subject_id}|${g.student_id}`), settings)
      if (problem) add(sub.id, `${nameOf.get(g.student_id) ?? ''} (${problem})`)
    }
    for (const g of grades) {
      const sub = byId.get(g.subject_id)
      if (!sub || sub.legacy || !settings.round1_rules?.[sub.year_id]) continue
      if ((g.decision && !documented.has(`${g.subject_id}|${g.student_id}|1`)) || (g.r2_decision && !documented.has(`${g.subject_id}|${g.student_id}|2`))) add(sub.id, `${nameOf.get(g.student_id) ?? ''} (درجة قرار بلا كتاب مسجل)`)
    }
    for (const [id, list] of wrong) {
      const sub = byId.get(id)!
      issues.push({
        kind: 'decision_record',
        level: 'error',
        title: `درجات قرار لا تطابق سجلها لـ ${ofStudents(list.length)}`,
        detail: `${sub.name} — ${sub.term === 1 ? 'الفصل الأول' : 'الفصل الثاني'}. ألغِها من صفحة «درجات القرار» ثم أعد اعتمادها: ${listNames(list)}`,
        department_id: sub.department_id,
        stage: sub.stage,
        shift: sub.shift,
        link: '/decisions',
        names: list,
      })
    }
  }

  // 3ج) الصفوف: طلبة بلا مواد، أو مواد بلا طلبة
  for (const [k, list] of byClass)
    if (!subjectsByClass.has(k) && list.some((s) => s.status === 'active')) {
      const [department_id, stage, shift] = k.split('|')
      const where = { department_id, stage: Number(stage), shift: shift as Student['shift'] }
      issues.push({ kind: 'class_no_subjects', level: 'warning', title: 'صف فيه طلبة بلا مواد دراسية', detail: `${studentsText(list.length)} دون أي مادة في هذه السنة.`, ...where, link: classLink(where, 'subjects') })
    }
  for (const [k, list] of subjectsByClass)
    if (!byClass.has(k)) {
      const [department_id, stage, shift] = k.split('|')
      const where = { department_id, stage: Number(stage), shift: shift as Student['shift'] }
      issues.push({ kind: 'class_no_students', level: 'info', title: 'صف فيه مواد بلا طلبة', detail: `${subjectsText(list.length)} دون طلبة مسجلين في هذه السنة.`, ...where, link: classLink(where, 'students') })
    }

  const rank = (l: HealthLevel) => LEVEL_ORDER.indexOf(l)
  issues.sort((a, b) => rank(a.level) - rank(b.level) || a.department_id.localeCompare(b.department_id) || a.stage - b.stage || a.shift.localeCompare(b.shift))
  const counts = { error: 0, warning: 0, info: 0 } as Record<HealthLevel, number>
  for (const i of issues) counts[i.level]++
  return { issues, counts, checked: { subjects: subjects.length, students: students.length, grades: grades.length } }
}
