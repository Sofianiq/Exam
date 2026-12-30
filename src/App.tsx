import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { createHashRouter, RouterProvider } from 'react-router-dom'
import { Layout } from './app/Layout'
import { pages } from './app/preload'
import { SessionProvider } from './app/session'
import { FeedbackProvider, errorText } from './components/feedback'
import { RouteError, clearChunkReloadFlag } from './components/RouteError'
import { Button, LoadingBlock } from './components/ui'
import { UpdateBanner } from './components/UpdateBanner'
import { backend, isNetworkError } from './data'
import type { Profile } from './lib/types'
import { ClassPage } from './pages/ClassPage'
import { DashboardPage } from './pages/DashboardPage'
import { DepartmentPage, DepartmentsPage } from './pages/DepartmentsPage'
import { GradeSheetPage } from './pages/GradeSheetPage'
import { LoginPage } from './pages/LoginPage'
import { MySubjectsPage } from './pages/MySubjectsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReviewPage } from './pages/ReviewPage'

// الصفحات الأقل استخداماً تُحمَّل عند فتحها أول مرة فقط (تصغير حجم التحميل الأول وتسريع فتح التطبيق)
const AnnouncementsPage = lazy(() => pages.announcements().then((m) => ({ default: m.AnnouncementsPage })))
const AuditPage = lazy(() => pages.audit().then((m) => ({ default: m.AuditPage })))
const ControlPage = lazy(() => pages.control().then((m) => ({ default: m.ControlPage })))
const CurriculumPage = lazy(() => pages.curriculum().then((m) => ({ default: m.CurriculumPage })))
const ProgressPage = lazy(() => pages.progress().then((m) => ({ default: m.ProgressPage })))
const ResultsBatchPage = lazy(() => pages.resultsBatch().then((m) => ({ default: m.ResultsBatchPage })))
const ResultsPage = lazy(() => pages.results().then((m) => ({ default: m.ResultsPage })))
const SettingsPage = lazy(() => pages.settings().then((m) => ({ default: m.SettingsPage })))
const StudentPage = lazy(() => pages.student().then((m) => ({ default: m.StudentPage })))
const StudentsSearchPage = lazy(() => pages.studentsSearch().then((m) => ({ default: m.StudentsSearchPage })))
const UsersPage = lazy(() => pages.users().then((m) => ({ default: m.UsersPage })))
const StatisticsPage = lazy(() => pages.statistics().then((m) => ({ default: m.StatisticsPage })))
const OfficialListsPage = lazy(() => pages.official().then((m) => ({ default: m.OfficialListsPage })))
const PortalPage = lazy(() => pages.portal().then((m) => ({ default: m.PortalPage })))
const VerifyPage = lazy(() => pages.verify().then((m) => ({ default: m.VerifyPage })))
const HealthPage = lazy(() => pages.health().then((m) => ({ default: m.HealthPage })))
const Round2Page = lazy(() => pages.round2().then((m) => ({ default: m.Round2Page })))
const CarriedPage = lazy(() => pages.carried().then((m) => ({ default: m.CarriedPage })))
const DecisionsPage = lazy(() => pages.decisions().then((m) => ({ default: m.DecisionsPage })))
const PromotionPage = lazy(() => pages.promotion().then((m) => ({ default: m.PromotionPage })))
const AppealsPage = lazy(() => pages.appeals().then((m) => ({ default: m.AppealsPage })))
const DesignPage = lazy(() => pages.design().then((m) => ({ default: m.DesignPage })))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: true },
    mutations: { retry: 0 },
  },
})

