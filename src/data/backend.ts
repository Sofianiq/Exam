import type { AppealStatus, GradeAppeal,
  PortalCard,
  PortalHistoryReport,
  PortalKind,
  PortalOverview,
  PortalPublishPayload,
  PortalSettings,
  PortalTerm,
  AcademicYear,
  AccountInput,
  Announcement,
  AnnouncementClass,
  AnnouncementInput,
  AnnouncementReach,
  PushOverview,
  AccountUpdate,
  AuditEntry,
  AuditFilter,
  CarriedKey,
  CarriedValues,
  ClassKey,
  CurriculumInput,
  CurriculumItem,
  DecisionBook,
  DecisionInput,
  Department,
  Grade,
  GradeRowInput,
  GrantInput,
  GrantKey,
  KeptKey,
  KeptRow,
  Profile,
  PromotionRow,
  RepeaterAlert,
  Round,
  Settings,
  Student,
  StudentStatus,
  Subject,
  SubjectInput,
  SubjectProgress,
  SubjectStatus,
  Term,
  VerifiedResult,
  YearCarried,
} from '../lib/types'

export interface SubjectFilter {
  year_id: string
  department_id?: string
  stage?: number
  shift?: ClassKey['shift']
  term?: Term
  teacher_id?: string
}

/** الجنس والرقم الجامعي: الحقل غير المرسل يبقى كما هو */
export interface StudentDetails {
  gender?: Student['gender']
  student_no?: string | null
}

export interface StudentPatch extends StudentDetails {
  full_name?: string
  status?: StudentStatus
  notes?: string | null
}

/** إصدار قاعدة البيانات الذي كُتبت له هذه الواجهة (schema_version في supabase/schema.sql) */
export const SCHEMA_VERSION = 24

/** طبقة الوصول للبيانات — لها تنفيذان: Supabase (الإنتاج) والوضع التجريبي المحلي */
export interface Backend {
  readonly mode: 'supabase' | 'demo'

  currentProfile(): Promise<Profile | null>
  signIn(username: string, password: string): Promise<Profile>
  signOut(): Promise<void>
  changeOwnPassword(current: string, next: string): Promise<void>
  onAuthLost(cb: () => void): () => void

  getSettings(): Promise<Settings>
  updateSettings(patch: Partial<Omit<Settings, 'entry_open'>>): Promise<void>
  setEntryOpen(open: boolean, departmentId?: string | null): Promise<void>

  listDepartments(): Promise<Department[]>
  saveDepartment(d: Partial<Department> & Pick<Department, 'name' | 'code'>): Promise<void>
  deleteDepartment(id: string): Promise<void>

  listYears(): Promise<AcademicYear[]>
  createYear(label: string): Promise<AcademicYear>
  deleteYear(id: string): Promise<void>
  /** الاستثناء الوزاري لسنة من أحكام المادة 8 (من 2026-2027): للعميد ومدير النظام */
  setYearExceptions(id: string, e: { allow_r2_over_half: boolean; allow_r2_absent: boolean }): Promise<void>

  listProfiles(): Promise<Profile[]>
  createAccount(a: AccountInput): Promise<string>
  updateAccount(a: AccountUpdate): Promise<void>
  resetPassword(userId: string, password: string): Promise<void>
  deleteAccount(userId: string): Promise<void>

