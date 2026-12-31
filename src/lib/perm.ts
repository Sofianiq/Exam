// قواعد الصلاحيات في الواجهة — مطابقة لما تفرضه قاعدة البيانات في supabase/schema.sql
import type { Department, Profile, Role, Round, Settings, Subject, SubjectStatus } from './types'

type Who = Pick<Profile, 'id' | 'role' | 'department_id'>

export const SUPER_ROLES: Role[] = ['admin', 'dean', 'assistant_dean']
export const REVIEW_ROLES: Role[] = ['admin', 'dean', 'assistant_dean', 'committee']

export const isSuper = (p: Who | null | undefined) => !!p && SUPER_ROLES.includes(p.role)
export const canViewAll = (p: Who | null | undefined) => !!p && REVIEW_ROLES.includes(p.role)
export const canReview = canViewAll
export const canToggleEntry = isSuper
export const canEditSettings = (p: Who | null | undefined) => !!p && (p.role === 'admin' || p.role === 'dean')
export const canSeeAudit = (p: Who | null | undefined) => canViewAll(p) || p?.role === 'head'

export const canManageDepartment = (p: Who | null | undefined, departmentId: string) =>
  isSuper(p) || (p?.role === 'head' && p.department_id === departmentId)

/** هل يرتبط المستخدم بالقسم (قسمه الأساسي أو قسم إضافي يدرّس فيه) */
export const belongsTo = (p: Pick<Profile, 'department_id' | 'extra_department_ids'> | null | undefined, departmentId: string | null | undefined) =>
  !!p && !!departmentId && (p.department_id === departmentId || (p.extra_department_ids ?? []).includes(departmentId))

export const canSeeDepartment = (p: Who | null | undefined, departmentId: string) =>
  canViewAll(p) || (p?.role === 'head' && p.department_id === departmentId)

export function manageableRoles(p: Who | null | undefined): Role[] {
  switch (p?.role) {
    case 'admin':
      return ['admin', 'dean', 'assistant_dean', 'committee', 'head', 'teacher']
    case 'dean':
      return ['dean', 'assistant_dean', 'committee', 'head', 'teacher']
    case 'assistant_dean':
      return ['committee', 'head', 'teacher']
    case 'head':
      return ['teacher']
    default:
      return []
  }
}

export const canManageUsers = (p: Who | null | undefined) => manageableRoles(p).length > 0

export function canManageRole(p: Who | null | undefined, role: Role, departmentId: string | null) {
  if (!p || !manageableRoles(p).includes(role)) return false
  if (p.role === 'head') return departmentId === p.department_id
  return true
}

export const canManageUser = (p: Who | null | undefined, target: Who) =>
  !!p && target.id !== p.id && canManageRole(p, target.role, target.department_id)

export const canDeleteUser = (p: Who | null | undefined, target: Who) =>
  !!p && (p.role === 'admin' || p.role === 'dean') && canManageUser(p, target)

/** حق الكتابة في درجات المادة (بغض النظر عن القفل والحالة). اللجنة الامتحانية تُدخل الامتحان النهائي في كل الأقسام */
export const canWriteSubject = (p: Who | null | undefined, s: Pick<Subject, 'department_id' | 'teacher_ids'>) =>
  isSuper(p) ||
  p?.role === 'committee' ||
  (p?.role === 'head' && p.department_id === s.department_id) ||
  (p?.role === 'teacher' && s.teacher_ids.includes(p.id))

/**
 * ما يغيّر قائمة أُرسلت أو اعتُمدت: للإدارة العليا وحدها، ويبقى لمقرر القسم الاسم والتدريسيون (مطابق لـ subjects_guard).
 * result: الفصل والوحدات ونوع المادة — scheme: توزيع الدرجات والحد الأدنى للامتحان، ويُقفل بإرسال السعي أيضاً
 */
export function subjectLocks(p: Who | null | undefined, s: Pick<Subject, 'status' | 'cw_status'> | null) {
  const sent = (st: SubjectStatus) => st === 'submitted' || st === 'approved'
  const result = !!s && !isSuper(p) && sent(s.status)
  return { result, scheme: result || (!!s && !isSuper(p) && sent(s.cw_status)) }
}

/** تثبيت مادة مستوفاة لمعيد وإلغاؤه: للجنة والإدارة، ولمقرر القسم ما لم تُرسل قائمتها أو سعيها (مطابق لـ keep_passed_subjects) */
export const canKeepIn = (p: Who | null | undefined, s: Pick<Subject, 'department_id' | 'status' | 'cw_status'>) =>
  canViewAll(p) || (canManageDepartment(p, s.department_id) && ![s.status, s.cw_status].some((x) => x === 'submitted' || x === 'approved'))

