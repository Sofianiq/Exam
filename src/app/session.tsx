import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { errorText } from '../components/feedback'
import { Button } from '../components/ui'
import { backend } from '../data'
import type { AcademicYear, Department, Profile, Settings } from '../lib/types'
import { withRound1Rules } from '../lib/calc'
import { savePending } from './pendingSaves'

export interface Session {
  profile: Profile
  settings: Settings
  departments: Department[]
  years: AcademicYear[]
  profiles: Profile[]
  yearId: string
  year: AcademicYear | undefined
  setYearId: (id: string) => void
  deptById: (id: string | null | undefined) => Department | undefined
  profileById: (id: string | null | undefined) => Profile | undefined
  signOut: (reason?: string) => Promise<void>
  setProfile: (p: Profile) => void
}

const Ctx = createContext<Session | null>(null)

export function useSession(): Session {
  const s = useContext(Ctx)
  if (!s) throw new Error('SessionProvider missing')
  return s
}

const YEAR_KEY = 'exam.year'

/** آخر نشاط للمستخدم في أي تبويب من هذا المتصفح: تبويب منسي في الخلفية لا يُخرج من يعمل في تبويب آخر */
const ACTIVE_KEY = 'exam.active'
const readActive = () => {
  try {
    return Number(localStorage.getItem(ACTIVE_KEY)) || 0
  } catch {
    return 0
  }
}

export function SessionProvider({
  profile,
  onSignedOut,
  setProfile,
  children,
  fallback,
}: {
  profile: Profile
  onSignedOut: (reason?: string) => void
  setProfile: (p: Profile) => void
  children: ReactNode
  fallback: ReactNode
}) {
  const qc = useQueryClient()
  // تُحدَّث دورياً ليظهر فتح الإدخال وغلقه (وحجب الدرجات) لدى المستخدمين دون إعادة تحميل الصفحة
  const settingsQ = useQuery({ queryKey: ['settings'], queryFn: () => backend.getSettings(), refetchInterval: 60_000 })
  const deptsQ = useQuery({ queryKey: ['departments'], queryFn: () => backend.listDepartments(), refetchInterval: 60_000 })
  const yearsQ = useQuery({ queryKey: ['years'], queryFn: () => backend.listYears(), refetchInterval: 60_000 })
  const profilesQ = useQuery({ queryKey: ['profiles'], queryFn: () => backend.listProfiles() })

  const [yearPref, setYearPref] = useState<string | null>(() => {
    try {
      return localStorage.getItem(YEAR_KEY)
    } catch {
      return null
    }
  })

  const years = yearsQ.data ?? []
  const settings = useMemo(() => settingsQ.data && yearsQ.data && withRound1Rules(settingsQ.data, yearsQ.data), [settingsQ.data, yearsQ.data])

  // عند فتح الإدخال أو غلقه تُعاد قراءة الدرجات (قد تُحجب عن التدريسي أو تظهر له)
  const entryKey = settings ? `${settings.entry_open}|${(deptsQ.data ?? []).map((d) => +d.entry_open).join('')}` : ''
  const prevEntry = useRef(entryKey)
  useEffect(() => {
    if (prevEntry.current && entryKey && prevEntry.current !== entryKey) {
      void qc.invalidateQueries({ queryKey: ['grades'] })
      void qc.invalidateQueries({ queryKey: ['progress'] })
    }
    prevEntry.current = entryKey
  }, [entryKey, qc])
  const yearId =
    (yearPref && years.some((y) => y.id === yearPref) ? yearPref : null) ??
    (settings?.current_year_id && years.some((y) => y.id === settings.current_year_id) ? settings.current_year_id : null) ??
    years[years.length - 1]?.id ??
    ''

  const setYearId = useCallback((id: string) => {
    setYearPref(id)
    try {
      localStorage.setItem(YEAR_KEY, id)
    } catch {
      /* ignore */
    }
  }, [])

  const signOut = useCallback(
    async (reason?: string) => {
      try {
        await backend.signOut()
      } finally {
        qc.clear()
        onSignedOut(reason)
      }
    },
    [qc, onSignedOut],
  )

  // الخروج التلقائي بعد فترة خمول
  const idleMinutes = settings?.idle_minutes ?? 60
  const lastActive = useRef(Date.now())
  useEffect(() => {
    let written = 0
    const mark = () => {
      const now = Date.now()
      lastActive.current = now
      if (now - written < 15_000) return
      written = now
      try {
        localStorage.setItem(ACTIVE_KEY, String(now))
      } catch {
        /* التخزين معطل: يُحسب الخمول لهذا التبويب وحده */
      }
    }
    mark()
    const evts = ['mousedown', 'keydown', 'touchstart', 'wheel'] as const
    evts.forEach((e) => window.addEventListener(e, mark, { passive: true }))
    let leaving = false
    const timer = setInterval(() => {
      if (leaving || Date.now() - Math.max(lastActive.current, readActive()) <= idleMinutes * 60_000) return
      leaving = true
      // يُحفظ المعلَّق أولاً؛ وما يتعذر حفظه يبقى على الجهاز ويُعرض على المستخدم عند دخوله التالي
      void savePending().then(() => signOut('تم تسجيل الخروج تلقائياً بسبب عدم النشاط.'))
    }, 30_000)
    return () => {
      evts.forEach((e) => window.removeEventListener(e, mark))
      clearInterval(timer)
    }
  }, [idleMinutes, signOut])

  useEffect(() => backend.onAuthLost(() => onSignedOut('انتهت الجلسة. يرجى تسجيل الدخول مجدداً.')), [onSignedOut])

  const value = useMemo<Session | null>(() => {
    if (!settings || !deptsQ.data || !yearsQ.data || !profilesQ.data) return null
    const depts = deptsQ.data
    const profiles = profilesQ.data
    return {
      profile,
      settings,
      departments: depts,
      years: yearsQ.data,
      profiles,
      yearId,
      year: yearsQ.data.find((y) => y.id === yearId),
      setYearId,
      deptById: (id) => depts.find((d) => d.id === id),
      profileById: (id) => profiles.find((p) => p.id === id),
      signOut,
      setProfile,
    }
  }, [profile, settings, deptsQ.data, yearsQ.data, profilesQ.data, yearId, setYearId, signOut, setProfile])

  // شاشة الخطأ الكاملة عند فتح التطبيق فقط (لا بيانات بعد). أما فشل التحديث الدوري في الخلفية فلا يُزيل الصفحة
  // المفتوحة ولا ما كُتب فيها؛ ينبّه إليه شريط الاتصال (ConnectionStrip) وتُعاد المحاولة تلقائياً
  const error = settingsQ.error || deptsQ.error || yearsQ.error || profilesQ.error
  if (!value && error) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="card max-w-md p-6 text-center">
          <h2 className="font-semibold text-danger">تعذر تحميل البيانات</h2>
          <p className="mt-2 text-sm text-muted">{errorText(error)}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="primary" onClick={() => qc.invalidateQueries()}>
              إعادة المحاولة
            </Button>
            <Button onClick={() => void signOut()}>تسجيل الخروج</Button>
          </div>
        </div>
      </div>
    )
  }
  if (!value) return <>{fallback}</>
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
