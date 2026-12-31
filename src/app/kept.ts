// المعيدون والعائدون من تأجيل الفصل الثاني، وموادهم المستوفاة (CLAUDE.md القسمان 3-هـ و3-و): خطة تُعرض للمراجعة في صفحة «ترحيل الطلبة»، ولا يُثبَّت شيء قبل أن ينفّذها المستخدم.
// الراسب وسجله في السنة الجديدة من خطة الترحيل نفسها (promotion.ts)، والدرجة من calc.ts.
// وتعيد قاعدة البيانات التحقق من كل درجة لحظة التنفيذ (keep_passed_subjects في supabase/schema.sql).
import { computeRow } from '../lib/calc'
import { markText, officialGrade } from '../lib/carried'
import { enteredText, firstTermPassed, matchSubjects, passedOrigin, staysKept } from '../lib/kept'
import type { Grade, KeptRow, Settings, Student, Subject } from '../lib/types'
import { officialKey } from './official'
import type { PlanItem, PlanOutcome, PromotionYear } from './promotion'

/** راسب في السنة المنتهية، أو مؤجل فيها، مسجل في السنة الجديدة في المرحلة نفسها من القسم نفسه */
export interface Repeater {
  /** سجله في السنة المنتهية */
  student: Student
  /** سجله في السنة الجديدة */
  record: Student
  /** نتيجته في السنة المنتهية الآن. لا يُثبَّت شيء إلا لراسب أو مؤجل، ويظهر غيرهما إن كانت له مواد مثبتة ثم صُحّحت نتيجته */
  outcome?: PlanOutcome
}

/** من سُجل في السنة الجديدة في مرحلته نفسها، بأي نتيجة: تختار منهم buildKeptPlan الراسبين، ومن أجّل الفصل الثاني وحده، ومن بقيت له مواد مثبتة ثم صُحّحت نتيجته */
export const sameStageOf = (items: PlanItem[]): (Repeater & { outcome: PlanOutcome })[] =>
  items.flatMap(({ student, record, outcome }) =>
    record?.status === 'active' && record.department_id === student.department_id && record.stage === student.stage ? [{ student, record, outcome }] : [],
  )

/** من تبقى له درجات من السنة المنتهية: الراسب، والمؤجل الذي اجتاز الفصل الأول كله أو كان مستوفياً لمواد قبل تأجيله */
export const keepersOf = (list: Repeater[], from: PromotionYear, settings: Settings): Repeater[] =>
  list.filter(({ student, outcome }) => {
    if (outcome !== 'postponed') return outcome === 'fail'
    const mine = new Map(from.grades.filter((g) => g.student_id === student.id).map((g) => [g.subject_id, g]))
    return [...mine.values()].some((g) => g.kept_year) || firstTermPassed(from.subjects.filter((x) => officialKey(x) === officialKey(student)), (id) => mine.get(id), settings)
  })

export interface KeptItem {
  /** المادة في صفه الجديد */
  subject: Subject
  /** المادة التي اجتازها في السنة المنتهية */
  from: Subject
  mark: number
  /** سنة اجتيازها (أسبق من السنة المنتهية إن كانت مستوفاة فيها أيضاً) */
  year: string
  /** ما أُدخل له فيها هذه السنة قبل التثبيت: يُمسح عنده وتبقى قيمته في سجل العمليات */
  entered: string
  /** درجتها المثبتة إن خالفت أصلها: تغيّر الأصل بعد التثبيت */
  was: number | null
}