export const entryOpenFor = (settings: Pick<Settings, 'entry_open'> | null | undefined, dept: Pick<Department, 'entry_open'> | null | undefined) =>
  (settings?.entry_open ?? true) && (dept?.entry_open ?? true)

/**
 * التدريسي يُدخل السعي (ومعه الغياب والحرمان والتأجيل والملاحظات) ويرفعه إلى اللجنة الامتحانية.
 * درجات الامتحان النهائي والدور الثاني يُدخلها أعضاء اللجنة: مقرر القسم والإدارة العليا واللجنة الامتحانية
 * (بصلاحية معاون العميد)، ولا يراها التدريسي أصلاً (مطابق لقاعدة البيانات)
 */
export const isTeacherOnly = (p: Who | null | undefined) => p?.role === 'teacher'
export const TEACHER_FINAL_BLOCK = 'درجات الامتحان النهائي يُدخلها أعضاء اللجنة الامتحانية، ومهمة التدريسي إدخال السعي فقط'
export const TEACHER_R2_BLOCK = 'درجات الدور الثاني يُدخلها أعضاء اللجنة الامتحانية، ومهمة التدريسي إدخال السعي فقط'
export const COMMITTEE_CW_BLOCK = 'السعي يُدخله التدريسي ويرفعه، واللجنة الامتحانية تدققه وتعتمده'
/** الإدارة العليا واللجنة الامتحانية تُدخلان الامتحان النهائي في كل الأقسام وفي كل وقت */
const finalAnytime = (p: Who) => isSuper(p) || p.role === 'committee'

/** سبب منع تعديل السعي أو null: يُقفل على الجميع عدا الإدارة العليا متى رُفع أو اعتُمد، أو أُرسلت القائمة النهائية أو اعتُمدت */
export function courseworkEditBlock(
  p: Who | null | undefined,
  s: Pick<Subject, 'department_id' | 'teacher_ids' | 'status' | 'cw_status'>,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
): string | null {
  if (!p) return 'غير مسجل الدخول'
  if (!canWriteSubject(p, s)) return 'ليست لديك صلاحية على درجات هذه المادة'
  if (p.role === 'committee') return COMMITTEE_CW_BLOCK
  if (isSuper(p)) return null
  if (!(settings?.entry_open ?? true)) return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'
  if (!(dept?.entry_open ?? true)) return 'إدخال الدرجات مغلق لهذا القسم'
  if (s.cw_status === 'submitted') return 'السعي مرفوع إلى اللجنة الامتحانية ولا يمكن تعديله إلا بإذن مدير النظام'
  if (s.cw_status === 'approved') return 'السعي معتمد من اللجنة الامتحانية ولا يمكن تعديله'
  if (s.status === 'submitted') return 'القائمة مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'
  if (s.status === 'approved') return 'القائمة معتمدة ولا يمكن تعديلها'
  return null
}

/** سبب منع إدخال درجات امتحان المواد المحمل بها أو null (مطابق للدالة carried_block_reason في قاعدة البيانات) */
export function carriedEditBlock(
  p: Who | null | undefined,
  departmentId: string,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
): string | null {
  if (canViewAll(p)) return null
  if (p?.role !== 'head' || p.department_id !== departmentId) return 'ليست لديك صلاحية على درجات مواد التحميل لهذا القسم'
  if (!(settings?.entry_open ?? true)) return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'
  if (!(dept?.entry_open ?? true)) return 'إدخال الدرجات مغلق لهذا القسم'
  return null
}
/** اعتماد درجات امتحان التحميل وإلغاء اعتمادها: اللجنة الامتحانية والإدارة */
export const canApproveCarried = canReview
export const CARRIED_APPROVE_BLOCK = 'اعتماد درجات مواد التحميل وإلغاؤه من صلاحية اللجنة الامتحانية'

/** درجات القرار: تُعدّ اللجنة والإدارة القائمة، وتعتمدها الإدارة العليا بعد المصادقة وتلغيها (CLAUDE.md القسم 3-ج) */
export const canPrepareDecisions = canReview
export const canApproveDecisions = isSuper
export const DECISION_PREPARE_BLOCK = 'إعداد درجات القرار من صلاحية اللجنة الامتحانية والإدارة'
export const DECISION_APPROVE_BLOCK = 'اعتماد درجات القرار من صلاحية مدير النظام والعميد ومعاونه'

/** إعادة فتح السعي للتدريسي بعد رفعه أو اعتماده: لمدير النظام وحده */
export const canReopenCoursework = (p: Who | null | undefined) => p?.role === 'admin'

