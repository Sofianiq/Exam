import { useQuery } from '@tanstack/react-query'
import { BookOpen, Building2, CornerDownLeft, KeyRound, Keyboard, LogOut, Moon, Search, Sun, UserRound, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Kbd, cx } from '../../components/ui'
import { backend } from '../../data'
import { SHIFT_LABEL, TERM_LABEL, stageShort } from '../../lib/labels'
import { normalizeArabic } from '../../lib/parse'
import { canSeeAudit, canSeeDepartment, canViewAll } from '../../lib/perm'
import { useSubjects } from '../queries'
import { useSession } from '../session'
import type { NavItem } from './nav'

interface Entry {
  id: string
  group: string
  label: string
  meta?: string
  icon: LucideIcon
  run: () => void
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const PALETTE_KEY = isMac ? '⌘ K' : 'Ctrl K'

/**
 * لوحة الأوامر (Ctrl/⌘ K): انتقال سريع إلى الصفحات والأقسام والمواد والطلبة، وأوامر الحساب.
 * المطابقة بدالة normalizeArabic الموجودة (همزات، تاء مربوطة، ياء…)، وبحث الطلبة بدالة backend.searchStudents
 * نفسها التي تستعملها صفحة «البحث عن طالب»، وبالصلاحيات نفسها.
 */
export function CommandPalette({
  open,
  onClose,
  items,
  dark,
  onToggleTheme,
  onChangePassword,
  onShortcuts,
  onSignOut,
}: {
  open: boolean
  onClose: () => void
  items: NavItem[]
  dark: boolean
  onToggleTheme: () => void
  onChangePassword: () => void
  onShortcuts: () => void
  onSignOut: () => void
}) {
  const s = useSession()
  const { profile } = s
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)

  // المواد: للتدريسي مواده، ولغيره ما تسمح صلاحياته برؤيته — لا تُجلب إلا عند فتح اللوحة
  const teacher = profile.role === 'teacher'
  const allQ = useSubjects({ year_id: s.yearId }, open && !teacher && (canViewAll(profile) || profile.role === 'head'))
  const mineQ = useSubjects({ year_id: s.yearId, teacher_id: profile.id }, open && (teacher || profile.role === 'head'))
  const students = canSeeAudit(profile)
  const studentsQ = useQuery({
    queryKey: ['student-search', s.yearId, term],
    queryFn: () => backend.searchStudents(s.yearId, term),
    enabled: open && students && term.length >= 2,
  })

