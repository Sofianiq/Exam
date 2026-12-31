import type { AnnualOutcome, ResultStatus, Round1Bar } from './calc'
import type { AppealStatus, Role, Round1Rules, Shift, SpecialCode, StudentStatus, SubjectStatus } from './types'

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'مدير النظام',
  dean: 'العميد',
  assistant_dean: 'معاون العميد',
  committee: 'اللجنة الامتحانية',
  head: 'مقرر القسم',
  teacher: 'تدريسي',
}

export const ROLE_ORDER: Role[] = ['admin', 'dean', 'assistant_dean', 'committee', 'head', 'teacher']

export const SHIFT_LABEL: Record<Shift, string> = { morning: 'صباحي', evening: 'مسائي' }
export const SHIFT_LONG: Record<Shift, string> = { morning: 'الدراسة الصباحية', evening: 'الدراسة المسائية' }

export const TERM_LABEL: Record<1 | 2, string> = { 1: 'الفصل الأول', 2: 'الفصل الثاني' }

const STAGES = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة']
export const stageLabel = (n: number) => `المرحلة ${STAGES[n - 1] ?? n}`
export const stageShort = (n: number) => STAGES[n - 1] ?? String(n)

export const STATUS_LABEL: Record<SubjectStatus, string> = {
  draft: 'مسودة',
  submitted: 'بانتظار التدقيق',
  returned: 'معادة للتعديل',
  approved: 'معتمدة',
}

/** حالة السعي كما تظهر للتدريسي واللجنة */
export const CW_STATUS_LABEL: Record<SubjectStatus, string> = {
  draft: 'قيد الإدخال',
  submitted: 'مرفوع إلى اللجنة',
  returned: 'مفتوح للتعديل',
  approved: 'معتمد',
}

export const SPECIAL_LABEL: Record<SpecialCode, string> = {
  absent: 'غائب',
  postponed: 'مؤجل',
  banned: 'محروم',
}

export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = {
  active: 'مستمر',
  withdrawn: 'منسحب',
  postponed: 'مؤجل',
}

/** نتيجة السنة في ترحيل الطلبة (CLAUDE.md القسم 3-د) */
export const OUTCOME_LABEL: Record<AnnualOutcome | 'open' | 'postponed' | 'withdrawn', string> = {
  pass: 'ناجح',
  carry: 'ناجح بالتحميل',
  fail: 'راسب',
  open: 'لم تُحسم',
  postponed: STUDENT_STATUS_LABEL.postponed,
  withdrawn: STUDENT_STATUS_LABEL.withdrawn,
}

export const GENDER_LABEL: Record<'male' | 'female', string> = { male: 'ذكر', female: 'أنثى' }

