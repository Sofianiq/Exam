// بيانات تجريبية وهمية بالكامل (أسماء مولّدة عشوائياً) لعرض النظام دون خادم
import plansJson from './plans.json'
import { computeRow, cwTheoryMax, finalMaxOf } from '../lib/calc'
import type {
  GradeAppeal,
  PortalPublication,
  PortalSettings,
  Announcement,
  AcademicYear,
  AuditEntry,
  CarriedGrade,
  ClassKey,
  CurriculumItem,
  DecisionGrant,
  Department,
  Grade,
  MarkDecision,
  Profile,
  Role,
  Settings,
  Shift,
  SpecialCode,
  Student,
  Subject,
  SubjectStatus,
  Term,
} from '../lib/types'

export type DemoProfile = Profile & { password: string }

export interface DemoPortalAccount {
  login_id: string
  code: string | null
  changed: boolean
  last_login_at: string | null
  login_count: number
}

/** بوابة الطالب في الوضع التجريبي: الحسابات (حسب معرّف الطالب) وما نُشر */
export interface DemoPortal {
  settings: PortalSettings
  accounts: Record<string, DemoPortalAccount>
  publications: PortalPublication[]
  /** طلبات إعادة النظر (بدون بيانات الطالب المضمّنة) */
  appeals?: Omit<GradeAppeal, 'student'>[]
}

export interface DemoDB {
  version: number
  settings: Settings
  departments: Department[]
  years: AcademicYear[]
  profiles: DemoProfile[]
  students: Student[]
  subjects: Subject[]
  grades: Grade[]
  /** امتحانات المواد المحمل بها من سنة سابقة */
  carried: CarriedGrade[]
  /** درجات القرار: الكتب، وما أُضيف بها لكل طالب */
  decisions: MarkDecision[]
  grants: DecisionGrant[]
  audit: AuditEntry[]
  curriculum: CurriculumItem[]
  announcements: Announcement[]
  /** كم طالباً اطّلع على النسخة الأخيرة من الإعلان (لا بوابة في الوضع التجريبي) */
  views: Record<string, number>
  push?: { ready: boolean; opened: boolean; test_login: string | null; sent: Record<string, number> }
  portal: DemoPortal
  auditSeq: number
  sessionUserId: string | null
}

