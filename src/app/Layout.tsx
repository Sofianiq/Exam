import { Building2, Download, FlaskConical, KeyRound, Keyboard, LockOpen, Lock, LogOut, Menu, Moon, Search, Sun, X, type LucideIcon } from 'lucide-react'
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnnouncementBanner } from '../components/AnnouncementBanner'
import { ChangePasswordDialog } from '../components/ChangePasswordDialog'
import { Copyright } from '../components/Credit'
import { useConfirm, useToast } from '../components/feedback'
import { IconButton, Kbd, LoadingBlock, Select, cx } from '../components/ui'
import { isDemo } from '../data'
import { displayName, yearLabel } from '../lib/format'
import { ROLE_LABEL, SHIFT_LABEL, TERM_LABEL, stageShort } from '../lib/labels'
import { canSeeAudit, canToggleEntry } from '../lib/perm'
import { useInstallPrompt, useTheme } from './hooks'
import { savePending } from './pendingSaves'
import { preloadRoute, preloadWhenIdle } from './preload'
import { useSubjects } from './queries'
import { useSession } from './session'
import { CommandPalette, PALETTE_KEY } from './shell/CommandPalette'
import { ConnectionStrip, useConnectionProblem } from './shell/ConnectionStrip'
import { useNavItems, type NavItem } from './shell/nav'
import { NotificationCenter } from './shell/NotificationCenter'
import { Popover } from './shell/popover'
import { ShortcutsDialog } from './shell/ShortcutsDialog'

/** هل التركيز في حقل كتابة؟ (حتى لا يُفسَّر حرف مكتوب اختصاراً) */
const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

export function Layout() {
  const s = useSession()
  const { profile } = s
  const [open, setOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(profile.must_change_password)
  const [palette, setPalette] = useState(false)
  const [keys, setKeys] = useState(false)
  const theme = useTheme()
  const confirm = useConfirm()
  const toast = useToast()
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])

  const { items, pendingReview, newAppeals, waitingDecision } = useNavItems()
  const problem = useConnectionProblem()

  // صفحات القائمة تُحمَّل في وقت الفراغ ليفتح كل تبويب فوراً
  const navPaths = items.map((it) => it.to).join('|')
  useEffect(() => preloadWhenIdle(navPaths.split('|')), [navPaths])

  // Ctrl/⌘ K للوحة الأوامر، و«؟» لدليل الاختصارات (خارج حقول الكتابة)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !typing(e.target) && !document.querySelector('[role="dialog"]')) {
        e.preventDefault()
        setKeys(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const signOut = useCallback(async () => {
    // تُحفظ الدرجات المعلّقة أولاً، وما يتعذر حفظه يبقى على هذا الجهاز ويُعرض على صاحبه عند دخوله التالي
    const saved = await savePending()
    const message = saved ? (
      'هل تريد تسجيل الخروج من النظام؟'
    ) : (
      <span className="text-warning">توجد درجات لم تُحفظ بعد. إن خرجت الآن فستبقى على هذا الجهاز، ويمكنك استعادتها عند دخولك التالي وفتح القائمة نفسها.</span>
    )
    if (await confirm({ title: 'تسجيل الخروج', message, confirmText: 'خروج' })) {
      await s.signOut()
      toast.info('تم تسجيل الخروج')
    }
  }, [confirm, s, toast])
  const closePalette = useCallback(() => setPalette(false), [])
  const openKeys = useCallback(() => setKeys(true), [])
  const openPw = useCallback(() => setPwOpen(true), [])
  const onSignOut = useCallback(() => void signOut(), [signOut])

  return (
    <div className="app-shell min-h-dvh lg:ps-64">
      {/* تخطٍّ إلى المحتوى لمستعملي لوحة المفاتيح (زر لا رابط، لأن العنوان # مستعمل للتنقل بين الصفحات) */}
      <button
        type="button"
        onClick={() => document.getElementById('main')?.focus()}
        className="no-print sr-only z-50 rounded-md bg-primary px-4 py-2 text-body font-medium text-on-primary focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        تخطَّ إلى المحتوى
      </button>
      <Sidebar items={items} open={open} onClose={() => setOpen(false)} />
      {open && <div className="no-print fixed inset-0 z-30 bg-[rgb(8_16_12/0.45)] lg:hidden" onClick={() => setOpen(false)} />}

      <Topbar
        dark={theme.dark}
        onToggleTheme={theme.toggle}
        onMenu={() => setOpen(true)}
        onSearch={() => setPalette(true)}
        onChangePassword={openPw}
        onShortcuts={openKeys}
        onSignOut={onSignOut}
        pendingReview={pendingReview}
        newAppeals={newAppeals}
        waitingDecision={waitingDecision}
      />
      {problem ? <ConnectionStrip problem={problem} /> : <AnnouncementBanner />}
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1500px] px-4 py-6 outline-none sm:px-6 lg:px-8">
        <Suspense fallback={<LoadingBlock />}>
          <Outlet />
        </Suspense>
      </main>
      <CommandPalette
        open={palette}
        onClose={closePalette}
        items={items}
        dark={theme.dark}
        onToggleTheme={theme.toggle}
        onChangePassword={openPw}
        onShortcuts={openKeys}
        onSignOut={onSignOut}
      />
      <ShortcutsDialog open={keys} onClose={() => setKeys(false)} />
      <ChangePasswordDialog open={pwOpen} forced={profile.must_change_password} onClose={() => setPwOpen(false)} />
    </div>
  )
}

