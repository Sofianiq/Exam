// المواد المستوفاة للراسب الذي يعيد السنة (CLAUDE.md القسم 3-هـ)، وللعائد من تأجيل الفصل الثاني (القسم 3-و): قواعد مشتركة بين خطة المراجعة والواجهة والوضع التجريبي،
// مطابقة للدالة keep_passed_subjects في supabase/schema.sql. الاحتساب نفسه في calc.ts وحده.
import { componentsOf, computeRow, type AnnualOutcome, type CalcSettings, type RowResult } from './calc'
import { officialGrade } from './carried'
import { courseworkSum } from './coursework'
import { fmtNum } from './format'
import { SPECIAL_LABEL } from './labels'
import { nameKey, normalizeArabic } from './parse'
import type { ClassKey, Grade, GradeInputKey, Student, Subject } from './types'

/** علامة الدرجة المستوفاة، ومفتاحها في الماستر شيت */
export const KEPT_MARK = 'س'
export const KEPT_LEGEND = 'س = مستوفاة: اجتازها في سنة سابقة ولا يعيدها'
/** ما يُكتب تحت الدرجة في الورقة المطبوعة، ونتيجةً للمادة في نتيجة الطالب */
export const KEPT_WORD = 'مستوفاة'
/** تفصيل العلامة: سنة الاجتياز (فارغ لمادة أداها الطالب في سنته) */
export const keptNote = (r: Pick<RowResult, 'kept'>): string => (r.kept ? `مستوفاة: اجتازها في ${r.kept} ولا يعيدها` : '')

/** ما يُدخل للمادة في سنتها: لا يبقى منه شيء في مادة مستوفاة */
const ENTRY_KEYS: readonly GradeInputKey[] = ['cw_theory', 'cw_practical', 'final_practical', 'final_theory', 'special', 'r2_final_practical', 'r2_final_theory', 'r2_special']

/** ما أُدخل للطالب في المادة هذه السنة نصاً («سعي 23، امتحان 40» أو «غائب»)؛ فارغ إن لم يُدخل شيء */
export function enteredText(subject: Subject, g: Grade | undefined): string {
  if (!g || g.kept_year || ENTRY_KEYS.every((k) => g[k] == null)) return ''
  const sum = (group: 'coursework' | 'final') => {
    const marks = componentsOf(subject).flatMap((c) => (c.group === group && g[c.key] != null ? [g[c.key]!] : []))
    return marks.length ? marks.reduce((a, b) => a + b, 0) : null
  }
  const cw = courseworkSum(subject, g) ?? sum('coursework')
  const exam = sum('final')
  return [cw != null && `سعي ${fmtNum(cw)}`, exam != null && `امتحان ${fmtNum(exam)}`, g.special && SPECIAL_LABEL[g.special], (g.r2_special || g.r2_final_practical != null || g.r2_final_theory != null) && 'دور ثانٍ'].filter(Boolean).join('، ')
}

/**
 * الدرجة التي تبقى للمعيد من مادة في سنته السابقة: نهائية معتمدة ومجتازة، ومعها سنة اجتيازها وأصلها
 * (المستوفاة من سنة أسبق يبقى أصلها كما هو، إلا إن حُذفت تلك السنة). null = لم يجتزها فيعيدها
 */
export function passedOrigin(subject: Subject, g: Grade | undefined, yearLabel: string, settings: CalcSettings) {
  const r = computeRow(subject, officialGrade(subject, g), settings)
  if (!g || r.finalPassed !== true || r.finalTotal == null) return null
  return {
    mark: r.finalTotal,
    kept_year: r.kept ?? yearLabel,
    kept_subject_id: (r.kept && g.kept_subject_id) || subject.id,
    kept_student_id: (r.kept && g.kept_student_id) || g.student_id,
  }
}

/**
 * اجتاز كل مواد الفصل الأول في قوائمها المعتمدة: فتأجيله للفصل الثاني وحده (القسم 3-و، المادة 22/رابعاً-ب).
 * مطابقة للدالة first_term_passed في قاعدة البيانات
 */
export function firstTermPassed(subjects: Subject[], gradeOf: (subjectId: string) => Grade | undefined, settings: CalcSettings): boolean {
  const first = subjects.filter((x) => x.term === 1)
  return first.length > 0 && first.every((x) => passedOrigin(x, gradeOf(x.id), '', settings) != null)
}

/**
 * هل تبقى له درجة ما اجتازه من هذه المادة؟ للراسب كل ما اجتازه (القسم 3-هـ)؛ وللمؤجل مواد الفصل الأول إن اجتازها كلها،
 * وما كان مستوفياً له قبل تأجيله (القسم 3-و)
 */
export const staysKept = (old: Pick<Student, 'status'>, subject: Pick<Subject, 'term'>, g: Pick<Grade, 'kept_year'> | undefined, firstTerm: boolean): boolean =>
  old.status !== 'postponed' || !!g?.kept_year || (firstTerm && subject.term === 1)

const LATIN = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
/** مفتاح مطابقة اسم المادة بين سنتين: بلا فرق في الهمزات والأقواس والفواصل، ورقمها منفصل عن كلمتها («الطبية1» = «الطبية (1)») */
export const subjectKey = (name: string) =>
  normalizeArabic(
    LATIN(name.normalize('NFC'))
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .replace(/(\p{L})(?=\d)|(\d)(?=\p{L})/gu, '$1$2 '),
  )