const router = createHashRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      {
        // أخطاء الصفحات تظهر داخل الواجهة مع بقاء القائمة الجانبية
        errorElement: <RouteError />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'my-subjects', element: <MySubjectsPage /> },
          { path: 'departments', element: <DepartmentsPage /> },
          { path: 'departments/:deptId', element: <DepartmentPage /> },
          { path: 'departments/:deptId/plan', element: <CurriculumPage /> },
          { path: 'class/:deptId/:stage/:shift', element: <ClassPage /> },
          { path: 'class/:deptId/:stage/:shift/results', element: <ResultsBatchPage /> },
          { path: 'students', element: <StudentsSearchPage /> },
          { path: 'student/:studentId', element: <StudentPage /> },
          { path: 'subjects/:subjectId', element: <GradeSheetPage /> },
          { path: 'review', element: <ReviewPage /> },
          { path: 'results', element: <ResultsPage /> },
          { path: 'announcements', element: <AnnouncementsPage /> },
          { path: 'progress', element: <ProgressPage /> },
          { path: 'statistics', element: <StatisticsPage /> },
          { path: 'official', element: <OfficialListsPage /> },
          { path: 'portal', element: <PortalPage /> },
          { path: 'health', element: <HealthPage /> },
          { path: 'round2', element: <Round2Page /> },
          { path: 'carried', element: <CarriedPage /> },
          { path: 'decisions', element: <DecisionsPage /> },
          { path: 'promotion', element: <PromotionPage /> },
          { path: 'appeals', element: <AppealsPage /> },
          { path: 'control', element: <ControlPage /> },
          { path: 'users', element: <UsersPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'settings', element: <SettingsPage /> },
          // نظام التصميم: مرجع حي لمدير النظام (تتحقق الصفحة من الدور بنفسها)
          { path: 'design', element: <DesignPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

type AuthState =
  | { status: 'loading' }
  /** الجلسة محفوظة لكن الخادم لم يُجب: لا يُطلب من المستخدم الدخول من جديد */
  | { status: 'offline'; message: string }
  | { status: 'out'; notice?: string | null }
  | { status: 'in'; profile: Profile }

// صفحة التحقق من النتيجة عامة (يفتحها رمز QR المطبوع) ولا تتطلب تسجيل الدخول
const verifyCodeOf = (hash: string) => /^#\/verify\/([0-9A-Za-z-]{8,40})\/?$/.exec(hash)?.[1] ?? null

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const [verifyCode, setVerifyCode] = useState(() => verifyCodeOf(window.location.hash))
  useEffect(() => {
    const onHash = () => setVerifyCode(verifyCodeOf(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const t = setTimeout(clearChunkReloadFlag, 10_000)
    return () => clearTimeout(t)
  }, [])

  const resume = useCallback(
    () =>
      backend
        .currentProfile()
        .then((p) => setAuth(p ? { status: 'in', profile: p } : { status: 'out' }))
        .catch((e) => setAuth(isNetworkError(e) ? { status: 'offline', message: errorText(e) } : { status: 'out' })),
    [],
  )
  useEffect(() => void resume(), [resume])
  // عند تعذر الاتصال في البداية تُعاد المحاولة تلقائياً حتى يعود
  const offline = auth.status === 'offline'
  useEffect(() => {
    if (!offline) return
    const t = setInterval(() => void resume(), 10_000)
    window.addEventListener('online', resume)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', resume)
    }
  }, [offline, resume])

  // آخر من كان داخلاً في هذه الصفحة: من يعود بالحساب نفسه (بعد الخروج للخمول مثلاً) يعود إلى صفحته،
  // ومن يفتح رابطاً مباشراً يصل إليه بعد الدخول، ومن يدخل بحساب آخر يبدأ من لوحة المتابعة
  const lastUser = useRef<string | null>(null)
  if (auth.status === 'in') lastUser.current = auth.profile.id
  const onSignedOut = useCallback((notice?: string) => {
    queryClient.clear()
    setAuth({ status: 'out', notice })
  }, [])
  const setProfile = useCallback((p: Profile) => setAuth({ status: 'in', profile: p }), [])

  if (verifyCode) {
    return (
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<LoadingBlock />}>
          <VerifyPage code={verifyCode} />
        </Suspense>
      </QueryClientProvider>
    )
  }

  return (
    <QueryClientProvider client={queryClient}>
      <FeedbackProvider>
        {auth.status === 'loading' && (
          <div className="flex min-h-dvh items-center justify-center">
            <LoadingBlock />
          </div>
        )}
        {auth.status === 'offline' && (
          <div className="flex min-h-dvh items-center justify-center p-6">
            <div className="card max-w-md p-6 text-center" role="alert">
              <h1 className="text-lead font-semibold text-ink">تعذر الاتصال بالخادم</h1>
              <p className="mt-2 text-body text-muted">{auth.message}</p>
              <p className="mt-1 text-meta text-muted">جلستك محفوظة، وتُعاد المحاولة تلقائياً كل 10 ثوانٍ.</p>
              <Button variant="primary" className="mt-4" onClick={() => void resume()}>
                إعادة المحاولة الآن
              </Button>
            </div>
          </div>
        )}
        {auth.status === 'out' && (
          <LoginPage
            notice={auth.notice}
            onLogin={(p) => {
              const other = lastUser.current !== null && lastUser.current !== p.id
              if (other && window.location.hash && window.location.hash !== '#/') window.location.hash = '#/'
              setAuth({ status: 'in', profile: p })
            }}
          />
        )}
        {auth.status === 'in' && (
          <SessionProvider
            key={auth.profile.id}
            profile={auth.profile}
            onSignedOut={onSignedOut}
            setProfile={setProfile}
            fallback={
              <div className="flex min-h-dvh items-center justify-center">
                <LoadingBlock />
              </div>
            }
          >
            <RouterProvider router={router} />
          </SessionProvider>
        )}
        <UpdateBanner />
      </FeedbackProvider>
    </QueryClientProvider>
  )
}