export const DEMO_VERSION = 17
export const DEMO_PASSWORD = '123456'

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let idCounter = 0
export function demoId(prefix = 'id'): string {
  idCounter += 1
  const rand = Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${rand}`
}

const MALE = ['احمد', 'محمد', 'علي', 'حسين', 'حسن', 'مصطفى', 'عباس', 'يوسف', 'عمر', 'كرار', 'مرتضى', 'سجاد', 'منتظر', 'حيدر', 'علاء', 'ياسر', 'مهدي', 'زيد', 'طه', 'عبد الله', 'امير', 'باقر', 'جعفر', 'ليث']
const FEMALE = ['زينب', 'فاطمة', 'مريم', 'نور', 'سارة', 'رقية', 'حوراء', 'اية', 'دعاء', 'هبة', 'رسل', 'تبارك', 'زهراء', 'بنين', 'يقين', 'اسراء', 'شهد', 'ملاك', 'غدير', 'سجى']
const FATHERS = ['كريم', 'جواد', 'كاظم', 'سعد', 'فاضل', 'جاسم', 'حميد', 'رحيم', 'عادل', 'ماجد', 'نبيل', 'قاسم', 'صالح', 'هادي', 'رعد', 'فلاح', 'نوري', 'شاكر', 'عبد الحسين', 'عبد الكريم', 'طالب', 'ستار', 'سلمان', 'خليل', 'جبار', 'ناصر', 'رزاق', 'مجيد', 'حامد', 'لطيف', 'محسن', 'عدنان']

function makeNames(rand: () => number, count: number): string[] {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)]
  const set = new Set<string>()
  while (set.size < count) {
    const first = rand() < 0.5 ? pick(MALE) : pick(FEMALE)
    set.add(`${first} ${pick(FATHERS)} ${pick(FATHERS)} ${pick(FATHERS)}`)
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'ar'))
}

interface SubjectSeed {
  name: string
  term: Term
  teachers: string[]
  theoryOnly?: boolean
  /** مادة تقويمية (وزارية): 40/60 بشرط 30 من 60 في الامتحان النهائي */
  ministerial?: boolean
  units?: number
  status: SubjectStatus
  fill: number
  note?: string
  /** حالة قائمة الدور الثاني ونسبة من أُدخلت درجاتهم من المكملين */
  r2Status?: SubjectStatus
  r2Fill?: number
  /** درجات القرار: تسلسل الطالب (من الصفر) ← عددها */
  decided?: Record<number, number>
  /** حالة السعي (افتراضياً: معتمد للقوائم المرسلة والمعتمدة، ومرفوع للمكتملة، وقيد الإدخال لغيرها) */
  cwStatus?: SubjectStatus
  cwNote?: string
}

// الخطط الدراسية الرسمية لكل الأقسام — نفس بيانات supabase/schema.sql (المصدر: scripts/plans_data.py)
type PlanRow = [stage: number, term: Term, name: string, nameEn: string, category: string, language: string, th: number, pr: number, units: number]
export const PLANS = plansJson as unknown as Record<string, PlanRow[]>
export const CHT_PLAN: PlanRow[] = PLANS.CHT

/** رمز تحقق من 16 خانة سداسية عشرية (ثابت للبيانات التجريبية لأنه مشتق من المولد ذي البذرة الثابتة) */
export function demoVerifyCode(rand: () => number = Math.random) {
  let out = ''
  for (let i = 0; i < 16; i++) out += '0123456789ABCDEF'[Math.floor(rand() * 16)]
  return out
}

export function createDemoDB(): DemoDB {
  const rand = mulberry32(20262027)
  const now = new Date()
  const iso = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60000).toISOString()

  const years: AcademicYear[] = [
    { id: 'y-2025', label: '2025-2026' },
    { id: 'y-2026', label: '2026-2027' },
  ]
  const departments: Department[] = [
    { id: 'd-ans', name: 'تقنيات التخدير', code: 'ANS', has_evening: true, stages: 4, entry_open: true, sort: 1, head_name: 'أ.م.د. فراس عبد الأمير الحلي' },
    { id: 'd-rad', name: 'تقنيات الأشعة والسونار', code: 'RAD', has_evening: true, stages: 4, entry_open: true, sort: 2, head_name: 'م.د. سعد جبار الحسني' },
    { id: 'd-den', name: 'تقنيات صناعة الأسنان', code: 'DEN', has_evening: false, stages: 4, entry_open: true, sort: 3, head_name: 'م.د. هالة عدنان القيسي' },
    { id: 'd-cht', name: 'تقنيات صحة المجتمع', code: 'CHT', has_evening: true, stages: 4, entry_open: true, sort: 4, head_name: 'أ.م.د. وسام كريم العزاوي' },
    { id: 'd-cos', name: 'تقنيات التجميل والليزر', code: 'COS', has_evening: false, stages: 4, entry_open: true, sort: 5, head_name: 'م.د. ريم ماجد الطائي' },
  ]
  const settings: Settings = {
    university_name: 'جامعة السراج الأهلية',
    college_name: 'كلية التقنيات الصحية والطبية',
    entry_open: true,
    pass_mark: 50,
    grade_scale: [
      { min: 90, label: 'امتياز' },
      { min: 80, label: 'جيد جداً' },
      { min: 70, label: 'جيد' },
      { min: 60, label: 'متوسط' },
      { min: 50, label: 'مقبول' },
      { min: 0, label: 'ضعيف' },
    ],
    idle_minutes: 60,
    hide_grades_when_closed: true,
    dean_name: 'أ.د. خالد عبد الرحمن السامرائي',
    committee_head_name: 'م.د. سارة نبيل العاني',
    current_year_id: 'y-2026',
    second_round_cap: null,
    max_failed_subjects: 2,
    second_round_deduction: 10,
  }

  const person = (id: string, username: string, full_name: string, role: Role, department_id: string | null, title: string | null): DemoProfile => ({
    id,
    username,
    full_name,
    title,
    role,
    department_id,
    extra_department_ids: [],
    active: true,
    must_change_password: false,
    created_at: iso(60 * 24 * 30),
    password: DEMO_PASSWORD,
  })
  const profiles: DemoProfile[] = [
    person('u-admin', 'admin', 'مدير النظام', 'admin', null, null),
    person('u-dean', 'dean', 'خالد عبد الرحمن السامرائي', 'dean', null, 'أ.د.'),
    person('u-vice', 'vice', 'ليث حميد الدليمي', 'assistant_dean', null, 'أ.م.د.'),
    person('u-cmt', 'committee', 'سارة نبيل العاني', 'committee', null, 'م.د.'),
    person('u-ans-h', 'ans.head', 'علي حسن الربيعي', 'head', 'd-ans', 'م.م.'),
    person('u-rad-h', 'rad.head', 'أحمد ياسين العبيدي', 'head', 'd-rad', 'م.م.'),
    person('u-den-h', 'den.head', 'مروة فاضل الجبوري', 'head', 'd-den', 'م.د.'),
    person('u-cht-h', 'cht.head', 'حسين كاظم الزبيدي', 'head', 'd-cht', 'م.م.'),
    person('u-cos-h', 'cos.head', 'نور الهدى صالح', 'head', 'd-cos', 'م.م.'),
    { ...person('u-rad1', 'rad01', 'عمار رعد الشمري', 'teacher', 'd-rad', 'م.د.'), extra_department_ids: ['d-cht'] },
    person('u-rad2', 'rad02', 'هدى سلمان الكبيسي', 'teacher', 'd-rad', 'م.م.'),
    person('u-rad3', 'rad03', 'ياسر خليل النعيمي', 'teacher', 'd-rad', 'م.م.'),
    person('u-rad4', 'rad04', 'رنا جبار الحديثي', 'teacher', 'd-rad', 'م.'),
    person('u-gen1', 'gen01', 'عبد الله ناصر الجنابي', 'teacher', null, 'د.'),
    person('u-ans1', 'ans01', 'زيد طالب الموسوي', 'teacher', 'd-ans', 'م.د.'),
    person('u-ans2', 'ans02', 'شهد مجيد التميمي', 'teacher', 'd-ans', 'م.م.'),
    person('u-cht1', 'cht01', 'منتظر عادل الخفاجي', 'teacher', 'd-cht', 'م.م.'),
  ]

  const students: Student[] = []
  const subjects: Subject[] = []
  const grades: Grade[] = []
  const audit: AuditEntry[] = []
  let auditSeq = 0
  const log = (minutesAgo: number, userId: string, action: string, deptId: string | null, summary: string, details: Record<string, unknown> | null = null) => {
    const u = profiles.find((p) => p.id === userId)
    audit.push({
      id: ++auditSeq,
      at: iso(minutesAgo),
      user_id: userId,
      user_name: u?.full_name ?? null,
      action,
      entity: 'subject',
      entity_id: null,
      department_id: deptId,
      summary,
      details,
    })
  }

  const addClass = (dept: string, stage: number, shift: Shift, count: number, subs: SubjectSeed[]) => {
    const names = makeNames(rand, count)
    const cls = names.map<Student>((full_name, i) => ({
      id: demoId('st'),
      year_id: 'y-2026',
      department_id: dept,
      stage,
      shift,
      seq: i + 1,
      full_name,
      status: 'active',
      notes: null,
      verify_code: demoVerifyCode(rand),
    }))
    students.push(...cls)
    const ability = new Map(cls.map((s) => [s.id, Math.max(30, Math.min(98, 72 + (rand() + rand() + rand() - 1.5) * 30))]))
    // طلبة على حافة النجاح ليظهر في البيانات التجريبية «المكمل» في مادة أو مادتين
    ;[4, 9, 15].forEach((i) => cls[i] && ability.set(cls[i].id, 56))

    subs.forEach((seed, idx) => {
      const coursework_max = seed.ministerial ? 40 : seed.theoryOnly ? 30 : 40
      const cw_practical_max = seed.theoryOnly || seed.ministerial ? 0 : 15
      const practical_max = seed.theoryOnly || seed.ministerial ? 0 : 25
      // السعي يرفعه التدريسي فتعتمده اللجنة، ثم يُدخل أعضاء اللجنة الامتحان النهائي
      const cwStatus: SubjectStatus = seed.cwStatus ?? (seed.status !== 'draft' ? 'approved' : seed.fill === 1 ? 'submitted' : 'draft')
      const subj: Subject = {
        id: demoId('sb'),
        year_id: 'y-2026',
        department_id: dept,
        stage,
        shift,
        term: seed.term,
        name: seed.name,
        code: null,
        units: seed.units ?? (seed.theoryOnly ? 2 : 3),
        teacher_ids: seed.teachers,
        coursework_max,
        cw_practical_max,
        practical_max,
        final_max: finalMaxOf(coursework_max, practical_max),
        status: seed.status,
        status_note: seed.note ?? null,
        submitted_at: seed.status !== 'draft' ? iso(60 * 20 + idx * 30) : null,
        submitted_by: seed.status !== 'draft' ? seed.teachers[0] ?? null : null,
        reviewed_at: seed.status === 'approved' || seed.status === 'returned' ? iso(60 * 5 + idx * 20) : null,
        reviewed_by: seed.status === 'approved' || seed.status === 'returned' ? 'u-cmt' : null,
        sort: idx + 1,
        ministerial: !!seed.ministerial,
        final_min: seed.ministerial ? 30 : null,
        r2_status: seed.r2Status ?? 'draft',
        r2_note: null,
        r2_submitted_at: seed.r2Status && seed.r2Status !== 'draft' ? iso(60 * 3) : null,
        r2_reviewed_at: seed.r2Status === 'approved' ? iso(60 * 2) : null,
        r2_reviewed_by: seed.r2Status === 'approved' ? 'u-cmt' : null,
        cw_status: cwStatus,
        cw_note: seed.cwNote ?? null,
        cw_submitted_at: cwStatus !== 'draft' ? iso(60 * 30 + idx * 30) : null,
        cw_submitted_by: cwStatus !== 'draft' ? (seed.teachers[0] ?? null) : null,
        cw_reviewed_at: cwStatus === 'approved' || cwStatus === 'returned' ? iso(60 * 25 + idx * 20) : null,
        cw_reviewed_by: cwStatus === 'approved' ? 'u-cmt' : cwStatus === 'returned' ? 'u-admin' : null,
      }
      subjects.push(subj)
      const filled = Math.round(cls.length * seed.fill)
      cls.slice(0, filled).forEach((st, i) => {
        const a = (ability.get(st.id) ?? 70) / 100
        const v = (max: number) => (max > 0 ? Math.max(0, Math.min(max, Math.round(max * (a + (rand() - 0.5) * 0.25)))) : null)
        let special: SpecialCode | null = null
        // من له دور ثانٍ غاب بعذر (مؤجل)؛ والغائب بلا عذر راسب في الدور الأول ولا دور ثانياً له (تعليمات 11 لسنة 2026)
        if (seed.fill === 1 && i === 7 && idx % 2 === 0) special = seed.r2Fill == null ? 'absent' : 'postponed'
        if (seed.fill === 1 && i === 15 && idx === 1) special = 'banned'
        const g: Grade = {
          subject_id: subj.id,
          student_id: st.id,
          cw_theory: v(cwTheoryMax(subj)),
          cw_practical: v(subj.cw_practical_max),
          final_practical: special ? null : v(subj.practical_max),
          final_theory: special ? null : v(subj.final_max),
          special,
          note: null,
          r2_final_practical: null,
          r2_final_theory: null,
          r2_special: null,
          updated_at: iso(60 * 24 + i),
          updated_by: seed.teachers[0] ?? null,
          cw_updated_at: iso(60 * 24 + i),
        }
        // درجات القرار: طالب دون درجة النجاح بدرجات قليلة أكملها القرار إلى 50
        const decision = seed.decided?.[i]
        if (decision) {
          Object.assign(g, seed.theoryOnly ? { cw_theory: 15, final_theory: 35 - decision } : { cw_theory: 13, cw_practical: 8, final_practical: 11, final_theory: 18 - decision }, { decision })
        }
        // السعي ما زال بيد التدريسي: لم يُدخل أعضاء اللجنة الامتحان النهائي بعد (تُسحب القيم بعد توليدها ليبقى تسلسل البيانات ثابتاً)
        if (cwStatus === 'draft' || cwStatus === 'returned') {
          g.final_practical = null
          g.final_theory = null
          g.special = null
        }
        // الدور الثاني للمكملين (السعي ثابت، أداء أفضل قليلاً في الامتحان الثاني)
        if (seed.r2Fill && computeRow(subj, g, settings).needsR2 && rand() < seed.r2Fill) {
          const b = Math.min(0.95, a + 0.2)
          const r2 = (max: number) => (max > 0 ? Math.max(0, Math.min(max, Math.round(max * (b + (rand() - 0.5) * 0.2)))) : null)
          g.r2_final_practical = r2(subj.practical_max)
          g.r2_final_theory = r2(subj.final_max)
        }
        grades.push(g)
      })
      if (seed.status !== 'draft') log(60 * 20 + idx * 30, seed.teachers[0] ?? 'u-rad-h', 'subject.submitted', dept, `${seed.name} — إرسال إلى اللجنة`)
      if (seed.status === 'approved') log(60 * 5 + idx * 20, 'u-cmt', 'subject.approved', dept, `${seed.name} — اعتماد`)
      if (seed.status === 'returned') log(60 * 5 + idx * 20, 'u-cmt', 'subject.returned', dept, `${seed.name} — إعادة للتعديل`, { note: seed.note })
    })
  }

  addClass('d-rad', 2, 'morning', 30, [
    { name: 'الفيزياء الشعاعية', term: 1, teachers: ['u-rad1'], status: 'approved', fill: 1 },
    { name: 'التشريح الشعاعي للصدر والبطن', term: 1, teachers: ['u-rad2'], status: 'approved', fill: 1 },
    { name: 'تقنيات التصوير الشعاعي للأطراف السفلى', term: 1, teachers: ['u-rad1'], status: 'submitted', fill: 1 },
    { name: 'أجهزة الأشعة التقليدية', term: 1, teachers: ['u-rad2'], status: 'returned', fill: 1, note: 'يرجى مراجعة درجات العملي النهائي للطلبة من 10 إلى 15' },
    {
      name: 'حقوق الإنسان والديمقراطية',
      term: 1,
      teachers: ['u-gen1'],
      theoryOnly: true,
      status: 'draft',
      fill: 0.6,
      cwStatus: 'returned',
      cwNote: 'أُعيد فتح السعي لإكمال درجات بقية الطلبة ثم إعادة رفعه',
    },
    { name: 'اللغة الإنجليزية', term: 1, teachers: ['u-gen1'], theoryOnly: true, status: 'draft', fill: 0 },
    { name: 'التشريح الشعاعي للرأس والأطراف العليا', term: 2, teachers: ['u-rad1'], status: 'draft', fill: 0 },
    { name: 'تقنيات التصوير الشعاعي للأطراف العليا', term: 2, teachers: ['u-rad2'], status: 'draft', fill: 0 },
    { name: 'فحوصات شعاعية للجهاز الصفراوي والتناسلي', term: 2, teachers: ['u-rad1'], status: 'draft', fill: 0 },
    { name: 'فيزياء التصوير المحوسب', term: 2, teachers: ['u-rad3', 'u-rad4'], status: 'draft', fill: 0 },
    { name: 'اللغة العربية', term: 2, teachers: ['u-gen1'], theoryOnly: true, status: 'draft', fill: 0 },
  ])
  addClass('d-ans', 1, 'morning', 26, [
    { name: 'مبادئ التخدير', term: 1, teachers: ['u-ans1'], status: 'approved', fill: 1 },
    { name: 'التشريح البشري', term: 1, teachers: ['u-ans2'], status: 'submitted', fill: 1 },
    { name: 'الكيمياء الحياتية', term: 1, teachers: ['u-ans2'], status: 'draft', fill: 0.5 },
    { name: 'علم الحاسوب', term: 1, teachers: ['u-ans1'], status: 'draft', fill: 0 },
    { name: 'اللغة العربية', term: 1, teachers: ['u-gen1'], theoryOnly: true, status: 'draft', fill: 1 },
  ])
  // قسم صحة المجتمع — المرحلة الثانية: مواد الخطة الدراسية الرسمية، الفصل الأول معتمد مع دور ثانٍ
  // «إحصاء طبي حياتي» يدرّسها تدريسي من قسم الأشعة (تدريسي في أكثر من قسم)
  const chtTeacher = (name: string) => (/اللغة|البعث|الحاسوب|حقوق/.test(name) ? ['u-gen1'] : name === 'إحصاء طبي حياتي' ? ['u-rad1'] : ['u-cht1'])
  addClass(
    'd-cht',
    2,
    'morning',
    24,
    CHT_PLAN.filter(([stage]) => stage === 2).map<SubjectSeed>(([, term, name, , , , , pr, units], i) => ({
      name,
      term,
      units,
      theoryOnly: pr === 0,
      // للعرض فقط: مادة تقويمية (وزارية) في البيانات التجريبية
      ministerial: name.startsWith('علم الوبائيات'),
      teachers: chtTeacher(name),
      status: term === 1 ? 'approved' : 'draft',
      fill: term === 1 ? 1 : 0,
      r2Status: term === 1 ? (i < 4 ? 'approved' : 'draft') : undefined,
      r2Fill: term === 1 ? (i < 4 ? 1 : 0) : undefined,
      // رقم المادة ← تسلسل الطالب من الصفر: درجات القرار
      decided: term === 1 ? ({ 1: { 6: 2 }, 4: { 4: 5 }, 6: { 19: 1 } } as Record<number, Record<number, number>>)[i] : undefined,
    })),
  )

  const curriculum: CurriculumItem[] = departments.flatMap((d) => {
    const sort = new Map<string, number>()
    return (PLANS[d.code ?? ''] ?? []).map(([stage, term, name, name_en, category, language, th, pr, units], i) => {
      const k = `${stage}-${term}`
      sort.set(k, (sort.get(k) ?? 0) + 1)
      return {
        id: `cur-${d.code}-${i + 1}`,
        department_id: d.id,
        stage,
        term,
        sort: sort.get(k)!,
        name,
        name_en,
        category,
        language,
        theory_hours: th,
        practical_hours: pr,
        units,
        ministerial: false,
      }
    })
  })

  const announcements: Announcement[] = [
    {
      id: 'an-1',
      title: 'موعد تسليم درجات السعي الفصلي',
      body: 'يرجى من السادة التدريسيين إكمال إدخال درجات السعي الفصلي وإرسال القوائم إلى اللجنة الامتحانية قبل نهاية الأسبوع الحالي، إذ سيُغلق الإدخال بعدها.',
      level: 'important',
      department_id: null,
      audience: 'all',
      pinned: true,
      expires_at: null,
      created_by: 'u-dean',
      created_by_name: 'أ.د. خالد عبد الرحمن السامرائي',
      created_at: iso(60 * 6),
      updated_at: iso(60 * 6),
    },
    {
      id: 'an-2',
      title: 'اجتماع اللجنة الامتحانية لقسم صحة المجتمع',
      body: 'يُعقد اجتماع لتدريسيي القسم يوم الأحد الساعة العاشرة صباحاً في قاعة القسم لمناقشة نتائج الفصل الأول.',
      level: 'info',
      department_id: 'd-cht',
      audience: 'teachers',
      pinned: false,
      expires_at: null,
      created_by: 'u-cht-h',
      created_by_name: 'م.م. حسين كاظم الزبيدي',
      created_at: iso(60 * 2),
      updated_at: iso(60 * 2),
    },
    {
      id: 'an-3',
      title: 'استلام هويات الطلبة',
      body: 'تُسلَّم الهويات الجديدة في شعبة التسجيل خلال أوقات الدوام الرسمي.\n\nالمستمسكات المطلوبة\n• الهوية القديمة\n• صورة شخصية حديثة عدد 2',
      level: 'important',
      department_id: null,
      audience: 'students',
      pinned: false,
      expires_at: null,
      kind: 'general',
      stages: [1],
      shift: null,
      publish_at: null,
      link_url: null,
      link_label: null,
      schedule: null,
      revision: 1,
      revised_at: null,
      created_by: 'u-dean',
      created_by_name: 'أ.د. خالد عبد الرحمن السامرائي',
      created_at: iso(60 * 30),
      updated_at: iso(60 * 30),
    },
  ]

  // طلبات إعادة نظر تجريبية (أسماء وهمية) لتظهر صفحة «طلبات إعادة النظر» بمحتوى
  const appeals: NonNullable<DemoPortal['appeals']> = []
  const apSubjects = subjects.filter((x) => x.department_id === 'd-cht' && x.status === 'approved')
  const apSample: { status: GradeAppeal['status']; reason: string; response: string | null; ago: number }[] = [
    { status: 'pending', reason: 'أعتقد أن درجة الامتحان النهائي أقل من المتوقع، أرجو مراجعة ورقة الإجابة وجمع الدرجات.', response: null, ago: 60 * 3 },
    { status: 'reviewing', reason: 'درجة السعي العملي لا تتضمن تقرير المختبر الذي سلّمته في موعده.', response: 'أُحيل الطلب إلى مدرّس المادة للتحقق من سجل التقارير.', ago: 60 * 26 },
    { status: 'rejected', reason: 'أطلب إعادة جمع درجات الأسئلة في الامتحان النهائي.', response: 'رُوجعت ورقة الإجابة وتبيّن أن الجمع صحيح ولا تغيير في الدرجة.', ago: 60 * 50 },
  ]
  apSample.forEach((x, i) => {
    const sub = apSubjects[i % Math.max(1, apSubjects.length)]
    const st = sub && students.find((t) => t.department_id === sub.department_id && t.stage === sub.stage && t.shift === sub.shift && t.seq === 3 + i * 5)
    if (!sub || !st) return
    const final = x.status === 'accepted' || x.status === 'rejected'
    appeals.push({
      id: demoId('ap'),
      student_id: st.id,
      term: sub.term as 1 | 2,
      kind: i === 1 ? 'coursework' : 'results',
      subject_name: sub.name,
      reason: x.reason,
      status: x.status,
      response: x.response,
      created_at: iso(x.ago),
      updated_at: iso(x.status === 'pending' ? x.ago : x.ago - 60),
      handled_by: x.status === 'pending' ? null : 'u-cmt',
      handled_by_name: x.status === 'pending' ? null : profiles.find((p) => p.id === 'u-cmt')?.full_name ?? null,
      handled_at: final ? iso(x.ago - 60) : null,
    })
  })

  const carried = addPreviousYear({ students, subjects, grades, iso })
  addCriticalClass({ students, subjects, grades, iso })
  addRepeaters({ students, subjects, grades, iso })

  // قرار سابق استُخدمت منه درجات واعتُمدت: كل درجة قرار في البيانات لها كتابها
  const decisions: MarkDecision[] = [
    {
      id: 'dec-1', year_id: 'y-2026', marks: 5, basis: 'student', round: 1, scope: 'all', stages: null, only_change: false, adds_to: null,
      authority: 'وزارة التعليم العالي والبحث العلمي', letter_no: 'ت م 3/7812', letter_date: '2026-12-10', council_ref: 'المحضر 9 في 2026/12/13', notes: 'خمس درجات لمعالجة الحالات الحرجة في الدور الأول.',
      created_at: iso(60 * 30), created_by_name: 'سارة نبيل العاني', updated_at: iso(60 * 30), updated_by_name: 'سارة نبيل العاني',
    },
  ]
  const grants = grades
    .filter((g) => g.decision)
    .map<DecisionGrant>((g) => ({
      decision_id: 'dec-1', subject_id: g.subject_id, student_id: g.student_id, round: 1, marks: g.decision!, before: 50 - g.decision!, after: 50,
      created_at: iso(60 * 28), created_by_name: 'سارة نبيل العاني', approved_at: iso(60 * 6), approved_by_name: 'خالد عبد الرحمن السامرائي',
    }))

  audit.sort((a, b) => a.at.localeCompare(b.at))
  audit.forEach((a, i) => (a.id = i + 1))

  return {
    version: DEMO_VERSION,
    settings,
    departments,
    years,
    profiles,
    students,
    subjects,
    grades,
    carried,
    decisions,
    grants,
    audit,
    curriculum,
    announcements,
    views: { 'an-3': 31 },
    portal: {
      settings: { enabled: true, portal_url: null, exam_url: null, notice: null, appeals_open: true, appeals_note: 'تُقبل الطلبات خلال أسبوع من إعلان النتائج.' },
      accounts: {},
      publications: [],
      appeals,
    },
    auditSeq: audit.length,
    sessionUserId: null,
  }
}

/**
 * السنة السابقة (2025-2026) لطلبة المرحلة الثانية في صحة المجتمع حين كانوا في الأولى: مكتملة ومعتمدة، وفيها محملون بمواد
 * يؤدون امتحانها هذه السنة. ومعها صف مسائي لم يُسجَّل طلبته في السنة الحالية بعد، لصفحة «ترحيل الطلبة».
 * لها مولّد أرقام مستقل فلا تتغير بيانات السنة الحالية.
 */
function addPreviousYear({ students, subjects, grades, iso }: Pick<DemoDB, 'students' | 'subjects' | 'grades'> & { iso: (minutesAgo: number) => string }): CarriedGrade[] {
  const rand = mulberry32(20252026)
  const key = { year_id: 'y-2025', department_id: 'd-cht', stage: 1, shift: 'morning' as const }
  const old = iso(60 * 24 * 160)
  const cls = students
    .filter((x) => x.department_id === 'd-cht' && x.stage === 2)
    .slice(0, 18)
    .map<Student>((x) => ({ ...key, id: `st-prev-${x.seq}`, seq: x.seq, full_name: x.full_name, status: 'active', gender: FEMALE.includes(x.full_name.split(' ')[0]) ? 'female' : 'male', notes: null, verify_code: demoVerifyCode(rand) }))
  students.push(...cls)
  /** ترتيب الطالب ← عدد المواد التي لم يجتزها */
  const failing: Record<number, number> = { 2: 1, 6: 2, 11: 1, 14: 4 }
  const subjectsOf = (k: ClassKey, prefix: string) => CHT_PLAN.filter(([stage]) => stage === 1).map<Subject>(([, term, name, , , , , pr, units], i) => {
    const practical_max = pr > 0 ? 25 : 0
    const coursework_max = pr > 0 ? 40 : 30
    return {
      ...k, id: `${prefix}-${i + 1}`, term, name, code: null, units, teacher_ids: [], sort: i + 1, ministerial: false, final_min: null,
      coursework_max, cw_practical_max: pr > 0 ? 15 : 0, practical_max, final_max: finalMaxOf(coursework_max, practical_max),
      status: 'approved', status_note: null, submitted_at: old, submitted_by: null, reviewed_at: old, reviewed_by: 'u-cmt',
      r2_status: 'approved', r2_note: null, r2_submitted_at: old, r2_reviewed_at: old, r2_reviewed_by: 'u-cmt',
      cw_status: 'approved', cw_note: null, cw_submitted_at: old, cw_submitted_by: null, cw_reviewed_at: old, cw_reviewed_by: 'u-cmt',
    }
  })
  const values = (s: Subject, ratio: number) => {
    const v = (max: number) => (max > 0 ? Math.round(max * ratio) : null)
    return { cw_theory: v(cwTheoryMax(s)), cw_practical: v(s.cw_practical_max), final_practical: v(s.practical_max), final_theory: v(s.final_max) }
  }
  const mark = (list: Student[], subs: Subject[], failing: Record<number, number>) => {
    subjects.push(...subs)
    list.forEach((st, i) => {
      const ability = 0.6 + rand() * 0.32
      subs.forEach((s, j) => {
        const failed = j < (failing[i] ?? 0)
        const v = values(s, failed ? 0.32 + j * 0.03 : ability + (rand() - 0.5) * 0.12)
        if (st.status !== 'active') return
        grades.push({
          subject_id: s.id, student_id: st.id, ...v, special: null, note: null,
          r2_final_practical: failed && v.final_practical != null ? v.final_practical + 1 : null, r2_final_theory: failed ? v.final_theory! + 2 : null, r2_special: null,
          updated_at: old, updated_by: null, cw_updated_at: old,
        })
      })
    })
  }
  const subs = subjectsOf(key, 'sb-prev')
  mark(cls, subs, failing)

  // الصف المسائي: ناجحون ومحملان وراسب، ومن ينتظر قرار المستخدم (غائب عن الفصل الثاني، ومؤجل، ومن في السنة الحالية اسم قريب من اسمه)، ومنسحب
  const evening = { ...key, shift: 'evening' as const }
  // اسمه الثلاثي هنا رباعي في السنة الحالية (لغير من في الصف الصباحي أعلاه)
  const near = students.filter((x) => x.department_id === 'd-cht' && x.stage === 2).slice(cls.length).map((x) => x.full_name.split(' ')).find((x) => x.length === 4)!.slice(0, 3).join(' ')
  const late = [...makeNames(rand, 13), near].map<Student>((full_name, i) => ({
    ...evening, id: `st-prev-e${i + 1}`, seq: i + 1, full_name, status: i === 9 ? 'postponed' : i === 11 ? 'withdrawn' : 'active',
    gender: FEMALE.includes(full_name.split(' ')[0]) ? 'female' : 'male', notes: null, verify_code: demoVerifyCode(rand),
  }))
  students.push(...late)
  const lateSubs = subjectsOf(evening, 'sb-prev-e')
  mark(late, lateSubs, { 2: 1, 5: 2, 7: 5 })
  const secondTerm = new Set(lateSubs.filter((x) => x.term === 2).map((x) => x.id))
  for (const g of grades) {
    if (g.student_id !== late[8].id || !secondTerm.has(g.subject_id)) continue
    Object.assign(g, { cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: 'absent', r2_special: 'absent' })
  }
  const exam = (i: number, j: number, ratio: number, approved_round: 0 | 1): CarriedGrade => ({
    subject_id: subs[j].id, student_id: cls[i].id, exam_year_id: 'y-2026', ...values(subs[j], ratio), special: null,
    r2_final_practical: null, r2_final_theory: null, r2_special: null, note: null, approved_round, updated_at: iso(60 * 8), updated_by_name: 'م.م. حسين كاظم الزبيدي',
    approved_at: approved_round ? iso(60 * 4) : null, approved_by_name: approved_round ? 'م.د. سارة نبيل العاني' : null,
  })
  // حالات مختلفة للعرض: اجتاز واعتُمدت درجته، ومُدخل بانتظار الاعتماد (ومادته الثانية لم تُدخل)، ولم يجتز فينتظر الدور الثاني
  return [exam(2, 0, 0.68, 1), exam(6, 0, 0.61, 0), exam(11, 0, 0.4, 1)]
}

/**
 * صف اكتمل دوره الأول للفصلين واعتُمد (صناعة الأسنان، المرحلة الأولى)، وفيه حالات حرجة تظهر في صفحة «درجات القرار».
 * له مولّد أرقام مستقل فلا تتغير بقية البيانات.
 */
function addCriticalClass({ students, subjects, grades, iso }: Pick<DemoDB, 'students' | 'subjects' | 'grades'> & { iso: (minutesAgo: number) => string }) {
  const rand = mulberry32(20261225)
  const key = { year_id: 'y-2026', department_id: 'd-den', stage: 1, shift: 'morning' as const }
  const at = iso(60 * 9)
  const cls = makeNames(rand, 20).map<Student>((full_name, i) => ({ ...key, id: `st-den-${i + 1}`, seq: i + 1, full_name, status: 'active', gender: FEMALE.includes(full_name.split(' ')[0]) ? 'female' : 'male', notes: null, verify_code: demoVerifyCode(rand) }))
  students.push(...cls)
  const plan = PLANS.DEN.filter(([stage]) => stage === 1)
  // للعرض فقط: مادة تقويمية (وزارية) في كل فصل
  const ministerial = new Set([1, plan.findIndex(([, term]) => term === 2) + 1])
  const subs = plan.map<Subject>(([, term, name, , , , , pr, units], i) => {
    const min = ministerial.has(i)
    const coursework_max = min || pr > 0 ? 40 : 30
    const practical_max = !min && pr > 0 ? 25 : 0
    return {
      ...key, id: `sb-den-${i + 1}`, term, name, code: null, units, teacher_ids: ['u-den-h'], sort: i + 1, ministerial: min, final_min: min ? 30 : null,
      coursework_max, cw_practical_max: practical_max ? 15 : 0, practical_max, final_max: finalMaxOf(coursework_max, practical_max),
      status: 'approved', status_note: null, submitted_at: at, submitted_by: 'u-den-h', reviewed_at: at, reviewed_by: 'u-cmt',
      r2_status: 'draft', r2_note: null, r2_submitted_at: null, r2_reviewed_at: null, r2_reviewed_by: null,
      cw_status: 'approved', cw_note: null, cw_submitted_at: at, cw_submitted_by: 'u-den-h', cw_reviewed_at: at, cw_reviewed_by: 'u-cmt',
    }
  })
  subjects.push(...subs)
  // ترتيب الطالب ← ترتيب المادة ← مجموعها (الباقي ناجح). الثالث هو مثال القواعد: 47 و48 و48 ← 7 من 10
  const half = Math.ceil(subs.length / 2)
  const critical: Record<number, Record<number, number>> = {
    2: { 2: 47, 4: 48, [half]: 48 },
    5: { 3: 45 },
    6: { 0: 49, 5: 46, 8: 47, 10: 38 },
    8: { 6: 41 },
    11: { 1: 49, 4: 48 },
    13: Object.fromEntries(subs.map((_, i) => [i, i < half + 2 ? (i < 2 ? 48 : 31 + (i % 5)) : 63])),
    16: { 7: 49, 9: 49, 11: 48 },
    18: { 3: 36, 9: 48 },
  }
  const absent = 15
  cls.forEach((st, i) => {
    const ability = 60 + rand() * 32
    subs.forEach((s, j) => {
      const usual = Math.max(52, Math.min(97, Math.round(ability + (rand() - 0.5) * 12)))
      const want = critical[i]?.[j] ?? usual
      const special: SpecialCode | null = i === absent && j === 4 ? 'absent' : null
      const cwMax = s.coursework_max
      // الوزارية الحرجة: امتحانها دون 30 فلا يشملها القرار
      const cw = s.ministerial && want < 50 ? (i === 11 ? 20 : 18) : Math.min(cwMax, Math.round(want * (cwMax / 100)))
      const exam = want - cw
      const practical = s.practical_max ? Math.min(s.practical_max, Math.round(exam * (s.practical_max / (100 - cwMax)))) : null
      const cwPractical = s.cw_practical_max ? Math.round(cw * (s.cw_practical_max / cwMax)) : null
      grades.push({
        subject_id: s.id, student_id: st.id, cw_theory: cw - (cwPractical ?? 0), cw_practical: cwPractical, final_practical: special ? null : practical, final_theory: special ? null : exam - (practical ?? 0),
        special, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: at, updated_by: 'u-den-h', cw_updated_at: at,
      })
    })
  })
}

/**
 * راسبان من التخدير المسائي (المرحلة الأولى، 2025-2026) يعيدان السنة في صفهما الجديد، لبطاقة «المعيدون» في صفحة «ترحيل الطلبة»:
 * الأول ينتظر تثبيت مواده المستوفاة وأُدخل له سعي في إحداها، والثاني ثُبّتت مواده. ومادة تغيّر اسمها بين السنتين يحدد المستخدم مقابلها.
 * ومعهما عائد من تأجيل الفصل الثاني، اجتاز الفصل الأول كله قبل تأجيله (CLAUDE.md القسم 3-و).
 * لها مولّد أرقام مستقل فلا تتغير بقية البيانات.
 */
function addRepeaters({ students, subjects, grades, iso }: Pick<DemoDB, 'students' | 'subjects' | 'grades'> & { iso: (minutesAgo: number) => string }) {
  const rand = mulberry32(20261231)
  const old = iso(60 * 24 * 150)
  const now = iso(60 * 7)
  const at = (year_id: string, stage: number) => ({ year_id, department_id: 'd-ans', stage, shift: 'evening' as const })
  const classOf = (k: ClassKey, prefix: string, names: string[]) => {
    const list = names.map<Student>((full_name, i) => ({ ...k, id: `${prefix}-${i + 1}`, seq: i + 1, full_name, status: 'active', gender: FEMALE.includes(full_name.split(' ')[0]) ? 'female' : 'male', notes: null, verify_code: demoVerifyCode(rand) }))
    students.push(...list)
    return list
  }
  const subjectsOf = (k: ClassKey, prefix: string, done: boolean) => {
    const list = PLANS.ANS.filter(([stage]) => stage === k.stage).map<Subject>(([, term, name, , , , , pr, units], i) => {
      const practical_max = pr > 0 ? 25 : 0
      const coursework_max = pr > 0 ? 40 : 30
      const reviewed = done ? { reviewed_at: old, reviewed_by: 'u-cmt' } : { reviewed_at: null, reviewed_by: null }
      return {
        ...k, id: `${prefix}-${i + 1}`, term, name, code: null, units, teacher_ids: done ? [] : [i % 2 ? 'u-ans2' : 'u-ans1'], sort: i + 1, ministerial: false, final_min: null,
        coursework_max, cw_practical_max: pr > 0 ? 15 : 0, practical_max, final_max: finalMaxOf(coursework_max, practical_max),
        status: done ? 'approved' : 'draft', status_note: null, submitted_at: done ? old : null, submitted_by: null, ...reviewed,
        r2_status: done ? 'approved' : 'draft', r2_note: null, r2_submitted_at: done ? old : null, r2_reviewed_at: done ? old : null, r2_reviewed_by: done ? 'u-cmt' : null,
        cw_status: done ? 'approved' : 'draft', cw_note: null, cw_submitted_at: done ? old : null, cw_submitted_by: null, cw_reviewed_at: done ? old : null, cw_reviewed_by: done ? 'u-cmt' : null,
      }
    })
    subjects.push(...list)
    return list
  }
  const before = classOf(at('y-2025', 1), 'st-ans-old', makeNames(rand, 8))
  const past = subjectsOf(at('y-2025', 1), 'sb-ans-old', true)
  // ترتيب الطالب ← المواد التي رسب فيها؛ وأول مادة للأول اجتازها في الدور الثاني
  const failed: Record<number, number[]> = { 2: [1, 3, 11, 12], 5: [2, 9, 13] }
  before.forEach((st, i) => {
    const ability = 0.62 + rand() * 0.28
    past.forEach((s, j) => {
      const lost = failed[i]?.includes(j)
      const second = i === 2 && j === 0
      const v = (max: number, ratio: number) => (max > 0 ? Math.round(max * ratio) : null)
      const ratio = lost ? 0.34 + (j % 3) * 0.03 : second ? 0.44 : ability + (rand() - 0.5) * 0.12
      const again = lost ? ratio + 0.04 : 0.72
      grades.push({
        subject_id: s.id, student_id: st.id, cw_theory: v(cwTheoryMax(s), ratio), cw_practical: v(s.cw_practical_max, ratio), final_practical: v(s.practical_max, ratio), final_theory: v(s.final_max, ratio),
        special: null, note: null, r2_final_practical: lost || second ? v(s.practical_max, again) : null, r2_final_theory: lost || second ? v(s.final_max, again) : null, r2_special: null,
        updated_at: old, updated_by: null, cw_updated_at: old,
      })
    })
  })
  const [first, other] = [before[2], before[5]]
  const back = mulberry32(20261232)
  const [awayName] = makeNames(back, 1)
  const away: Student = { ...at('y-2025', 1), id: 'st-ans-old-9', seq: 9, full_name: awayName, status: 'postponed', gender: FEMALE.includes(awayName.split(' ')[0]) ? 'female' : 'male', notes: null, verify_code: demoVerifyCode(back) }
  students.push(away)
  for (const s of past.filter((x) => x.term === 1)) {
    const v = (max: number) => (max > 0 ? Math.round(max * (0.66 + back() * 0.2)) : null)
    grades.push({
      subject_id: s.id, student_id: away.id, cw_theory: v(cwTheoryMax(s)), cw_practical: v(s.cw_practical_max), final_practical: v(s.practical_max), final_theory: v(s.final_max),
      special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: old, updated_by: null, cw_updated_at: old,
    })
  }
  classOf(at('y-2026', 2), 'st-ans2', before.filter((x) => x !== first && x !== other).map((x) => x.full_name))
  subjectsOf(at('y-2026', 2), 'sb-ans2', false)
  const today = classOf(at('y-2026', 1), 'st-ans1', [first.full_name, other.full_name, away.full_name, ...makeNames(rand, 9)].sort((a, b) => a.localeCompare(b, 'ar')))
  const subs = subjectsOf(at('y-2026', 1), 'sb-ans1', false)
  subs[5].name = 'أساسيات الحاسوب'
  const mark = (s: Subject, st: Student, v: Partial<Grade>) =>
    grades.push({
      subject_id: s.id, student_id: st.id, cw_theory: null, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null,
      r2_final_practical: null, r2_final_theory: null, r2_special: null, updated_at: now, updated_by: 'u-ans1', cw_updated_at: now, ...v,
    })
  const settled = today.find((x) => x.full_name === other.full_name)!
  past.forEach((p, j) => {
    if (j === 5 || failed[5].includes(j)) return
    const g = grades.find((x) => x.subject_id === p.id && x.student_id === other.id)!
    mark(subs[j], settled, { final_override: g.cw_theory! + (g.cw_practical ?? 0) + (g.final_practical ?? 0) + g.final_theory!, kept_year: '2025-2026', kept_subject_id: p.id, kept_student_id: other.id })
  })
  // سعي مادة واحدة بدأ إدخاله قبل التثبيت، ومعه المعيد الأول وهو مستوفٍ لها
  today.filter((x) => x !== settled).slice(0, 6).concat(today.filter((x) => x.full_name === first.full_name)).filter((x, i, all) => all.indexOf(x) === i)
    .forEach((st) => mark(subs[4], st, { cw_theory: 14 + Math.floor(rand() * 11), cw_practical: 8 + Math.floor(rand() * 7) }))
}

export const DEMO_ACCOUNTS: { username: string; role: Role; hint: string }[] = [
  { username: 'admin', role: 'admin', hint: 'كل الصلاحيات' },
  { username: 'dean', role: 'dean', hint: 'كل الأقسام' },
  { username: 'vice', role: 'assistant_dean', hint: 'فتح وغلق الإدخال' },
  { username: 'committee', role: 'committee', hint: 'تدقيق واعتماد' },
  { username: 'cht.head', role: 'head', hint: 'قسم صحة المجتمع' },
  { username: 'rad01', role: 'teacher', hint: 'إدخال درجات مواده' },
]