export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'تسجيل دخول',
  'auth.logout': 'تسجيل خروج',
  'grade.create': 'إدخال درجة',
  'grade.update': 'تعديل درجة',
  'grade.delete': 'حذف درجة',
  'carried.save': 'إدخال درجة مادة تحميل',
  'carried.approve': 'اعتماد درجة مادة تحميل',
  'carried.reopen': 'إلغاء اعتماد درجة تحميل',
  'carried.delete': 'حذف إدخال درجة تحميل',
  'decision.save': 'تسجيل قرار درجات',
  'decision.delete': 'حذف قرار درجات',
  'decision.propose': 'إعداد قائمة قرار',
  'decision.remove': 'إزالة من قائمة قرار',
  'decision.approve': 'اعتماد درجات قرار',
  'decision.revoke': 'إلغاء درجات قرار',
  'subject.create': 'إضافة مادة',
  'subject.update': 'تعديل مادة',
  'subject.delete': 'حذف مادة',
  'subject.submitted': 'إرسال قائمة للجنة',
  'subject.returned': 'إعادة قائمة للتعديل',
  'subject.approved': 'اعتماد قائمة',
  'subject.draft': 'إعادة قائمة إلى مسودة',
  'subject.cw_submitted': 'رفع السعي إلى اللجنة',
  'subject.cw_approved': 'اعتماد السعي',
  'subject.cw_returned': 'إعادة فتح السعي للتدريسي',
  'student.import': 'إضافة طلبة',
  'student.update': 'تعديل طالب',
  'student.details': 'إكمال بيانات طلبة',
  'student.delete': 'حذف طالب',
  'student.promote': 'ترحيل طلبة إلى السنة الجديدة',
  'student.promote_undo': 'التراجع عن ترحيل طلبة',
  'student.keep': 'تثبيت مواد مستوفاة',
  'student.release': 'إلغاء تثبيت مواد مستوفاة',
  'entry.open': 'فتح الإدخال',
  'entry.close': 'غلق الإدخال',
  'settings.update': 'تعديل الإعدادات',
  'settings.year': 'استثناء وزاري لسنة',
  'year.create': 'إضافة سنة دراسية',
  'year.delete': 'حذف سنة دراسية',
  'department.create': 'إضافة قسم',
  'department.update': 'تعديل قسم',
  'department.delete': 'حذف قسم',
  'user.create': 'إنشاء حساب',
  'user.update': 'تعديل حساب',
  'user.delete': 'حذف حساب',
  'user.reset_password': 'إعادة تعيين كلمة مرور',
  'user.change_password': 'تغيير كلمة المرور',
  'report.export': 'تصدير تقرير',
  'report.print': 'طباعة تقرير',
  'backup.export': 'نسخة احتياطية',
  'student.withhold': 'حجب نتيجة طالب',
  'student.unwithhold': 'رفع حجب نتيجة طالب',
  'portal.publish': 'نشر في بوابة الطالب',
  'portal.unpublish': 'سحب نشر من بوابة الطالب',
  'portal.accounts': 'إنشاء حسابات الطلبة',
  'portal.reset_code': 'إعادة تعيين رمز طالب',
  'portal.settings': 'إعدادات بوابة الطالب',
  'portal.appeals': 'فتح/إغلاق طلبات إعادة النظر',
  'appeal.respond': 'رد على طلب إعادة نظر',
  'announcement.create': 'نشر إعلان',
  'announcement.update': 'تعديل إعلان',
  'announcement.delete': 'حذف إعلان',
  'user.departments': 'تعديل أقسام تدريسي',
  'legacy.import': 'ترحيل بيانات النظام السابق',
  'legacy.undo': 'التراجع عن ترحيل',
}

/** حكم الدور الأول كما يسري على سنة (باستثناءاتها الوزارية)، للمنهجية في المطبوعات. null = لا حكم لهذه السنة */
export function round1RuleText(rules: Round1Rules | null | undefined): string | null {
  const who = [rules?.absence && 'من غاب بلا عذر عن مادة أو أكثر في الدور الأول', rules?.half && 'من لم يجتز فيه أكثر من نصف المواد'].filter(Boolean)
  return who.length ? `${who.join('، و')}، راسب ولا يدخل الدور الثاني (المادة 8 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026).` : null
}

/** لماذا لا يحق للطالب الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026) */
export const BAR_LABEL: Record<Round1Bar, string> = { absence: 'غائب بلا عذر عن الدور الأول', half: 'لم يجتز أكثر من نصف المواد' }

export const APPEAL_STATUS_LABEL: Record<AppealStatus, string> = {
  pending: 'جديد',
  reviewing: 'قيد المراجعة',
  accepted: 'مقبول',
  rejected: 'مرفوض',
}

export const TITLES = ['أ.د.', 'أ.م.د.', 'م.د.', 'م.م.', 'م.', 'د.', 'أ.']

/** أسماء حقول الدرجات كما تظهر في سجل العمليات */
export const GRADE_FIELD_LABEL: Record<string, string> = {
  cw_theory: 'السعي',
  cw_practical: 'السعي العملي',
  final_practical: 'العملي النهائي',
  final_theory: 'الامتحان النهائي',
  special: 'الحالة الخاصة',
  decision: 'درجات القرار',
  r2_final_practical: 'العملي النهائي (الدور الثاني)',
  r2_final_theory: 'الامتحان النهائي (الدور الثاني)',
  r2_special: 'حالة الدور الثاني',
  r2_decision: 'درجات القرار (الدور الثاني)',
  final_override: 'الدرجة المثبتة',
  kept_year: 'مستوفاة من سنة',
  approved_round: 'الاعتماد',
  note: 'الملاحظة',
}

