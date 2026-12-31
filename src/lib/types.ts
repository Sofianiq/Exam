export type Role = 'admin' | 'dean' | 'assistant_dean' | 'committee' | 'head' | 'teacher'
export type Shift = 'morning' | 'evening'
export type Term = 1 | 2
export type SubjectStatus = 'draft' | 'submitted' | 'returned' | 'approved'
export type SpecialCode = 'absent' | 'postponed' | 'banned'
export type StudentStatus = 'active' | 'withdrawn' | 'postponed'

export interface Department {
  id: string
  name: string
  code: string
  has_evening: boolean
  stages: number
  entry_open: boolean
  sort: number
  /** اسم رئيس القسم (يُطبع في نتيجة الطالب) */
  head_name: string | null
}

export interface AcademicYear {
  id: string
  label: string
  /** استثناء وزاري لهذه السنة: يدخل الدور الثاني من لم يجتز أكثر من نصف المواد (المادة 8/أولاً من تعليمات 11 لسنة 2026) */
  allow_r2_over_half?: boolean
  /** استثناء وزاري لهذه السنة: يدخل الدور الثاني من غاب بلا عذر عن الدور الأول (المادة 8/ثانياً) */
  allow_r2_absent?: boolean
}

/** أحكام الرسوب في الدور الأول السارية في سنة (المادة 8) */
export interface Round1Rules {
  half: boolean
  absence: boolean
}

export interface Profile {
  id: string
  username: string
  full_name: string
  title: string | null
  role: Role
  department_id: string | null
  /** أقسام أخرى يدرّس فيها التدريسي (غير قسمه الأساسي) */
  extra_department_ids: string[]
  active: boolean
  must_change_password: boolean
  created_at: string
}

export interface GradeBand {
  min: number
  label: string
}

export interface Settings {
  university_name: string
  college_name: string
  entry_open: boolean
  pass_mark: number
  grade_scale: GradeBand[]
  idle_minutes: number
  current_year_id: string | null
  /** سقف درجة الدور الثاني (null = بدون سقف) */
  second_round_cap: number | null
  /** أقصى عدد مواد يُسمح بتحميلها في النتيجة السنوية بعد الدور الثاني (ناجح بالتحميل)؛ أكثر منها = راسب */
  max_failed_subjects: number
  /** الدرجات المخصومة من مجموع الدور الثاني للناجح فيه (بحد أدنى درجة النجاح)، ولا تُخصم للمؤجل بعذر */
  second_round_deduction: number
  /** حجب الدرجات عن التدريسيين عند غلق الإدخال */
  hide_grades_when_closed: boolean
  /** أسماء الموقعين على النتيجة الرسمية */
  dean_name: string | null
  committee_head_name: string | null
  /** أحكام الدور الأول لكل سنة (حسب معرّفها)، تُبنى من السنوات الدراسية عند الدخول ولا تُحفظ مع الإعدادات */
  round1_rules?: Record<string, Round1Rules>
}

/** صف دراسي: سنة + قسم + مرحلة + دراسة */
export interface ClassKey {
  year_id: string
  department_id: string
  stage: number
  shift: Shift
}

export interface Student extends ClassKey {
  id: string
  seq: number
  full_name: string
  status: StudentStatus
  notes: string | null
  /** رمز التحقق من النتيجة (يُطبع مع رمز QR) */
  verify_code: string
  /** الرقم الجامعي للطالب (يربط سجلاته عبر السنوات) */
  student_no?: string | null
  gender?: 'male' | 'female' | null
  /** عملية الترحيل التي أنشأت الطالب (للتراجع) */
  legacy_import_id?: string | null
  /** سجل الطالب في السنة السابقة، إن رُحّل منها (CLAUDE.md القسم 3-د) */
  promoted_from?: string | null
  /** حساب الطالب في البوابة: يجمع سجلاته في كل السنوات */
  portal_account_id?: string | null
  /** النتيجة محجوبة مؤقتاً عن بوابة الطالب وصفحة التحقق (الدرجات لا تتغير) */
  result_withheld?: boolean
  /** ملاحظة تظهر للطالب في البوابة */
  withheld_reason?: string | null
  withheld_at?: string | null
  withheld_by_name?: string | null
}

