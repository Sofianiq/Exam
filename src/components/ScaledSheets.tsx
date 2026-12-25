import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** يصغّر صفحات المطبوعات لعرض الشاشة، وتُطبع بقياسها الحقيقي (index.css: .of-scale). width = عرض الصفحة بالبكسل (96 نقطة للبوصة) */
export function ScaledSheets({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [s, setS] = useState({ scale: 1, height: 0 })
  useLayoutEffect(() => {
    const update = () => {
      if (!box.current || !inner.current) return
      const scale = Math.min(1, box.current.clientWidth / width)
      setS({ scale, height: Math.ceil(inner.current.offsetHeight * scale) })
    }
    update()
    const ro = new ResizeObserver(update)
    if (box.current) ro.observe(box.current)
    if (inner.current) ro.observe(inner.current)
    return () => ro.disconnect()
  }, [width])
  return (
    <div ref={box} className="of-scale-box" style={{ height: s.height || undefined }}>
      <div ref={inner} className="of-scale" style={{ width, marginLeft: -width / 2, transform: `scale(${s.scale})` }}>
        {children}
      </div>
    </div>
  )
}