  useEffect(() => {
    if (!open) return
    setQ('')
    setTerm('')
    setActive(0)
    const prev = document.activeElement as HTMLElement | null
    const t = setTimeout(() => input.current?.focus(), 20)
    return () => {
      clearTimeout(t)
      prev?.focus?.()
    }
  }, [open])
  // بحث الطلبة بعد توقف الكتابة قليلاً
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 200)
    return () => clearTimeout(t)
  }, [q])

  const entries = useMemo<Entry[]>(() => {
    const go = (to: string) => () => {
      onClose()
      nav(to)
    }
    const n = normalizeArabic(q.trim())
    const hit = (...texts: (string | undefined)[]) => !n || texts.some((t) => t && normalizeArabic(t).includes(n))
    const out: Entry[] = []
    for (const it of items) if (hit(it.label, it.section)) out.push({ id: `p${it.to}`, group: 'الصفحات', label: it.label, meta: it.section, icon: it.icon, run: go(it.to) })
    if (profile.role === 'admin' && hit('نظام التصميم')) out.push({ id: 'p/design', group: 'الصفحات', label: 'نظام التصميم', icon: Search, run: go('/design') })
    if (n) {
      for (const d of s.departments) if (canSeeDepartment(profile, d.id) && hit(d.name)) out.push({ id: `d${d.id}`, group: 'الأقسام', label: d.name, icon: Building2, run: go(`/departments/${d.id}`) })
      const subjects = new Map([...(allQ.data ?? []), ...(mineQ.data ?? [])].map((x) => [x.id, x]))
      let k = 0
      for (const x of subjects.values()) {
        if (k >= 12) break
        if (!canSeeDepartment(profile, x.department_id) && !x.teacher_ids.includes(profile.id)) continue
        if (!hit(x.name)) continue
        k++
        out.push({
          id: `s${x.id}`,
          group: 'المواد',
          label: x.name,
          meta: `${s.deptById(x.department_id)?.name ?? ''} · ${stageShort(x.stage)} · ${SHIFT_LABEL[x.shift]} · ${TERM_LABEL[x.term]}`,
          icon: BookOpen,
          run: go(`/subjects/${x.id}`),
        })
      }
      for (const st of (studentsQ.data ?? []).slice(0, 12))
        out.push({ id: `t${st.id}`, group: 'الطلبة', label: st.full_name, meta: `${s.deptById(st.department_id)?.name ?? ''} · ${stageShort(st.stage)} · ${SHIFT_LABEL[st.shift]}`, icon: UserRound, run: go(`/student/${st.id}`) })
    }
    const act = (id: string, label: string, icon: LucideIcon, fn: () => void) => hit(label) && out.push({ id, group: 'الأوامر', label, icon, run: () => (onClose(), fn()) })
    act('a-theme', dark ? 'الوضع النهاري' : 'الوضع الليلي', dark ? Sun : Moon, onToggleTheme)
    act('a-keys', 'اختصارات لوحة المفاتيح', Keyboard, onShortcuts)
    act('a-pw', 'تغيير كلمة المرور', KeyRound, onChangePassword)
    act('a-out', 'تسجيل الخروج', LogOut, onSignOut)
    return out
  }, [q, items, s, profile, allQ.data, mineQ.data, studentsQ.data, dark, nav, onClose, onToggleTheme, onShortcuts, onChangePassword, onSignOut])

  useEffect(() => setActive(0), [q])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(entries.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      entries[active]?.run()
    }
  }
  const searching = students && term.length >= 2 && studentsQ.isFetching

  return createPortal(
    <div className="no-print fixed inset-0 z-50 flex items-start justify-center bg-[rgb(8_16_12/0.5)] px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="لوحة الأوامر" className="animate-pop w-full max-w-xl overflow-hidden rounded-lg border border-line bg-surface shadow-pop" onKeyDown={onKey}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-5 shrink-0 text-faint" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={students ? 'ابحث عن طالب أو مادة أو قسم أو صفحة' : 'ابحث عن مادة أو قسم أو صفحة'}
            aria-label="بحث"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={entries[active] ? `pal-${entries[active].id}` : undefined}
            className="h-13 min-w-0 flex-1 bg-transparent text-lead text-ink outline-none placeholder:text-faint"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul ref={list} id="palette-list" role="listbox" className="max-h-[min(60vh,28rem)] overflow-y-auto py-1.5">
          {entries.map((e, i) => (
            <li key={e.id}>
              {(i === 0 || entries[i - 1].group !== e.group) && <div className="px-4 pt-2.5 pb-1 text-caption font-medium text-faint">{e.group}</div>}
              <button
                type="button"
                id={`pal-${e.id}`}
                role="option"
                aria-selected={i === active}
                data-i={i}
                onMouseMove={() => setActive(i)}
                onClick={e.run}
                className={cx('flex w-full items-center gap-3 px-4 py-2 text-start', i === active ? 'bg-primary-soft' : '')}
              >
                <e.icon className={cx('size-4 shrink-0', i === active ? 'text-primary-text' : 'text-faint')} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-ink">{e.label}</span>
                  {e.meta && <span className="block truncate text-caption text-muted">{e.meta}</span>}
                </span>
                {i === active && <CornerDownLeft className="size-4 shrink-0 text-faint" />}
              </button>
            </li>
          ))}
          {entries.length === 0 && <li className="px-4 py-8 text-center text-meta text-muted">{searching ? 'جارٍ البحث…' : 'لا نتائج مطابقة.'}</li>}
        </ul>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-surface-2 px-4 py-2 text-caption text-muted">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> للتنقل
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Enter</Kbd> للفتح
          </span>
          {searching && <span className="ms-auto">جارٍ البحث في الطلبة…</span>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