/** سطر ترحيل واحد كما راجعه المستخدم؛ وتعيد قاعدة البيانات احتساب النتيجة قبل قبوله */
export interface PromotionRow {
  /** سجل الطالب في السنة المنتهية */
  id: string
  result: 'pass' | 'carry' | 'fail' | 'postponed'
  /** next: إلى المرحلة التالية، stay: يبقى في مرحلته */
  move: 'next' | 'stay'
  /** ما احتاج إلى قرار المستخدم؛ null = تحسمه القواعد */
  reason: string | null
}

/** مادة يُثبَّت الراسب المعيد مستوفياً لها كما راجعها المستخدم (CLAUDE.md القسم 3-هـ)؛ وتعيد قاعدة البيانات التحقق منها كلها */
export interface KeptRow {
  /** سجله في السنة الجديدة، وسجله في السنة المنتهية */
  student_id: string
  from_id: string
  /** المادة في صفه الجديد، والمادة التي اجتازها */
  subject_id: string
  from_subject_id: string
  mark: number
}
export type KeptKey = Pick<KeptRow, 'student_id' | 'subject_id'>
/** معيد أو عائد من التأجيل يحتاج إلى عمل: لم تُثبَّت مواده المستوفاة بعد (waiting)، أو تغيّر أصل ما ثُبّت له (stale) */
export interface RepeaterAlert extends Omit<ClassKey, 'year_id'> {
  student_id: string
  full_name: string
  waiting: boolean
  stale: number
}

export interface Subject extends ClassKey {
  id: string
  term: Term
  name: string
  code: string | null
  units: number | null
  teacher_ids: string[]
  coursework_max: number
  cw_practical_max: number
  practical_max: number
  final_max: number
  status: SubjectStatus
  status_note: string | null
  submitted_at: string | null
  submitted_by: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  sort: number
  /** مادة تقويمية (وزارية): الامتحان النهائي وزاري */
  ministerial: boolean
  /** الحد الأدنى لدرجة الامتحان النهائي للنجاح في المادة (null = بلا شرط) */
  final_min: number | null
  /** خصم الدور الثاني لهذه المادة (null = حسب الإعدادات العامة) */
  r2_deduction?: number | null
  /** مادة مرحّلة من النظام السابق (نتائج نهائية معتمدة) */
  legacy?: boolean
  legacy_meta?: LegacySubjectMeta | null
  legacy_import_id?: string | null
  r2_status: SubjectStatus
  r2_note: string | null
  r2_submitted_at: string | null
  r2_reviewed_at: string | null
  r2_reviewed_by: string | null
  /**
   * حالة السعي (مسار مستقل عن القائمة النهائية): يُدخله التدريسي ثم يرفعه إلى اللجنة الامتحانية فيُقفل عليه،
   * وتعتمده اللجنة (ثم يُنشر للطلبة)، ولا يُعاد فتحه للتدريسي («returned») إلا بإذن مدير النظام
   */
  cw_status: SubjectStatus
  /** ملاحظة مدير النظام عند إعادة فتح السعي */
  cw_note: string | null
  cw_submitted_at: string | null
  cw_submitted_by: string | null
  cw_reviewed_at: string | null
  cw_reviewed_by: string | null
}

/** معلومات المادة كما وردت في النظام السابق */
export interface LegacySubjectMeta {
  teacher?: string | null
  name_en?: string | null
  file?: string | null
  /** توزيع الدرجات مستنتج من البيانات (السعي/النهائي) */
  inferred?: boolean
  notes?: string | null
}

export type SubjectInput = Omit<
  Subject,
  | 'id'
  | 'legacy'
  | 'legacy_meta'
  | 'legacy_import_id'
  | 'final_max'
  | 'status'
  | 'status_note'
  | 'submitted_at'
  | 'submitted_by'
  | 'reviewed_at'
  | 'reviewed_by'
  | 'r2_status'
  | 'r2_note'
  | 'r2_submitted_at'
  | 'r2_reviewed_at'
  | 'r2_reviewed_by'
  | 'cw_status'
  | 'cw_note'
  | 'cw_submitted_at'
  | 'cw_submitted_by'
  | 'cw_reviewed_at'
  | 'cw_reviewed_by'
> & { id?: string }

export type Round = 1 | 2

