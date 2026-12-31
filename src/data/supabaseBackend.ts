import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { usernameToEmail } from '../lib/password'
import type { AppealStatus, GradeAppeal,
  PortalCard,
  PortalHistoryReport,
  PortalKind,
  PortalOverview,
  PortalPublishPayload,
  PortalSettings,
  PortalTerm,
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
  VerifiedResult,
  YearCarried,
} from '../lib/types'
import { attachCarried } from '../lib/carried'
import { arabicPattern, toLatinDigits } from '../lib/parse'
import { teacherStudent } from '../lib/students'
import { withoutMarks, type MarkedResult } from '../lib/verified'
import { AppError, type Backend, type StudentDetails, type StudentPatch, type SubjectFilter } from './backend'

interface PgError {
  message: string
  code?: string
  details?: string | null
  hint?: string | null
}

const ARABIC = /[\u0600-\u06FF]/

/** يحوّل أخطاء Supabase/PostgreSQL إلى رسائل عربية مفهومة */
export function translateError(e: PgError | Error | unknown): AppError {
  const err = (e ?? {}) as PgError
  const msg = String(err.message ?? e ?? '')
  if (ARABIC.test(msg)) return new AppError(msg)
  if (/Failed to fetch|fetch failed|NetworkError|Load failed|network request failed|ERR_INTERNET|ERR_NETWORK/i.test(msg)) {
    return new AppError('تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت ثم أعد المحاولة.', { network: true })
  }
  const status = (err as { status?: number }).status
  if ((err as { name?: string }).name === 'AuthRetryableFetchError' || (status != null && status >= 502 && status <= 504) || /bad gateway|service unavailable|gateway time-?out|upstream|statement timeout/i.test(msg)) {
    return new AppError('الخادم لا يستجيب حالياً. أعد المحاولة بعد قليل.', { network: true, slow: true })
  }
  if (/JWT expired|invalid JWT|refresh_token/i.test(msg)) {
    return new AppError('انتهت الجلسة. يرجى تسجيل الدخول مجدداً.')
  }
  // مستخدمو النظام يملكون صلاحية استدعاء كل ما تستعمله الواجهة؛ فهذا الخطأ يعني أن الطلب وصل بلا جلسة
  // (تعذر تجديدها لحظة ضعف الاتصال)، لا أن المستخدم ممنوع
  if (/permission denied for (table|view|function|schema|relation)/i.test(msg)) {
    return new AppError('تعذر التحقق من جلستك لحظة الاتصال. أعد المحاولة، وإن تكرر ذلك فسجّل الدخول من جديد.', { network: true })
  }
  if (/row-level security|permission denied/i.test(msg) || err.code === '42501') {
    return new AppError('ليست لديك صلاحية لتنفيذ هذه العملية.')
  }
  if (err.code === '23505') {
    if (/students/.test(msg + (err.details ?? ''))) return new AppError('يوجد طالب بنفس الاسم في هذا الصف.')
    if (/subjects/.test(msg + (err.details ?? ''))) return new AppError('توجد مادة بنفس الاسم في هذا الصف والفصل.')
    if (/academic_years/.test(msg + (err.details ?? ''))) return new AppError('هذه السنة الدراسية موجودة مسبقاً.')
    if (/departments/.test(msg + (err.details ?? ''))) return new AppError('يوجد قسم بنفس الاسم أو الرمز.')
    if (/curriculum/.test(msg + (err.details ?? ''))) return new AppError('توجد مادة بنفس الاسم في هذه المرحلة والفصل من الخطة.')
    return new AppError('القيمة موجودة مسبقاً.')
  }
  // جدول أو دالة أو عمود غير موجود: الواجهة أحدث من قاعدة البيانات
  if (err.code === 'PGRST202' || err.code === 'PGRST205' || err.code === '42P01' || err.code === '42883' || err.code === '42703' || /Could not find the function|schema cache/i.test(msg)) {
    return new AppError('هذه الخاصية تتطلب تحديث قاعدة البيانات: شغّل ملف supabase/schema.sql الأحدث في SQL Editor ثم أعد المحاولة.', { outdated: true })
  }
  if (err.code === '23503') return new AppError('لا يمكن تنفيذ العملية لوجود بيانات مرتبطة.')
  if (err.code === '23514' || err.code === '22P02') return new AppError('قيمة غير صالحة. تحقق من البيانات المدخلة.')
  return new AppError(msg || 'حدث خطأ غير متوقع.')
}

type Res<T> = { data: T | null; error: PgError | null }

function must<T>(res: Res<T>): T {
  if (res.error) throw translateError(res.error)
  return res.data as T
}

const PAGE = 1000

/** ينفذ المهام بالتوازي بحد أقصى للطلبات المتزامنة مع الحفاظ على الترتيب */
async function parallel<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

// مادة واحدة نادراً ما تتجاوز 200 طالب، فخمس مواد في كل طلب تبقى ضمن صفحة واحدة (1000 صف) غالباً
const GRADE_CHUNK = 5
// امتحانات التحميل قليلة (عشرات في السنة)، فيكفي ألا يطول عنوان الطلب
const CARRIED_CHUNK = 60
const GRADE_COLUMNS =
  'subject_id,student_id,cw_theory,cw_practical,final_practical,final_theory,special,note,r2_final_practical,r2_final_theory,r2_special,decision,r2_decision,final_override,updated_at,updated_by'
// المواد المستوفاة للمعيدين (من الإصدار 18)
const KEPT_COLUMNS = ',kept_year,kept_subject_id,kept_student_id'