/** إجراءات السعي المتاحة للمستخدم: رفعه إلى اللجنة، اعتماده، إعادة فتحه للتدريسي */
export function courseworkActions(
  p: Who | null | undefined,
  s: Pick<Subject, 'department_id' | 'teacher_ids' | 'status' | 'cw_status' | 'coursework_max'>,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
) {
  const has = s.coursework_max > 0
  return {
    submit: has && !canReview(p) && (s.cw_status === 'draft' || s.cw_status === 'returned') && courseworkEditBlock(p, s, settings, dept) == null,
    approve: has && canReview(p) && (s.cw_status === 'submitted' || (isSuper(p) && (s.cw_status === 'draft' || s.cw_status === 'returned'))),
    reopen:
      has && canReopenCoursework(p) && (s.cw_status === 'submitted' || s.cw_status === 'approved') && s.status !== 'submitted' && s.status !== 'approved',
  }
}

/** تُحجب الدرجات عن التدريسي عند غلق الإدخال (إن فُعّل ذلك في الإعدادات): تنتهي مهمته بتسليم الدرجات */
export const gradesHiddenFor = (
  p: Who | null | undefined,
  settings: Pick<Settings, 'entry_open' | 'hide_grades_when_closed'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
) => p?.role === 'teacher' && !!settings?.hide_grades_when_closed && !entryOpenFor(settings, dept)

/** سبب منع تعديل درجات الامتحان النهائي للدور الأول والحالات الخاصة والملاحظات أو null إذا كان التعديل مسموحاً */
export function gradeEditBlock(
  p: Who | null | undefined,
  s: Pick<Subject, 'department_id' | 'teacher_ids' | 'status'>,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
): string | null {
  if (!p) return 'غير مسجل الدخول'
  if (!canWriteSubject(p, s)) return 'ليست لديك صلاحية على درجات هذه المادة'
  if (isTeacherOnly(p)) return TEACHER_FINAL_BLOCK
  if (finalAnytime(p)) return null
  if (!(settings?.entry_open ?? true)) return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'
  if (!(dept?.entry_open ?? true)) return 'إدخال الدرجات مغلق لهذا القسم'
  if (s.status === 'submitted') return 'القائمة مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'
  if (s.status === 'approved') return 'القائمة معتمدة ولا يمكن تعديلها'
  return null
}

/** سبب منع تعديل درجات الدور الثاني أو null إذا كان مسموحاً */
export function gradeEditBlockR2(
  p: Who | null | undefined,
  s: Pick<Subject, 'department_id' | 'teacher_ids' | 'status' | 'r2_status'>,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
): string | null {
  if (!p) return 'غير مسجل الدخول'
  if (!canWriteSubject(p, s)) return 'ليست لديك صلاحية على درجات هذه المادة'
  if (isTeacherOnly(p)) return TEACHER_R2_BLOCK
  if (s.status !== 'approved') return 'يجب اعتماد نتائج الدور الأول قبل إدخال درجات الدور الثاني'
  if (finalAnytime(p)) return null
  if (!(settings?.entry_open ?? true)) return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'
  if (!(dept?.entry_open ?? true)) return 'إدخال الدرجات مغلق لهذا القسم'
  if (s.r2_status === 'submitted') return 'قائمة الدور الثاني مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'
  if (s.r2_status === 'approved') return 'قائمة الدور الثاني معتمدة ولا يمكن تعديلها'
  return null
}

export function workflowActions(
  p: Who | null | undefined,
  s: Pick<Subject, 'department_id' | 'teacher_ids' | 'status' | 'r2_status'>,
  settings: Pick<Settings, 'entry_open'> | null | undefined,
  dept: Pick<Department, 'entry_open'> | null | undefined,
  round: Round = 1,
) {
  const review = canReview(p)
  const sup = isSuper(p)
  // الإدارة العليا واللجنة الامتحانية تعتمدان القائمة مباشرة (تُدخلان الامتحان النهائي ثم تعتمدان)
  const direct = sup || p?.role === 'committee'
  if (round === 2 && s.status !== 'approved') return { submit: false, approve: false, giveBack: false, toDraft: false }
  const status = round === 1 ? s.status : s.r2_status
  const block = round === 1 ? gradeEditBlock(p, s, settings, dept) : gradeEditBlockR2(p, s, settings, dept)
  return {
    submit: (status === 'draft' || status === 'returned') && block == null,
    approve: review && (status === 'submitted' || (direct && (status === 'draft' || status === 'returned'))),
    giveBack: review && (status === 'submitted' || (sup && status === 'approved')),
    toDraft: sup && status !== 'draft',
  }
}