export interface GradeValues {
  cw_theory: number | null
  cw_practical: number | null
  final_practical: number | null
  final_theory: number | null
  special: SpecialCode | null
  note: string | null
  /** الدور الثاني: يُعاد الامتحان النهائي فقط والسعي ثابت */
  r2_final_practical: number | null
  r2_final_theory: number | null
  r2_special: SpecialCode | null
  /** درجات القرار (قرار اللجنة/المجلس) المضافة إلى مجموع الدور الأول والثاني */
  decision?: number | null
  r2_decision?: number | null
  /** درجة نهائية مثبتة يدوياً (تسوية) تتقدم على الحساب — تُستخدم للبيانات المرحّلة، ودرجة المادة المستوفاة */
  final_override?: number | null
  /** مادة مستوفاة: اجتازها الراسب المعيد في هذه السنة السابقة، فلا سعي لها ولا امتحان (CLAUDE.md القسم 3-هـ) */
  kept_year?: string | null
}

export interface Grade extends GradeValues {
  subject_id: string
  student_id: string
  updated_at: string
  updated_by: string | null
  /** وقت آخر تعديل على السعي وحده (يضبطه النظام) */
  cw_updated_at?: string | null
  /** السجل الأصلي كما ورد من النظام السابق (للمراجعة) */
  legacy?: LegacyGradeRaw | null
  /** أصل درجة المادة المستوفاة: المادة وسجل الطالب في سنة اجتيازها. وبلا kept_year: أُلغي تثبيتها ليعيدها */
  kept_subject_id?: string | null
  kept_student_id?: string | null
  /** آخر امتحان تحميل معتمد في المادة: يحل محل الدرجة أعلاه في سجل الطالب (CLAUDE.md القسم 3-أ) */
  carried?: YearCarried | null
}

/**
 * درجات امتحان مادة محمل بها الطالب، يؤديه في سنة لاحقة بسعي وامتحان جديدين (دور أول ثم ثانٍ لمن لم يجتز).
 * لا أثر لها قبل الاعتماد، والدرجة الأصلية تبقى في Grade كما هي
 */
export interface CarriedGrade {
  subject_id: string
  student_id: string
  /** السنة الدراسية التي أُدّي فيها الامتحان */
  exam_year_id: string
  cw_theory: number | null
  cw_practical: number | null
  final_practical: number | null
  final_theory: number | null
  special: SpecialCode | null
  r2_final_practical: number | null
  r2_final_theory: number | null
  r2_special: SpecialCode | null
  note: string | null
  /** 0 غير معتمد، 1 اعتُمد الدور الأول، 2 اعتُمد الدور الثاني */
  approved_round: 0 | 1 | 2
  updated_at: string
  updated_by_name: string | null
  approved_at: string | null
  approved_by_name: string | null
}
export type CarriedKey = Pick<CarriedGrade, 'subject_id' | 'student_id' | 'exam_year_id'>
export type CarriedValues = Pick<CarriedGrade, 'cw_theory' | 'cw_practical' | 'final_practical' | 'final_theory' | 'special' | 'r2_final_practical' | 'r2_final_theory' | 'r2_special' | 'note'>
/** مع تسمية سنة الامتحان (مثل 2026-2027) */
export type YearCarried = CarriedGrade & { exam_year: string }

/** قرار درجات صدر به كتاب رسمي (CLAUDE.md القسم 3-ج). شروطه من الكتاب نفسه */
export interface MarkDecision {
  id: string
  year_id: string
  /** الحد الأعلى: للطالب في مواده كلها، أو لكل مادة */
  marks: number
  basis: 'student' | 'subject'
  round: Round
  /** المواد المشمولة: كلها، أو الوزارية وحدها، أو غير الوزارية */
  scope: 'all' | 'ministerial' | 'regular'
  /** المراحل المشمولة؛ null = كلها */
  stages: number[] | null
  /** يشترط الكتاب أن تتغير نتيجة الطالب، فلا يكفي أن يقل عدد مواده */
  only_change: boolean
  /** يُجمع مع المتبقي من قرار سابق في السنة والدور نفسيهما */
  adds_to: string | null
  /** الجهة المصدرة، وعدد الكتاب وتاريخه: مرجع إلزامي قبل الاعتماد */
  authority: string | null
  letter_no: string | null
  letter_date: string | null
  /** محضر مصادقة مجلس الكلية */
  council_ref: string | null
  notes: string | null
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
}
export type DecisionInput = Omit<MarkDecision, 'id' | 'created_at' | 'created_by_name' | 'updated_at' | 'updated_by_name'> & { id?: string }