  listStudents(k: ClassKey): Promise<Student[]>
  /** كل طلبة السنة الدراسية (حسب صلاحيات المستخدم) — للإحصائيات */
  listYearStudents(yearId: string): Promise<Student[]>
  getStudent(id: string): Promise<Student | null>
  searchStudents(yearId: string, query: string): Promise<Student[]>
  addStudents(k: ClassKey, names: string[]): Promise<{ added: number; skipped: string[] }>
  updateStudent(id: string, patch: StudentPatch): Promise<void>
  /** الجنس والرقم الجامعي لمجموعة طلبة دفعة واحدة. يعيد عدد من تغيّرت بياناتهم */
  setStudentDetails(rows: ({ id: string } & StudentDetails)[]): Promise<number>
  deleteStudent(id: string): Promise<void>
  reorderStudents(ids: string[]): Promise<void>
  /**
   * ترحيل طلبة إلى السنة التالية (CLAUDE.md القسم 3-د): كلهم أو لا أحد. seen طلبة السنة الجديدة كما عُرضوا على المستخدم؛
   * فإن أُضيف إليها أحد، أو تغيّرت نتيجة بعد المراجعة، رُفض الترحيل. يعيد عدد من أُضيفوا
   */
  promoteStudents(fromYearId: string, toYearId: string, rows: PromotionRow[], seen: string[]): Promise<number>
  /** التراجع عن ترحيل صف (بصفه في السنة المنتهية)، ما لم تُدخل درجة لأحد طلبته في السنة الجديدة. يعيد عدد من حُذفوا */
  undoPromotion(from: ClassKey): Promise<number>
  /**
   * تثبيت المواد المستوفاة للراسبين المعيدين (CLAUDE.md القسم 3-هـ): كلها أو لا شيء. تُرفض إن خالفت درجةٌ أصلها المعتمد،
   * وما أُدخل للطالب في المادة هذه السنة يُمسح وتبقى قيمته في سجل العمليات. يعيد عددها
   */
  keepPassed(rows: KeptRow[]): Promise<number>
  /** إلغاء تثبيت مواد مع ذكر السبب: تعود فارغة ليؤديها الطالب. يعيد عددها */
  releaseKept(keys: KeptKey[], reason: string): Promise<number>
  /** المعيدون في السنة الذين لم تُثبَّت موادهم المستوفاة، أو تغيّر أصل ما ثُبّت لهم */
  repeaterAlerts(yearId: string): Promise<RepeaterAlert[]>

  listSubjects(f: SubjectFilter): Promise<Subject[]>
  getSubject(id: string): Promise<Subject | null>
  saveSubject(s: SubjectInput): Promise<Subject>
  deleteSubject(id: string): Promise<void>
  copySubjects(from: ClassKey & { term: Term }, to: ClassKey & { term: Term }, withTeachers: boolean): Promise<number>
  setSubjectStatus(id: string, status: SubjectStatus, note?: string | null, round?: Round): Promise<void>
  /** السعي: رفعه إلى اللجنة (submitted) / اعتماده (approved) / إعادة فتحه للتدريسي بإذن مدير النظام (returned مع ملاحظة) */
  setCourseworkStatus(id: string, status: Exclude<SubjectStatus, 'draft'>, note?: string | null): Promise<void>

  listCurriculum(departmentId: string): Promise<CurriculumItem[]>
  saveCurriculum(c: CurriculumInput): Promise<void>
  deleteCurriculum(id: string): Promise<void>

  /** الأقسام الإضافية التي يدرّس فيها التدريسي (المقرر يربط قسمه أو يلغيه فقط) */
  setTeacherDepartments(userId: string, departmentIds: string[]): Promise<void>

  /** سجلات الطالب في كل السنوات (بالرقم الجامعي) */
  findStudentsByNo(studentNo: string): Promise<Student[]>


