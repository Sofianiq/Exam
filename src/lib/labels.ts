import type { ResultStatus } from './calc'
import type { AppealStatus, Role, Shift, SpecialCode, StudentStatus, SubjectStatus } from './types'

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

export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'تسجيل دخول',
  'auth.logout': 'تسجيل خروج',
  'grade.create': 'إدخال درجة',
  'grade.update': 'تعديل درجة',
  'grade.delete': 'حذف درجة',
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
  'student.delete': 'حذف طالب',
  'entry.open': 'فتح الإدخال',
  'entry.close': 'غلق الإدخال',
  'settings.update': 'تعديل الإعدادات',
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
  'legacy.import': 'ترحيل بيانات النظام السابق',
  'legacy.undo': 'التراجع عن ترحيل',
}

export const APPEAL_STATUS_LABEL: Record<AppealStatus, string> = {
  pending: 'جديد',
  reviewing: 'قيد المراجعة',
  accepted: 'مقبول',
  rejected: 'مرفوض',
}

export const TITLES = ['أ.د.', 'أ.م.د.', 'م.د.', 'م.م.', 'م.', 'د.', 'أ.']

/** التسمية المختصرة لنتيجة الطالب في القوائم (نُقلت حرفياً من صفحة النتائج لتُستعمل في أكثر من مكان) */
export const RESULT_SHORT: Record<ResultStatus, string> = {
  pass: 'ناجح',
  pass_r2: 'ناجح (د2)',
  pass_carry: 'ناجح بالتحميل',
  carry: 'مكمل',
  fail: 'راسب',
  incomplete: 'غير مكتملة',
  none: 'لم تُرصد',
  undecided: 'بانتظار قرار اللجنة',
}