/** درجات قرار لطالب في مادة: مقترحة لا أثر لها حتى تُعتمد، ثم تُضاف إلى درجته */
export interface DecisionGrant {
  decision_id: string
  subject_id: string
  student_id: string
  round: Round
  marks: number
  /** الدرجة قبل القرار وبعده */
  before: number
  after: number
  created_at: string
  created_by_name: string | null
  /** null = بانتظار المصادقة */
  approved_at: string | null
  approved_by_name: string | null
}
/** قرارات سنة وما سُجل بكل منها */
export interface DecisionBook {
  decisions: MarkDecision[]
  grants: DecisionGrant[]
}
export type GrantKey = Pick<DecisionGrant, 'subject_id' | 'student_id'>
export type GrantInput = GrantKey & Pick<DecisionGrant, 'marks' | 'before'>

/** سجل درجة كما ورد في ملف النظام السابق */
export interface LegacyGradeRaw {
  cw?: number | null
  /** المجاميع في الأدوار الثلاثة */
  t1?: number | null
  t2?: number | null
  t3?: number | null
  final?: number | null
  round?: string | null
  result?: string | null
  label?: string | null
  carried?: boolean
  status1?: string | null
  decision_note?: string | null
  notes?: string | null
  /** سبب تثبيت الدرجة النهائية كما هي (إن وُجد) */
  fixed?: string | null
}

/**
 * سجل يُرسل للحفظ: الحقول المرسلة وحدها تُحدَّث في قاعدة البيانات (ما لم يُرسل يبقى كما هو)،
 * فلا يمحو حفظ مستخدمٍ ما أدخله غيره في الحقول الأخرى. التدريسي تُقبل منه حقول السعي وحدها
 */
export type GradeRowInput = Partial<Pick<GradeValues, GradeInputKey>> & { student_id: string }

/** الحقول التي يحفظها المستخدم من قائمة الدرجات */
export type GradeInputKey =
  | 'cw_theory'
  | 'cw_practical'
  | 'final_practical'
  | 'final_theory'
  | 'special'
  | 'note'
  | 'r2_final_practical'
  | 'r2_final_theory'
  | 'r2_special'

export interface SubjectProgress {
  subject_id: string
  year_id: string
  department_id: string
  stage: number
  shift: Shift
  term: Term
  status: SubjectStatus
  n_students: number
  n_complete: number
  n_pass: number
  n_fail: number
  n_special: number
  avg_total: number | null
  r2_status: SubjectStatus
  n_r2_needed: number
  n_r2_done: number
  /** حالة السعي وعدد الطلبة المكتمل سعيهم (لا تُحسب للتدريسي لأنه لا يقرأ جدول الدرجات) */
  cw_status: SubjectStatus
  n_cw_complete: number
  /** مستوفون للمادة من سنة سابقة: خارج n_students وما بعده (من الإصدار 18) */
  n_kept?: number
}

/** مادة في الخطة الدراسية للقسم (تُستورد منها مواد كل سنة) */
export interface CurriculumItem {
  id: string
  department_id: string
  stage: number
  term: Term
  sort: number
  name: string
  name_en: string | null
  category: string | null
  language: string | null
  theory_hours: number
  practical_hours: number
  units: number
  ministerial: boolean
}

export type CurriculumInput = Omit<CurriculumItem, 'id'> & { id?: string }

export interface AuditEntry {
  id: number
  at: string
  user_id: string | null
  user_name: string | null
  action: string
  entity: string | null
  entity_id: string | null
  department_id: string | null
  summary: string | null
  details: Record<string, unknown> | null
}

export interface AuditFilter {
  /** عملية واحدة باسمها كاملاً: تُقرأ من فهرسها مباشرة */
  action?: string | null
  department_id?: string | null
  action_prefix?: string | null
  search?: string | null
  limit?: number
  before_id?: number | null
}

export interface AccountInput {
  username: string
  password: string
  full_name: string
  title?: string | null
  role: Role
  department_id: string | null
}