export interface RepeaterPlan extends Repeater {
  outcome: PlanOutcome
  /** مستوفاة لم تُثبَّت بعد، أو ثُبّتت ثم تغيّر أصلها */
  keep: KeptItem[]
  /** مثبتة وتطابق أصلها */
  kept: KeptItem[]
  /** يؤديها بكل درجاتها: لم يجتزها (ودرجته السابقة)، أو أجّل فصلها، أو لا مقابل لها في سجله السابق */
  repeat: { subject: Subject; mark: string; unmatched: boolean }[]
  /** أُلغي تثبيتها قصداً: يعيدها، ولا تُثبَّت ثانية إلا بطلب المستخدم */
  released: KeptItem[]
  /** مثبتة ولم يعد أصلها مجتازاً (أو تغيّر أصلها ولم يعد الطالب راسباً): تحتاج إلى إلغاء التثبيت */
  broken: Subject[]
  /** مواد اجتازها ولا مقابل لها بالاسم في صفه الجديد: يختار المستخدم مقابلها إن وُجد */
  spare: Subject[]
  /** لا مواد لصفه الجديد بعد */
  empty: boolean
  /** مؤجل اجتاز بعض مواد الفصل الأول ولا تبقى له درجاتها (القسم 3-و، البند 2): السبب */
  blocked: string | null
}

/** ما اختاره المستخدم لمادة لا مقابل لها بالاسم: المادة في السنة المنتهية (لكل الراسبين من الصف نفسه) */
export type SubjectLinks = Record<string, string | undefined>
export const linkKey = (subject: Pick<Subject, 'id'>, old: Pick<Student, 'department_id' | 'stage' | 'shift'>) => `${subject.id}|${officialKey(old)}`

export interface KeptInput {
  repeaters: Repeater[]
  /** السنة المنتهية: موادها ودرجاتها */
  from: PromotionYear
  /** مواد السنة الجديدة ودرجات المعيدين فيها */
  now: { subjects: Subject[]; grades: Grade[] }
  settings: Settings
  links?: SubjectLinks
}

const bySort = (a: Subject, b: Subject) => a.term - b.term || a.sort - b.sort || a.name.localeCompare(b.name, 'ar')

/** لكل معيد أو عائد من التأجيل: ما اجتازه فتبقى درجته، وما يؤديه */
export function buildKeptPlan({ repeaters, from, now, settings, links = {} }: KeptInput): RepeaterPlan[] {
  const classOf = (list: Subject[], st: Student) => list.filter((x) => officialKey(x) === officialKey(st)).sort(bySort)
  const oldGrade = new Map(from.grades.map((g) => [`${g.subject_id}|${g.student_id}`, g]))
  const newGrade = new Map(now.grades.map((g) => [`${g.subject_id}|${g.student_id}`, g]))
  const pinned = new Set(now.grades.flatMap((g) => (g.kept_year ? [g.student_id] : [])))
  return repeaters.flatMap(({ student, record, outcome = 'fail' }) => {
    const away = outcome === 'postponed'
    // من لم يعد راسباً يظهر إن بقيت له مواد مثبتة، ليُلغى تثبيتها
    if (outcome !== 'fail' && !away && !pinned.has(record.id)) return []
    const before = classOf(from.subjects, student)
    const subjects = classOf(now.subjects, record)
    const gradeOf = (id: string) => oldGrade.get(`${id}|${student.id}`)
    const firstTerm = away && firstTermPassed(before, gradeOf, settings)
    /** درجتها التي تبقى له (null = لم يجتزها، أو لا يشملها حكمه) */
    const originOf = (x: Subject) => (staysKept(student, x, gradeOf(x.id), firstTerm) ? passedOrigin(x, gradeOf(x.id), from.year.label, settings) : null)
    const pairs = matchSubjects(subjects, before)
    const taken = new Set([...pairs.values()].map((x) => x.id))
    // ما ثُبّت من قبل يبقى على مقابله ولو تغيّر الاسم بعده، ثم ما يختاره المستخدم
    for (const x of subjects) {
      const g = newGrade.get(`${x.id}|${record.id}`)
      const origin = g?.kept_year && g.kept_subject_id ? before.find((b) => originOf(b)?.kept_subject_id === g.kept_subject_id) : undefined
      const chosen = origin ?? (pairs.has(x.id) ? undefined : before.find((b) => b.id === links[linkKey(x, student)] && !taken.has(b.id)))
      if (!chosen) continue
      pairs.set(x.id, chosen)
      taken.add(chosen.id)
    }
    const out: RepeaterPlan = { student, record, outcome, keep: [], kept: [], repeat: [], released: [], broken: [], spare: [], empty: subjects.length === 0, blocked: away && !firstTerm ? blockedText(before, gradeOf, settings) : null }
    for (const subject of subjects) {
      const g = newGrade.get(`${subject.id}|${record.id}`)
      const old = pairs.get(subject.id)
      const origin = old ? originOf(old) : null
      if (g?.kept_year && !origin) out.broken.push(subject)
      else if (old && origin) {
        const fixed = g?.kept_year ? (g.final_override ?? null) : null
        const item: KeptItem = { subject, from: old, mark: origin.mark, year: origin.kept_year, entered: enteredText(subject, g), was: fixed != null && fixed !== origin.mark ? fixed : null }
        if (!g?.kept_year && g?.kept_subject_id) out.released.push(item)
        else if (fixed === origin.mark) out.kept.push(item)
        else if (outcome === 'fail' || away) out.keep.push(item)
        else if (fixed != null) out.broken.push(subject)
      } else {
        const r = old ? computeRow(old, officialGrade(old, gradeOf(old.id)), settings) : null
        // مواد الفصل الثاني يؤديها العائد من التأجيل على كل حال، فلا يُسأل عن مقابلها
        out.repeat.push({ subject, mark: r && (r.finalTotal != null || r.finalSpecial) ? markText(r.finalTotal, r.finalSpecial) : '', unmatched: !old && (!away || subject.term === 1) })
      }
    }
    out.spare = before.filter((x) => !taken.has(x.id) && originOf(x))
    // مؤجل لا يبقى له شيء ولا يُسأل عنه: يؤدي السنة كلها كغيره من طلبة صفه
    return away && !pinned.has(record.id) && !out.blocked && !before.some(originOf) ? [] : [out]
  })
}