  // بوابة الطالب (تطبيق مستقل): الحسابات والبطاقات والنشر — تُدار من نظام اللجنة
  portalOverview(yearId: string): Promise<PortalOverview>
  portalSaveSettings(s: Pick<PortalSettings, 'enabled' | 'portal_url' | 'notice'> & { exam_url?: string | null }): Promise<void>
  /** ينشئ حسابات الدخول لطلبة صف (أو قسم كامل عند إغفال المرحلة والدراسة) */
  portalGenerateAccounts(k: { year_id: string; department_id: string; stage?: number; shift?: ClassKey['shift'] }): Promise<{ created: number; linked: number; history?: number }>
  /** يربط سجلات الطلبة في السنوات الأخرى بحساباتهم ليروا كل مراحلهم (لقسم واحد، أو لكل الأقسام عند إغفاله) */
  portalLinkHistory(departmentId?: string | null): Promise<{ linked: number }>
  /** من ينقصه سجل سنة سابقة في البوابة (مع مرشحين للربط)، وما لم يُنشر من نتائج السنوات السابقة */
  portalHistoryReport(yearId: string, departmentId?: string | null): Promise<PortalHistoryReport>
  /** ربط يدوي بين سجلين للطالب نفسه في سنتين مختلفتين */
  portalLinkPair(studentId: string, otherId: string): Promise<{ moved: number }>
  portalCards(k: ClassKey): Promise<PortalCard[]>
  portalResetCode(studentId: string): Promise<{ login_id: string; code: string }>
  /** notified: كم هاتفاً دخل الطابور، حين يُطلب الإشعار (الإصدار 23). ويُرسل بـ pushRun */
  portalPublish(p: PortalPublishPayload): Promise<{ students: number; notified?: number }>
  portalUnpublish(k: ClassKey, term: PortalTerm, kind: PortalKind): Promise<void>

  /** حجب نتيجة طالب مؤقتاً عن بوابة الطالب وصفحة التحقق، أو رفع الحجب (الإدارة واللجنة الامتحانية) */
  setResultWithheld(studentId: string, withheld: boolean, reason?: string | null): Promise<void>
  /** طلبات إعادة النظر لطلبة السنة الدراسية (حسب صلاحية المستخدم) */
  listAppeals(yearId: string): Promise<GradeAppeal[]>
  /** رد اللجنة على طلب إعادة النظر */
  respondAppeal(id: string, status: AppealStatus, response?: string | null): Promise<void>
  /** فتح باب طلبات إعادة النظر أو إغلاقه */
  setAppealsOpen(open: boolean, note?: string | null): Promise<void>

  /** التحقق العام من نتيجة طالب برمز QR (لا يتطلب تسجيل الدخول) — null إذا كان الرمز غير صحيح */
  verifyResult(code: string): Promise<VerifiedResult | null>

  // الإعلانات (تُعاد الإعلانات التي يحق للمستخدم قراءتها فقط، الأحدث أولاً)
  listAnnouncements(): Promise<Announcement[]>
  saveAnnouncement(a: AnnouncementInput): Promise<void>
  deleteAnnouncement(id: string): Promise<void>
  /** لإعلانات الطلبة التي يقرؤها الناشر: كم طالباً يصله كل منها، وكم اطّلع عليه */
  announcementReach(): Promise<AnnouncementReach[]>
  /** طلبة كل صف: من يصلهم الإعلان، ومن هم بلا حساب في البوابة (المقرر: قسمه) */
  announcementAudience(): Promise<AnnouncementClass[]>

  // إشعارات الهاتف (وظيفة Supabase باسم push)
  pushOverview(): Promise<PushOverview>
  /** ربط الوظيفة بعد نشرها: تولّد مفاتيحها مرة واحدة */
  pushSetup(): Promise<void>
  /** لمن تُفتح: لكل الطلبة، أو لرقم دخول التجربة وحده */
  pushSave(opened: boolean, testLogin: string | null): Promise<void>
  /** إشعار تجريبي إلى هواتف رقم التجربة */
  pushTest(): Promise<{ ok: number }>
  /** إرسال ما ينتظر الآن. وما تعذر تعيده القاعدة وحدها */
  pushRun(): Promise<{ ok: number }>

  /**
   * درجات المواد (حسب الصلاحية)، ومعها آخر امتحان تحميل معتمد (Grade.carried).
   * التدريسي يتسلّم السعي فقط: درجات الامتحان النهائي لا تصله أصلاً
   */
  getGrades(subjectIds: string[]): Promise<Grade[]>
  saveGrades(subjectId: string, rows: GradeRowInput[], reason?: string | null): Promise<string>