export interface AccountUpdate {
  id: string
  full_name: string
  title: string | null
  role: Role
  department_id: string | null
  active: boolean
}

export type GradeComponent = 'cw_theory' | 'cw_practical' | 'final_practical' | 'final_theory'
export type R2Component = 'r2_final_practical' | 'r2_final_theory'

export type AnnouncementLevel = 'info' | 'important' | 'urgent'
export type AnnouncementAudience = 'all' | 'teachers' | 'heads' | 'students'

/** إعلان عام، أو موعد بتاريخ ووقت، أو جدول امتحانات يرى منه كل طالب امتحانات مرحلته */
export type AnnouncementKind = 'general' | 'event' | 'exams'

/** التاريخ «2027-01-02» والوقت «09:00» كما كُتبا، بتوقيت الكلية */
export interface When {
  d: string
  t?: string | null
}
export interface ExamRow {
  /** فارغ في ما لُصق ولم يُعرف قسمه؛ لا يُنشر حتى يُحدَّد */
  dept: string
  stage: number
  name: string
  place?: string | null
  /** موعده قبل أن يتغيّر: يظهر للطالب مع الموعد الجديد */
  was?: When | null
}
/** امتحانات في تاريخ ووقت واحد. وللموعد عنصر واحد بلا صفوف */
export interface ScheduleSession extends When {
  shift?: Shift | null
  place?: string | null
  /** أُجّلت امتحاناته إلى إشعار آخر: لا موعد لها حتى يُعلن */
  off?: boolean
  rows?: ExamRow[]
}

export interface Announcement {
  id: string
  title: string
  body: string
  level: AnnouncementLevel
  /** null = لكل الأقسام */
  department_id: string | null
  audience: AnnouncementAudience
  pinned: boolean
  expires_at: string | null
  /** ما يلي غير موجود قبل تحديث قاعدة البيانات إلى الإصدار 21 */
  kind?: AnnouncementKind
  /** إعلان الطلبة: مراحل بعينها، أو دراسة بعينها. null = الكل */
  stages?: number[] | null
  shift?: Shift | null
  /** لا يظهر قبله. null = من وقت حفظه */
  publish_at?: string | null
  link_url?: string | null
  link_label?: string | null
  schedule?: ScheduleSession[] | null
  /** يزيد حين يُطلب تنبيه الطلبة إلى التعديل */
  revision?: number
  revised_at?: string | null
  /** أُشّر إرسال نسخته هذه إشعاراً إلى الهواتف (الإصدار 22) */
  push?: boolean
  created_by: string | null
  created_by_name: string | null
  created_at: string
  updated_at: string
}

export type AnnouncementInput = Pick<Announcement, 'title' | 'body' | 'level' | 'department_id' | 'audience' | 'pinned' | 'expires_at'> &
  Partial<Pick<Announcement, 'kind' | 'stages' | 'shift' | 'publish_at' | 'link_url' | 'link_label' | 'schedule' | 'revision' | 'push'>> & { id?: string }

/** كم طالباً يصله الإعلان، وكم منهم اطّلع على نسخته الأخيرة */
export interface AnnouncementReach {
  id: string
  accounts: number
  seen: number
  /** هواتف أُرسل إليها إشعاره. فارغ: لم يُرسل */
  phones?: number | null
}
/** إشعارات الهاتف: هل رُبطت الوظيفة، ولمن فُتحت، وكم طالباً فعّلها */
export interface PushOverview {
  ready: boolean
  opened: boolean
  /** المهمة الدورية في قاعدة البيانات: بها يصل إشعار الإعلان المجدول في وقته */
  scheduled: boolean
  /** وصل طلب من قاعدة البيانات إلى الوظيفة منذ الربط. checking: رُبطت قبل ثوانٍ ولم يصل بعد */
  reached: boolean
  checking: boolean
  /** رقم الشيفرة المنشورة */
  version: number | null
  test_login: string | null
  students: number
  test_phones: number
}
/** طلبة الصف الذين يصلهم الإعلان، ومن لا يصله لأنه بلا حساب في البوابة */
export interface AnnouncementClass {
  department_id: string
  stage: number
  shift: Shift
  accounts: number
  /** آخر سجل لهم في سنة سابقة: يصلهم الإعلان العام وحده، لا الجدول ولا إعلان مرحلة */
  former: number
  missing: number
}

