import { useQuery } from '@tanstack/react-query'
import {
  Award,
  BarChart3,
  BookOpenCheck,
  Building2,
  ChevronsUp,
  ClipboardCheck,
  FileBarChart2,
  History,
  LayoutDashboard,
  ListChecks,
  Lock,
  Megaphone,
  MessageSquareWarning,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Stamp,
  UserSearch,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { backend } from '../../data'
import { canApproveDecisions, canEditSettings, canManageUsers, canReview, canSeeAudit, canToggleEntry, canViewAll } from '../../lib/perm'
import { isActive, isForStaff, useAnnouncements, useSeenAnnouncements } from '../announcements'
import { useDecisions, useSubjects } from '../queries'
import { useSession } from '../session'

export interface NavItem {
  /** عنوان المجموعة التي يبدأ بها هذا العنصر */
  section?: string
  to: string
  label: string
  icon: LucideIcon
  badge?: number
  end?: boolean
}

/**
 * عناصر القائمة وعداداتها حسب صلاحيات المستخدم.
 * نُقلت حرفياً من Layout.tsx (الشروط والترتيب والمسارات والعدادات كما هي)، ولم يتغير إلا شكل الأيقونة
 * (مكوّن يُرسم بمقاس 16 بدل عنصر جاهز) لتستعملها القائمة الجانبية ولوحة الأوامر معاً.
 */
export function useNavItems() {
  const s = useSession()
  const { profile } = s

  // عدد القوائم بانتظار التدقيق من قائمة المواد المشتركة (خفيفة) بدل تقرير الإنجاز
  const reviewQ = useSubjects({ year_id: s.yearId }, canReview(profile))
  // يشمل السعي المرفوع من التدريسيين بانتظار اعتماده
  const pendingReview =
    reviewQ.data?.filter((p) => p.status === 'submitted' || (p.status === 'approved' && p.r2_status === 'submitted') || p.cw_status === 'submitted').length ?? 0
  const annQ = useAnnouncements()
  const { seen } = useSeenAnnouncements(profile.id)
  const unreadAnn = (annQ.data ?? []).filter((a) => isActive(a) && isForStaff(a) && !seen.has(a.id)).length
  // طلبات إعادة النظر الجديدة التي تنتظر رد اللجنة
  const appealsQ = useQuery({ queryKey: ['appeals', s.yearId], queryFn: () => backend.listAppeals(s.yearId), enabled: !!s.yearId && canViewAll(profile), staleTime: 60_000 })
  const newAppeals = appealsQ.data?.filter((a) => a.status === 'pending').length ?? 0

  // طلبة في قوائم قرار تنتظر اعتماد الإدارة
  const approver = canApproveDecisions(profile)
  const decisionsQ = useDecisions(s.yearId, approver)
  const waitingDecision = approver ? new Set(decisionsQ.data?.grants.filter((g) => !g.approved_at).map((g) => g.student_id)).size : 0

  // القائمة مقسمة إلى مجموعات بعناوين حتى يسهل الوصول إلى الصفحات مع كثرتها
  const staff = canViewAll(profile) || profile.role === 'head'
  const items: NavItem[] = [{ to: '/', label: 'لوحة المتابعة', icon: LayoutDashboard, end: true }]
  items.push({ to: '/announcements', label: 'الإعلانات', icon: Megaphone, badge: unreadAnn })
  if (profile.role === 'teacher') items.push({ to: '/my-subjects', label: 'موادي الدراسية', icon: BookOpenCheck })
  // الدور الثاني امتحان نهائي يُدخله أعضاء اللجنة، فلا يظهر للتدريسي
  if (profile.role !== 'teacher') items.push({ to: '/round2', label: 'الدور الثاني', icon: RotateCcw })
  const R = 'الأقسام والنتائج'
  if (canViewAll(profile)) items.push({ section: R, to: '/departments', label: 'الأقسام العلمية', icon: Building2 })
  if (profile.role === 'head' && profile.department_id) items.push({ section: R, to: `/departments/${profile.department_id}`, label: 'قسمي', icon: Building2 })
  if (canReview(profile)) items.push({ section: R, to: '/review', label: 'التدقيق والاعتماد', icon: ClipboardCheck, badge: pendingReview })
  if (canSeeAudit(profile)) items.push({ section: R, to: '/results', label: 'النتائج', icon: Award })
  if (staff) items.push({ section: R, to: '/carried', label: 'الطلبة المحمّلون', icon: UsersRound })
  if (staff) items.push({ section: R, to: '/decisions', label: 'درجات القرار', icon: Stamp, badge: waitingDecision })
  if (staff) items.push({ section: R, to: '/appeals', label: 'طلبات إعادة النظر', icon: MessageSquareWarning, badge: newAppeals })
  if (canSeeAudit(profile)) items.push({ section: R, to: '/students', label: 'البحث عن طالب', icon: UserSearch })
  if (staff) items.push({ section: R, to: '/promotion', label: 'ترحيل الطلبة', icon: ChevronsUp })
  const T = 'التقارير والتدقيق'
  if (staff) items.push({ section: T, to: '/progress', label: 'تقرير الإنجاز', icon: FileBarChart2 })
  if (staff) items.push({ section: T, to: '/statistics', label: 'إحصائيات اللجنة الامتحانية', icon: BarChart3 })
  if (staff) items.push({ section: T, to: '/official', label: 'القوائم الرسمية', icon: ListChecks })
  if (staff) items.push({ section: T, to: '/health', label: 'فحص سلامة البيانات', icon: ShieldCheck })
  const A = 'البوابة والإدارة'
  if (staff) items.push({ section: A, to: '/portal', label: 'بوابة الطلبة', icon: Smartphone })
  if (canToggleEntry(profile)) items.push({ section: A, to: '/control', label: 'التحكم بالإدخال', icon: Lock })
  if (canManageUsers(profile)) items.push({ section: A, to: '/users', label: 'المستخدمون', icon: Users })
  if (canSeeAudit(profile)) items.push({ section: A, to: '/audit', label: 'سجل العمليات', icon: History })
  if (canEditSettings(profile)) items.push({ section: A, to: '/settings', label: 'الإعدادات', icon: SettingsIcon })

  return { items, unreadAnn, pendingReview, newAppeals, waitingDecision }
}
