// تنفيذ تجريبي يعمل بالكامل داخل المتصفح (localStorage) ويطبق نفس قواعد قاعدة البيانات
import { REGULATION_FROM, annualOutcome, computeRow, cwTheoryMax, finalMaxOf, round2, summarizeStudent, withRound1Rules } from '../lib/calc'
import { barredFromRound2 } from '../lib/round1'
import { APPEAL_STATUS_LABEL, OUTCOME_LABEL, SHIFT_LABEL } from '../lib/labels'
import { arabicPattern, cleanName, normalizeArabic, toLatinDigits } from '../lib/parse'
import { MIN_PASSWORD, USERNAME_RE, passwordTooShort } from '../lib/password'
import {
  CARRIED_APPROVE_BLOCK,
  DECISION_APPROVE_BLOCK,
  DECISION_PREPARE_BLOCK,
  canApproveDecisions,
  canPrepareDecisions,
  canApproveCarried,
  canEditSettings,
  canManageDepartment,
  canManageRole,
  canManageUser,
  canReview,
  canSeeDepartment,
  canViewAll,
  canWriteSubject,
  canReopenCoursework,
  carriedEditBlock,
  courseworkEditBlock,
  gradeEditBlock,
  gradeEditBlockR2,
  isSuper,
  isTeacherOnly,
  gradesHiddenFor,
  subjectLocks,
  belongsTo,
} from '../lib/perm'
import { audienceOf, cleanSessions } from '../lib/announcementForm'
import { INPUT_KEYS, TEACHER_KEYS, courseworkComplete } from '../lib/coursework'
import { isDate, scheduleLines } from '../lib/schedule'
import type {
  AppealStatus,
  GradeAppeal,
  PortalCard,
  PortalHistoryReport,
  PortalKind,
  PortalOverview,
  PortalPublishPayload,
  PortalSettings,
  PortalTerm,
  PortalChange,
  VerifiedResult,
  Announcement,
  AnnouncementClass,
  AnnouncementInput,
  AnnouncementReach,
  PushOverview,
  AcademicYear,
  AccountInput,
  AccountUpdate,
  AuditEntry,
  AuditFilter,
  CarriedGrade,
  CarriedKey,
  CarriedValues,
  ClassKey,
  CurriculumInput,
  CurriculumItem,
  DecisionBook,
  DecisionGrant,
  DecisionInput,
  Department,
  Grade,
  GradeInputKey,
  GradeRowInput,
  GrantInput,
  GrantKey,
  KeptKey,
  KeptRow,
  MarkDecision,
  Profile,
  PromotionRow,
  RepeaterAlert,
  Round,
  Settings,
  Student,
  Subject,
  SubjectInput,
  SubjectProgress,
  SubjectStatus,
  Term,
  YearCarried,
} from '../lib/types'
import { attachCarried, carriedAtYearEnd, carriedKey, carriedResult, carriedValues, approvedCarried, latestApproved, nextCarried, officialGrade, sameCarried } from '../lib/carried'
import { chainOf, grantError } from '../lib/decisions'
import { KEPT_WORD, firstTermPassed, keptError, matchSubjects, passedOrigin, sameStudent, staysKept } from '../lib/kept'
import { teacherStudent } from '../lib/students'
import { withoutMarks, type MarkedSubject } from '../lib/verified'
import { AppError, SCHEMA_VERSION, type Backend, type StudentDetails, type StudentPatch, type SubjectFilter } from './backend'
import { createDemoDB, DEMO_VERSION, demoId, demoVerifyCode, type DemoDB, type DemoProfile } from './demoSeed'

const KEY = 'exam.demo.db'
const clone = <T,>(v: T): T => structuredClone(v)
/** تفاصيل العملية بلا حقول فارغة، كما يكتبها write_audit في قاعدة البيانات (jsonb_strip_nulls) */
const withoutEmpty = <T,>(v: T): T =>
  Array.isArray(v)
    ? (v.map(withoutEmpty) as T)
    : v && typeof v === 'object'
      ? (Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (x == null ? [] : [[k, withoutEmpty(x)]]))) as T)
      : v
// تأخير بسيط يحاكي الخادم في المتصفح؛ بلا أثر في الاختبارات الآلية
const LATENCY = import.meta.env.MODE !== 'test'
const wait = (ms = 40) => (LATENCY ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve())
const sameClass = (a: ClassKey, b: ClassKey) =>
  a.year_id === b.year_id && a.department_id === b.department_id && a.stage === b.stage && a.shift === b.shift
const hasValues = (g: Grade) =>
  g.cw_theory != null || g.cw_practical != null || g.final_practical != null || g.final_theory != null || g.special != null
const fail = (msg: string): never => {
  throw new AppError(msg)
}

export class DemoBackend implements Backend {
  readonly mode = 'demo' as const
  private db: DemoDB
  private authListeners = new Set<() => void>()

  constructor() {
    this.db = this.load()
  }