/** نتيجة مادة في دوريها كما تصل إلى صفحة التحقق: التقدير وهل اجتازها، دون الدرجة */
export interface VerifiedRounds {
  special: SpecialCode | null
  /** تقدير الدور الأول؛ فارغ لحالة خاصة أو درجة لم تُدخل أو لم تُعتمد */
  label: string | null
  passed: boolean | null
  r2_approved: boolean
  r2_special: SpecialCode | null
  r2_label: string | null
  r2_passed: boolean | null
}

/** بيانات التحقق من نتيجة طالب (عبر رمز QR) — تُعاد للمواد المعتمدة فقط */
export interface VerifiedSubject extends VerifiedRounds {
  name: string
  term: Term
  units: number | null
  ministerial: boolean
  approved: boolean
  /** درجة نهائية مثبتة (بيانات النظام السابق): تقديرها وهل بلغت النجاح */
  fixed?: { label: string; passed: boolean } | null
  /** مستوفاة: السنة التي اجتازها فيها الراسب المعيد، وتقديرها في fixed (الإصدار 18) */
  kept?: string | null
  by_decision?: boolean
  r2_by_decision?: boolean
  /** امتحان تحميل معتمد أداه في سنة لاحقة: يحل محل النتيجة أعلاه (الإصدار 13) */
  carried?: VerifiedCarried | null
}

export interface VerifiedCarried extends VerifiedRounds {
  /** السنة الدراسية التي أُدّي فيها الامتحان */
  year: string
}

export interface VerifiedResult {
  code: string
  student: Pick<Student, 'full_name' | 'stage' | 'shift' | 'status' | 'seq'>
  department: { name: string; head_name: string | null } | null
  year: string | null
  settings: Pick<Settings, 'university_name' | 'college_name' | 'pass_mark' | 'grade_scale' | 'max_failed_subjects'>
  subjects: VerifiedSubject[]
  /** تقدير المعدل لكل فصل، وللسنة (0) متى وُجدت مواد الفصلين */
  averages: Partial<Record<0 | Term, string | null>>
  /** الاستثناءات الوزارية لسنة النتيجة (الإصدار 14) */
  year_exceptions?: Pick<AcademicYear, 'allow_r2_over_half' | 'allow_r2_absent'> | null
  /** النتيجة محجوبة مؤقتاً: لا تُعرض موادها في صفحة التحقق */
  withheld?: boolean
}

// ---------------------------------------------------------------------
// بوابة الطالب (تطبيق مستقل): الإدارة من نظام اللجنة
// ---------------------------------------------------------------------

export interface PortalSettings {
  enabled: boolean
  /** رابط تطبيق بوابة الطالب (يُطبع في البطاقات ورمز QR) */
  portal_url: string | null
  /** رابط نظام اللجنة (لصفحة التحقق من النتيجة) */
  exam_url: string | null
  /** رسالة تظهر للطلبة في الصفحة الرئيسية للبوابة */
  notice: string | null
  /** باب طلبات إعادة النظر مفتوح للطلبة */
  appeals_open?: boolean
  /** ملاحظة تظهر للطلبة مع الباب (مثل آخر موعد) */
  appeals_note?: string | null
}

export type AppealStatus = 'pending' | 'reviewing' | 'accepted' | 'rejected'

/** طلب إعادة النظر في درجة (اعتراض) يقدّمه الطالب من بوابة الطالب */
export interface GradeAppeal {
  id: string
  student_id: string
  /** 0 = النتيجة السنوية */
  term: 0 | 1 | 2
  kind: 'coursework' | 'results'
  subject_name: string
  reason: string
  status: AppealStatus
  /** رد اللجنة الذي يظهر للطالب */
  response: string | null
  created_at: string
  updated_at: string
  handled_by?: string | null
  handled_by_name: string | null
  handled_at: string | null
  student: Pick<Student, 'id' | 'full_name' | 'department_id' | 'stage' | 'shift' | 'year_id' | 'student_no'>
}

export type PortalKind = 'coursework' | 'results'
/** 0 = النتيجة السنوية */
export type PortalTerm = 0 | 1 | 2