/* ---------- القائمة الجانبية ---------- */

function Sidebar({ items, open, onClose }: { items: NavItem[]; open: boolean; onClose: () => void }) {
  const s = useSession()
  const loc = useLocation()
  const navRef = useRef<HTMLElement>(null)
  // العنصر النشط يبقى ظاهراً داخل القائمة حين يكون في أسفلها (المستخدمون، الإعدادات…)
  // (تمرير القائمة وحدها لا الصفحة: القائمة ثابتة الموضع، والعناصر تُقاس نسبةً إلى اللوح نفسه)
  useEffect(() => {
    const nav = navRef.current
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !el) return
    const top = el.offsetTop - nav.offsetTop
    const bottom = top + el.offsetHeight
    if (top < nav.scrollTop) nav.scrollTop = top - 8
    else if (bottom > nav.scrollTop + nav.clientHeight) nav.scrollTop = bottom - nav.clientHeight + 8
  }, [loc.pathname, open])
  return (
    <aside
      className={cx(
        'no-print fixed inset-y-0 start-0 z-40 flex w-64 flex-col bg-nav text-nav-text transition-transform duration-200 ease-out-quick lg:translate-x-0',
        open ? 'translate-x-0' : 'translate-x-full',
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-nav-line bg-nav-2 px-4">
        {/* الشعار على قرص أبيض بإطار ذهبي، فيبقى واضحاً على الأخضر في الوضعين */}
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white ring-2 ring-nav-accent/70">
          <img src="./logo.png" alt="شعار الكلية" className="size-8" />
        </span>
        <div className="min-w-0">
          <div className="font-display text-title leading-none font-semibold text-nav-ink">اللجنة الامتحانية</div>
          <div className="truncate text-caption text-nav-text">{s.settings.college_name}</div>
        </div>
        <IconButton label="إغلاق القائمة" className="ms-auto text-nav-text hover:bg-nav-hover hover:text-nav-ink lg:hidden" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <nav ref={navRef} aria-label="القائمة الرئيسية" className="scrollbar-nav flex-1 overflow-y-auto px-3 pt-3 pb-4">
        {items.map((it, i) => (
          <Fragment key={it.to}>
            {it.section && it.section !== items[i - 1]?.section && <div className="px-3 pt-5 pb-1.5 text-caption font-medium text-nav-faint">{it.section}</div>}
            <NavLink
              to={it.to}
              end={it.end}
              onPointerEnter={() => void preloadRoute(it.to)}
              onFocus={() => void preloadRoute(it.to)}
              className={({ isActive }) =>
                cx(
                  'relative mb-0.5 flex h-11 items-center gap-3 rounded-md px-3 text-body transition-colors duration-[120ms] ease-out-quick lg:h-10',
                  'focus-visible:outline-nav-accent',
                  isActive ? 'bg-nav-active font-medium text-nav-ink' : 'text-nav-text hover:bg-nav-hover hover:text-nav-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-y-2 -start-3 w-1 rounded-e-sm bg-nav-accent" />}
                  <it.icon className={cx('size-[18px] shrink-0', isActive ? 'text-nav-accent' : 'text-nav-icon')} />
                  <span className="flex-1 truncate">{it.label}</span>
                  {!!it.badge && (
                    <span title="غير مقروء أو بانتظار إجراء" className="min-w-5 rounded-full bg-nav-accent px-1.5 text-center text-caption leading-5 font-semibold text-nav-on-accent tabular-nums">
                      {it.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          </Fragment>
        ))}
        <TeachingNav />
      </nav>
      <div className="border-t border-nav-line bg-nav-2 px-4 py-3 text-caption leading-relaxed text-nav-text">
        {s.settings.university_name}
        <br />
        <span className="font-medium text-nav-ink">إعداد وتطوير: م.م سفيان محمد</span>
        <br />
        <Copyright />
      </div>
    </aside>
  )
}

/** أقسام التدريسي وموادّه في السنة الحالية (قد تكون في أكثر من قسم) — المنطق كما كان */
function TeachingNav() {
  const s = useSession()
  const { profile } = s
  const teaches = profile.role === 'teacher' || profile.role === 'head'
  const q = useSubjects({ year_id: s.yearId, teacher_id: profile.id }, teaches)
  const subjects = q.data ?? []
  if (!teaches || (profile.role === 'head' && subjects.length === 0)) return null
  const deptIds = [...new Set([...(profile.role === 'teacher' ? [profile.department_id, ...profile.extra_department_ids] : []), ...subjects.map((x) => x.department_id)])].filter(
    (d): d is string => !!d && !!s.deptById(d),
  )
  if (deptIds.length === 0) return null
  return (
    <div className="mt-5 border-t border-nav-line pt-3" data-teaching-nav>
      <div className="px-3 pb-1.5 text-caption font-medium text-nav-faint">{profile.role === 'head' ? 'موادي التدريسية' : 'أقسامي وموادي'}</div>
      {deptIds.map((d) => {
        const list = subjects
          .filter((x) => x.department_id === d)
          .sort((a, b) => a.stage - b.stage || a.shift.localeCompare(b.shift) || a.term - b.term || a.sort - b.sort)
        return (
          <div key={d} className="mb-2">
            <div className="flex items-center gap-2 px-3 py-1.5 text-meta font-medium text-nav-ink">
              <Building2 className="size-4 shrink-0 text-nav-icon" />
              <span className="truncate">قسم {s.deptById(d)?.name}</span>
            </div>
            {list.length === 0 ? (
              <div className="px-3 py-1 ps-9 text-caption text-nav-text">لا مواد مسندة في هذه السنة</div>
            ) : (
              list.map((x) => (
                <NavLink
                  key={x.id}
                  to={`/subjects/${x.id}`}
                  className={({ isActive }) =>
                    cx(
                      'relative block rounded-md px-3 py-1.5 ps-9 transition-colors duration-[120ms] ease-out-quick max-lg:min-h-11',
                      isActive ? 'bg-nav-active text-nav-ink' : 'text-nav-text hover:bg-nav-hover hover:text-nav-ink',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute inset-y-2 -start-3 w-1 rounded-e-sm bg-nav-accent" />}
                      <span className={cx('block truncate text-meta', isActive && 'font-medium')}>{x.name}</span>
                      <span className="block text-caption opacity-80">
                        {stageShort(x.stage)} · {SHIFT_LABEL[x.shift]} · {TERM_LABEL[x.term]}
                      </span>
                    </>
                  )}
                </NavLink>
              ))
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ---------- الشريط العلوي ---------- */

/** حالة الإدخال: شكل مع نص، وتفتح صفحة التحكم لمن يملكها */
function EntryStatus({ className }: { className?: string }) {
  const s = useSession()
  const nav = useNavigate()
  const open = s.settings.entry_open
  const can = canToggleEntry(s.profile)
  return (
    <button
      type="button"
      onClick={() => can && nav('/control')}
      title={can ? 'إدارة فتح وغلق الإدخال' : undefined}
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-1.5 py-1 text-meta max-sm:min-h-11',
        can ? 'cursor-pointer hover:bg-surface-2' : 'cursor-default',
        open ? 'text-ink' : 'font-medium text-danger',
        className,
      )}
    >
      {open ? <LockOpen className="size-4 text-success" /> : <Lock className="size-4 text-danger" />}
      {open ? 'إدخال الدرجات مفتوح' : 'إدخال الدرجات مغلق'}
    </button>
  )
}

/** وسم «وضع تجريبي» بدل اللافتة، ونصها الكامل في نافذة صغيرة */
function DemoTag() {
  if (!isDemo) return null
  return (
    <Popover
      className="w-72"
      button={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-gold px-2 py-0.5 text-caption font-medium text-gold-text hover:bg-gold-soft max-sm:min-h-11"
        >
          <FlaskConical className="size-4" />
          وضع تجريبي
        </button>
      )}
    >
      {() => (
        <p className="px-4 py-3 text-meta text-ink">
          <b className="font-semibold">وضع تجريبي:</b> البيانات وهمية ومحفوظة في هذا المتصفح فقط. لربط النظام بقاعدة البيانات الحقيقية راجع دليل التشغيل (README).
        </p>
      )}
    </Popover>
  )
}

/** بند في قائمة الحساب؛ phone: على الهاتف وحده، لأن زره ظاهر في الشريط على الشاشات الأوسع */
type MenuAction = { icon: LucideIcon; text: string; run: () => void; tone: string; phone?: boolean }

function Topbar({
  dark,
  onToggleTheme,
  onMenu,
  onSearch,
  onChangePassword,
  onShortcuts,
  onSignOut,
  pendingReview,
  newAppeals,
  waitingDecision,
}: {
  dark: boolean
  onToggleTheme: () => void
  onMenu: () => void
  onSearch: () => void
  onChangePassword: () => void
  onShortcuts: () => void
  onSignOut: () => void
  pendingReview: number
  newAppeals: number
  waitingDecision: number
}) {
  const s = useSession()
  const { profile } = s
  const pwa = useInstallPrompt()
  const dept = s.deptById(profile.department_id)
  const students = canSeeAudit(profile)

  return (
    <header className="no-print sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-2 px-3 max-[359px]:gap-1 max-[359px]:px-1.5 sm:gap-3 sm:px-6 lg:px-8">
        <IconButton label="القائمة" className="lg:hidden" onClick={onMenu}>
          <Menu />
        </IconButton>
        <div className="flex items-center gap-2">
          <span className="hidden text-meta text-muted md:inline">السنة الدراسية</span>
          <Select aria-label="السنة الدراسية" value={s.yearId} onChange={(e) => s.setYearId(e.target.value)} className="h-9 w-auto py-1 font-medium tabular-nums">
            {s.years.map((y) => (
              <option key={y.id} value={y.id}>
                {yearLabel(y.label)}
              </option>
            ))}
          </Select>
        </div>
        <span className="hidden sm:block">
          <EntryStatus />
        </span>

        <button
          type="button"
          onClick={onSearch}
          className="ms-2 hidden h-9 w-72 items-center gap-2 rounded-md border border-line bg-bg ps-3 pe-1.5 text-meta text-faint transition-colors duration-[120ms] hover:border-line-strong xl:flex"
        >
          <Search className="size-4" />
          <span className="flex-1 truncate text-start">{students ? 'ابحث عن طالب أو مادة أو صفحة' : 'ابحث عن مادة أو صفحة'}</span>
          <Kbd>{PALETTE_KEY}</Kbd>
        </button>

        <div className="ms-auto flex items-center gap-1 max-[359px]:gap-0">
          <IconButton label={`بحث (${PALETTE_KEY})`} className="xl:hidden" onClick={onSearch}>
            <Search />
          </IconButton>
          <span className="me-1 hidden sm:inline-flex">
            <DemoTag />
          </span>
          {/* على الهاتف ينتقل هذان الزران إلى قائمة الحساب: بهما يتجاوز الشريط عرض الشاشة فيختفي زر الحساب */}
          {pwa.canInstall && (
            <IconButton label="تثبيت التطبيق على الجهاز" className="max-sm:hidden" onClick={() => void pwa.install()}>
              <Download />
            </IconButton>
          )}
          <IconButton label={dark ? 'الوضع النهاري' : 'الوضع الليلي'} className="max-sm:hidden" onClick={onToggleTheme}>
            {dark ? <Sun /> : <Moon />}
          </IconButton>
          <NotificationCenter pendingReview={pendingReview} newAppeals={newAppeals} waitingDecision={waitingDecision} />
          <Popover
            className="w-60"
            button={({ open, toggle }) => (
              <button
                type="button"
                onClick={toggle}
                className="flex items-center gap-2.5 rounded-md px-1.5 py-1 text-start hover:bg-surface-2 max-sm:min-h-11"
                aria-haspopup="menu"
                aria-expanded={open}
              >
                <span className="flex size-8 items-center justify-center rounded-full border border-gold bg-surface font-display text-lead font-semibold text-ink">
                  {profile.full_name.trim().charAt(0)}
                </span>
                <span className="hidden min-w-0 leading-tight md:block">
                  <span className="block max-w-44 truncate text-meta font-medium text-ink">{displayName(profile)}</span>
                  <span className="block text-caption text-muted">
                    {ROLE_LABEL[profile.role]}
                    {dept ? ` — ${dept.name}` : ''}
                  </span>
                </span>
              </button>
            )}
          >
            {(close) => (
              <div role="menu" className="py-1">
                <div className="border-b border-line px-4 py-2.5 md:hidden">
                  <div className="truncate text-meta font-medium text-ink">{displayName(profile)}</div>
                  <div className="text-caption text-muted">{ROLE_LABEL[profile.role]}</div>
                </div>
                <div className="px-4 py-2 font-code text-caption text-muted" dir="ltr">
                  {profile.username}
                </div>
                {[
                  { icon: dark ? Sun : Moon, text: dark ? 'الوضع النهاري' : 'الوضع الليلي', run: onToggleTheme, tone: '', phone: true },
                  ...(pwa.canInstall ? [{ icon: Download, text: 'تثبيت التطبيق على الجهاز', run: () => void pwa.install(), tone: '', phone: true }] : []),
                  { icon: Keyboard, text: 'اختصارات لوحة المفاتيح', run: onShortcuts, tone: '' },
                  { icon: KeyRound, text: 'تغيير كلمة المرور', run: onChangePassword, tone: '' },
                  { icon: LogOut, text: 'تسجيل الخروج', run: onSignOut, tone: 'text-danger hover:bg-danger-soft' },
                ].map((m: MenuAction) => (
                  <button
                    key={m.text}
                    role="menuitem"
                    className={cx('flex min-h-11 w-full items-center gap-2.5 px-4 py-2.5 text-body', m.phone && 'sm:hidden', m.tone || 'text-ink hover:bg-surface-2')}
                    onClick={() => {
                      close()
                      m.run()
                    }}
                  >
                    <m.icon className={cx('size-4', m.tone ? '' : 'text-muted')} /> {m.text}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        </div>
      </div>
      {/* على الهاتف: حالة الإدخال ووسم الوضع التجريبي في سطر تحت الشريط */}
      <div className="flex items-center justify-between gap-2 border-t border-line bg-bg px-3 py-1 sm:hidden">
        <EntryStatus />
        <DemoTag />
      </div>
    </header>
  )
}