/** لماذا لا تبقى للمؤجل درجات ما اجتازه من الفصل الأول (null = لم يجتز منه شيئاً، فلا شيء يُسأل عنه) */
function blockedText(before: Subject[], gradeOf: (id: string) => Grade | undefined, settings: Settings): string | null {
  const first = before.filter((x) => x.term === 1)
  // المستوفاة من سنة أسبق تبقى له على كل حال
  const passed = first.filter((x) => !gradeOf(x.id)?.kept_year && computeRow(x, gradeOf(x.id), settings).finalPassed === true)
  if (!passed.length) return null
  const names = (list: Subject[]) => list.map((x) => x.name).join('، ')
  const open = first.filter((x) => x.status !== 'approved')
  return open.length ? `لم تُعتمد من قوائم الفصل الأول: ${names(open)}` : `لم يجتز من مواد الفصل الأول: ${names(first.filter((x) => !passedOrigin(x, gradeOf(x.id), '', settings)))}`
}

export interface LinkRow {
  key: string
  /** مادة في الصف الجديد لا مقابل لها بالاسم في الصف السابق */
  subject: Subject
  student: Student
  /** ما اجتازه أحد معيدي الصف ولم يُعرف مقابله */
  options: Subject[]
  students: number
}

/** المواد التي يختار المستخدم مقابلها، مرة لكل صف: من خطة بُنيت بلا اختيارات */
export function linkRows(plans: RepeaterPlan[]): LinkRow[] {
  const rows = new Map<string, LinkRow>()
  for (const p of plans) {
    if (!p.spare.length) continue
    for (const { subject, unmatched } of p.repeat) {
      if (!unmatched) continue
      const key = linkKey(subject, p.student)
      const row = rows.get(key) ?? { key, subject, student: p.student, options: [], students: 0 }
      row.options.push(...p.spare.filter((x) => !row.options.some((o) => o.id === x.id)))
      row.students++
      rows.set(key, row)
    }
  }
  return [...rows.values()].map((r) => ({ ...r, options: r.options.sort(bySort) }))
}

/** ما يُثبَّت بصيغة التنفيذ */
export const keptRows = (plans: Pick<RepeaterPlan, 'student' | 'record' | 'keep'>[]): KeptRow[] =>
  plans.flatMap((p) => p.keep.map((x) => ({ student_id: p.record.id, from_id: p.student.id, subject_id: x.subject.id, from_subject_id: x.from.id, mark: x.mark })))