export interface PortalClassInfo {
  department_id: string
  stage: number
  shift: Shift
  students: number
  accounts: number
  logged_in: number
}

export interface PortalPublication {
  year_id: string
  department_id: string
  stage: number
  shift: Shift
  term: PortalTerm
  kind: PortalKind
  students: number
  published_at: string
  published_by_name: string | null
}

/** حالة مواد كل صف وفصل: عددها، المعتمد منها، وآخر تعديل على درجاتها */
export interface PortalChange {
  department_id: string
  stage: number
  shift: Shift
  term: Term
  subjects: number
  approved: number
  changed_at: string | null
  /** المواد التي فيها سعي، والمعتمد سعيها، وآخر تعديل على السعي أو اعتماده (قبل الإصدار 11 من قاعدة البيانات: غير موجودة) */
  cw_subjects?: number
  cw_approved?: number
  cw_changed_at?: string | null
}

/** طالب حُجبت نتيجته مؤقتاً */
export interface PortalWithheld {
  student_id: string
  full_name: string
  department_id: string
  stage: number
  shift: Shift
  reason: string | null
  at: string | null
  by_name: string | null
}

/** فحص اكتمال سجلات الطلبة في بوابة الطالب (السنوات السابقة) */
export interface PortalHistoryReport {
  /** طلبة السنة المختارة في المرحلة الثانية فما فوق ولهم حساب */
  students: number
  missing_total: number
  /** من ينقصه سجل سنة سابقة، مع سجلات مرشحة للربط اليدوي */
  missing: {
    student_id: string
    full_name: string
    department_id: string
    stage: number
    shift: Shift
    /** عدد سجلاته المربوطة في سنوات أسبق */
    have: number
    /** العدد المتوقع: المرحلة − 1، ولا يتجاوز السنوات الأسبق الموجودة في النظام للقسم */
    expected?: number
    candidates: { student_id: string; full_name: string; year: string; stage: number; shift: Shift; other_account: boolean; exact: boolean }[]
  }[]
  /** صفوف في سنوات أسبق فيها سجلات لطلبة حاليين ولم تُنشر نتائجها */
  unpublished: { year: string; year_id: string; department_id: string; stage: number; shift: Shift; students: number }[]
}

export interface PortalOverview {
  settings: PortalSettings
  classes: PortalClassInfo[]
  publications: PortalPublication[]
  changes: PortalChange[]
  /** النتائج المحجوبة في السنة (غير موجودة قبل تحديث قاعدة البيانات إلى الإصدار 7) */
  withheld?: PortalWithheld[]
}

export interface PortalCard {
  student_id: string
  seq: number
  full_name: string
  login_id: string
  /** الرمز المطبوع؛ null إذا غيّره الطالب */
  code: string | null
  changed: boolean
  last_login_at: string | null
  login_count: number
}

/**
 * سعي الطالب كما يُنشر: مجموع السعي لكل مادة فقط (دون تفصيل النظري والعملي).
 * pending: لم تعتمد اللجنة سعي المادة بعد، فلا تُنشر درجته ويظهر للطالب «لم يُرصد بعد»
 */
export interface PortalCourseworkSnapshot {
  v: 1
  subjects: { name: string; units: number | null; cw: number | null; max: number; pending?: true }[]
}

/** نتيجة الطالب كما تُنشر: التقديرات والحالة فقط (دون درجات) */
export interface PortalResultSnapshot {
  v: 1
  scope: PortalTerm
  sections: {
    term: Term
    label: string | null
    units: number
    rows: { name: string; units: number | null; label: string; note: string; tone: 'ok' | 'carry' | 'fail' | 'muted' }[]
  }[]
  overallLabel: string | null
  units: number
  status: string
  statusText: string
  failedTitle: string
  failed: string[]
  round: string
  /** ترتيب الطالب إذا كان ضمن العشرة الأوائل الناجحين */
  rank: number | null
}

export interface PortalPublishPayload extends ClassKey {
  term: PortalTerm
  kind: PortalKind
  exam_url?: string | null
  /** إشعار على هواتف من ظهر لهم جديد في هذا النشر */
  notify?: boolean
  snapshots: { student_id: string; data: PortalCourseworkSnapshot | PortalResultSnapshot }[]
}