  // امتحان المواد المحمل بها: درجات جديدة في سنة لاحقة تحل محل القديمة بعد اعتمادها (CLAUDE.md القسم 3-أ)
  /** كل امتحانات التحميل في هذه المواد، المعتمد وغيره، في كل السنوات */
  listCarried(subjectIds: string[]): Promise<YearCarried[]>
  /** يحفظ الحقول المرسلة وحدها، ويعتمد الدور إن طُلب (الأول، ثم الثاني لمن لم يجتز) */
  saveCarried(k: CarriedKey, values: Partial<CarriedValues>, approve?: boolean): Promise<void>
  /** اعتماد مجموعة دفعة واحدة: كلها أو لا شيء. يعيد عددها */
  approveCarried(keys: CarriedKey[]): Promise<number>
  /** إلغاء آخر اعتماد مع ذكر السبب، فتعود الدرجة السابقة إلى سجل الطالب */
  reopenCarried(k: CarriedKey, reason: string): Promise<void>
  /** حذف إدخال لم يُعتمد */
  deleteCarried(k: CarriedKey): Promise<void>

  // درجات القرار (CLAUDE.md القسم 3-ج): لكل كتاب رسمي سجل، ولكل طالب ما أُضيف إلى كل مادة ودرجتها قبله
  listDecisions(yearId: string): Promise<DecisionBook>
  /** ينشئ القرار أو يعدّله، ويعيد معرّفه. شروطه تُقفل متى سُجلت به درجات */
  saveDecision(d: DecisionInput): Promise<string>
  deleteDecision(id: string): Promise<void>
  /** إعداد قائمة المصادقة: كلها أو لا شيء، ولا أثر لها في الدرجات. يعيد عدد المواد */
  proposeGrants(decisionId: string, items: GrantInput[]): Promise<number>
  /** إزالة ما لم يُعتمد من القائمة */
  removeGrants(decisionId: string, items: GrantKey[]): Promise<number>
  /** اعتماد القائمة بعد المصادقة: تُضاف الدرجات فتصبح كل مادة 50 */
  approveGrants(decisionId: string, items: GrantKey[]): Promise<number>
  /** إلغاء درجات معتمدة مع ذكر السبب: تعود الدرجة كما كانت */
  revokeGrants(decisionId: string, items: GrantKey[], reason: string): Promise<number>

  listProgress(yearId: string): Promise<SubjectProgress[]>
  listAudit(f: AuditFilter): Promise<AuditEntry[]>
  /** إصدار قاعدة البيانات (0 = أقدم من أول إصدار يُعلن رقمه) */
  schemaVersion(): Promise<number>
  logEvent(action: string, summary?: string | null, details?: Record<string, unknown> | null): Promise<void>

  /** نسخة احتياطية كاملة لكل البيانات المسموح للمستخدم برؤيتها */
  exportSnapshot(): Promise<Record<string, unknown>>
}

export class AppError extends Error {
  /** خطأ اتصال مؤقت (إنترنت منقطع أو خادم لا يستجيب): تُعاد المحاولة تلقائياً ولا يعني أن البيانات غير موجودة */
  readonly network: boolean
  /** ومنه: الطلب وصل والخادم تأخر في الرد حتى أُلغي، فليست المشكلة في اتصال المستخدم */
  readonly slow: boolean
  /** قاعدة البيانات أقدم من الواجهة: الدالة أو العمود المطلوب غير موجود بعد */
  readonly outdated: boolean
  constructor(message: string, opts: { network?: boolean; slow?: boolean; outdated?: boolean } = {}) {
    super(message)
    this.network = !!opts.network
    this.slow = !!opts.slow
    this.outdated = !!opts.outdated
  }
}

export const isNetworkError = (e: unknown): boolean => e instanceof AppError && e.network
export const isSlowServer = (e: unknown): boolean => e instanceof AppError && e.slow