/** يجلب كل الصفوف على دفعات لتجاوز حد 1000 صف في Supabase */
async function fetchAll<T>(make: (from: number, to: number) => PromiseLike<Res<T[]>>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = must(await make(from, from + PAGE - 1)) ?? []
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

const SUBJECT_WRITABLE = [
  'year_id',
  'department_id',
  'stage',
  'shift',
  'term',
  'name',
  'code',
  'units',
  'teacher_ids',
  'coursework_max',
  'cw_practical_max',
  'practical_max',
  'sort',
  'ministerial',
  'final_min',
] as const

export class SupabaseBackend implements Backend {
  readonly mode = 'supabase' as const
  private sb: SupabaseClient

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'exam.auth' },
    })
  }

  /** دور المستخدم الحالي: التدريسي يقرأ سعي مواده فقط بدالة خاصة (لا يقرأ جدول الدرجات) */
  private role: Profile['role'] | null = null
  /** قسم المستخدم: مقرر القسم يقرأ جدول طلبة قسمه، وما يدرّسه في قسم آخر يقرؤه كالتدريسي */
  private departmentId: string | null = null
  /** قاعدة بيانات أقدم من الإصدار 16 لا دالة فيها لطلبة صفوف التدريسي: يُقرأ الجدول كما في السابق */
  private noClassStudents = false
  /** قاعدة بيانات أقدم من الإصدار 13 لا جدول فيها لامتحانات التحميل: لا يُعاد طلبه مع كل قراءة درجات */
  private noCarried = false
  /** قاعدة بيانات أقدم من الإصدار 18 لا أعمدة فيها للمواد المستوفاة: تُقرأ الدرجات بدونها */
  private noKept = false

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    try {
      return must<T>(await this.sb.rpc(fn, args))
    } catch (e) {
      throw e instanceof AppError ? e : translateError(e)
    }
  }

  // ---------- الجلسة ----------
  async currentProfile(): Promise<Profile | null> {
    const { data, error } = await this.sb.auth.getSession()
    const uid = data.session?.user.id
    if (!uid) {
      // تعذر تجديد الجلسة بسبب الاتصال: الجلسة ما زالت محفوظة، فلا يُعامل المستخدم كأنه خرج
      const e = error ? translateError(error) : null
      if (e?.network) throw e
      return null
    }
    const res = await this.sb.from('profiles').select('*').eq('id', uid).maybeSingle()
    if (res.error) throw translateError(res.error)
    const p = res.data as Profile | null
    if (p) p.extra_department_ids ??= []
    if (!p || !p.active) {
      await this.sb.auth.signOut({ scope: 'local' })
      return null
    }
    this.role = p.role
    this.departmentId = p.department_id
    return p
  }

  async signIn(username: string, password: string): Promise<Profile> {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: usernameToEmail(username), password })
    if (error) {
      if (/invalid login credentials/i.test(error.message)) throw new AppError('اسم المستخدم أو كلمة المرور غير صحيحة.')
      if (/banned/i.test(error.message)) throw new AppError('هذا الحساب موقوف. راجع إدارة النظام.')
      throw translateError(error)
    }
    const res = await this.sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle()
    const p = res.data as Profile | null
    if (p) p.extra_department_ids ??= []
    if (res.error || !p || !p.active) {
      await this.sb.auth.signOut({ scope: 'local' })
      if (res.error) throw translateError(res.error)
      throw new AppError('الحساب غير مفعل. راجع إدارة النظام.')
    }
    this.role = p.role
    this.departmentId = p.department_id
    void this.logEvent('auth.login', 'تسجيل دخول')
    return p
  }

  /** يُنهي جلسة هذا الجهاز وحده: قد يعمل أكثر من شخص بالحساب نفسه (حساب العميد العام)، فخروج أحدهم لا يُخرج البقية */
  async signOut(): Promise<void> {
    // لا يُنتظر التسجيل طويلاً عند ضعف الاتصال حتى لا يتأخر الخروج
    await Promise.race([this.logEvent('auth.logout', 'تسجيل خروج'), new Promise((r) => setTimeout(r, 3000))])
    await this.sb.auth.signOut({ scope: 'local' })
    this.role = null
    this.departmentId = null
  }

  async changeOwnPassword(current: string, next: string): Promise<void> {
    await this.rpc('change_my_password', { p_current: current, p_new: next })
  }

  onAuthLost(cb: () => void): () => void {
    const { data } = this.sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') cb()
    })
    return () => data.subscription.unsubscribe()
  }

  // ---------- الإعدادات ----------
  async getSettings(): Promise<Settings> {
    const s = must(await this.sb.from('settings').select('*').eq('id', 1).single()) as Settings
    return {
      ...s,
      pass_mark: Number(s.pass_mark),
      second_round_cap: s.second_round_cap == null ? null : Number(s.second_round_cap),
      max_failed_subjects: s.max_failed_subjects ?? 2,
      second_round_deduction: s.second_round_deduction == null ? 10 : Number(s.second_round_deduction),
      hide_grades_when_closed: s.hide_grades_when_closed ?? true,
    }
  }

  async updateSettings(patch: Partial<Omit<Settings, 'entry_open'>>): Promise<void> {
    const rows = must(await this.sb.from('settings').update(patch).eq('id', 1).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية تعديل الإعدادات.')
  }

  async setEntryOpen(open: boolean, departmentId?: string | null): Promise<void> {
    await this.rpc('set_entry_open', { p_open: open, p_department_id: departmentId ?? null })
  }

  // ---------- الأقسام والسنوات ----------
  async listDepartments(): Promise<Department[]> {
    return must(await this.sb.from('departments').select('*').order('sort').order('name')) as Department[]
  }

  async saveDepartment(d: Partial<Department> & Pick<Department, 'name' | 'code'>): Promise<void> {
    const payload = {
      name: d.name.trim(),
      code: d.code.trim().toUpperCase(),
      has_evening: d.has_evening ?? false,
      stages: d.stages ?? 4,
      sort: d.sort ?? 0,
      head_name: d.head_name?.trim() || null,
    }
    if (d.id) must(await this.sb.from('departments').update(payload).eq('id', d.id).select('id').single())
    else must(await this.sb.from('departments').insert(payload).select('id').single())
  }

  async deleteDepartment(id: string): Promise<void> {
    const rows = must(await this.sb.from('departments').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('حذف القسم من صلاحية مدير النظام والعميد.')
  }

  async listYears(): Promise<AcademicYear[]> {
    return must(await this.sb.from('academic_years').select('*').order('label')) as AcademicYear[]
  }

  async createYear(label: string): Promise<AcademicYear> {
    return must(await this.sb.from('academic_years').insert({ label }).select('id,label').single()) as AcademicYear
  }

  async deleteYear(id: string): Promise<void> {
    const rows = must(await this.sb.from('academic_years').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('حذف السنة الدراسية من صلاحية مدير النظام والعميد.')
  }

  async setYearExceptions(id: string, e: { allow_r2_over_half: boolean; allow_r2_absent: boolean }): Promise<void> {
    await this.rpc('set_year_exceptions', { p_year_id: id, p_over_half: e.allow_r2_over_half, p_absent: e.allow_r2_absent })
  }

  // ---------- الحسابات ----------
  async listProfiles(): Promise<Profile[]> {
    const rows = await fetchAll<Profile>((a, b) => this.sb.from('profiles').select('*').order('full_name').order('id').range(a, b))
    return rows.map((p) => ({ ...p, extra_department_ids: p.extra_department_ids ?? [] }))
  }

  async createAccount(a: AccountInput): Promise<string> {
    return this.rpc<string>('create_account', {
      p_username: a.username,
      p_password: a.password,
      p_full_name: a.full_name,
      p_role: a.role,
      p_department_id: a.department_id,
      p_title: a.title ?? null,
    })
  }

  async updateAccount(a: AccountUpdate): Promise<void> {
    await this.rpc('update_account', {
      p_user_id: a.id,
      p_full_name: a.full_name,
      p_title: a.title,
      p_role: a.role,
      p_department_id: a.department_id,
      p_active: a.active,
    })
  }

  async resetPassword(userId: string, password: string): Promise<void> {
    await this.rpc('reset_password', { p_user_id: userId, p_password: password })
  }

  async deleteAccount(userId: string): Promise<void> {
    await this.rpc('delete_account', { p_user_id: userId })
  }

  // ---------- الطلبة ----------
  /**
   * طلبة صفوف التدريسي بما تحتاجه قائمة السعي وحده (الإصدار 16): رمز التحقق يفتح نتيجة الطالب في كل مواده،
   * فلا يُرسل إليه. null = قاعدة بيانات أقدم لا دالة فيها، فيُقرأ الجدول كما في السابق
   */
  private async classStudents(k: { year_id: string } & Partial<ClassKey>): Promise<Student[] | null> {
    if (this.noClassStudents) return null
    try {
      const rows = await fetchAll<Omit<Student, 'notes' | 'verify_code'>>((a, b) =>
        this.sb
          .rpc('my_class_students', { p_year_id: k.year_id, p_department_id: k.department_id ?? null, p_stage: k.stage ?? null, p_shift: k.shift ?? null })
          .order('department_id')
          .order('stage')
          .order('shift')
          .order('seq')
          .order('id')
          .range(a, b),
      )
      return rows.map(teacherStudent)
    } catch (e) {
      if (!(e instanceof AppError) || !e.outdated) throw e
      this.noClassStudents = true
      return null
    }
  }

  async listStudents(k: ClassKey): Promise<Student[]> {
    if (this.role === 'teacher' || (this.role === 'head' && this.departmentId !== k.department_id)) {
      const rows = await this.classStudents(k)
      if (rows) return rows
    }
    return fetchAll<Student>((a, b) =>
      this.sb
        .from('students')
        .select('*')
        .eq('year_id', k.year_id)
        .eq('department_id', k.department_id)
        .eq('stage', k.stage)
        .eq('shift', k.shift)
        .order('seq')
        .order('id')
        .range(a, b),
    )
  }

  async listYearStudents(yearId: string): Promise<Student[]> {
    if (this.role === 'teacher') {
      const rows = await this.classStudents({ year_id: yearId })
      if (rows) return rows
    }
    return fetchAll<Student>((a, b) =>
      this.sb.from('students').select('*').eq('year_id', yearId).order('department_id').order('stage').order('shift').order('seq').order('id').range(a, b),
    )
  }

  async getStudent(id: string): Promise<Student | null> {
    return must(await this.sb.from('students').select('*').eq('id', id).maybeSingle()) as Student | null
  }

  async searchStudents(yearId: string, query: string): Promise<Student[]> {
    const term = toLatinDigits(query).replace(/[,()%*\\]/g, ' ').trim()
    if (term.length < 2) return []
    const find = async (column: string, op: string, value: string) =>
      must(await this.sb.from('students').select('*').eq('year_id', yearId).filter(column, op, value).order('full_name').limit(60)) as Student[]
    // البحث بالرقم الجامعي إذا كان النص أرقاماً
    if (/^\d{4,}$/.test(term)) return find('student_no', 'like', `%${term}%`)
    const pattern = arabicPattern(term)
    if (!pattern) return []
    // «احمد» يجد «أحمد»، و«عبدالله» يجد «عبد الله». إن لم يدعم الخادم البحث بالأنماط يُستعمل البحث الحرفي
    return find('full_name', 'imatch', pattern).catch((e) => {
      if (e instanceof AppError && e.network) throw e
      return find('full_name', 'ilike', `%${term}%`)
    })
  }

  async findStudentsByNo(studentNo: string): Promise<Student[]> {
    if (!studentNo) return []
    return must(await this.sb.from('students').select('*').eq('student_no', studentNo).limit(20)) as Student[]
  }

  async addStudents(k: ClassKey, names: string[]) {
    return this.rpc<{ added: number; skipped: string[] }>('add_students', {
      p_year_id: k.year_id,
      p_department_id: k.department_id,
      p_stage: k.stage,
      p_shift: k.shift,
      p_names: names,
    })
  }

  async updateStudent(id: string, patch: StudentPatch): Promise<void> {
    const rows = must(await this.sb.from('students').update(patch).eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية تعديل هذا الطالب.')
  }

  async setStudentDetails(rows: ({ id: string } & StudentDetails)[]): Promise<number> {
    if (!rows.length) return 0
    try {
      return await this.rpc<number>('set_student_details', { p_rows: rows })
    } catch (e) {
      if (!(e instanceof AppError) || !e.outdated) throw e
      // قاعدة بيانات أقدم من الإصدار 12: تعديل كل طالب على حدة (الصلاحية نفسها)
      await parallel(rows, 6, ({ id, ...patch }) => this.updateStudent(id, patch))
      return rows.length
    }
  }

  async deleteStudent(id: string): Promise<void> {
    const rows = must(await this.sb.from('students').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية حذف هذا الطالب.')
  }

  async reorderStudents(ids: string[]): Promise<void> {
    await this.rpc('reorder_students', { p_ids: ids })
  }

  async promoteStudents(fromYearId: string, toYearId: string, rows: PromotionRow[], seen: string[]): Promise<number> {
    return this.rpc<number>('promote_students', { p_from_year_id: fromYearId, p_to_year_id: toYearId, p_rows: rows, p_seen: seen })
  }

  async undoPromotion(k: ClassKey): Promise<number> {
    return this.rpc<number>('undo_promotion', { p_from_year_id: k.year_id, p_department_id: k.department_id, p_stage: k.stage, p_shift: k.shift })
  }

  async keepPassed(rows: KeptRow[]): Promise<number> {
    return this.rpc<number>('keep_passed_subjects', { p_rows: rows })
  }

  async releaseKept(keys: KeptKey[], reason: string): Promise<number> {
    return this.rpc<number>('release_kept_subjects', { p_rows: keys, p_reason: reason })
  }

  async repeaterAlerts(yearId: string): Promise<RepeaterAlert[]> {
    try {
      return await this.rpc<RepeaterAlert[]>('repeater_alerts', { p_year_id: yearId })
    } catch (e) {
      if (e instanceof AppError && e.outdated) return []
      throw e
    }
  }

  // ---------- المواد ----------
  async listSubjects(f: SubjectFilter): Promise<Subject[]> {
    return fetchAll<Subject>((a, b) => {
      let q = this.sb.from('subjects').select('*').eq('year_id', f.year_id)
      if (f.department_id) q = q.eq('department_id', f.department_id)
      if (f.stage) q = q.eq('stage', f.stage)
      if (f.shift) q = q.eq('shift', f.shift)
      if (f.term) q = q.eq('term', f.term)
      if (f.teacher_id) q = q.contains('teacher_ids', [f.teacher_id])
      return q.order('term').order('sort').order('name').order('id').range(a, b)
    }).then((rows) => rows.map(normalizeSubject))
  }

  async getSubject(id: string): Promise<Subject | null> {
    const s = must(await this.sb.from('subjects').select('*').eq('id', id).maybeSingle()) as Subject | null
    return s ? normalizeSubject(s) : null
  }

  async saveSubject(s: SubjectInput): Promise<Subject> {
    const payload: Record<string, unknown> = {}
    for (const k of SUBJECT_WRITABLE) payload[k] = s[k]
    const res = s.id
      ? await this.sb.from('subjects').update(payload).eq('id', s.id).select('*').single()
      : await this.sb.from('subjects').insert(payload).select('*').single()
    return normalizeSubject(must(res) as Subject)
  }

  async deleteSubject(id: string): Promise<void> {
    const rows = must(await this.sb.from('subjects').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية حذف هذه المادة.')
  }

  async copySubjects(from: ClassKey & { term: Term }, to: ClassKey & { term: Term }, withTeachers: boolean) {
    return this.rpc<number>('copy_subjects', {
      p_from_year: from.year_id,
      p_from_dept: from.department_id,
      p_from_stage: from.stage,
      p_from_shift: from.shift,
      p_from_term: from.term,
      p_to_year: to.year_id,
      p_to_dept: to.department_id,
      p_to_stage: to.stage,
      p_to_shift: to.shift,
      p_to_term: to.term,
      p_with_teachers: withTeachers,
    })
  }

  async setSubjectStatus(id: string, status: SubjectStatus, note?: string | null, round: Round = 1): Promise<void> {
    await this.rpc('set_subject_status', { p_subject_id: id, p_status: status, p_note: note ?? null, p_round: round })
  }

  async setCourseworkStatus(id: string, status: Exclude<SubjectStatus, 'draft'>, note?: string | null): Promise<void> {
    await this.rpc('set_cw_status', { p_subject_id: id, p_status: status, p_note: note ?? null })
  }

  // ---------- الخطة الدراسية ----------
  async listCurriculum(departmentId: string): Promise<CurriculumItem[]> {
    const rows = await fetchAll<CurriculumItem>((a, b) =>
      this.sb
        .from('curriculum')
        .select('*')
        .eq('department_id', departmentId)
        .order('stage')
        .order('term')
        .order('sort')
        .order('id')
        .range(a, b),
    )
    return rows.map((c) => ({
      ...c,
      theory_hours: Number(c.theory_hours),
      practical_hours: Number(c.practical_hours),
      units: Number(c.units),
      ministerial: !!c.ministerial,
    }))
  }

  async saveCurriculum(c: CurriculumInput): Promise<void> {
    const payload = {
      department_id: c.department_id,
      stage: c.stage,
      term: c.term,
      sort: c.sort,
      name: c.name.trim(),
      name_en: c.name_en?.trim() || null,
      category: c.category?.trim() || null,
      language: c.language?.trim() || null,
      theory_hours: c.theory_hours,
      practical_hours: c.practical_hours,
      units: c.units,
      ministerial: !!c.ministerial,
    }
    const res = c.id
      ? await this.sb.from('curriculum').update(payload).eq('id', c.id).select('id')
      : await this.sb.from('curriculum').insert(payload).select('id')
    const rows = must(res)
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية تعديل الخطة الدراسية لهذا القسم.')
  }

  async deleteCurriculum(id: string): Promise<void> {
    const rows = must(await this.sb.from('curriculum').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية تعديل الخطة الدراسية لهذا القسم.')
  }

  async setTeacherDepartments(userId: string, departmentIds: string[]): Promise<void> {
    await this.rpc('set_teacher_departments', { p_user_id: userId, p_department_ids: departmentIds })
  }

  async verifyResult(code: string): Promise<VerifiedResult | null> {
    try {
      const v = await this.rpc<VerifiedResult | null>('verified_result', { p_code: code })
      return v && { ...v, settings: { ...v.settings, pass_mark: Number(v.settings.pass_mark) } }
    } catch (e) {
      if (!(e instanceof AppError) || !e.outdated) throw e
    }
    // قاعدة بيانات أقدم من الإصدار 16: ترسل الدرجات، فتُحوَّل هنا إلى تقديراتها
    const r = await this.rpc<MarkedResult | null>('verify_result', { p_code: code })
    if (!r) return null
    const n = (v: unknown) => (v == null ? null : Number(v))
    return withoutMarks({
      ...r,
      settings: { ...r.settings, pass_mark: Number(r.settings.pass_mark) },
      subjects: r.subjects.map((x) => ({
        ...x,
        units: n(x.units),
        total: n(x.total),
        r2_total: n(x.r2_total),
        override: n(x.override),
        carried: x.carried ? { ...x.carried, total: n(x.carried.total), r2_total: n(x.carried.r2_total) } : null,
      })),
    })
  }

  // ---------- بوابة الطالب ----------
  async portalOverview(yearId: string): Promise<PortalOverview> {
    return this.rpc<PortalOverview>('portal_overview', { p_year_id: yearId })
  }

  async portalSaveSettings(s: Pick<PortalSettings, 'enabled' | 'portal_url' | 'notice'> & { exam_url?: string | null }): Promise<void> {
    await this.rpc('portal_save_settings', { p_enabled: s.enabled, p_portal_url: s.portal_url, p_exam_url: s.exam_url ?? null, p_notice: s.notice })
  }

  async portalGenerateAccounts(k: { year_id: string; department_id: string; stage?: number; shift?: ClassKey['shift'] }) {
    return this.rpc<{ created: number; linked: number; history?: number }>('portal_generate_accounts', {
      p_year_id: k.year_id,
      p_department_id: k.department_id,
      p_stage: k.stage ?? null,
      p_shift: k.shift ?? null,
    })
  }

  async portalHistoryReport(yearId: string, departmentId?: string | null): Promise<PortalHistoryReport> {
    return this.rpc<PortalHistoryReport>('portal_history_report', { p_year_id: yearId, p_department_id: departmentId || null })
  }

  async portalLinkPair(studentId: string, otherId: string): Promise<{ moved: number }> {
    return this.rpc<{ moved: number }>('portal_link_pair', { p_student_id: studentId, p_other_id: otherId })
  }

  async portalCards(k: ClassKey): Promise<PortalCard[]> {
    return this.rpc<PortalCard[]>('portal_cards', { p_year_id: k.year_id, p_department_id: k.department_id, p_stage: k.stage, p_shift: k.shift })
  }

  async portalResetCode(studentId: string) {
    return this.rpc<{ login_id: string; code: string }>('portal_reset_code', { p_student_id: studentId })
  }

  async portalPublish(p: PortalPublishPayload) {
    return this.rpc<{ students: number; notified?: number }>('portal_publish', { p })
  }

  async portalUnpublish(k: ClassKey, term: PortalTerm, kind: PortalKind): Promise<void> {
    await this.rpc('portal_unpublish', { p_year_id: k.year_id, p_department_id: k.department_id, p_stage: k.stage, p_shift: k.shift, p_term: term, p_kind: kind })
  }

  async portalLinkHistory(departmentId?: string | null): Promise<{ linked: number }> {
    return this.rpc<{ linked: number }>('portal_link_history', { p_department_id: departmentId || null })
  }

  async setResultWithheld(studentId: string, withheld: boolean, reason?: string | null): Promise<void> {
    await this.rpc('set_result_withheld', { p_student_id: studentId, p_withheld: withheld, p_reason: reason ?? null })
  }

  async listAppeals(yearId: string): Promise<GradeAppeal[]> {
    return fetchAll<GradeAppeal>((a, b) =>
      this.sb
        .from('grade_appeals')
        .select('*, student:students!inner(id, full_name, department_id, stage, shift, year_id, student_no)')
        .eq('student.year_id', yearId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    )
  }

  async respondAppeal(id: string, status: AppealStatus, response?: string | null): Promise<void> {
    await this.rpc('appeal_respond', { p_id: id, p_status: status, p_response: response ?? null })
  }

  async setAppealsOpen(open: boolean, note?: string | null): Promise<void> {
    await this.rpc('portal_set_appeals', { p_open: open, p_note: note ?? null })
  }

  // ---------- الإعلانات ----------
  async listAnnouncements(): Promise<Announcement[]> {
    return must(await this.sb.from('announcements').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(200)) as Announcement[]
  }

  async saveAnnouncement(a: AnnouncementInput): Promise<void> {
    const payload = {
      title: a.title.trim(),
      body: a.body.trim(),
      level: a.level,
      department_id: a.department_id,
      audience: a.audience,
      pinned: a.pinned,
      expires_at: a.expires_at,
      // حقول الإصدار 21: لا تُرسل ما لم تُذكر، فيعمل النموذج الأبسط على قاعدة بيانات أقدم
      ...Object.fromEntries((['kind', 'stages', 'shift', 'publish_at', 'link_url', 'link_label', 'schedule', 'revision', 'push'] as const).flatMap((k) => (a[k] === undefined ? [] : [[k, a[k]]]))),
    }
    const res = a.id
      ? await this.sb.from('announcements').update(payload).eq('id', a.id).select('id')
      : await this.sb.from('announcements').insert(payload).select('id')
    const rows = must(res)
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية تعديل هذا الإعلان.')
  }

  async deleteAnnouncement(id: string): Promise<void> {
    const rows = must(await this.sb.from('announcements').delete().eq('id', id).select('id'))
    if (!rows || rows.length === 0) throw new AppError('ليست لديك صلاحية حذف هذا الإعلان.')
  }

  async announcementReach(): Promise<AnnouncementReach[]> {
    return this.rpc('announcement_reach', {})
  }

  async announcementAudience(): Promise<AnnouncementClass[]> {
    return this.rpc('announcement_audience', {})
  }

  // ---------- إشعارات الهاتف ----------
  private async push(action: 'setup' | 'run'): Promise<{ ok: number; more?: boolean }> {
    const { data, error } = await this.sb.functions.invoke<{ ok: number; more?: boolean }>('push', { body: { action } })
    if (!error) return data!
    const res = (error as { context?: unknown }).context
    const fix = 'افتح الوظيفة push في Supabase وأوقف خيار Verify JWT في إعداداتها، ثم أعد المحاولة.'
    if (!(res instanceof Response)) throw new AppError(`تعذر الوصول إلى الوظيفة push. تأكد من اتصال الإنترنت، ومن نشرها بهذا الاسم. فإن كانت منشورة: ${fix}`)
    if (res.status === 404) throw new AppError('لا وظيفة باسم push في Supabase. انشرها بهذا الاسم تماماً، ثم أعد المحاولة.')
    if (res.status === 401) throw new AppError(`رُفض الطلب قبل وصوله إلى الوظيفة. ${fix}`)
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new AppError(body?.error ?? 'تعذر تشغيل الوظيفة push. تأكد أن الشيفرة لُصقت كاملة.')
  }
  async pushOverview(): Promise<PushOverview> {
    return this.rpc('push_overview', {})
  }
  async pushSetup(): Promise<void> {
    await this.push('setup')
  }
  async pushSave(opened: boolean, testLogin: string | null): Promise<void> {
    await this.rpc('push_save', { p_opened: opened, p_test_login: testLogin })
  }
  async pushTest(): Promise<{ ok: number }> {
    await this.rpc('push_test', {})
    return this.push('run')
  }
  async pushRun(): Promise<{ ok: number }> {
    // كل تشغيل يرسل دفعة، ويقول إن بقي بعدها شيء
    let ok = 0
    for (let i = 0; i < 20; i++) {
      const r = await this.push('run')
      ok += r.ok
      if (!r.more) break
    }
    return { ok }
  }

  // ---------- الدرجات ----------
  private async gradeRows(subjectIds: string[]): Promise<Grade[]> {
    const read = (columns: string) =>
      fetchAll<Grade>((a, b) => this.sb.from('grades').select(columns).in('subject_id', subjectIds).order('subject_id').order('student_id').range(a, b) as unknown as PromiseLike<Res<Grade[]>>)
    if (this.noKept) return read(GRADE_COLUMNS)
    try {
      return await read(GRADE_COLUMNS + KEPT_COLUMNS)
    } catch (e) {
      if (!(e instanceof AppError) || !e.outdated) throw e
      this.noKept = true
      return read(GRADE_COLUMNS)
    }
  }

  async getGrades(subjectIds: string[]): Promise<Grade[]> {
    // دفعات صغيرة تُجلب بالتوازي (بدل صفحات متتالية) وبالأعمدة المطلوبة فقط دون السجل الأصلي للنظام السابق
    const chunks: string[][] = []
    for (let i = 0; i < subjectIds.length; i += GRADE_CHUNK) chunks.push(subjectIds.slice(i, i + GRADE_CHUNK))
    if (this.role === 'teacher') {
      try {
        const parts = await parallel(chunks, 6, (chunk) =>
          fetchAll<CourseworkRow>((a, b) =>
            this.sb.rpc('my_coursework_grades', { p_subject_ids: chunk }).order('subject_id').order('student_id').range(a, b),
          ),
        )
        return parts.flat().map(courseworkGrade)
      } catch (e) {
        // قاعدة بيانات لم تُحدَّث بعد إلى الإصدار 11: يُقرأ الجدول ويُحذف منه كل ما عدا السعي
        if (!(e instanceof AppError) || !/تحديث قاعدة البيانات|schema/.test(e.message)) throw e
      }
      const parts = await parallel(chunks, 6, (chunk) => this.gradeRows(chunk))
      return parts.flat().map((g) => courseworkGrade(normalizeGrade(g)))
    }
    const [parts, carried] = await Promise.all([
      parallel(chunks, 6, (chunk) => this.gradeRows(chunk)),
      this.carriedRows(subjectIds, true).catch((e) => {
        if (e instanceof AppError && e.outdated) return []
        throw e
      }),
    ])
    return attachCarried(parts.flat().map(normalizeGrade), carried)
  }

  // ---------- امتحان المواد المحمل بها ----------
  private async carriedRows(subjectIds: string[], approvedOnly = false): Promise<YearCarried[]> {
    if (approvedOnly && this.noCarried) return []
    const chunks: string[][] = []
    for (let i = 0; i < subjectIds.length; i += CARRIED_CHUNK) chunks.push(subjectIds.slice(i, i + CARRIED_CHUNK))
    try {
      const parts = await parallel(chunks, 6, (chunk) =>
        fetchAll<CarriedRow>((a, b) => {
          const q = this.sb.from('carried_grades').select('*, exam_year:academic_years(label)').in('subject_id', chunk)
          return (approvedOnly ? q.gt('approved_round', 0) : q).order('subject_id').order('student_id').order('exam_year_id').range(a, b)
        }),
      )
      this.noCarried = false
      return parts.flat().map(normalizeCarried)
    } catch (e) {
      if (e instanceof AppError && e.outdated) this.noCarried = true
      throw e
    }
  }

  async listCarried(subjectIds: string[]): Promise<YearCarried[]> {
    return this.carriedRows(subjectIds)
  }

  async saveCarried(k: CarriedKey, values: Partial<CarriedValues>, approve = false): Promise<void> {
    await this.rpc('save_carried_grade', { p_subject_id: k.subject_id, p_student_id: k.student_id, p_exam_year_id: k.exam_year_id, p_values: values, p_approve: approve })
  }

  async approveCarried(keys: CarriedKey[]): Promise<number> {
    return this.rpc<number>('approve_carried_grades', { p_items: keys.map((k) => ({ subject_id: k.subject_id, student_id: k.student_id, exam_year_id: k.exam_year_id })) })
  }

  async reopenCarried(k: CarriedKey, reason: string): Promise<void> {
    await this.rpc('reopen_carried_grade', { p_subject_id: k.subject_id, p_student_id: k.student_id, p_exam_year_id: k.exam_year_id, p_reason: reason })
  }

  async deleteCarried(k: CarriedKey): Promise<void> {
    await this.rpc('delete_carried_grade', { p_subject_id: k.subject_id, p_student_id: k.student_id, p_exam_year_id: k.exam_year_id })
  }

  // ---------- درجات القرار ----------
  async listDecisions(yearId: string): Promise<DecisionBook> {
    const decisions = await fetchAll<MarkDecision>((a, b) => this.sb.from('mark_decisions').select('*').eq('year_id', yearId).order('created_at').order('id').range(a, b))
    if (!decisions.length) return { decisions, grants: [] }
    const ids = decisions.map((d) => d.id)
    const grants = await fetchAll<DecisionGrant>((a, b) => this.sb.from('decision_grants').select('*').in('decision_id', ids).order('subject_id').order('student_id').order('round').range(a, b))
    return { decisions, grants }
  }

  async saveDecision({ id, year_id, ...values }: DecisionInput): Promise<string> {
    return this.rpc<string>('save_decision', { p_id: id ?? null, p_year_id: year_id, p_values: values })
  }

  async deleteDecision(id: string): Promise<void> {
    await this.rpc('delete_decision', { p_id: id })
  }

  async proposeGrants(decisionId: string, items: GrantInput[]): Promise<number> {
    return this.rpc<number>('propose_decision_grants', { p_decision_id: decisionId, p_items: items.map(({ subject_id, student_id, marks, before }) => ({ subject_id, student_id, marks, before })) })
  }

  async removeGrants(decisionId: string, items: GrantKey[]): Promise<number> {
    return this.rpc<number>('remove_decision_grants', { p_decision_id: decisionId, p_items: grantKeys(items) })
  }

  async approveGrants(decisionId: string, items: GrantKey[]): Promise<number> {
    return this.rpc<number>('approve_decision_grants', { p_decision_id: decisionId, p_items: grantKeys(items) })
  }

  async revokeGrants(decisionId: string, items: GrantKey[], reason: string): Promise<number> {
    return this.rpc<number>('revoke_decision_grants', { p_decision_id: decisionId, p_items: grantKeys(items), p_reason: reason })
  }

  async saveGrades(subjectId: string, rows: GradeRowInput[], reason?: string | null): Promise<string> {
    return this.rpc<string>('save_grades', { p_subject_id: subjectId, p_rows: rows, p_reason: reason ?? null })
  }

  // ---------- المتابعة والسجل ----------
  async listProgress(yearId: string): Promise<SubjectProgress[]> {
    const rows = await fetchAll<SubjectProgress>((a, b) =>
      this.sb.from('subject_progress').select('*').eq('year_id', yearId).order('subject_id').range(a, b),
    )
    return rows.map((r) => ({
      ...r,
      avg_total: r.avg_total == null ? null : Number(r.avg_total),
      n_r2_needed: r.n_r2_needed ?? 0,
      n_r2_done: r.n_r2_done ?? 0,
      r2_status: r.r2_status ?? 'draft',
      cw_status: r.cw_status ?? 'draft',
      n_cw_complete: r.n_cw_complete ?? 0,
    }))
  }

  async listAudit(f: AuditFilter): Promise<AuditEntry[]> {
    let q = this.sb.from('audit_log').select('*').order('id', { ascending: false }).limit(f.limit ?? 100)
    if (f.department_id) q = q.eq('department_id', f.department_id)
    if (f.action) q = q.eq('action', f.action)
    if (f.action_prefix) q = q.like('action', `${f.action_prefix}%`)
    if (f.before_id) q = q.lt('id', f.before_id)
    const pattern = arabicPattern(f.search ?? '')
    if (pattern) q = q.or(`summary.imatch."${pattern}",user_name.imatch."${pattern}"`)
    return must(await q) as AuditEntry[]
  }

  async schemaVersion(): Promise<number> {
    try {
      return await this.rpc<number>('schema_version', {})
    } catch (e) {
      if (e instanceof AppError && e.outdated) return 0
      throw e
    }
  }

  async exportSnapshot(): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = { exported_at: new Date().toISOString(), source: 'supabase' }
    for (const [t, keys, optional] of SNAPSHOT_TABLES) {
      try {
        out[t] = await fetchAll<unknown>((a, b) => {
          let q = this.sb.from(t).select('*')
          for (const k of keys) q = q.order(k)
          return q.range(a, b)
        })
      } catch (e) {
        // جدول أضافه تحديث لم يُطبَّق بعد على قاعدة البيانات: لا يُفشل النسخة كلها
        if (!optional) throw e
      }
    }
    await this.logEvent('backup.export', 'تصدير نسخة احتياطية كاملة')
    return out
  }

  async logEvent(action: string, summary?: string | null, details?: Record<string, unknown> | null): Promise<void> {
    try {
      await this.sb.rpc('log_client_event', { p_action: action, p_summary: summary ?? null, p_details: details ?? null })
    } catch {
      /* لا يُعطّل التسجيل عمل المستخدم */
    }
  }
}

// كل جدول مع مفتاح ترتيب ثابت حتى لا تتكرر أو تُفقد صفوف عند الجلب على دفعات
const SNAPSHOT_TABLES: [table: string, order: string[], optional?: boolean][] = [
  ['settings', ['id']],
  ['departments', ['id']],
  ['academic_years', ['id']],
  ['profiles', ['id']],
  ['students', ['id']],
  ['subjects', ['id']],
  ['grades', ['subject_id', 'student_id']],
  ['carried_grades', ['subject_id', 'student_id', 'exam_year_id'], true],
  ['mark_decisions', ['created_at', 'id'], true],
  ['decision_grants', ['subject_id', 'student_id', 'round'], true],
  ['curriculum', ['id']],
  ['legacy_imports', ['id']],
  ['announcements', ['id'], true],
  ['grade_appeals', ['id'], true],
]

const num = (v: unknown) => (v == null ? null : Number(v))
const grantKeys = (items: GrantKey[]) => items.map(({ subject_id, student_id }) => ({ subject_id, student_id }))

function normalizeSubject(s: Subject): Subject {
  return {
    ...s,
    units: num(s.units),
    coursework_max: Number(s.coursework_max),
    cw_practical_max: Number(s.cw_practical_max),
    practical_max: Number(s.practical_max),
    final_max: Number(s.final_max),
    final_min: num(s.final_min),
    ministerial: !!s.ministerial,
    teacher_ids: s.teacher_ids ?? [],
    r2_deduction: num(s.r2_deduction),
    legacy: !!s.legacy,
    // قبل الإصدار 11 من قاعدة البيانات لا توجد حالة للسعي
    cw_status: s.cw_status ?? 'draft',
    cw_note: s.cw_note ?? null,
    cw_submitted_at: s.cw_submitted_at ?? null,
    cw_submitted_by: s.cw_submitted_by ?? null,
    cw_reviewed_at: s.cw_reviewed_at ?? null,
    cw_reviewed_by: s.cw_reviewed_by ?? null,
  }
}

/** سجل السعي كما تعيده الدالة my_coursework_grades */
interface CourseworkRow {
  subject_id: string
  student_id: string
  cw_theory: number | string | null
  cw_practical: number | string | null
  special?: Grade['special']
  note?: string | null
  updated_at: string
  kept_year?: string | null
}

/** ما يصل إلى التدريسي: السعي والحالة الخاصة والملاحظة، وكل ما سواها (الامتحان النهائي) فارغ */
function courseworkGrade(g: CourseworkRow | Grade): Grade {
  return {
    subject_id: g.subject_id,
    student_id: g.student_id,
    cw_theory: num(g.cw_theory as number | null),
    cw_practical: num(g.cw_practical as number | null),
    final_practical: null,
    final_theory: null,
    special: g.special ?? null,
    note: g.note ?? null,
    r2_final_practical: null,
    r2_final_theory: null,
    r2_special: null,
    decision: null,
    r2_decision: null,
    final_override: null,
    kept_year: g.kept_year ?? null,
    updated_at: g.updated_at,
    updated_by: null,
  }
}

/** صف امتحان التحميل مع سنته كما يصل من قاعدة البيانات */
type CarriedRow = Omit<YearCarried, 'exam_year'> & { exam_year: { label: string } | null }

function normalizeCarried(c: CarriedRow): YearCarried {
  return {
    ...c,
    exam_year: c.exam_year?.label ?? '',
    cw_theory: num(c.cw_theory),
    cw_practical: num(c.cw_practical),
    final_practical: num(c.final_practical),
    final_theory: num(c.final_theory),
    r2_final_practical: num(c.r2_final_practical),
    r2_final_theory: num(c.r2_final_theory),
  }
}

function normalizeGrade(g: Grade): Grade {
  return {
    ...g,
    cw_theory: num(g.cw_theory),
    cw_practical: num(g.cw_practical),
    final_practical: num(g.final_practical),
    final_theory: num(g.final_theory),
    r2_final_practical: num(g.r2_final_practical),
    r2_final_theory: num(g.r2_final_theory),
    r2_special: g.r2_special ?? null,
    decision: num(g.decision),
    r2_decision: num(g.r2_decision),
    final_override: num(g.final_override),
  }
}