/** أسماء حقول بقية السجلات (الطلبة، المواد، الحسابات، الإعدادات) كما تظهر في سجل العمليات */
/** حقول الإعلان: «العنوان» لا «اللقب» */
export const ANNOUNCEMENT_FIELD_LABEL: Record<string, string> = {
  title: 'العنوان',
  body: 'النص',
  level: 'الأهمية',
  audience: 'يظهر لـ',
  kind: 'النوع',
  pinned: 'مثبت',
  publish_at: 'وقت النشر',
  expires_at: 'ينتهي عرضه',
  link_url: 'الرابط',
  link_label: 'اسم الرابط',
  schedule: 'الجدول',
  revision: 'تنبيه الطلبة',
  push: 'إشعار الهاتف',
}

export const RECORD_FIELD_LABEL: Record<string, string> = {
  full_name: 'الاسم',
  status: 'الحالة',
  notes: 'الملاحظات',
  gender: 'الجنس',
  student_no: 'الرقم الجامعي',
  stage: 'المرحلة',
  shift: 'الدراسة',
  term: 'الفصل',
  name: 'الاسم',
  code: 'الرمز',
  units: 'الوحدات',
  teacher_ids: 'التدريسيون',
  coursework_max: 'السعي من',
  cw_practical_max: 'السعي العملي من',
  practical_max: 'العملي النهائي من',
  final_max: 'الامتحان النهائي من',
  ministerial: 'مادة وزارية',
  final_min: 'حد الامتحان التقويمي',
  r2_deduction: 'خصم الدور الثاني',
  title: 'اللقب',
  role: 'الدور',
  department_id: 'القسم',
  extra_department_ids: 'الأقسام الإضافية',
  active: 'الحساب فعّال',
  username: 'اسم المستخدم',
  university_name: 'اسم الجامعة',
  college_name: 'اسم الكلية',
  pass_mark: 'درجة النجاح',
  rounding: 'التقريب',
  grade_scale: 'جدول التقديرات',
  average_mode: 'طريقة المعدل',
  idle_minutes: 'دقائق الخمول قبل الخروج',
  allow_r2_over_half: 'الدور الثاني لمن لم يجتز أكثر من النصف',
  allow_r2_absent: 'الدور الثاني للغائب بلا عذر',
  total: 'الدرجة',
  marks: 'درجات القرار',
  basis: 'طريقة الاحتساب',
  round: 'الدور',
  scope: 'المواد المشمولة',
  stages: 'المراحل المشمولة',
  only_change: 'يشترط تغيّر النتيجة',
  adds_to: 'يُجمع مع قرار سابق',
  authority: 'الجهة المصدرة',
  letter_no: 'عدد الكتاب',
  letter_date: 'تاريخ الكتاب',
  council_ref: 'محضر المصادقة',
  current_year_id: 'السنة الدراسية الحالية',
  max_failed_subjects: 'أقصى عدد مواد التحميل',
  second_round_cap: 'سقف الدور الثاني',
  second_round_deduction: 'خصم الدور الثاني',
  hide_grades_when_closed: 'حجب الدرجات عند الغلق',
  dean_name: 'اسم العميد',
  committee_head_name: 'اسم رئيس اللجنة',
}

/** التسمية المختصرة لنتيجة الطالب في القوائم (نُقلت حرفياً من صفحة النتائج لتُستعمل في أكثر من مكان) */
export const RESULT_SHORT: Record<ResultStatus, string> = {
  pass: 'ناجح',
  pass_r2: 'ناجح (د2)',
  pass_carry: 'ناجح بالتحميل',
  carry: 'مكمل',
  fail: 'راسب',
  incomplete: 'غير مكتملة',
  none: 'لم تُرصد',
}