  private load(): DemoDB {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as DemoDB
        if (parsed.version === DEMO_VERSION) return parsed
      }
    } catch {
      /* بيانات تالفة — يعاد إنشاؤها */
    }
    const fresh = createDemoDB()
    this.persist(fresh)
    return fresh
  }

  private persist(db = this.db): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(db))
      return true
    } catch {
      /* التخزين ممتلئ أو معطل — تبقى البيانات في الذاكرة */
      return false
    }
  }

  resetDemo() {
    const session = this.db.sessionUserId
    this.db = createDemoDB()
    this.db.sessionUserId = session
    this.persist()
  }

  private me(): DemoProfile {
    const p = this.db.profiles.find((x) => x.id === this.db.sessionUserId)
    if (!p || !p.active) {
      this.db.sessionUserId = null
      this.persist()
      this.authListeners.forEach((cb) => cb())
      return fail('انتهت الجلسة. يرجى تسجيل الدخول مجدداً.')
    }
    return p
  }

  private audit(action: string, entity: string | null, entityId: string | null, deptId: string | null, summary: string, details: Record<string, unknown> | null = null) {
    const u = this.db.profiles.find((x) => x.id === this.db.sessionUserId)
    this.db.audit.push({
      id: ++this.db.auditSeq,
      at: new Date().toISOString(),
      user_id: u?.id ?? null,
      user_name: u?.full_name ?? 'النظام',
      action,
      entity,
      entity_id: entityId,
      department_id: deptId,
      summary,
      details: withoutEmpty(details),
    })
    if (this.db.audit.length > 5000) this.db.audit.splice(0, this.db.audit.length - 5000)
  }

  /** الإعدادات مع أحكام الدور الأول لكل سنة (المادة 8) */
  private get rules(): Settings {
    return withRound1Rules(this.db.settings, this.db.years)
  }

  /** من لا يحق لهم الدور الثاني في صف */
  private barredIn(k: ClassKey) {
    const subjects = this.db.subjects.filter((x) => sameClass(x, k))
    const ids = new Set(subjects.map((x) => x.id))
    return barredFromRound2(
      subjects,
      this.db.students.filter((x) => sameClass(x, k)),
      this.db.grades.filter((g) => ids.has(g.subject_id)),
      this.rules,
    )
  }

  private dept(id: string) {
    return this.db.departments.find((d) => d.id === id)
  }

  private canSeeSubject(p: Profile, s: Subject) {
    return canViewAll(p) || (p.role === 'head' && p.department_id === s.department_id) || s.teacher_ids.includes(p.id)
  }

  private gradesHidden(p: Profile, s: Subject) {
    return gradesHiddenFor(p, this.db.settings, this.db.departments.find((d) => d.id === s.department_id))
  }

  private teachesClass(p: Profile, k: ClassKey) {
    return this.db.subjects.some((s) => sameClass(s, k) && s.teacher_ids.includes(p.id))
  }

  /** كما في قاعدة البيانات: سجل الطالب كاملاً لمن يدير قسمه، وللتدريسي ما تحتاجه قائمة السعي وحده (my_class_students) */
  private studentsFor(p: Profile, list: Student[]): Student[] {
    return clone(list.filter((st) => canSeeDepartment(p, st.department_id) || this.teachesClass(p, st))).map((st) => (canSeeDepartment(p, st.department_id) ? st : teacherStudent(st)))
  }

  private strip(p: DemoProfile): Profile {
    const out: Partial<DemoProfile> = clone(p)
    delete out.password
    return out as Profile
  }

  // ---------- الجلسة ----------
  async currentProfile(): Promise<Profile | null> {
    await wait(10)
    const p = this.db.profiles.find((x) => x.id === this.db.sessionUserId)
    return p && p.active ? this.strip(p) : null
  }

  async signIn(username: string, password: string): Promise<Profile> {
    await wait(250)
    const p = this.db.profiles.find((x) => x.username === username.trim().toLowerCase())
    if (!p || p.password !== password) fail('اسم المستخدم أو كلمة المرور غير صحيحة.')
    if (!p!.active) fail('هذا الحساب موقوف. راجع إدارة النظام.')
    this.db.sessionUserId = p!.id
    this.audit('auth.login', 'session', null, p!.department_id, 'تسجيل دخول')
    this.persist()
    return this.strip(p!)
  }

  async signOut(): Promise<void> {
    if (this.db.sessionUserId) this.audit('auth.logout', 'session', null, null, 'تسجيل خروج')
    this.db.sessionUserId = null
    this.persist()
  }

  async changeOwnPassword(current: string, next: string): Promise<void> {
    await wait()
    const p = this.me()
    if (passwordTooShort(next)) fail(`كلمة المرور الجديدة يجب أن لا تقل عن ${MIN_PASSWORD} أحرف`)
    if (p.password !== current) fail('كلمة المرور الحالية غير صحيحة')
    p.password = next
    p.must_change_password = false
    this.audit('user.change_password', 'profile', p.id, p.department_id, 'تغيير كلمة المرور الشخصية')
    this.persist()
  }

  onAuthLost(cb: () => void): () => void {
    this.authListeners.add(cb)
    return () => this.authListeners.delete(cb)
  }

  // ---------- الإعدادات ----------
  async getSettings(): Promise<Settings> {
    await wait(10)
    return clone(this.db.settings)
  }

  async updateSettings(patch: Partial<Omit<Settings, 'entry_open'>>): Promise<void> {
    await wait()
    const p = this.me()
    if (p.role !== 'admin' && p.role !== 'dean') fail('ليست لديك صلاحية تعديل الإعدادات.')
    const old = clone(this.db.settings)
    Object.assign(this.db.settings, patch)
    this.audit('settings.update', 'settings', null, null, 'تعديل إعدادات النظام', { old, new: clone(this.db.settings) })
    this.persist()
  }

  async setEntryOpen(open: boolean, departmentId?: string | null): Promise<void> {
    await wait()
    const p = this.me()
    if (!isSuper(p)) fail('فتح وغلق الإدخال من صلاحية الإدارة العليا فقط')
    if (departmentId) {
      const d = this.dept(departmentId) ?? fail('القسم غير موجود')
      if (d.entry_open !== open) {
        d.entry_open = open
        this.audit(open ? 'entry.open' : 'entry.close', 'department', d.id, d.id, `${open ? 'فتح' : 'غلق'} إدخال الدرجات — ${d.name}`)
      }
    } else if (this.db.settings.entry_open !== open) {
      this.db.settings.entry_open = open
      this.audit(open ? 'entry.open' : 'entry.close', 'settings', null, null, `${open ? 'فتح' : 'غلق'} إدخال الدرجات لجميع الأقسام`)
    }
    this.persist()
  }

  // ---------- الأقسام والسنوات ----------
  async listDepartments(): Promise<Department[]> {
    await wait(10)
    return clone([...this.db.departments].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ar')))
  }

  async saveDepartment(d: Partial<Department> & Pick<Department, 'name' | 'code'>): Promise<void> {
    await wait()
    if (!isSuper(this.me())) fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    const name = d.name.trim()
    const code = d.code.trim().toUpperCase()
    if (!name || !code) fail('يرجى كتابة اسم القسم ورمزه')
    if (this.db.departments.some((x) => x.id !== d.id && (x.name === name || x.code === code))) fail('يوجد قسم بنفس الاسم أو الرمز.')
    if (d.id) {
      const cur = this.dept(d.id) ?? fail('القسم غير موجود')
      Object.assign(cur, {
        name,
        code,
        has_evening: d.has_evening ?? cur.has_evening,
        stages: d.stages ?? cur.stages,
        sort: d.sort ?? cur.sort,
        head_name: d.head_name === undefined ? cur.head_name : d.head_name?.trim() || null,
      })
      this.audit('department.update', 'department', cur.id, null, name)
    } else {
      const nd: Department = {
        id: demoId('d'),
        name,
        code,
        has_evening: d.has_evening ?? false,
        stages: d.stages ?? 4,
        entry_open: true,
        sort: d.sort ?? this.db.departments.length + 1,
        head_name: d.head_name?.trim() || null,
      }
      this.db.departments.push(nd)
      this.audit('department.create', 'department', nd.id, null, name)
    }
    this.persist()
  }

  async deleteDepartment(id: string): Promise<void> {
    await wait()
    if (!canEditSettings(this.me())) fail('حذف القسم من صلاحية مدير النظام والعميد.')
    const d = this.dept(id) ?? fail('القسم غير موجود')
    this.cascadeDelete((s) => s.department_id === id, (st) => st.department_id === id)
    this.db.departments = this.db.departments.filter((x) => x.id !== id)
    this.db.curriculum = this.db.curriculum.filter((c) => c.department_id !== id)
    this.db.profiles.forEach((p) => {
      if (p.department_id === id) p.department_id = null
    })
    this.audit('department.delete', 'department', id, null, d.name)
    this.persist()
  }

  private cascadeDelete(subjectPred: (s: Subject) => boolean, studentPred: (s: Student) => boolean) {
    const sIds = new Set(this.db.subjects.filter(subjectPred).map((s) => s.id))
    const stIds = new Set(this.db.students.filter(studentPred).map((s) => s.id))
    this.db.grades = this.db.grades.filter((g) => !sIds.has(g.subject_id) && !stIds.has(g.student_id))
    this.db.carried = this.db.carried.filter((c) => !sIds.has(c.subject_id) && !stIds.has(c.student_id))
    this.db.grants = this.db.grants.filter((g) => !sIds.has(g.subject_id) && !stIds.has(g.student_id))
    this.db.subjects = this.db.subjects.filter((s) => !sIds.has(s.id))
    this.db.students = this.db.students.filter((s) => !stIds.has(s.id))
  }

  async listYears(): Promise<AcademicYear[]> {
    await wait(10)
    return clone([...this.db.years].sort((a, b) => a.label.localeCompare(b.label)))
  }

  async createYear(label: string): Promise<AcademicYear> {
    await wait()
    if (!isSuper(this.me())) fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    if (!/^\d{4}-\d{4}$/.test(label)) fail('صيغة السنة الدراسية غير صحيحة (مثال: 2026-2027)')
    if (this.db.years.some((y) => y.label === label)) fail('هذه السنة الدراسية موجودة مسبقاً.')
    const y = { id: demoId('y'), label }
    this.db.years.push(y)
    this.audit('year.create', 'academic_year', y.id, null, `إضافة السنة الدراسية ${label}`)
    this.persist()
    return clone(y)
  }

  async setYearExceptions(id: string, e: { allow_r2_over_half: boolean; allow_r2_absent: boolean }): Promise<void> {
    await wait()
    const p = this.me()
    if (p.role !== 'admin' && p.role !== 'dean') fail('الاستثناء الوزاري يفعّله مدير النظام أو العميد فقط')
    const y = this.db.years.find((x) => x.id === id) ?? fail('السنة الدراسية غير موجودة')
    if (y.label < REGULATION_FROM) fail(`تسري المادة 8 من السنة الدراسية ${REGULATION_FROM}`)
    const old = { allow_r2_over_half: !!y.allow_r2_over_half, allow_r2_absent: !!y.allow_r2_absent }
    Object.assign(y, e)
    this.audit('settings.year', 'academic_year', id, null, `أحكام الدور الأول — ${y.label}`, { old, new: e })
    this.persist()
  }

  async deleteYear(id: string): Promise<void> {
    await wait()
    if (!canEditSettings(this.me())) fail('حذف السنة الدراسية من صلاحية مدير النظام والعميد.')
    this.audit('year.delete', 'academic_year', id, null, `حذف السنة الدراسية ${this.db.years.find((y) => y.id === id)?.label ?? ''}`)
    this.cascadeDelete((s) => s.year_id === id, (st) => st.year_id === id)
    this.db.carried = this.db.carried.filter((c) => c.exam_year_id !== id)
    this.db.decisions = this.db.decisions.filter((d) => d.year_id !== id)
    this.db.years = this.db.years.filter((y) => y.id !== id)
    if (this.db.settings.current_year_id === id) this.db.settings.current_year_id = this.db.years[this.db.years.length - 1]?.id ?? null
    this.persist()
  }

  // ---------- الحسابات ----------
  async listProfiles(): Promise<Profile[]> {
    await wait(10)
    this.me()
    return this.db.profiles.map((p) => this.strip(p)).sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'))
  }

  async createAccount(a: AccountInput): Promise<string> {
    await wait()
    const me = this.me()
    const dept = me.role === 'head' ? me.department_id : a.department_id
    if (!canManageRole(me, a.role, dept)) fail('ليست لديك صلاحية إنشاء هذا النوع من الحسابات')
    const username = a.username.trim().toLowerCase()
    if (!USERNAME_RE.test(username)) fail('اسم المستخدم يجب أن يتكون من 3 إلى 32 حرفاً إنجليزياً أو رقماً (يسمح بـ . _ -)')
    if (passwordTooShort(a.password)) fail(`كلمة المرور يجب أن لا تقل عن ${MIN_PASSWORD} أحرف`)
    if (a.full_name.trim().length < 3) fail('يرجى كتابة الاسم الكامل')
    if (a.role === 'head' && !dept) fail('يجب تحديد القسم لحساب مقرر القسم')
    if (this.db.profiles.some((p) => p.username === username)) fail(`اسم المستخدم "${username}" مستخدم مسبقاً`)
    const p: DemoProfile = {
      id: demoId('u'),
      username,
      full_name: a.full_name.trim().replace(/\s+/g, ' '),
      title: a.title?.trim() || null,
      role: a.role,
      department_id: dept,
      extra_department_ids: [],
      active: true,
      must_change_password: true,
      created_at: new Date().toISOString(),
      password: a.password,
    }
    this.db.profiles.push(p)
    this.audit('user.create', 'profile', p.id, dept, `إنشاء حساب: ${p.full_name} (${username})`, { role: a.role })
    this.persist()
    return p.id
  }

  async updateAccount(a: AccountUpdate): Promise<void> {
    await wait()
    const me = this.me()
    const target = this.db.profiles.find((p) => p.id === a.id) ?? fail('الحساب غير موجود')
    const dept = me.role === 'head' ? me.department_id : a.department_id
    if (!canManageUser(me, target) || !canManageRole(me, a.role, dept)) fail('ليست لديك صلاحية تعديل هذا الحساب')
    if (a.role === 'head' && !dept) fail('يجب تحديد القسم لحساب مقرر القسم')
    if (target.role === 'admin' && (a.role !== 'admin' || !a.active) && this.db.profiles.filter((p) => p.role === 'admin' && p.active).length <= 1) {
      fail('لا يمكن إلغاء آخر حساب مدير نظام')
    }
    const old = this.strip(target)
    Object.assign(target, {
      full_name: a.full_name.trim().replace(/\s+/g, ' '),
      title: a.title?.trim() || null,
      role: a.role,
      department_id: dept,
      active: a.active,
      extra_department_ids: a.role === 'teacher' ? target.extra_department_ids.filter((d) => d !== dept) : [],
    })
    this.audit('user.update', 'profile', target.id, dept ?? old.department_id, `تعديل حساب: ${old.full_name}`, { old, new: a })
    this.persist()
  }

  async setTeacherDepartments(userId: string, departmentIds: string[]): Promise<void> {
    await wait()
    const me = this.me()
    const t = this.db.profiles.find((p) => p.id === userId) ?? fail('الحساب غير موجود')
    if (t.role !== 'teacher') fail('ربط الأقسام متاح لحسابات التدريسيين فقط')
    const next = [...new Set(departmentIds)].filter((d) => d !== t.department_id && this.db.departments.some((x) => x.id === d)).sort()
    const changed = [...next.filter((d) => !t.extra_department_ids.includes(d)), ...t.extra_department_ids.filter((d) => !next.includes(d))]
    if (!isSuper(me) && (me.role !== 'head' || !me.department_id || changed.some((d) => d !== me.department_id))) {
      fail('ليست لديك صلاحية على أقسام هذا التدريسي')
    }
    if (changed.length === 0) return
    const old = [...t.extra_department_ids]
    t.extra_department_ids = next
    this.audit('user.departments', 'profile', t.id, me.department_id ?? t.department_id, `تعديل الأقسام التي يدرّس فيها: ${t.full_name}`, { old, new: next })
    this.persist()
  }

  /** التحقق العام من النتيجة (بدون تسجيل دخول) — نفس منطق verify_result في قاعدة البيانات */
  // ---------- بوابة الطالب (نفس قواعد دوال portal_* في قاعدة البيانات) ----------
  private portalManage(p: Profile) {
    return p.role === 'admin' || p.role === 'dean'
  }

  private portalCardsAllowed(p: Profile, deptId: string) {
    return this.portalManage(p) || (p.role === 'head' && p.department_id === deptId)
  }

  private randomDigits(n: number) {
    const b = crypto.getRandomValues(new Uint8Array(n))
    return [...b].map((x) => x % 10).join('')
  }

  /**
   * ما يغيّر نتيجة منشورة دون أن تتغير درجة، ومتى كان آخره (كما في portal_overview): تعديل المادة أو حذفها، وحالة الطالب،
   * والاستثناء الوزاري للسنة، وإعدادات الاحتساب
   */
  private editsAffectingResults(yearId: string) {
    const terms = new Map<string, string>()
    const classes = new Map<string, string>()
    let rules: string | undefined
    const differs = (a: AuditEntry, keys: string[]) => {
      const d = a.details as { old?: Record<string, unknown>; new?: Record<string, unknown> } | null
      return keys.some((k) => JSON.stringify(d?.old?.[k] ?? null) !== JSON.stringify(d?.new?.[k] ?? null))
    }
    for (const a of this.db.audit) {
      if (a.action === 'settings.year' && a.entity_id === yearId) rules = a.at
      if (a.action === 'settings.update' && differs(a, ['pass_mark', 'grade_scale', 'max_failed_subjects', 'second_round_deduction', 'second_round_cap'])) rules = a.at
      const both = a.details as { old?: Subject; new?: Subject } | null
      const touched =
        a.action === 'subject.delete'
          ? [a.details as unknown as Subject | null]
          : a.action === 'subject.update' && differs(a, ['name', 'units', 'term', 'ministerial', 'final_min', 'r2_deduction', 'coursework_max', 'cw_practical_max', 'practical_max'])
            ? [both?.old, both?.new]
            : []
      for (const x of touched) if (x?.year_id === yearId) terms.set(`${x.department_id}|${x.stage}|${x.shift}|${x.term}`, a.at)
      if (a.action === 'student.update' && differs(a, ['status'])) {
        const st = this.db.students.find((x) => x.id === a.entity_id)
        if (st) classes.set(`${st.department_id}|${st.stage}|${st.shift}`, a.at)
      }
    }
    return { terms, classes, rules }
  }

  async portalOverview(yearId: string): Promise<PortalOverview> {
    await wait(20)
    const me = this.me()
    if (!canViewAll(me) && me.role !== 'head') fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    const mine = (deptId: string) => canViewAll(me) || me.department_id === deptId
    const key = (k: { department_id: string; stage: number; shift: string }) => `${k.department_id}|${k.stage}|${k.shift}`
    const classes = new Map<string, PortalOverview['classes'][number]>()
    for (const st of this.db.students) {
      if (st.year_id !== yearId || !mine(st.department_id)) continue
      const k = key(st)
      const c = classes.get(k) ?? { department_id: st.department_id, stage: st.stage, shift: st.shift, students: 0, accounts: 0, logged_in: 0 }
      if (st.status === 'active') {
        c.students++
        const a = this.db.portal.accounts[st.id]
        if (a) {
          c.accounts++
          if (a.last_login_at) c.logged_in++
        }
      }
      classes.set(k, c)
    }
    const changes = new Map<string, PortalChange>()
    const lastGrade = new Map<string, string>()
    const lastCw = new Map<string, string>()
    for (const g of this.db.grades) {
      if ((lastGrade.get(g.subject_id) ?? '') < g.updated_at) lastGrade.set(g.subject_id, g.updated_at)
      if (g.cw_updated_at && (lastCw.get(g.subject_id) ?? '') < g.cw_updated_at) lastCw.set(g.subject_id, g.cw_updated_at)
    }
    // اعتماد امتحان تحميل يغيّر نتيجة منشورة
    for (const c of this.db.carried) if (c.approved_at && (lastGrade.get(c.subject_id) ?? '') < c.approved_at) lastGrade.set(c.subject_id, c.approved_at)
    const edits = this.editsAffectingResults(yearId)
    for (const s of this.db.subjects) {
      if (s.year_id !== yearId || !mine(s.department_id)) continue
      const k = `${key(s)}|${s.term}`
      const c = changes.get(k) ?? {
        department_id: s.department_id,
        stage: s.stage,
        shift: s.shift,
        term: s.term,
        subjects: 0,
        approved: 0,
        changed_at: null,
        cw_subjects: 0,
        cw_approved: 0,
        cw_changed_at: null,
      }
      c.subjects++
      if (s.status === 'approved') c.approved++
      const edited = [edits.terms.get(k), edits.classes.get(key(s))]
      for (const at of [lastGrade.get(s.id), s.reviewed_at, s.r2_reviewed_at, edits.rules, ...edited]) if (at && (!c.changed_at || at > c.changed_at)) c.changed_at = at
      if (s.coursework_max > 0) {
        c.cw_subjects = (c.cw_subjects ?? 0) + 1
        if (s.cw_status === 'approved') c.cw_approved = (c.cw_approved ?? 0) + 1
        for (const at of [lastCw.get(s.id), s.cw_reviewed_at, ...edited]) if (at && (!c.cw_changed_at || at > c.cw_changed_at)) c.cw_changed_at = at
      }
      changes.set(k, c)
    }
    return clone({
      settings: this.db.portal.settings,
      classes: [...classes.values()],
      publications: this.db.portal.publications.filter((p) => p.year_id === yearId && mine(p.department_id)),
      changes: [...changes.values()],
      withheld: this.db.students
        .filter((st) => st.year_id === yearId && st.result_withheld && mine(st.department_id))
        .sort((a, b) => (b.withheld_at ?? '').localeCompare(a.withheld_at ?? ''))
        .map((st) => ({
          student_id: st.id,
          full_name: st.full_name,
          department_id: st.department_id,
          stage: st.stage,
          shift: st.shift,
          reason: st.withheld_reason ?? null,
          at: st.withheld_at ?? null,
          by_name: st.withheld_by_name ?? null,
        })),
    })
  }

  async portalSaveSettings(s: Pick<PortalSettings, 'enabled' | 'portal_url' | 'notice'> & { exam_url?: string | null }): Promise<void> {
    await wait()
    if (!this.portalManage(this.me())) fail('إدارة بوابة الطالب من صلاحية مدير النظام أو العميد فقط')
    const cur = this.db.portal.settings
    this.db.portal.settings = { ...cur, enabled: s.enabled, portal_url: s.portal_url?.trim() || null, exam_url: s.exam_url?.trim() || cur.exam_url, notice: s.notice?.trim() || null }
    this.audit('portal.settings', 'portal', null, null, s.enabled ? 'تحديث إعدادات بوابة الطالب' : 'إيقاف بوابة الطالب مؤقتاً')
    this.persist()
  }

  async listAppeals(yearId: string): Promise<GradeAppeal[]> {
    await wait(20)
    const me = this.me()
    if (!canViewAll(me) && me.role !== 'head') return []
    const students = new Map(this.db.students.map((s) => [s.id, s]))
    const out: GradeAppeal[] = []
    for (const a of this.db.portal.appeals ?? []) {
      const st = students.get(a.student_id)
      if (!st || st.year_id !== yearId) continue
      if (!canViewAll(me) && st.department_id !== me.department_id) continue
      const { id, full_name, department_id, stage, shift, year_id, student_no } = st
      out.push({ ...a, student: { id, full_name, department_id, stage, shift, year_id, student_no } })
    }
    return clone(out.sort((x, y) => y.created_at.localeCompare(x.created_at) || x.id.localeCompare(y.id)))
  }

  async respondAppeal(id: string, status: AppealStatus, response?: string | null): Promise<void> {
    await wait()
    const me = this.me()
    if (!canViewAll(me)) fail('الرد على طلبات إعادة النظر من صلاحية اللجنة الامتحانية')
    const a = (this.db.portal.appeals ?? []).find((x) => x.id === id) ?? fail('الطلب غير موجود')
    const text = response?.trim() || null
    if (status === 'pending') fail('حالة غير صالحة')
    if ((status === 'accepted' || status === 'rejected') && !text) fail('اكتب رد اللجنة قبل إغلاق الطلب')
    if (text && text.length > 1000) fail('الرد طويل جداً (الحد 1000 حرف)')
    const now = new Date().toISOString()
    a.status = status
    a.response = text ?? a.response
    a.updated_at = now
    a.handled_by = me.id
    a.handled_by_name = me.full_name
    a.handled_at = status === 'reviewing' ? null : now
    const st = this.db.students.find((x) => x.id === a.student_id)
    this.audit('appeal.respond', 'appeal', a.id, st?.department_id ?? null, `${APPEAL_STATUS_LABEL[status]}: طلب إعادة نظر — ${st?.full_name ?? ''} (${a.subject_name})`, {
      status,
      response: text,
    })
    this.persist()
  }

  async setAppealsOpen(open: boolean, note?: string | null): Promise<void> {
    await wait()
    if (!canViewAll(this.me())) fail('فتح باب طلبات إعادة النظر من صلاحية اللجنة الامتحانية')
    const n = note?.trim() || null
    if (n && n.length > 500) fail('الملاحظة طويلة جداً (الحد 500 حرف)')
    this.db.portal.settings = { ...this.db.portal.settings, appeals_open: open, appeals_note: n }
    this.audit('portal.appeals', 'portal', null, null, open ? 'فتح باب طلبات إعادة النظر' : 'إغلاق باب طلبات إعادة النظر', { note: n })
    this.persist()
  }

  async portalGenerateAccounts(k: { year_id: string; department_id: string; stage?: number; shift?: ClassKey['shift'] }) {
    await wait(80)
    if (!this.portalCardsAllowed(this.me(), k.department_id)) fail('ليست لديك صلاحية إنشاء حسابات الطلبة لهذا القسم')
    const used = new Set(Object.values(this.db.portal.accounts).map((a) => a.login_id))
    let created = 0
    for (const st of this.db.students) {
      if (st.year_id !== k.year_id || st.department_id !== k.department_id || st.status !== 'active') continue
      if ((k.stage && st.stage !== k.stage) || (k.shift && st.shift !== k.shift) || this.db.portal.accounts[st.id]) continue
      let login = ''
      do login = `${1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 9)}${this.randomDigits(6)}`
      while (used.has(login))
      used.add(login)
      this.db.portal.accounts[st.id] = { login_id: login, code: this.randomDigits(8), changed: false, last_login_at: null, login_count: 0 }
      created++
    }
    if (created) this.audit('portal.accounts', 'portal', null, k.department_id, `إنشاء حسابات بوابة الطالب: ${created} حساب جديد`, { ...k, created, linked: 0 })
    this.persist()
    return { created, linked: 0 }
  }

  /** في الوضع التجريبي لكل سجل حساب مستقل (لا ربط بين السنوات)، فلا شيء يُربط */
  async portalLinkHistory(departmentId?: string | null): Promise<{ linked: number }> {
    await wait(20)
    const me = this.me()
    if (departmentId ? !this.portalCardsAllowed(me, departmentId) : !this.portalManage(me)) fail('ليست لديك صلاحية إدارة حسابات الطلبة')
    return { linked: 0 }
  }

  /** في الوضع التجريبي لكل سجل حساب مستقل، فلا سجلات سنوات سابقة تُفحص */
  async portalHistoryReport(yearId: string, departmentId?: string | null): Promise<PortalHistoryReport> {
    await wait(20)
    const me = this.me()
    if (!canViewAll(me) && me.role !== 'head') fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    const dept = canViewAll(me) ? departmentId : me.department_id
    const students = this.db.students.filter((st) => st.year_id === yearId && st.status === 'active' && st.stage > 1 && this.db.portal.accounts[st.id] && (!dept || st.department_id === dept)).length
    return { students, missing_total: 0, missing: [], unpublished: [] }
  }

  async portalLinkPair(): Promise<{ moved: number }> {
    await wait(20)
    return fail('ربط السجلات غير متاح في الوضع التجريبي')
  }

  async portalCards(k: ClassKey): Promise<PortalCard[]> {
    await wait(20)
    if (!this.portalCardsAllowed(this.me(), k.department_id)) fail('ليست لديك صلاحية عرض بطاقات هذا القسم')
    return this.db.students
      .filter((st) => sameClass(st, k) && st.status === 'active' && this.db.portal.accounts[st.id])
      .sort((a, b) => a.seq - b.seq)
      .map((st) => {
        const a = this.db.portal.accounts[st.id]
        return { student_id: st.id, seq: st.seq, full_name: st.full_name, login_id: a.login_id, code: a.code, changed: a.changed, last_login_at: a.last_login_at, login_count: a.login_count }
      })
  }

  async portalResetCode(studentId: string) {
    await wait()
    const st = this.db.students.find((x) => x.id === studentId)
    const a = st && this.db.portal.accounts[st.id]
    if (!st || !a) return fail('لا يوجد حساب بوابة لهذا الطالب')
    if (!this.portalCardsAllowed(this.me(), st.department_id)) fail('ليست لديك صلاحية إعادة تعيين رمز هذا الطالب')
    a.code = this.randomDigits(8)
    a.changed = false
    this.audit('portal.reset_code', 'student', st.id, st.department_id, `إعادة تعيين رمز بوابة الطالب — ${st.full_name}`)
    this.persist()
    return { login_id: a.login_id, code: a.code }
  }

  async portalPublish(p: PortalPublishPayload): Promise<{ students: number; notified?: number }> {
    await wait(120)
    const me = this.me()
    if (!this.portalManage(me)) fail('النشر في بوابة الطالب من صلاحية مدير النظام أو العميد فقط')
    const deptName = this.dept(p.department_id)?.name ?? fail('بيانات النشر غير صالحة')
    if ((p.kind === 'coursework' && p.term === 0) || ![0, 1, 2].includes(p.term)) fail('بيانات النشر غير صالحة')
    const ids = new Set(this.db.students.filter((st) => sameClass(st, p)).map((st) => st.id))
    if (p.snapshots.some((x) => !ids.has(x.student_id))) fail('النشر يتضمن طالباً ليس من هذا الصف')
    if (p.kind === 'coursework') {
      // يُنشر السعي متى اعتمدت اللجنة سعي مادة واحدة على الأقل، ولا تُنشر درجة سعي لم تعتمده اللجنة
      const term = this.db.subjects.filter((x) => sameClass(x, p) && x.term === p.term && x.coursework_max > 0)
      if (term.length > 0 && !term.some((x) => x.cw_status === 'approved')) fail('لم تعتمد اللجنة الامتحانية سعي أي مادة في هذا الفصل بعد')
      const pending = new Set(term.filter((x) => x.cw_status !== 'approved').map((x) => x.name))
      const leaks = p.snapshots.some((x) => 'subjects' in x.data && x.data.subjects.some((sub) => pending.has(sub.name) && sub.cw != null))
      if (leaks) fail('لا تُنشر درجة سعي لم تعتمده اللجنة الامتحانية')
    }
    const same = (x: { department_id: string; stage: number; shift: string; year_id: string; term: number; kind: string }) =>
      sameClass(x as ClassKey, p) && x.term === p.term && x.kind === p.kind
    this.db.portal.publications = [
      ...this.db.portal.publications.filter((x) => !same(x)),
      {
        year_id: p.year_id,
        department_id: p.department_id,
        stage: p.stage,
        shift: p.shift,
        term: p.term,
        kind: p.kind,
        students: p.snapshots.length,
        published_at: new Date().toISOString(),
        published_by_name: me.full_name,
      },
    ]
    if (p.exam_url) this.db.portal.settings.exam_url = p.exam_url
    const what = `${p.kind === 'coursework' ? 'السعي' : 'النتيجة'} — ${p.term === 0 ? 'السنوية' : p.term === 1 ? 'الفصل الأول' : 'الفصل الثاني'}`
    this.audit('portal.publish', 'portal', null, p.department_id, `نشر في بوابة الطالب: ${what} — ${deptName} — المرحلة ${p.stage} — ${SHIFT_LABEL[p.shift]}`, {
      stage: p.stage,
      shift: p.shift,
      term: p.term,
      kind: p.kind,
      students: p.snapshots.length,
    })
    this.persist()
    // هاتف تجريبي واحد، كما في pushOverview
    return { students: p.snapshots.length, ...(p.notify && { notified: this.push.ready && (this.push.opened || this.push.test_login) ? 1 : 0 }) }
  }

  async portalUnpublish(k: ClassKey, term: PortalTerm, kind: PortalKind): Promise<void> {
    await wait()
    if (!this.portalManage(this.me())) fail('سحب النشر من صلاحية مدير النظام أو العميد فقط')
    const before = this.db.portal.publications.length
    this.db.portal.publications = this.db.portal.publications.filter((x) => !(sameClass(x, k) && x.term === term && x.kind === kind))
    if (this.db.portal.publications.length < before) {
      const what = `${kind === 'coursework' ? 'السعي' : 'النتيجة'} — ${term === 0 ? 'السنوية' : term === 1 ? 'الفصل الأول' : 'الفصل الثاني'}`
      this.audit('portal.unpublish', 'portal', null, k.department_id, `سحب النشر من بوابة الطالب: ${what} — المرحلة ${k.stage}`, { ...k, term, kind })
    }
    this.persist()
  }

  async setResultWithheld(studentId: string, withheld: boolean, reason?: string | null): Promise<void> {
    await wait()
    const me = this.me()
    if (!canViewAll(me)) fail('حجب النتيجة من صلاحية الإدارة واللجنة الامتحانية فقط')
    const st = this.db.students.find((x) => x.id === studentId) ?? fail('الطالب غير موجود')
    const note = (reason ?? '').trim().slice(0, 300) || null
    st.result_withheld = withheld
    st.withheld_reason = withheld ? note : null
    st.withheld_at = withheld ? new Date().toISOString() : null
    st.withheld_by_name = withheld ? me.full_name : null
    this.audit(withheld ? 'student.withhold' : 'student.unwithhold', 'student', st.id, st.department_id, `${withheld ? 'حجب نتيجة الطالب' : 'رفع حجب نتيجة الطالب'}: ${st.full_name}`, withheld ? { reason: note } : null)
    this.persist()
  }

  async verifyResult(code: string): Promise<VerifiedResult | null> {
    await wait(20)
    const c = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
    if (c.length < 12) return null
    const st = this.db.students.find((x) => x.verify_code === c)
    if (!st) return null
    const dept = this.db.departments.find((d) => d.id === st.department_id)
    const year = this.db.years.find((y) => y.id === st.year_id)
    const set = this.db.settings
    const subjects = this.db.subjects
      .filter((s) => sameClass(s, st) && !st.result_withheld)
      .sort((a, b) => a.term - b.term || a.sort - b.sort || a.name.localeCompare(b.name, 'ar'))
      .map<MarkedSubject>((s) => {
        const g = this.db.grades.find((x) => x.subject_id === s.id && x.student_id === st.id)
        const r = computeRow(s, g, set)
        const ok = s.status === 'approved'
        const ok2 = ok && s.r2_status === 'approved'
        // نتيجة الدور الثاني هي النتيجة النهائية متى اكتمل (الدور الثاني لا يُدخل إلا للراسبين)
        const r2Passed = r.r2Total != null && r.needsR2 && r.r2Complete ? r.finalPassed : null
        return {
          name: s.name,
          term: s.term,
          units: s.units,
          ministerial: s.ministerial,
          approved: ok,
          special: ok ? r.special : null,
          total: ok ? r.total : null,
          passed: ok && r.total != null ? r.passed : null,
          r2_approved: ok2,
          r2_special: ok2 ? r.r2Special : null,
          r2_total: ok2 ? r.r2Total : null,
          r2_passed: ok2 ? r2Passed : null,
          override: ok ? (g?.final_override ?? null) : null,
          kept: ok ? (g?.kept_year ?? null) : null,
          by_decision: ok && (g?.decision ?? 0) > 0,
          r2_by_decision: ok2 && (g?.r2_decision ?? 0) > 0,
          carried: ok2 && r.finalPassed === false ? this.verifiedCarried(s, st.id) : null,
        }
      })
    // كما في الدالة verified_result: التقديرات دون الدرجات
    return withoutMarks({
      code: st.verify_code,
      withheld: !!st.result_withheld,
      student: { full_name: st.full_name, stage: st.stage, shift: st.shift, status: st.status, seq: st.seq },
      department: dept ? { name: dept.name, head_name: dept.head_name ?? null } : null,
      year: year?.label ?? null,
      year_exceptions: { allow_r2_over_half: !!year?.allow_r2_over_half, allow_r2_absent: !!year?.allow_r2_absent },
      settings: {
        university_name: set.university_name,
        college_name: set.college_name,
        pass_mark: set.pass_mark,
        grade_scale: set.grade_scale,
        max_failed_subjects: set.max_failed_subjects,
      },
      subjects,
    })
  }

  /** آخر امتحان تحميل معتمد كما تعيده الدالة verified_result */
  private verifiedCarried(s: Subject, studentId: string): MarkedSubject['carried'] {
    const c = latestApproved(this.db.carried.filter((x) => x.subject_id === s.id && x.student_id === studentId).map(this.withYear))
    if (!c) return null
    const r = carriedResult(s, carriedValues({ ...c, ...approvedCarried(c) }), this.db.settings)
    return {
      year: c.exam_year,
      special: r.special,
      total: r.total,
      passed: r.total != null ? r.passed : null,
      r2_approved: c.approved_round === 2,
      r2_special: r.r2Special,
      r2_total: r.r2Total,
      r2_passed: r.r2Total != null ? r.finalPassed : null,
    }
  }

  /** كما في قاعدة البيانات: إسناد مادة لتدريسي من قسم آخر يربطه بقسم المادة */
  private linkTeachers(s: Pick<Subject, 'teacher_ids' | 'department_id'>) {
    for (const p of this.db.profiles) {
      if (s.teacher_ids.includes(p.id) && p.role === 'teacher' && p.department_id !== s.department_id && !p.extra_department_ids.includes(s.department_id)) {
        p.extra_department_ids = [...p.extra_department_ids, s.department_id]
      }
    }
  }

  async resetPassword(userId: string, password: string): Promise<void> {
    await wait()
    const me = this.me()
    const target = this.db.profiles.find((p) => p.id === userId) ?? fail('الحساب غير موجود')
    if (!canManageUser(me, target)) fail('ليست لديك صلاحية على هذا الحساب')
    if (passwordTooShort(password)) fail(`كلمة المرور يجب أن لا تقل عن ${MIN_PASSWORD} أحرف`)
    target.password = password
    target.must_change_password = true
    this.audit('user.reset_password', 'profile', target.id, target.department_id, `إعادة تعيين كلمة مرور: ${target.full_name}`)
    this.persist()
  }

  async deleteAccount(userId: string): Promise<void> {
    await wait()
    const me = this.me()
    const target = this.db.profiles.find((p) => p.id === userId) ?? fail('الحساب غير موجود')
    if ((me.role !== 'admin' && me.role !== 'dean') || !canManageUser(me, target)) fail('حذف الحسابات من صلاحية مدير النظام والعميد فقط')
    if (target.role === 'admin' && this.db.profiles.filter((p) => p.role === 'admin' && p.active).length <= 1) fail('لا يمكن حذف آخر حساب مدير نظام')
    this.db.subjects.forEach((s) => (s.teacher_ids = s.teacher_ids.filter((t) => t !== userId)))
    this.db.profiles = this.db.profiles.filter((p) => p.id !== userId)
    this.audit('user.delete', 'profile', userId, target.department_id, `حذف حساب: ${target.full_name} (${target.username})`)
    this.persist()
  }

  // ---------- الطلبة ----------
  async listStudents(k: ClassKey): Promise<Student[]> {
    await wait(15)
    return this.studentsFor(
      this.me(),
      this.db.students.filter((s) => sameClass(s, k)).sort((a, b) => a.seq - b.seq),
    )
  }

  async listYearStudents(yearId: string): Promise<Student[]> {
    await wait(20)
    return this.studentsFor(
      this.me(),
      this.db.students.filter((s) => s.year_id === yearId),
    )
  }

  async getStudent(id: string): Promise<Student | null> {
    await wait(10)
    const me = this.me()
    const st = this.db.students.find((x) => x.id === id)
    return st && canSeeDepartment(me, st.department_id) ? clone(st) : null
  }

  async findStudentsByNo(studentNo: string): Promise<Student[]> {
    await wait(10)
    const me = this.me()
    if (!studentNo) return []
    return clone(this.db.students.filter((x) => x.student_no === studentNo && canSeeDepartment(me, x.department_id)))
  }

  async searchStudents(yearId: string, query: string): Promise<Student[]> {
    await wait(20)
    const me = this.me()
    const term = toLatinDigits(query).trim()
    const pattern = arabicPattern(term)
    if (term.length < 2 || !pattern) return []
    const byNo = /^\d{4,}$/.test(term)
    const name = new RegExp(pattern, 'i')
    return clone(
      this.db.students
        .filter((x) => x.year_id === yearId && (byNo ? (x.student_no ?? '').includes(term) : name.test(x.full_name)) && canSeeDepartment(me, x.department_id))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'))
        .slice(0, 60),
    )
  }

  async addStudents(k: ClassKey, names: string[]) {
    await wait()
    const me = this.me()
    if (!canManageDepartment(me, k.department_id)) fail('ليست لديك صلاحية إضافة طلبة لهذا القسم')
    const cls = this.db.students.filter((s) => sameClass(s, k))
    const existing = new Set(cls.map((s) => s.full_name))
    let seq = cls.reduce((m, s) => Math.max(m, s.seq), 0)
    let added = 0
    const skipped: string[] = []
    for (const raw of names) {
      const name = cleanName(raw)
      if (!name) continue
      if (existing.has(name)) {
        skipped.push(name)
        continue
      }
      existing.add(name)
      this.db.students.push({ id: demoId('st'), ...k, seq: ++seq, full_name: name, status: 'active', notes: null, verify_code: demoVerifyCode() })
      added++
    }
    if (added) {
      this.audit('student.import', 'class', null, k.department_id, `إضافة ${added} طالب — المرحلة ${k.stage} — ${SHIFT_LABEL[k.shift]}`, { ...k, count: added })
    }
    this.persist()
    return { added, skipped }
  }

  async updateStudent(id: string, patch: StudentPatch): Promise<void> {
    await wait()
    const me = this.me()
    const st = this.db.students.find((s) => s.id === id) ?? fail('الطالب غير موجود')
    if (!canManageDepartment(me, st.department_id)) fail('ليست لديك صلاحية تعديل هذا الطالب.')
    const name = patch.full_name === undefined ? undefined : cleanName(patch.full_name)
    if (name !== undefined) {
      if (!name) fail('اسم الطالب مطلوب')
      if (this.db.students.some((s) => s.id !== id && sameClass(s, st) && s.full_name === name)) fail('يوجد طالب بنفس الاسم في هذا الصف.')
    }
    const old = clone(st)
    Object.assign(st, { ...patch, ...(name !== undefined ? { full_name: name } : {}) })
    this.audit('student.update', 'student', id, st.department_id, old.full_name, { old, new: clone(st) })
    this.persist()
  }

  async setStudentDetails(rows: ({ id: string } & StudentDetails)[]): Promise<number> {
    await wait()
    const me = this.me()
    const list = rows.map((r) => ({ r, st: this.db.students.find((s) => s.id === r.id) }))
    if (list.some(({ st }) => !st || !canManageDepartment(me, st.department_id))) fail('ليست لديك صلاحية تعديل بيانات بعض هؤلاء الطلبة')
    const changes: Record<string, unknown>[] = []
    for (const { r, st } of list) {
      const old = { gender: st!.gender ?? null, student_no: st!.student_no ?? null }
      const next = { gender: 'gender' in r ? (r.gender ?? null) : old.gender, student_no: 'student_no' in r ? r.student_no?.trim() || null : old.student_no }
      if (next.gender === old.gender && next.student_no === old.student_no) continue
      Object.assign(st!, next)
      changes.push({ name: st!.full_name, old, new: next })
    }
    if (changes.length) this.audit('student.details', 'class', null, list[0].st!.department_id, `إكمال الجنس والرقم الجامعي لـ ${changes.length} طالب`, { changes })
    this.persist()
    return changes.length
  }

  async deleteStudent(id: string): Promise<void> {
    await wait()
    const me = this.me()
    const st = this.db.students.find((s) => s.id === id) ?? fail('الطالب غير موجود')
    if (!canManageDepartment(me, st.department_id)) fail('ليست لديك صلاحية حذف هذا الطالب.')
    if (!isSuper(me) && this.db.grades.some((g) => g.student_id === id && hasValues(g))) {
      fail('لا يمكن حذف طالب لديه درجات مسجلة. يمكنك تغيير حالته إلى منسحب أو مؤجل.')
    }
    this.db.grades = this.db.grades.filter((g) => g.student_id !== id)
    this.db.grants = this.db.grants.filter((g) => g.student_id !== id)
    this.db.students = this.db.students.filter((s) => s.id !== id)
    this.audit('student.delete', 'student', id, st.department_id, st.full_name)
    this.persist()
  }

  async reorderStudents(ids: string[]): Promise<void> {
    await wait()
    const me = this.me()
    ids.forEach((id, i) => {
      const st = this.db.students.find((s) => s.id === id)
      if (st && canManageDepartment(me, st.department_id)) st.seq = i + 1
    })
    this.persist()
  }

  /** نتيجة السنة من القوائم المعتمدة (كالدالة annual_outcomes) */
  private outcomeNow(st: Student): keyof typeof OUTCOME_LABEL {
    if (st.status !== 'active') return st.status
    const subjects = this.db.subjects.filter((x) => sameClass(x, st))
    const gradeOf = (x: Subject) => this.db.grades.find((g) => g.subject_id === x.id && g.student_id === st.id)
    const results = subjects.map((x) => computeRow(x, officialGrade(x, gradeOf(x)), this.db.settings))
    return annualOutcome(summarizeStudent(subjects, results, this.rules, 'annual', st.stage), results) ?? 'open'
  }

  async promoteStudents(fromYearId: string, toYearId: string, rows: PromotionRow[], seen: string[]): Promise<number> {
    await wait(120)
    const me = this.me()
    const [from, to] = [this.yearLabelOf(fromYearId), this.yearLabelOf(toYearId)]
    if (!from || !to || Number(to.slice(0, 4)) !== Number(from.slice(0, 4)) + 1) fail('الترحيل يكون إلى السنة الدراسية التالية مباشرة')
    if (!rows.length) fail('لم يُختر أحد للترحيل')
    const list = rows.flatMap((r) => {
      const st = this.db.students.find((x) => x.id === r.id && x.year_id === fromYearId)
      const reason = r.reason?.trim() || null
      return st ? [{ ...r, reason, st, target: { year_id: toYearId, department_id: st.department_id, stage: st.stage + (r.move === 'next' ? 1 : 0), shift: st.shift } }] : []
    })
    if (list.some((x) => !canManageDepartment(me, x.st.department_id))) fail('ليست لديك صلاحية إضافة طلبة لهذا القسم')
    if (new Set(list.map((x) => x.id)).size !== rows.length) fail(`لم يُرحَّل أحد، لأن القائمة لا تطابق طلبة السنة ${from}. راجعها بعد تحديثها`)
    const names = (bad: typeof list) => bad.map((x) => x.st.full_name).join('، ')
    const depts = new Set(list.map((x) => x.st.department_id))
    const known = new Set(seen)
    const present = this.db.students.filter((x) => x.year_id === toYearId)
    if (present.some((x) => depts.has(x.department_id) && !known.has(x.id))) fail(`لم يُرحَّل أحد، لأن طلبة أُضيفوا إلى السنة ${to} بعد فتح هذه الصفحة. راجع القائمة بعد تحديثها`)
    const changed = list.flatMap((x) => (this.outcomeNow(x.st) === x.result ? [] : [`${x.st.full_name} (كانت: ${OUTCOME_LABEL[x.result]}، وهي الآن: ${OUTCOME_LABEL[this.outcomeNow(x.st)]})`]))
    if (changed.length) fail(`لم يُرحَّل أحد، لأن نتائج تغيّرت بعد فتح هذه الصفحة: ${changed.slice(0, 5).join('، ')}. راجع القائمة بعد تحديثها`)
    const passed = (x: (typeof list)[number]) => x.result === 'pass' || x.result === 'carry'
    const wrong = list.filter((x) => (x.move === 'next' ? !passed(x) || x.st.stage >= this.dept(x.st.department_id)!.stages : passed(x) ? !x.reason : x.result !== 'fail' && x.result !== 'postponed'))
    if (wrong.length) fail(`وجهة لا تجيزها نتيجة الطالب: ${names(wrong)}`)
    const number = (x: Student) => x.student_no?.trim() || null
    const again = list.filter((x) => present.some((p) => p.promoted_from === x.id || (number(p) && number(p) === number(x.st))))
    if (again.length) fail(`مسجل في السنة ${to} من قبل (بالترحيل، أو بالرقم الجامعي نفسه): ${names(again)}`)
    const twins = list.filter((x) => present.some((p) => sameClass(p, x.target) && p.full_name === x.st.full_name) || list.some((y) => y !== x && sameClass(y.target, x.target) && y.st.full_name === x.st.full_name))
    if (twins.length) fail(`في الصف الجديد نفسه طالبان بالاسم نفسه: ${[...new Set(twins.map((x) => x.st.full_name))].join('، ')}. ميّز الاسم أولاً بإضافة اسم الجد أو اللقب`)

    // المنتقلون بترتيب السنة السابقة، ثم من يعيدون المرحلة، بعد من سُجل في الصف من قبل
    const sorted = [...list].sort((a, b) => Number(a.move === 'stay') - Number(b.move === 'stay') || a.st.stage - b.st.stage || a.st.seq - b.st.seq)
    for (const x of sorted) {
      const seq = 1 + this.db.students.filter((s) => sameClass(s, x.target)).reduce((m, s) => Math.max(m, s.seq), 0)
      this.db.students.push({
        id: demoId('st'), ...x.target, seq, full_name: x.st.full_name, status: 'active', notes: null,
        gender: x.st.gender ?? null, student_no: number(x.st), promoted_from: x.id, verify_code: demoVerifyCode(),
      })
    }
    const classes = new Map<string, typeof list>()
    for (const x of [...list].sort((a, b) => a.st.stage - b.st.stage || a.st.seq - b.st.seq)) {
      const key = `${x.st.department_id}|${x.st.stage}|${x.st.shift}`
      classes.set(key, [...(classes.get(key) ?? []), x])
    }
    for (const c of classes.values()) {
      const { department_id, stage, shift } = c[0].st
      this.audit('student.promote', 'class', null, department_id, `ترحيل ${c.length} طالب من ${from} إلى ${to} — المرحلة ${stage} — ${SHIFT_LABEL[shift]}`, {
        from_year_id: fromYearId, to_year_id: toYearId, stage, shift, students: c.map((x) => ({ name: x.st.full_name, result: x.result, move: x.move, reason: x.reason })),
      })
    }
    this.persist()
    return list.length
  }

  async undoPromotion(k: ClassKey): Promise<number> {
    await wait(120)
    if (!canManageDepartment(this.me(), k.department_id)) fail('ليست لديك صلاحية حذف طلبة من هذا القسم')
    const source = new Set(this.db.students.filter((x) => sameClass(x, k)).map((x) => x.id))
    const added = this.db.students.filter((x) => x.promoted_from && source.has(x.promoted_from)).sort((a, b) => a.stage - b.stage || a.seq - b.seq)
    if (!added.length) return fail('لم يُرحَّل أحد من هذا الصف')
    const to = this.yearLabelOf(added[0].year_id)
    // المستوفاة من سنة سابقة ليست درجة أُدخلت (hasValues لا تشملها)
    const graded = added.filter((x) => this.db.grades.some((g) => g.student_id === x.id && hasValues(g)))
    if (graded.length) fail(`لا يمكن التراجع بعد إدخال درجات في السنة ${to} لـ: ${graded.map((x) => x.full_name).join('، ')}`)
    const ids = new Set(added.map((x) => x.id))
    this.db.grades = this.db.grades.filter((g) => !ids.has(g.student_id))
    this.db.students = this.db.students.filter((x) => !ids.has(x.id))
    this.audit('student.promote_undo', 'class', null, k.department_id, `تراجع عن ترحيل ${added.length} طالب إلى ${to} — المرحلة ${k.stage} — ${SHIFT_LABEL[k.shift]}`, {
      from_year_id: k.year_id, stage: k.stage, shift: k.shift, students: added.map((x) => ({ name: x.full_name, stage: x.stage, shift: x.shift })),
    })
    this.persist()
    return added.length
  }

  // ---------- المواد ----------
  async listSubjects(f: SubjectFilter): Promise<Subject[]> {
    await wait(15)
    const me = this.me()
    return clone(
      this.db.subjects
        .filter(
          (s) =>
            s.year_id === f.year_id &&
            (!f.department_id || s.department_id === f.department_id) &&
            (!f.stage || s.stage === f.stage) &&
            (!f.shift || s.shift === f.shift) &&
            (!f.term || s.term === f.term) &&
            (!f.teacher_id || s.teacher_ids.includes(f.teacher_id)) &&
            this.canSeeSubject(me, s),
        )
        .sort((a, b) => a.term - b.term || a.sort - b.sort || a.name.localeCompare(b.name, 'ar')),
    )
  }

  async getSubject(id: string): Promise<Subject | null> {
    await wait(10)
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === id)
    return s && this.canSeeSubject(me, s) ? clone(s) : null
  }

  async saveSubject(input: SubjectInput): Promise<Subject> {
    await wait()
    const me = this.me()
    if (!canManageDepartment(me, input.department_id)) fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    const name = input.name.trim()
    if (!name) fail('اسم المادة مطلوب')
    const cw = round2(input.coursework_max)
    const cwp = round2(input.cw_practical_max)
    const pr = round2(input.practical_max)
    if (cw < 0 || pr < 0 || cw + pr > 100 || cwp < 0 || cwp > cw) fail('قيمة غير صالحة. تحقق من البيانات المدخلة.')
    const finalMin = input.final_min == null ? null : round2(input.final_min)
    if (finalMin != null && (finalMin < 0 || finalMin > 100 - cw)) fail('قيمة غير صالحة. تحقق من البيانات المدخلة.')
    if (this.db.subjects.some((s) => s.id !== input.id && sameClass(s, input) && s.term === input.term && s.name === name)) {
      fail('توجد مادة بنفس الاسم في هذا الصف والفصل.')
    }
    const next = { ...input, name, coursework_max: cw, cw_practical_max: cwp, practical_max: pr, final_max: finalMaxOf(cw, pr), ministerial: !!input.ministerial, final_min: finalMin }
    if (input.id) {
      const cur = this.db.subjects.find((s) => s.id === input.id) ?? fail('المادة غير موجودة')
      if (!canManageDepartment(me, cur.department_id)) fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
      const gs = this.db.grades.filter((g) => g.subject_id === cur.id)
      const withValues = gs.some(hasValues)
      if (!sameClass(cur, next) && withValues) fail('لا يمكن نقل مادة تحتوي على درجات إلى صف آخر')
      const schemeChanged = cur.coursework_max !== cw || cur.cw_practical_max !== cwp || cur.practical_max !== pr
      const locks = subjectLocks(me, cur)
      if (locks.result && (cur.term !== next.term || cur.units !== next.units || cur.ministerial !== next.ministerial)) {
        fail('لا يمكن تعديل الفصل أو الوحدات أو نوع المادة في قائمة مرسلة أو معتمدة. راجع الإدارة.')
      }
      if (locks.scheme && (schemeChanged || cur.final_min !== finalMin)) fail('لا يمكن تعديل توزيع الدرجات لقائمة مرسلة أو معتمدة')
      if (schemeChanged) {
        const tmax = cwTheoryMax(next)
        const bad = gs.some(
          (g) =>
            (g.cw_theory ?? 0) > tmax ||
            (cwp === 0 && g.cw_practical != null) ||
            (g.cw_practical ?? 0) > cwp ||
            (pr === 0 && g.final_practical != null) ||
            (g.final_practical ?? 0) > pr ||
            (g.final_theory ?? 0) > next.final_max,
        )
        if (bad) fail('توزيع الدرجات الجديد لا يتوافق مع درجات مُدخلة مسبقاً. عدّل الدرجات أولاً.')
      }
      const old = clone(cur)
      Object.assign(cur, next)
      this.linkTeachers(cur)
      this.audit('subject.update', 'subject', cur.id, cur.department_id, cur.name, { old, new: clone(cur) })
      this.persist()
      return clone(cur)
    }
    const s: Subject = {
      ...next,
      id: demoId('sb'),
      status: 'draft',
      status_note: null,
      submitted_at: null,
      submitted_by: null,
      reviewed_at: null,
      reviewed_by: null,
      r2_status: 'draft',
      r2_note: null,
      r2_submitted_at: null,
      r2_reviewed_at: null,
      r2_reviewed_by: null,
      cw_status: 'draft',
      cw_note: null,
      cw_submitted_at: null,
      cw_submitted_by: null,
      cw_reviewed_at: null,
      cw_reviewed_by: null,
    }
    this.db.subjects.push(s)
    this.linkTeachers(s)
    this.audit('subject.create', 'subject', s.id, s.department_id, s.name)
    this.persist()
    return clone(s)
  }

  async deleteSubject(id: string): Promise<void> {
    await wait()
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === id) ?? fail('المادة غير موجودة')
    if (!canManageDepartment(me, s.department_id)) fail('ليست لديك صلاحية حذف هذه المادة.')
    if (!isSuper(me) && this.db.grades.some((g) => g.subject_id === id && hasValues(g))) {
      fail('لا يمكن حذف مادة تحتوي على درجات. تواصل مع الإدارة.')
    }
    this.db.grades = this.db.grades.filter((g) => g.subject_id !== id)
    this.db.carried = this.db.carried.filter((c) => c.subject_id !== id)
    this.db.grants = this.db.grants.filter((g) => g.subject_id !== id)
    this.db.subjects = this.db.subjects.filter((x) => x.id !== id)
    this.audit('subject.delete', 'subject', id, s.department_id, s.name, { ...s })
    this.persist()
  }

  async copySubjects(from: ClassKey & { term: Term }, to: ClassKey & { term: Term }, withTeachers: boolean): Promise<number> {
    await wait()
    const me = this.me()
    if (!canManageDepartment(me, to.department_id)) fail('ليست لديك صلاحية على القسم الهدف')
    const src = this.db.subjects.filter((s) => sameClass(s, from) && s.term === from.term)
    let n = 0
    for (const s of src) {
      if (this.db.subjects.some((x) => sameClass(x, to) && x.term === to.term && x.name === s.name)) continue
      const c: Subject = {
        ...clone(s),
        ...{ year_id: to.year_id, department_id: to.department_id, stage: to.stage, shift: to.shift, term: to.term },
        id: demoId('sb'),
        teacher_ids: withTeachers ? [...s.teacher_ids] : [],
        status: 'draft',
        status_note: null,
        submitted_at: null,
        submitted_by: null,
        reviewed_at: null,
        reviewed_by: null,
        r2_status: 'draft',
        r2_note: null,
        r2_submitted_at: null,
        r2_reviewed_at: null,
        r2_reviewed_by: null,
        cw_status: 'draft',
        cw_note: null,
        cw_submitted_at: null,
        cw_submitted_by: null,
        cw_reviewed_at: null,
        cw_reviewed_by: null,
      }
      this.db.subjects.push(c)
      this.linkTeachers(c)
      this.audit('subject.create', 'subject', c.id, c.department_id, c.name)
      n++
    }
    this.persist()
    return n
  }

  async setSubjectStatus(id: string, status: SubjectStatus, note?: string | null, round: Round = 1): Promise<void> {
    await wait()
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === id) ?? fail('المادة غير موجودة')
    const n = note?.trim() || null
    const sup = isSuper(me)
    if (round === 2 && s.status !== 'approved') fail('يجب اعتماد نتائج الدور الأول قبل إجراءات الدور الثاني')
    const cur = round === 1 ? s.status : s.r2_status
    if (status === 'submitted') {
      if (cur !== 'draft' && cur !== 'returned') fail('لا يمكن إرسال القائمة في حالتها الحالية')
      const dept = this.dept(s.department_id)
      const block = round === 1 ? gradeEditBlock(me, s, this.db.settings, dept) : gradeEditBlockR2(me, s, this.db.settings, dept)
      if (block) fail(block)
    } else if (status === 'approved' || status === 'returned') {
      if (!canReview(me)) fail('التدقيق والاعتماد من صلاحية اللجنة الامتحانية والإدارة')
      if (status === 'approved' && cur === 'approved') fail('القائمة معتمدة مسبقاً')
      if (status === 'returned' && cur === 'approved' && !sup) fail('إعادة فتح قائمة معتمدة من صلاحية الإدارة العليا فقط')
      if (status === 'returned' && cur !== 'submitted' && cur !== 'approved') fail('لا يمكن إعادة قائمة لم تُرسل')
      if (status === 'returned' && !n) fail('يرجى كتابة ملاحظة توضح سبب الإعادة')
    } else if (status === 'draft') {
      if (!sup) fail('إعادة القائمة إلى مسودة من صلاحية الإدارة العليا فقط')
    }
    const now = new Date().toISOString()
    if (round === 1) {
      // اعتماد القائمة النهائية اعتمادٌ لسعيها أيضاً
      if (status === 'approved' && s.coursework_max > 0 && s.cw_status !== 'approved') {
        s.cw_status = 'approved'
        s.cw_reviewed_at = now
        s.cw_reviewed_by = me.id
      }
      s.status = status
      if (status === 'submitted') {
        s.submitted_at = now
        s.submitted_by = me.id
      } else {
        s.status_note = n
      }
      if (status === 'approved' || status === 'returned') {
        s.reviewed_at = now
        s.reviewed_by = me.id
      }
    } else {
      s.r2_status = status
      if (status === 'submitted') s.r2_submitted_at = now
      else s.r2_note = n
      if (status === 'approved' || status === 'returned') {
        s.r2_reviewed_at = now
        s.r2_reviewed_by = me.id
      }
    }
    const suffix = { submitted: ' — إرسال إلى اللجنة', approved: ' — اعتماد', returned: ' — إعادة للتعديل', draft: ' — إعادة إلى مسودة' }[status]
    this.audit(`subject.${status}`, 'subject', s.id, s.department_id, s.name + suffix + (round === 2 ? ' (الدور الثاني)' : ''), {
      from: cur,
      to: status,
      note: n,
      round,
    })
    this.persist()
  }

  async setCourseworkStatus(id: string, status: Exclude<SubjectStatus, 'draft'>, note?: string | null): Promise<void> {
    await wait()
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === id) ?? fail('المادة غير موجودة')
    const n = note?.trim() || null
    if (s.coursework_max <= 0) fail('لا يوجد سعي في هذه المادة')
    const cur = s.cw_status
    if (status === 'submitted') {
      if (cur !== 'draft' && cur !== 'returned') fail('لا يمكن رفع السعي في حالته الحالية')
      const block = courseworkEditBlock(me, s, this.db.settings, this.dept(s.department_id))
      if (block) fail(block)
    } else if (status === 'approved') {
      if (!canReview(me)) fail('تدقيق السعي واعتماده من صلاحية اللجنة الامتحانية والإدارة')
      if (cur === 'approved') fail('السعي معتمد مسبقاً')
      if (cur !== 'submitted' && !isSuper(me)) fail('لا يمكن اعتماد سعي لم يُرفع إلى اللجنة بعد')
    } else if (status === 'returned') {
      if (!canReopenCoursework(me)) fail('إعادة فتح السعي للتدريسي من صلاحية مدير النظام فقط')
      if (cur !== 'submitted' && cur !== 'approved') fail('السعي ليس مرفوعاً ولا معتمداً')
      if (s.status === 'submitted' || s.status === 'approved') fail('القائمة النهائية مرسلة أو معتمدة: أعدها للتعديل أولاً ثم أعد فتح السعي')
      if (!n) fail('يرجى كتابة ملاحظة توضح سبب إعادة الفتح')
    } else {
      fail('حالة غير معروفة')
    }
    const now = new Date().toISOString()
    s.cw_status = status
    if (status === 'submitted') {
      s.cw_submitted_at = now
      s.cw_submitted_by = me.id
    } else {
      s.cw_note = n
      s.cw_reviewed_at = now
      s.cw_reviewed_by = me.id
    }
    const suffix = { submitted: ' — رفع السعي إلى اللجنة الامتحانية', approved: ' — اعتماد السعي', returned: ' — إعادة فتح السعي للتدريسي' }[status]
    this.audit(`subject.cw_${status}`, 'subject', s.id, s.department_id, s.name + suffix, { from: cur, to: status, note: n })
    this.persist()
  }

  // ---------- الدرجات ----------
  // ---------- المواد المستوفاة للراسب المعيد (CLAUDE.md القسم 3-هـ) ----------
  private checkKeeper(ids: string[]) {
    const me = this.me()
    const list = ids.map((id) => this.db.students.find((x) => x.id === id))
    if (!list.length || list.some((st) => !st || !(canViewAll(me) || canManageDepartment(me, st.department_id)))) fail('ليست لديك صلاحية تثبيت المواد المستوفاة لطلبة هذا القسم')
  }

  /** القائمة المرسلة أو المعتمدة يثبّت فيها أعضاء اللجنة والإدارة وحدهم */
  private keptLocked(s: Subject | undefined) {
    const sent = (x: SubjectStatus) => x === 'submitted' || x === 'approved'
    return !!s && (sent(s.status) || sent(s.cw_status)) && !canViewAll(this.me())
  }

  private gradeOf(subjectId: string, studentId: string) {
    return this.db.grades.find((g) => g.subject_id === subjectId && g.student_id === studentId)
  }

  async keepPassed(rows: KeptRow[]): Promise<number> {
    await wait(120)
    if (!rows.length) fail('لا مواد لتثبيتها')
    this.checkKeeper(rows.map((r) => r.student_id))
    const find = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id)
    const checked = rows.map((r, i) => {
      const student = find(this.db.students, r.student_id)
      const old = find(this.db.students, r.from_id)
      const subject = find(this.db.subjects, r.subject_id)
      const from = find(this.db.subjects, r.from_subject_id)
      const grade = this.gradeOf(r.from_subject_id, r.from_id)
      const oldYear = old ? this.yearLabelOf(old.year_id) : ''
      const origin = from ? passedOrigin(from, grade, oldYear, this.db.settings) : null
      const error = keptError(
        {
          student, old, subject, from, grade, mark: r.mark, oldYear,
          earlier: !!old && !!student && oldYear.slice(0, 4) < this.yearLabelOf(student.year_id).slice(0, 4),
          outcome: old && this.outcomeNow(old),
          firstTerm: !!old && this.firstTermOf(old),
          again: rows.slice(0, i).some((x) => x.student_id === r.student_id && x.subject_id === r.subject_id),
          decided: this.db.grants.some((g) => g.approved_at && g.subject_id === r.subject_id && g.student_id === r.student_id),
          taken:
            rows.some((x, j) => j !== i && x.student_id === r.student_id && x.subject_id !== r.subject_id && x.from_subject_id === r.from_subject_id) ||
            this.db.grades.some((g) => g.student_id === r.student_id && g.subject_id !== r.subject_id && !!g.kept_year && !!g.kept_subject_id && g.kept_subject_id === origin?.kept_subject_id),
          locked: this.keptLocked(subject),
        },
        this.db.settings,
      )
      return { r, student, subject, from, origin, error }
    })
    const bad = [...new Set(checked.flatMap((x) => (x.error ? [`${x.student?.full_name ?? ''} (${x.error})`.trim()] : [])))].sort()
    if (bad.length) fail(`لم تُثبَّت أي مادة: ${bad.slice(0, 5).join('، ')}. راجع القائمة بعد تحديثها`)
    const logs = new Map<string, { st: Student; subjects: Record<string, unknown>[] }>()
    for (const { r, student, subject, from, origin } of checked) {
      const { mark, ...source } = origin!
      const entered = this.writeKept(subject!, student!, { final_override: mark, ...source }, `مادة ${KEPT_WORD} من سنة سابقة`)
      const log = logs.get(r.student_id) ?? { st: student!, subjects: [] }
      log.subjects.push({ name: subject!.name, ...(from!.name === subject!.name ? {} : { from: from!.name }), mark, year: source.kept_year, ...(entered ? { entered } : {}) })
      logs.set(r.student_id, log)
    }
    for (const { st, subjects } of logs.values()) this.audit('student.keep', 'student', st.id, st.department_id, `${st.full_name} — عدد المواد: ${subjects.length}`, { subjects })
    this.persist()
    return rows.length
  }

  /** يكتب الدرجة المستوفاة أو يفرغها، ويعيد ما كان مُدخلاً في المادة هذه السنة */
  private writeKept(s: Subject, st: Student, v: Pick<Grade, 'final_override' | 'kept_year' | 'kept_subject_id' | 'kept_student_id'>, reason: string) {
    const entry = ['cw_theory', 'cw_practical', 'final_practical', 'final_theory', 'special', 'r2_final_practical', 'r2_final_theory', 'r2_special'] as const
    const now = new Date().toISOString()
    let g = this.gradeOf(s.id, st.id)
    const old = g ? Object.fromEntries([...entry, 'final_override' as const, 'kept_year' as const].map((k) => [k, g![k] ?? null])) : null
    const entered = g && !g.kept_year ? Object.fromEntries(entry.flatMap((k) => (g![k] == null ? [] : [[k, g![k]]]))) : {}
    if (old && old.final_override === v.final_override && old.kept_year === v.kept_year && g!.kept_subject_id === v.kept_subject_id) return null
    if (!g) this.db.grades.push((g = { subject_id: s.id, student_id: st.id, note: null } as unknown as Grade))
    Object.assign(g, Object.fromEntries(entry.map((k) => [k, null])), { decision: null, r2_decision: null, ...v, updated_at: now, cw_updated_at: now, updated_by: this.me().id })
    this.audit(old ? 'grade.update' : 'grade.create', 'grade', s.id, s.department_id, `${s.name} — ${st.full_name}`, {
      subject_id: s.id, student_id: st.id, old, new: { ...Object.fromEntries(entry.map((k) => [k, null])), final_override: v.final_override, kept_year: v.kept_year }, reason,
    })
    return Object.keys(entered).length ? entered : null
  }

  async releaseKept(keys: KeptKey[], reason: string): Promise<number> {
    await wait(80)
    const why = reason.trim()
    if (!why) fail('اكتب سبب إلغاء التثبيت')
    this.checkKeeper(keys.map((k) => k.student_id))
    const list = keys.map((k) => ({ st: this.db.students.find((x) => x.id === k.student_id)!, s: this.db.subjects.find((x) => x.id === k.subject_id), g: this.gradeOf(k.subject_id, k.student_id) }))
    const bad = list.flatMap(({ s, g }) => (!g?.kept_year ? [`${s?.name ?? '—'} (ليست مثبتة)`] : this.keptLocked(s) ? [`${s!.name} (قائمتها مرسلة أو معتمدة، فيلغي تثبيتها أعضاء اللجنة الامتحانية أو الإدارة)`] : []))
    if (bad.length) fail(`لم يُلغَ أي تثبيت: ${[...new Set(bad)].sort().join('، ')}`)
    const logs = new Map<string, { st: Student; subjects: Record<string, unknown>[] }>()
    for (const { st, s, g } of list) {
      const log = logs.get(st.id) ?? { st, subjects: [] }
      log.subjects.push({ name: s!.name, mark: g!.final_override, year: g!.kept_year })
      logs.set(st.id, log)
      // يبقى أصلها دليلاً على أنها أُلغيت قصداً
      this.writeKept(s!, st, { final_override: null, kept_year: null, kept_subject_id: g!.kept_subject_id ?? s!.id, kept_student_id: g!.kept_student_id }, `إلغاء تثبيت مادة مستوفاة: ${why}`)
    }
    for (const { st, subjects } of logs.values()) this.audit('student.release', 'student', st.id, st.department_id, `${st.full_name} — عدد المواد: ${subjects.length}`, { subjects, reason: why })
    this.persist()
    return list.length
  }

  /** مؤجل اجتاز كل مواد الفصل الأول (first_term_passed) */
  private firstTermOf(st: Student): boolean {
    return st.status === 'postponed' && firstTermPassed(this.db.subjects.filter((s) => sameClass(s, st)), (id) => this.gradeOf(id, st.id), this.db.settings)
  }

  /** اجتاز مادة لها مقابل في صفه الجديد ولم تُثبَّت ولم يُلغَ تثبيتها، أو لم يُثبَّت له شيء وبقيت مادتان بلا مقابل بالاسم (كما في repeater_alerts) */
  private keptWaiting(st: Student, old: Student): boolean {
    const mine = new Map(this.db.grades.filter((g) => g.student_id === st.id && (g.kept_year || g.kept_subject_id)).map((g) => [g.subject_id, g]))
    const used = new Set([...mine.values()].flatMap((g) => (g.kept_year && g.kept_subject_id ? [g.kept_subject_id] : [])))
    const [now, before] = [st, old].map((x) => this.db.subjects.filter((s) => sameClass(s, x)))
    const pairs = matchSubjects(now, before)
    const matched = new Set([...pairs.values()].map((x) => x.id))
    const away = old.status === 'postponed'
    const firstTerm = this.firstTermOf(old)
    const free = (p: Subject) => {
      if (!staysKept(old, p, this.gradeOf(p.id, old.id), firstTerm)) return false
      const origin = passedOrigin(p, this.gradeOf(p.id, old.id), this.yearLabelOf(old.year_id), this.db.settings)
      return !!origin && !used.has(origin.kept_subject_id)
    }
    const todo = now.filter((s) => !mine.has(s.id))
    return todo.some((s) => pairs.has(s.id) && free(pairs.get(s.id)!)) || (mine.size === 0 && todo.some((s) => !pairs.has(s.id) && (!away || s.term === 1)) && before.some((p) => !matched.has(p.id) && free(p)))
  }

  async repeaterAlerts(yearId: string): Promise<RepeaterAlert[]> {
    await wait(20)
    const me = this.me()
    const start = Number(this.yearLabelOf(yearId).slice(0, 4))
    const before = this.db.years.find((y) => Number(y.label.slice(0, 4)) === start - 1)
    const subjectById = new Map(this.db.subjects.map((x) => [x.id, x]))
    const markOf = (subjectId: string | null | undefined, studentId: string | null | undefined) => {
      const s = subjectId ? subjectById.get(subjectId) : undefined
      const old = studentId ? this.db.students.find((x) => x.id === studentId) : undefined
      if (!s || !old || !staysKept(old, s, this.gradeOf(s.id, old.id), this.firstTermOf(old))) return null
      return passedOrigin(s, this.gradeOf(s.id, old.id), this.yearLabelOf(s.year_id), this.db.settings)?.mark ?? null
    }
    return this.db.students
      .filter((st) => st.year_id === yearId && st.status === 'active' && (canViewAll(me) || (me.role === 'head' && me.department_id === st.department_id)))
      .flatMap((st): RepeaterAlert[] => {
        const kept = this.db.grades.filter((g) => g.student_id === st.id && g.kept_year)
        const stale = kept.filter((g) => subjectById.has(g.kept_subject_id ?? '') && markOf(g.kept_subject_id, g.kept_student_id) !== g.final_override).length
        // سجله الذي رُحّل منه أولاً، ثم سجل من لم تُؤجَّل دراسته
        const rank = (o: Student) => (o.id === st.promoted_from ? 0 : o.status === 'postponed' ? 2 : 1)
        const [old] = this.db.students.filter((o) => o.year_id === before?.id && o.status !== 'withdrawn' && o.department_id === st.department_id && o.stage === st.stage && sameStudent(st, o)).sort((a, b) => rank(a) - rank(b))
        const waiting = !!old && this.keptWaiting(st, old) && (old.status === 'postponed' || this.outcomeNow(old) === 'fail')
        return waiting || stale ? [{ student_id: st.id, full_name: st.full_name, department_id: st.department_id, stage: st.stage, shift: st.shift, waiting, stale }] : []
      })
  }

  async getGrades(subjectIds: string[]): Promise<Grade[]> {
    await wait(20)
    const me = this.me()
    const visible = new Set(
      this.db.subjects.filter((s) => subjectIds.includes(s.id) && this.canSeeSubject(me, s) && !this.gradesHidden(me, s)).map((s) => s.id),
    )
    const rows = clone(this.db.grades.filter((g) => visible.has(g.subject_id)))
    // كما في قاعدة البيانات: التدريسي يتسلّم السعي والحالة الخاصة والملاحظة، ولا يصله شيء من الامتحان النهائي
    if (isTeacherOnly(me)) {
      return rows.map((g) => ({
        ...g,
        final_practical: null,
        final_theory: null,
        r2_final_practical: null,
        r2_final_theory: null,
        r2_special: null,
        decision: null,
        r2_decision: null,
        final_override: null,
        kept_subject_id: null,
        kept_student_id: null,
        legacy: null,
        updated_at: g.cw_updated_at ?? g.updated_at,
        updated_by: null,
      }))
    }
    return attachCarried(rows, this.db.carried.filter((c) => visible.has(c.subject_id)).map(this.withYear))
  }

  // ---------- امتحان المواد المحمل بها ----------
  private yearLabelOf = (id: string) => this.db.years.find((y) => y.id === id)?.label ?? ''
  private withYear = (c: CarriedGrade): YearCarried => ({ ...clone(c), exam_year: this.yearLabelOf(c.exam_year_id) })

  async listCarried(subjectIds: string[]): Promise<YearCarried[]> {
    await wait(20)
    const me = this.me()
    const mine = new Set(this.db.subjects.filter((s) => subjectIds.includes(s.id) && (canViewAll(me) || (me.role === 'head' && me.department_id === s.department_id))).map((s) => s.id))
    return this.db.carried.filter((c) => mine.has(c.subject_id)).map(this.withYear)
  }

  /** الحفظ والاعتماد بقواعد الدالة save_carried_grade: يعيد السجل الجديد دون كتابته */
  private prepareCarried(k: CarriedKey, values: Partial<CarriedValues>, approve: boolean) {
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === k.subject_id) ?? fail('المادة غير موجودة')
    const block = carriedEditBlock(me, s.department_id, this.db.settings, this.dept(s.department_id))
    if (block) fail(block)
    if (approve && !canApproveCarried(me)) fail(CARRIED_APPROVE_BLOCK)
    const st = this.db.students.find((x) => x.id === k.student_id)
    if (!st || !sameClass(st, s)) return fail('الطالب لا ينتمي إلى صف هذه المادة')
    if (s.stage > 3) fail('لا تحميل في المرحلة الرابعة')
    const examYear = this.yearLabelOf(k.exam_year_id)
    if (!examYear || examYear <= this.yearLabelOf(s.year_id)) fail(`امتحان المادة المحمل بها يكون في سنة دراسية لاحقة لسنة التحميل (${this.yearLabelOf(s.year_id)})`)
    const original = computeRow(s, this.db.grades.find((g) => g.subject_id === s.id && g.student_id === st.id), this.db.settings)
    const settled = s.status === 'approved' && (s.r2_status === 'approved' || original.overridden)
    if (!settled || original.finalPassed !== false) fail(`الطالب مجتاز لمادة «${s.name}» أو لم تُعتمد نتيجتها بعد الدور الثاني، فلا امتحان تحميل له فيها`)
    const cls = this.db.subjects.filter((x) => sameClass(x, s))
    const gradeOf = (id: string) => this.db.grades.find((g) => g.subject_id === id && g.student_id === st.id)
    if (st.status !== 'active' || !carriedAtYearEnd(cls, gradeOf, this.rules)) fail(`${st.full_name} ليس «ناجحاً بالتحميل» في نتيجة سنته المعتمدة، فلا امتحان تحميل له`)
    const old = this.db.carried.find((c) => sameCarried(c, k)) ?? null
    const next = nextCarried(s, old, values, this.db.settings, { approve, name: st.full_name })
    if ('error' in next) return fail(next.error)
    const now = new Date().toISOString()
    const row = {
      ...carriedKey(k),
      ...next.values,
      approved_round: next.approved_round,
      updated_at: now,
      updated_by_name: me.full_name,
      approved_at: approve ? now : (old?.approved_at ?? null),
      approved_by_name: approve ? me.full_name : (old?.approved_by_name ?? null),
    }
    return { s, st, old, row, approve, examYear }
  }

  private writeCarried({ s, st, old, row, approve, examYear }: ReturnType<DemoBackend['prepareCarried']>) {
    const facts = (c: CarriedGrade | null) => (c ? { ...carriedValues(c), approved_round: c.approved_round } : null)
    const details = { subject_id: s.id, student_id: st.id, exam_year: examYear, old: facts(old), new: facts(row) }
    if (old) Object.assign(old, row)
    else this.db.carried.push(row)
    const suffix = approve ? ` — اعتماد ${row.approved_round === 1 ? 'الدور الأول' : 'الدور الثاني'}` : ''
    this.audit(approve ? 'carried.approve' : 'carried.save', 'carried', s.id, s.department_id, `${s.name} — ${st.full_name}${suffix}`, details)
  }

  async saveCarried(k: CarriedKey, values: Partial<CarriedValues>, approve = false): Promise<void> {
    await wait(80)
    this.writeCarried(this.prepareCarried(k, values, approve))
    this.persist()
  }

  async approveCarried(keys: CarriedKey[]): Promise<number> {
    await wait(80)
    // كلها أو لا شيء (كالمعاملة في قاعدة البيانات)
    keys.map((k) => this.prepareCarried(k, {}, true)).forEach((x) => this.writeCarried(x))
    this.persist()
    return keys.length
  }

  /** السجل ومادته وطالبه بعد التحقق من الصلاحية */
  private carriedOf(k: CarriedKey, approve: boolean) {
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === k.subject_id) ?? fail('المادة غير موجودة')
    const block = carriedEditBlock(me, s.department_id, this.db.settings, this.dept(s.department_id))
    if (block) fail(block)
    if (approve && !canApproveCarried(me)) fail(CARRIED_APPROVE_BLOCK)
    const c = this.db.carried.find((x) => sameCarried(x, k))
    return { s, c, name: `${s.name} — ${this.db.students.find((x) => x.id === k.student_id)?.full_name ?? ''}` }
  }

  async reopenCarried(k: CarriedKey, reason: string): Promise<void> {
    await wait()
    const { s, c, name } = this.carriedOf(k, true)
    const why = reason.trim()
    if (!why) fail('اكتب سبب إلغاء الاعتماد')
    if (!c?.approved_round) return fail('لا يوجد اعتماد لإلغائه')
    const from = c.approved_round
    // إلغاء اعتماد الدور الأول يمحو درجات دورٍ ثانٍ لم تُعتمد
    if (from === 1) Object.assign(c, { r2_final_practical: null, r2_final_theory: null, r2_special: null })
    c.approved_round = (from - 1) as 0 | 1
    c.updated_at = new Date().toISOString()
    c.updated_by_name = this.me().full_name
    this.audit('carried.reopen', 'carried', s.id, s.department_id, name, { student_id: k.student_id, reason: why, old: { approved_round: from }, new: { approved_round: c.approved_round } })
    this.persist()
  }

  async deleteCarried(k: CarriedKey): Promise<void> {
    await wait()
    const { s, c, name } = this.carriedOf(k, false)
    if (!c) return
    if (c.approved_round > 0) fail('لا تُحذف درجة معتمدة. ألغِ الاعتماد أولاً')
    this.db.carried = this.db.carried.filter((x) => x !== c)
    this.audit('carried.delete', 'carried', s.id, s.department_id, name, { student_id: k.student_id, old: carriedValues(c) })
    this.persist()
  }

  // ---------- درجات القرار (بقواعد الدوال save_decision وpropose_decision_grants وما بعدها) ----------
  async listDecisions(yearId: string): Promise<DecisionBook> {
    await wait(20)
    const me = this.me()
    if (!canViewAll(me) && me.role !== 'head') return { decisions: [], grants: [] }
    const decisions = this.db.decisions.filter((d) => d.year_id === yearId).sort((a, b) => a.created_at.localeCompare(b.created_at))
    const ids = new Set(decisions.map((d) => d.id))
    const mine = new Set(this.db.subjects.filter((s) => canViewAll(me) || s.department_id === me.department_id).map((s) => s.id))
    return clone({ decisions, grants: this.db.grants.filter((g) => ids.has(g.decision_id) && mine.has(g.subject_id)) })
  }

  private decisionTitle(d: MarkDecision) {
    const letter = [d.letter_no && ` — الكتاب ${d.letter_no}`, d.letter_date && ` في ${d.letter_date.replace(/-/g, '/')}`].filter(Boolean).join('')
    return `قرار ${d.marks} ${d.marks >= 3 && d.marks <= 10 ? 'درجات' : 'درجة'} (الدور ${d.round === 1 ? 'الأول' : 'الثاني'})${letter}`
  }

  async saveDecision(input: DecisionInput): Promise<string> {
    await wait(80)
    const me = this.me()
    if (!canPrepareDecisions(me)) fail(DECISION_PREPARE_BLOCK)
    const old = input.id ? (this.db.decisions.find((d) => d.id === input.id) ?? fail('القرار غير موجود')) : null
    const text = (v: string | null | undefined) => v?.trim() || null
    const now = new Date().toISOString()
    const d: MarkDecision = {
      id: old?.id ?? demoId('dec'),
      year_id: old?.year_id ?? input.year_id,
      marks: input.marks,
      basis: input.basis,
      round: input.round,
      scope: input.scope,
      stages: input.stages?.length ? [...new Set(input.stages)].sort() : null,
      only_change: input.only_change,
      adds_to: input.adds_to || null,
      authority: text(input.authority),
      letter_no: text(input.letter_no),
      letter_date: input.letter_date || null,
      council_ref: text(input.council_ref),
      notes: text(input.notes),
      created_at: old?.created_at ?? now,
      created_by_name: old ? old.created_by_name : me.full_name,
      updated_at: now,
      updated_by_name: me.full_name,
    }
    if (!Number.isInteger(d.marks) || d.marks < 1 || d.marks > 50) fail('درجات القرار عدد صحيح بين 1 و50')
    if (d.round !== 1 && d.round !== 2) fail('حدد الدور الذي يشمله القرار')
    if (d.adds_to) {
      const prev = this.db.decisions.find((x) => x.id === d.adds_to)
      if (!prev || prev.year_id !== d.year_id || prev.round !== d.round || prev.basis !== d.basis) return fail('يُجمع القرار مع قرار سابق في السنة والدور نفسيهما وبطريقة الاحتساب نفسها')
      if (this.db.decisions.some((x) => x.adds_to === d.adds_to && x.id !== d.id)) fail('القرار السابق مجموع مع قرار آخر')
      if (chainOf(prev, this.db.decisions).some((x) => x.id === d.id)) fail('لا يُجمع القرار مع نفسه')
    }
    if (old) {
      if ((old.round !== d.round || old.basis !== d.basis) && this.db.decisions.some((x) => x.adds_to === old.id)) fail('قرار آخر يُجمع مع هذا القرار، فلا يتغير دوره أو طريقة احتسابه')
      const rules = (x: MarkDecision) => JSON.stringify([x.marks, x.basis, x.round, x.scope, x.stages, x.only_change, x.adds_to])
      const linked = new Set([old.id, ...this.db.decisions.filter((x) => x.adds_to === old.id).map((x) => x.id)])
      if (rules(old) !== rules(d) && this.db.grants.some((g) => linked.has(g.decision_id))) fail('سُجلت درجات بهذا القرار فلا تتغير شروطه. أزلها أولاً (الكتاب والملاحظات تُعدَّل في أي وقت)')
      if ((!d.letter_no || !d.letter_date) && this.db.grants.some((g) => g.decision_id === old.id && g.approved_at)) fail('للقرار درجات معتمدة، فلا يُحذف عدد الكتاب أو تاريخه')
    }
    const facts = ({ marks, basis, round, scope, stages, only_change, adds_to, authority, letter_no, letter_date, council_ref, notes }: MarkDecision) => ({ marks, basis, round, scope, stages, only_change, adds_to, authority, letter_no, letter_date, council_ref, notes })
    const before = old && facts(old)
    if (old) Object.assign(old, d)
    else this.db.decisions.push(d)
    this.audit('decision.save', 'decision', d.id, null, this.decisionTitle(d), { old: before, new: facts(d) })
    this.persist()
    return d.id
  }

  async deleteDecision(id: string): Promise<void> {
    await wait()
    if (!canPrepareDecisions(this.me())) fail(DECISION_PREPARE_BLOCK)
    const d = this.db.decisions.find((x) => x.id === id)
    if (!d) return
    if (this.db.grants.some((g) => g.decision_id === id && g.approved_at)) fail('لا يُحذف قرار له درجات معتمدة. ألغِها أولاً')
    if (this.db.decisions.some((x) => x.adds_to === id)) fail('قرار آخر يُجمع مع هذا القرار. عدّله أولاً')
    this.db.decisions = this.db.decisions.filter((x) => x.id !== id)
    this.db.grants = this.db.grants.filter((g) => g.decision_id !== id)
    this.audit('decision.delete', 'decision', id, null, this.decisionTitle(d), { old: d })
    this.persist()
  }

  private decisionOf = (id: string) => this.db.decisions.find((x) => x.id === id) ?? fail('القرار غير موجود')

  /** سطر واحد في سجل العمليات لكل قسم شملته العملية */
  private auditGrants(action: string, d: MarkDecision, items: GrantInput[], reason?: string) {
    const byDept = new Map<string, GrantInput[]>()
    for (const x of items) {
      const dept = this.db.subjects.find((s) => s.id === x.subject_id)?.department_id ?? ''
      byDept.set(dept, [...(byDept.get(dept) ?? []), x])
    }
    for (const [dept, list] of byDept)
      this.audit(action, 'decision', d.id, dept, this.decisionTitle(d), {
        students: new Set(list.map((x) => x.student_id)).size,
        subjects: list.length,
        marks: list.reduce((a, x) => a + x.marks, 0),
        ...(reason ? { reason } : {}),
        items: list.map((x) => ({ student: this.db.students.find((s) => s.id === x.student_id)?.full_name, subject: this.db.subjects.find((s) => s.id === x.subject_id)?.name, before: x.before, marks: x.marks, after: x.before + x.marks })),
      })
  }

  /** فحص مادة بقواعد decision_grant_error. grants = ما سُجل من قرارات عداها */
  private checkGrant(d: MarkDecision, x: GrantInput, grants: DecisionGrant[]) {
    const subject = this.db.subjects.find((s) => s.id === x.subject_id) ?? fail('المادة غير موجودة')
    const student = this.db.students.find((s) => s.id === x.student_id) ?? fail('الطالب غير موجود')
    const grade = this.db.grades.find((g) => g.subject_id === x.subject_id && g.student_id === x.student_id)
    const barred = d.round === 2 && this.barredIn(subject).has(student.id)
    const error = grantError({ decision: d, all: this.db.decisions, grants, subject, student, grade, item: x, settings: this.db.settings, barred })
    if (error) fail(error)
    return { grade: grade!, subject, student }
  }

  async proposeGrants(decisionId: string, items: GrantInput[]): Promise<number> {
    await wait(80)
    const me = this.me()
    if (!canPrepareDecisions(me)) fail(DECISION_PREPARE_BLOCK)
    const d = this.decisionOf(decisionId)
    const same = (g: DecisionGrant) => items.some((x) => x.subject_id === g.subject_id && x.student_id === g.student_id)
    // تُبنى القائمة الجديدة كاملة ثم تُكتب (كلها أو لا شيء). مادة مقترحة من قبل بهذا القرار: يحل الجديد محلها
    const next = this.db.grants.filter((g) => !(g.decision_id === d.id && !g.approved_at && same(g)))
    const now = new Date().toISOString()
    for (const x of items) {
      this.checkGrant(d, x, next)
      next.push({ decision_id: d.id, subject_id: x.subject_id, student_id: x.student_id, round: d.round, marks: x.marks, before: x.before, after: x.before + x.marks, created_at: now, created_by_name: me.full_name, approved_at: null, approved_by_name: null })
    }
    this.db.grants = next
    this.auditGrants('decision.propose', d, items)
    this.persist()
    return items.length
  }

  async removeGrants(decisionId: string, items: GrantKey[]): Promise<number> {
    await wait()
    if (!canPrepareDecisions(this.me())) fail(DECISION_PREPARE_BLOCK)
    const d = this.decisionOf(decisionId)
    const gone = this.db.grants.filter((g) => g.decision_id === d.id && !g.approved_at && items.some((x) => x.subject_id === g.subject_id && x.student_id === g.student_id))
    if (!gone.length) return 0
    this.db.grants = this.db.grants.filter((g) => !gone.includes(g))
    this.auditGrants('decision.remove', d, gone)
    this.persist()
    return gone.length
  }

  /** يكتب درجات القرار في سجل الدرجة، أو يمحوها عند الإلغاء */
  private writeDecision(d: MarkDecision, x: DecisionGrant, marks: number | null, reason: string) {
    const g = this.db.grades.find((y) => y.subject_id === x.subject_id && y.student_id === x.student_id)
    const s = this.db.subjects.find((y) => y.id === x.subject_id)
    const st = this.db.students.find((y) => y.id === x.student_id)
    if (!g || !s) return
    const field = d.round === 2 ? 'r2_decision' : 'decision'
    const old = g[field] ?? null
    Object.assign(g, { [field]: marks, updated_at: new Date().toISOString(), updated_by: this.me().id })
    this.audit('grade.update', 'grade', s.id, s.department_id, `${s.name} — ${st?.full_name ?? ''}`, { subject_id: s.id, student_id: x.student_id, old: { [field]: old }, new: { [field]: marks }, reason })
  }

  async approveGrants(decisionId: string, items: GrantKey[]): Promise<number> {
    await wait(100)
    const me = this.me()
    if (!canApproveDecisions(me)) fail(DECISION_APPROVE_BLOCK)
    const d = this.decisionOf(decisionId)
    if (!d.letter_no || !d.letter_date) fail('أدخل عدد الكتاب وتاريخه قبل الاعتماد')
    const list = items.map((k) => {
      const x = this.db.grants.find((g) => g.decision_id === d.id && !g.approved_at && g.subject_id === k.subject_id && g.student_id === k.student_id)
      if (!x) return fail(`${this.db.students.find((s) => s.id === k.student_id)?.full_name ?? ''}: ليست في قائمة المصادقة`)
      this.checkGrant(d, x, this.db.grants.filter((g) => g !== x))
      return x
    })
    const now = new Date().toISOString()
    for (const x of list) {
      this.writeDecision(d, x, x.marks, this.decisionTitle(d))
      Object.assign(x, { approved_at: now, approved_by_name: me.full_name })
    }
    this.auditGrants('decision.approve', d, list)
    this.persist()
    return list.length
  }

  async revokeGrants(decisionId: string, items: GrantKey[], reason: string): Promise<number> {
    await wait(80)
    if (!canApproveDecisions(this.me())) fail(DECISION_APPROVE_BLOCK)
    const why = reason.trim()
    if (!why) fail('اكتب سبب الإلغاء')
    const d = this.decisionOf(decisionId)
    const gone = this.db.grants.filter((g) => g.decision_id === d.id && g.approved_at && items.some((x) => x.subject_id === g.subject_id && x.student_id === g.student_id))
    for (const x of gone) this.writeDecision(d, x, null, `إلغاء ${this.decisionTitle(d)}: ${why}`)
    this.db.grants = this.db.grants.filter((g) => !gone.includes(g))
    if (gone.length) this.auditGrants('decision.revoke', d, gone, why)
    this.persist()
    return gone.length
  }

  async saveGrades(subjectId: string, rows: GradeRowInput[], reason?: string | null): Promise<string> {
    await wait(120)
    const me = this.me()
    const s = this.db.subjects.find((x) => x.id === subjectId) ?? fail('المادة غير موجودة')
    if (!canWriteSubject(me, s)) fail('ليست لديك صلاحية على درجات هذه المادة')
    const dept = this.dept(s.department_id)
    if (this.gradesHidden(me, s)) fail(courseworkEditBlock(me, s, this.db.settings, dept) ?? 'إدخال الدرجات مغلق حالياً')
    const cwBlock = courseworkEditBlock(me, s, this.db.settings, dept)
    const r1Block = gradeEditBlock(me, s, this.db.settings, dept)
    const r2Block = gradeEditBlockR2(me, s, this.db.settings, dept)
    // تُحدَّث الحقول المرسلة فقط (كقاعدة البيانات)، والتدريسي تُقبل منه حقول السعي والحالة الخاصة والملاحظة
    const allowed: readonly GradeInputKey[] = isTeacherOnly(me) ? TEACHER_KEYS : INPUT_KEYS
    // الحالة الخاصة والملاحظة: بقواعد السعي للتدريسي، وبقواعد القائمة النهائية لغيره
    const snBlock = isTeacherOnly(me) ? cwBlock : r1Block
    const why = reason?.trim() || null
    const tmax = cwTheoryMax(s)
    const check = (v: number | null, max: number, label: string) => {
      if (v != null && (v < 0 || v > max)) fail(`درجة ${label} يجب أن تكون بين 0 و ${max}`)
    }
    const CW = ['cw_theory', 'cw_practical'] as const
    const SN = ['special', 'note'] as const
    const R1 = ['final_practical', 'final_theory'] as const
    const R2 = ['r2_final_practical', 'r2_final_theory', 'r2_special'] as const
    // تحقق كامل قبل أي كتابة (كالمعاملة في قاعدة البيانات)
    const prepared = rows.map((r) => {
      const st = this.db.students.find((x) => x.id === r.student_id)
      if (!st || !sameClass(st, s)) fail('الطالب لا ينتمي إلى صف هذه المادة')
      const cur = this.db.grades.find((g) => g.subject_id === subjectId && g.student_id === st!.id)
      if (cur?.kept_year && (Object.keys(r) as GradeInputKey[]).some((k) => allowed.includes(k) && k !== 'note' && r[k] != null))
        fail(`${st!.full_name} مستوفٍ لهذه المادة من ${cur.kept_year}، فلا تُدخل له فيها درجة. إن كان عليه أن يعيدها فألغِ التثبيت من صفحة «ترحيل الطلبة»`)
      const has = (k: GradeInputKey) => allowed.includes(k) && Object.prototype.hasOwnProperty.call(r, k)
      const pick = <K extends GradeInputKey>(k: K) => (has(k) ? (r[k] ?? null) : (cur?.[k] ?? null))
      const v = {
        cw_theory: tmax > 0 ? pick('cw_theory') : null,
        cw_practical: s.cw_practical_max > 0 ? pick('cw_practical') : null,
        final_practical: s.practical_max > 0 ? pick('final_practical') : null,
        final_theory: s.final_max > 0 ? pick('final_theory') : null,
        special: pick('special') || null,
        note: (has('note') ? r.note?.trim() : cur?.note) || null,
        r2_final_practical: s.practical_max > 0 ? pick('r2_final_practical') : null,
        r2_final_theory: s.final_max > 0 ? pick('r2_final_theory') : null,
        r2_special: pick('r2_special') || null,
      }
      check(v.cw_theory, tmax, 'السعي (النظري)')
      check(v.cw_practical, s.cw_practical_max, 'السعي (العملي)')
      check(v.final_practical, s.practical_max, 'العملي النهائي')
      check(v.final_theory, s.final_max, 'الامتحان النهائي')
      check(v.r2_final_practical, s.practical_max, 'العملي النهائي (الدور الثاني)')
      check(v.r2_final_theory, s.final_max, 'الامتحان النهائي (الدور الثاني)')
      const cwChanged = cur ? CW.some((f) => (cur[f] ?? null) !== v[f]) : CW.some((f) => v[f] != null)
      const snChanged = cur ? SN.some((f) => (cur[f] ?? null) !== v[f]) : SN.some((f) => v[f] != null)
      const r1Changed = cur ? R1.some((f) => (cur[f] ?? null) !== v[f]) : R1.some((f) => v[f] != null)
      const r2Changed = cur ? R2.some((f) => (cur[f] ?? null) !== v[f]) : R2.some((f) => v[f] != null)
      if (!cur && !cwChanged && !snChanged && !r1Changed && !r2Changed && cwBlock && r1Block) fail(cwBlock)
      // مادة لها قرار معتمد: لا تتغير درجتها قبل إلغائه (الملاحظة وحدها تُكتب)
      if ((cwChanged || r1Changed || r2Changed || (cur?.special ?? null) !== v.special) && this.db.grants.some((g) => g.approved_at && g.subject_id === s.id && g.student_id === st!.id))
        fail(`لـ ${st!.full_name} درجة قرار معتمدة في هذه المادة. ألغِها من صفحة «درجات القرار» قبل تعديل درجته`)
      if (cwChanged) {
        if (cwBlock) fail(cwBlock)
        if ((s.cw_status === 'approved' || s.status === 'approved') && !why) fail('تعديل سعي معتمد يتطلب ذكر سبب التعديل')
      }
      if (snChanged) {
        if (snBlock) fail(snBlock)
        if (s.status === 'approved' && !why) fail('تعديل قائمة معتمدة يتطلب ذكر سبب التعديل')
      }
      if (r1Changed) {
        if (r1Block) fail(r1Block)
        if (s.status === 'approved' && !why) fail('تعديل قائمة معتمدة يتطلب ذكر سبب التعديل')
      }
      if (r2Changed) {
        if (r2Block) fail(r2Block)
        if (s.r2_status === 'approved' && !why) fail('تعديل قائمة الدور الثاني المعتمدة يتطلب ذكر سبب التعديل')
      }
      if (R2.some((f) => v[f] != null)) {
        const res = computeRow(s, { ...cur, ...v }, this.db.settings)
        if (v.special == null && res.total == null) fail('درجات الدور الأول للطالب غير مكتملة')
        if (v.special == null && res.total != null && res.passed) fail('الطالب ناجح في الدور الأول ولا يحتاج إلى دور ثانٍ')
        if (this.rules.round1_rules?.[s.year_id]) {
          if (v.r2_special === 'postponed') fail('لا يجوز تأجيل امتحان الدور الثاني (المادة 9 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026)')
          const bar = r2Changed ? this.barredIn(s).get(st!.id) : undefined
          if (bar === 'absence') fail('الغائب بلا عذر عن الدور الأول راسب ولا يحق له الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026). إن كان غيابه بعذر مشروع فسجّله «مؤجلاً» في الدور الأول')
          if (bar === 'half') fail('الطالب لم يجتز أكثر من نصف المواد في الدور الأول، فهو راسب ولا يحق له الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026)')
        }
      }
      return { st: st!, v, cur, changed: cwChanged || snChanged || r1Changed || r2Changed, cwChanged }
    })
    const now = new Date().toISOString()
    const fields = [...CW, ...SN, ...R1, ...R2]
    for (const { st, v, cur, changed, cwChanged } of prepared) {
      if (!changed) continue
      if (cur) {
        const old = Object.fromEntries(fields.map((f) => [f, cur[f] ?? null]))
        Object.assign(cur, v, { updated_at: now, updated_by: me.id }, cwChanged ? { cw_updated_at: now } : {})
        this.audit('grade.update', 'grade', subjectId, s.department_id, `${s.name} — ${st.full_name}`, { subject_id: subjectId, student_id: st.id, old, new: v, reason: why })
      } else {
        this.db.grades.push({ subject_id: subjectId, student_id: st.id, ...v, updated_at: now, updated_by: me.id, cw_updated_at: cwChanged ? now : null })
        this.audit('grade.create', 'grade', subjectId, s.department_id, `${s.name} — ${st.full_name}`, { subject_id: subjectId, student_id: st.id, old: null, new: v, reason: why })
      }
    }
    this.persist()
    return now
  }

  // ---------- المتابعة والسجل ----------
  async listProgress(yearId: string): Promise<SubjectProgress[]> {
    await wait(20)
    const me = this.me()
    const st = this.db.settings
    const subjects = this.db.subjects.filter((s) => s.year_id === yearId && this.canSeeSubject(me, s))
    // فهرسة مرة واحدة بدل البحث في كل الدرجات والطلبة لكل مادة
    const ids = new Set(subjects.map((s) => s.id))
    const bySubject = new Map<string, Map<string, Grade>>()
    for (const g of this.db.grades) {
      if (!ids.has(g.subject_id)) continue
      let m = bySubject.get(g.subject_id)
      if (!m) bySubject.set(g.subject_id, (m = new Map()))
      m.set(g.student_id, g)
    }
    const classKey = (k: ClassKey) => `${k.year_id}|${k.department_id}|${k.stage}|${k.shift}`
    // الراسبون في الدور الأول (المادة 8) لا يُعدّون من طلبة الدور الثاني
    const barred = new Map<string, ReturnType<typeof barredFromRound2>>()
    for (const s of subjects) if (!isTeacherOnly(me) && !barred.has(classKey(s))) barred.set(classKey(s), this.barredIn(s))
    const byClass = new Map<string, Student[]>()
    for (const x of this.db.students) {
      if (x.year_id !== yearId || x.status !== 'active') continue
      const k = classKey(x)
      const list = byClass.get(k)
      if (list) list.push(x)
      else byClass.set(k, [x])
    }
    return subjects
      .map((s) => {
        // المستوفي للمادة من سنة سابقة من طلبة الصف لا من طلبة المادة (كما في subject_progress، وللتدريسي أيضاً)
        const roster = byClass.get(classKey(s)) ?? []
        const cls = roster.filter((x) => !bySubject.get(s.id)?.get(x.id)?.kept_year)
        // كما في قاعدة البيانات: الدرجات المحجوبة لا تدخل في إحصاءات التدريسي
        // والتدريسي لا يقرأ جدول الدرجات أصلاً فلا تُحسب له (يحسب سعيه من سعي مواده)
        const gmap = this.gradesHidden(me, s) || isTeacherOnly(me) ? new Map<string, Grade>() : (bySubject.get(s.id) ?? new Map<string, Grade>())
        const rs = cls.map((x) => computeRow(s, gmap.get(x.id), st))
        const totals = rs.map((r) => r.total).filter((t): t is number => t != null)
        const second = rs.filter((r, i) => r.complete && r.needsR2 && !barred.get(classKey(s))?.has(cls[i].id))
        return {
          subject_id: s.id,
          year_id: s.year_id,
          department_id: s.department_id,
          stage: s.stage,
          shift: s.shift,
          term: s.term,
          status: s.status,
          n_students: cls.length,
          n_complete: rs.filter((r) => r.complete).length,
          n_pass: rs.filter((r) => r.total != null && r.passed).length,
          n_fail: rs.filter((r) => r.total != null && !r.passed).length,
          n_special: rs.filter((r) => r.special != null).length,
          avg_total: totals.length ? round2(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
          r2_status: s.r2_status,
          n_r2_needed: second.length,
          n_r2_done: second.filter((r) => r.r2Complete).length,
          cw_status: s.cw_status,
          n_cw_complete: cls.filter((x) => courseworkComplete(s, gmap.get(x.id))).length,
          n_kept: roster.length - cls.length,
        }
      })
  }

  // ---------- الخطة الدراسية ----------
  async listCurriculum(departmentId: string): Promise<CurriculumItem[]> {
    await wait(15)
    this.me()
    return clone(
      this.db.curriculum
        .filter((c) => c.department_id === departmentId)
        .sort((a, b) => a.stage - b.stage || a.term - b.term || a.sort - b.sort),
    )
  }

  async saveCurriculum(c: CurriculumInput): Promise<void> {
    await wait()
    const me = this.me()
    if (!canManageDepartment(me, c.department_id)) fail('ليست لديك صلاحية تعديل الخطة الدراسية لهذا القسم.')
    const name = c.name.trim()
    if (!name) fail('اسم المادة مطلوب')
    if (this.db.curriculum.some((x) => x.id !== c.id && x.department_id === c.department_id && x.stage === c.stage && x.term === c.term && x.name === name)) {
      fail('توجد مادة بنفس الاسم في هذه المرحلة والفصل من الخطة.')
    }
    const item: CurriculumItem = {
      ...c,
      id: c.id ?? demoId('cur'),
      name,
      name_en: c.name_en?.trim() || null,
      category: c.category?.trim() || null,
      language: c.language?.trim() || null,
    }
    const i = this.db.curriculum.findIndex((x) => x.id === item.id)
    if (i >= 0) this.db.curriculum[i] = item
    else this.db.curriculum.push(item)
    this.persist()
  }

  async deleteCurriculum(id: string): Promise<void> {
    await wait()
    const me = this.me()
    const c = this.db.curriculum.find((x) => x.id === id) ?? fail('المادة غير موجودة في الخطة')
    if (!canManageDepartment(me, c.department_id)) fail('ليست لديك صلاحية تعديل الخطة الدراسية لهذا القسم.')
    this.db.curriculum = this.db.curriculum.filter((x) => x.id !== id)
    this.persist()
  }

  // ---------- الإعلانات (نفس قواعد قاعدة البيانات) ----------
  private canReadAnnouncement(p: Profile, a: Announcement) {
    if (canViewAll(p) || a.created_by === p.id) return true
    if (a.expires_at && new Date(a.expires_at) <= new Date()) return false
    if (a.publish_at && new Date(a.publish_at) > new Date()) return false
    const dept =
      a.department_id == null ||
      belongsTo(p, a.department_id) ||
      this.db.subjects.some((s) => s.department_id === a.department_id && s.teacher_ids.includes(p.id))
    if (a.audience === 'students') return false
    const who = a.audience === 'all' || (a.audience === 'teachers' && (p.role === 'teacher' || p.role === 'head')) || (a.audience === 'heads' && p.role === 'head')
    return dept && who
  }

  private canEditAnnouncement(p: Profile, a: Pick<Announcement, 'department_id'> & { created_by?: string | null }) {
    if (isSuper(p)) return true
    return p.role === 'head' && a.department_id != null && a.department_id === p.department_id && (a.created_by === undefined || a.created_by === p.id)
  }

  async listAnnouncements(): Promise<Announcement[]> {
    await wait(15)
    const me = this.me()
    return clone(
      this.db.announcements
        .filter((a) => this.canReadAnnouncement(me, a))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at)),
    )
  }

  async saveAnnouncement(a: AnnouncementInput): Promise<void> {
    await wait()
    const me = this.me()
    const title = a.title.trim()
    if (!title) fail('عنوان الإعلان مطلوب')
    const now = new Date().toISOString()
    // كفحص announcements_guard في قاعدة البيانات: ما لم يُذكر من الحقول الجديدة يبقى كما هو
    const shape = (cur: Partial<Announcement>) => {
      const kind = a.kind ?? cur.kind ?? 'general'
      const students = a.audience === 'students'
      const given = a.schedule === undefined ? cur.schedule : a.schedule
      const schedule = kind === 'general' ? null : kind === 'event' ? (given ?? []) : cleanSessions(given ?? [])
      if (schedule && !schedule.length) fail(kind === 'event' ? 'حدد تاريخ الموعد' : 'أضف إلى الجدول امتحاناً واحداً على الأقل')
      if (schedule?.some((s) => !isDate(s.d))) fail('تاريخ غير صالح')
      if (schedule?.some((s) => s.rows?.some((r) => a.department_id && r.dept !== a.department_id))) fail('في الجدول امتحان لقسم آخر غير القسم الذي يُنشر له الإعلان')
      const link = a.link_url === undefined ? cur.link_url : a.link_url
      if (link && !/^https?:\/\/[^\s<>"]+$/i.test(link)) fail('الرابط غير صالح: يبدأ بـ https:// وبلا فراغات')
      const stages = a.stages === undefined ? cur.stages : a.stages
      const raise = (a.revision ?? 0) > (cur.revision ?? 1) && !!a.id
      return {
        kind,
        schedule,
        link_url: link || null,
        link_label: (link && (a.link_label === undefined ? cur.link_label : a.link_label)) || null,
        stages: students && kind !== 'exams' && stages?.length ? [...new Set(stages)].sort() : null,
        shift: students && kind !== 'exams' ? ((a.shift === undefined ? cur.shift : a.shift) ?? null) : null,
        publish_at: (a.publish_at === undefined ? cur.publish_at : a.publish_at) ?? null,
        revision: (cur.revision ?? 1) + (raise ? 1 : 0),
        revised_at: raise ? now : (cur.revised_at ?? null),
        push: a.push ?? cur.push ?? false,
      }
    }
    if (a.id) {
      const cur = this.db.announcements.find((x) => x.id === a.id) ?? fail('الإعلان غير موجود')
      if (!this.canEditAnnouncement(me, cur) || !this.canEditAnnouncement(me, { department_id: a.department_id })) fail('ليست لديك صلاحية تعديل هذا الإعلان.')
      const next = shape(cur)
      if (next.revision !== (cur.revision ?? 1)) this.db.views[cur.id] = 0
      const before = clone(cur)
      Object.assign(cur, { ...a, ...next, title, body: a.body.trim(), updated_at: now })
      const keys = (['title', 'body', 'level', 'audience', 'department_id', 'kind', 'stages', 'shift', 'pinned', 'publish_at', 'expires_at', 'link_url', 'link_label', 'revision'] as const).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(cur[k] ?? null))
      const pick = (x: Announcement) => Object.fromEntries(keys.map((k) => [k, x[k]]))
      const [gone, added] = [scheduleLines(before.schedule, this.db.departments), scheduleLines(cur.schedule, this.db.departments)]
      const moved = JSON.stringify(gone) !== JSON.stringify(added)
      this.audit('announcement.update', 'announcement', cur.id, cur.department_id, `تعديل إعلان: ${title}`, keys.length || moved ? {
        old: { ...pick(before), ...(moved && { schedule: gone.filter((x) => !added.includes(x)).join('\n') || null }) },
        new: { ...pick(cur), ...(moved && { schedule: added.filter((x) => !gone.includes(x)).join('\n') || null }) },
      } : null)
    } else {
      if (!this.canEditAnnouncement(me, { department_id: a.department_id })) fail('ليست لديك صلاحية نشر إعلان لهذه الجهة')
      const item: Announcement = {
        ...a,
        ...shape({}),
        id: demoId('an'),
        title,
        body: a.body.trim(),
        created_by: me.id,
        created_by_name: me.title ? `${me.title} ${me.full_name}` : me.full_name,
        created_at: now,
        updated_at: now,
      }
      this.db.announcements.push(item)
      this.audit('announcement.create', 'announcement', item.id, item.department_id, `نشر إعلان: ${title}`)
    }
    this.persist()
  }

  async deleteAnnouncement(id: string): Promise<void> {
    await wait()
    const me = this.me()
    const a = this.db.announcements.find((x) => x.id === id) ?? fail('الإعلان غير موجود')
    if (!this.canEditAnnouncement(me, a)) fail('ليست لديك صلاحية حذف هذا الإعلان.')
    this.db.announcements = this.db.announcements.filter((x) => x.id !== id)
    this.audit('announcement.delete', 'announcement', id, a.department_id, `حذف إعلان: ${a.title}`)
    this.persist()
  }

  async announcementAudience(): Promise<AnnouncementClass[]> {
    await wait(10)
    const me = this.me()
    const out = new Map<string, AnnouncementClass>()
    for (const st of this.db.students) {
      if (st.year_id !== this.db.settings.current_year_id || st.status !== 'active' || !(canViewAll(me) || (me.role === 'head' && st.department_id === me.department_id))) continue
      const k = `${st.department_id}|${st.stage}|${st.shift}`
      const c = out.get(k) ?? { department_id: st.department_id, stage: st.stage, shift: st.shift, accounts: 0, former: 0, missing: 0 }
      if (this.db.portal.accounts[st.id]) c.accounts++
      else c.missing++
      out.set(k, c)
    }
    return [...out.values()]
  }

  async announcementReach(): Promise<AnnouncementReach[]> {
    const me = this.me()
    const classes = await this.announcementAudience()
    return this.db.announcements
      .filter((a) => a.audience === 'students' && this.canReadAnnouncement(me, a))
      .map((a) => {
        const { reach } = audienceOf({ kind: a.kind ?? 'general', department_id: a.department_id, stages: a.stages ?? null, shift: a.shift ?? null, sessions: a.schedule ?? [] }, classes)
        return { id: a.id, accounts: reach, seen: Math.min(reach, this.db.views[a.id] ?? 0), phones: this.db.push?.sent[`${a.id}|${a.revision ?? 1}`] ?? null }
      })
  }

  // ---------- إشعارات الهاتف: محاكاة بلا إرسال ----------
  private get push() {
    return (this.db.push ??= { ready: false, opened: false, test_login: null, sent: {} })
  }
  async pushOverview(): Promise<PushOverview> {
    await wait(10)
    const me = this.me()
    if (!canViewAll(me) && me.role !== 'head') fail('ليست لديك صلاحية لتنفيذ هذه العملية.')
    const { ready, opened, test_login } = this.push
    return { ready, opened, scheduled: ready, reached: ready, checking: false, version: null, test_login: this.portalManage(me) ? test_login : null, students: opened ? 1 : 0, test_phones: test_login ? 1 : 0 }
  }
  async pushSetup(): Promise<void> {
    await wait()
    if (!this.portalManage(this.me())) fail('ربط الإشعارات من صلاحية مدير النظام أو العميد فقط')
    this.push.ready = true
    this.persist()
  }
  async pushSave(opened: boolean, testLogin: string | null): Promise<void> {
    await wait()
    if (!this.portalManage(this.me())) fail('إدارة بوابة الطالب من صلاحية مدير النظام أو العميد فقط')
    Object.assign(this.push, { opened, test_login: testLogin })
    this.persist()
  }
  async pushTest(): Promise<{ ok: number }> {
    await wait()
    return { ok: this.push.test_login ? 1 : 0 }
  }
  async pushRun(): Promise<{ ok: number }> {
    await wait()
    let ok = 0
    for (const a of this.db.announcements) {
      const k = `${a.id}|${a.revision ?? 1}`
      if (!this.push.ready || !a.push || k in this.push.sent || (a.publish_at && new Date(a.publish_at) > new Date())) continue
      ok += this.push.sent[k] = 1
    }
    this.persist()
    return { ok }
  }

  async listAudit(f: AuditFilter): Promise<AuditEntry[]> {
    await wait(20)
    const me = this.me()
    const term = f.search ? normalizeArabic(f.search) : ''
    return clone(
      this.db.audit
        .filter(
          (a) =>
            (canViewAll(me) || (me.role === 'head' && a.department_id === me.department_id)) &&
            (!f.department_id || a.department_id === f.department_id) &&
            (!f.action || a.action === f.action) &&
            (!f.action_prefix || a.action.startsWith(f.action_prefix)) &&
            (!f.before_id || a.id < f.before_id) &&
            (!term || normalizeArabic(`${a.summary ?? ''} ${a.user_name ?? ''}`).includes(term)),
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, f.limit ?? 100),
    )
  }

  async schemaVersion(): Promise<number> {
    return SCHEMA_VERSION
  }

  async exportSnapshot(): Promise<Record<string, unknown>> {
    await wait()
    const me = this.me()
    if (me.role !== 'admin' && me.role !== 'dean') fail('النسخ الاحتياطي من صلاحية مدير النظام والعميد')
    this.audit('backup.export', 'session', null, null, 'تصدير نسخة احتياطية كاملة')
    this.persist()
    return {
      exported_at: new Date().toISOString(),
      source: 'demo',
      settings: [clone(this.db.settings)],
      departments: clone(this.db.departments),
      academic_years: clone(this.db.years),
      profiles: this.db.profiles.map((p) => this.strip(p)),
      students: clone(this.db.students),
      subjects: clone(this.db.subjects),
      grades: clone(this.db.grades),
      carried_grades: clone(this.db.carried),
      mark_decisions: clone(this.db.decisions),
      decision_grants: clone(this.db.grants),
      curriculum: clone(this.db.curriculum),
      announcements: clone(this.db.announcements),
      grade_appeals: clone(this.db.portal.appeals ?? []),
    }
  }

  async logEvent(action: string, summary?: string | null, details?: Record<string, unknown> | null): Promise<void> {
    if (!this.db.sessionUserId) return
    const me = this.db.profiles.find((p) => p.id === this.db.sessionUserId)
    this.audit(action, 'session', null, me?.department_id ?? null, summary ?? action, details ?? null)
    this.persist()
  }
}