/** المادة المقابلة لكل مادة من مواد الصف الجديد: بالاسم والفصل، وإلا بالاسم وحده إن لم يتكرر في الصفين */
export function matchSubjects(now: Subject[], before: Subject[]): Map<string, Subject> {
  const out = new Map<string, Subject>()
  const used = new Set<string>()
  const pass = (key: (x: Subject) => string) => {
    const group = (list: Subject[]) => {
      const m = new Map<string, Subject[]>()
      for (const x of list) m.set(key(x), [...(m.get(key(x)) ?? []), x])
      return m
    }
    const a = group(now.filter((x) => !out.has(x.id)))
    const b = group(before.filter((x) => !used.has(x.id)))
    for (const [k, list] of a) {
      const other = b.get(k)
      if (list.length !== 1 || other?.length !== 1) continue
      out.set(list[0].id, other[0])
      used.add(other[0].id)
    }
  }
  pass((x) => `${x.term}|${subjectKey(x.name)}`)
  pass((x) => subjectKey(x.name))
  return out
}

const inClass = (st: ClassKey | undefined, x: ClassKey | undefined) =>
  !!st && !!x && st.year_id === x.year_id && st.department_id === x.department_id && st.stage === x.stage && st.shift === x.shift

/** سجلان للطالب نفسه في سنتين: بالترحيل، أو بحساب البوابة، أو بالرقم الجامعي، أو بالاسم نفسه إن لم يختلف رقماهما (same_student) */
export function sameStudent(a: Student, b: Student): boolean {
  const no = (s: Student) => s.student_no?.trim() || null
  if (a.promoted_from === b.id || b.promoted_from === a.id || (!!a.portal_account_id && a.portal_account_id === b.portal_account_id)) return true
  if (no(a) && no(a) === no(b)) return true
  return nameKey(a.full_name) === nameKey(b.full_name) && !(no(a) && no(b))
}

export interface KeptCheck {
  /** سجله الجديد والسابق، والمادة في كل منهما، ودرجته السابقة كما هي الآن */
  student: Student | undefined
  old: Student | undefined
  subject: Subject | undefined
  from: Subject | undefined
  grade: Grade | undefined
  /** الدرجة كما راجعها المستخدم */
  mark: number
  oldYear: string
  /** سنته السابقة أسبق من الجديدة */
  earlier: boolean
  outcome: AnnualOutcome | string | undefined
  /** اجتاز كل مواد الفصل الأول (firstTermPassed)، للمؤجل */
  firstTerm: boolean
  /** ذُكرت المادة في القائمة من قبل */
  again: boolean
  /** له فيها درجة قرار معتمدة هذه السنة */
  decided: boolean
  /** أصلها مثبت لمادة أخرى في صفه الجديد، أو اختير لها في القائمة نفسها */
  taken: boolean
  /** قائمتها مرسلة أو معتمدة ولا يملك المستخدم تعديلها */
  locked: boolean
}

/** سبب رفض تثبيت مادة (null = مقبولة). مطابق للدالة kept_rows في قاعدة البيانات */
export function keptError(x: KeptCheck, settings: CalcSettings): string | null {
  const { student, old, subject, from } = x
  if (!student || !subject || !inClass(student, subject)) return 'المادة ليست من مواد صفه الجديد'
  if (x.again) return `«${subject.name}» مكررة في القائمة`
  if (student.status !== 'active') return 'غير مستمر في السنة الجديدة'
  if (!old || !x.earlier || old.department_id !== student.department_id || old.stage !== student.stage) return 'سجله السابق ليس في المرحلة نفسها من القسم نفسه'
  if (!sameStudent(student, old)) return 'السجلان ليسا للطالب نفسه'
  if (old.status !== 'postponed' && x.outcome !== 'fail') return `ليس راسباً في ${x.oldYear}`
  if (!from || !inClass(old, from)) return `المادة المقابلة لـ «${subject.name}» ليست من مواد صفه في ${x.oldYear}`
  if (!staysKept(old, from, x.grade, x.firstTerm))
    return from.term === 1 ? `مؤجل في ${x.oldYear} ولم يجتز كل مواد الفصل الأول` : `مؤجل في ${x.oldYear}، فلا تبقى له درجة «${from.name}» من الفصل الثاني`
  const now = passedOrigin(from, x.grade, x.oldYear, settings)?.mark
  if (now == null) return `لم يجتز «${from.name}» في ${x.oldYear}`
  if (now !== x.mark) return `درجته في «${from.name}» الآن ${fmtNum(now)}، وكانت ${fmtNum(x.mark)} عند المراجعة`
  if (x.decided) return `له درجة قرار معتمدة في «${subject.name}» هذه السنة`
  if (x.taken) return `«${from.name}» مقابلة لمادة أخرى في صفه الجديد`
  if (x.locked) return `قائمة «${subject.name}» مرسلة أو معتمدة، فيثبّتها أعضاء اللجنة الامتحانية أو الإدارة`
  return null
}
