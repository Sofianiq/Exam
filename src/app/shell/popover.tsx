import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../components/ui'

/**
 * قائمة منبثقة صغيرة تحت زرّها: تُغلق بالنقر خارجها أو بمفتاح Esc، ويعود التركيز إلى الزر.
 * الزر يُمرَّر دالةً تستقبل حالة الفتح ومبدّلها حتى يحمل aria-expanded الصحيح.
 */
export function Popover({
  button,
  children,
  className,
  align = 'end',
}: {
  button: (p: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  className?: string
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      box.current?.querySelector<HTMLElement>('button')?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      {button({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          className={cx(
            'animate-pop absolute top-full z-30 mt-2 overflow-hidden rounded-lg border border-line bg-surface shadow-pop',
            align === 'end' ? 'end-0' : 'start-0',
            className,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
