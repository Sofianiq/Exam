import { useMemo } from 'react'

/**
 * وردة «غيلوشيه» بخطوط ذهبية رفيعة كما في الشهادات والمطبوعات المؤمَّنة (منحنيات hypotrochoid متراكبة).
 * رسم ثابت محسوب مرة واحدة، بلون currentColor، ولا يحمل أي بيانات.
 */
const LAYERS = [
  { R: 0.47, r: 0.071, d: 0.105, w: 0.32, o: 0.7 },
  { R: 0.4, r: 0.083, d: 0.125, w: 0.4, o: 0.75 },
  { R: 0.33, r: 0.055, d: 0.07, w: 0.4, o: 0.7 },
]
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

function paths(size: number) {
  const c = size / 2
  return LAYERS.map((L) => {
    const R = L.R * size
    const r = L.r * size
    const d = L.d * size
    const k = (R - r) / r
    const turns = Math.max(1, Math.round(r / gcd(Math.round(R), Math.round(r))))
    const steps = 1600
    let p = ''
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2 * turns
      const x = c + (R - r) * Math.cos(t) + d * Math.cos(k * t)
      const y = c + (R - r) * Math.sin(t) - d * Math.sin(k * t)
      p += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
    }
    return { d: p, w: L.w, o: L.o }
  })
}

export function Guilloche({ size = 420, className }: { size?: number; className?: string }) {
  const ps = useMemo(() => paths(size), [size])
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={className}>
      {ps.map((p, i) => (
        <path key={i} d={p.d} fill="none" stroke="currentColor" strokeWidth={p.w} opacity={p.o} />
      ))}
      <circle cx={size / 2} cy={size / 2} r={size * 0.492} fill="none" stroke="currentColor" strokeWidth="0.6" />
      <circle cx={size / 2} cy={size / 2} r={size * 0.25} fill="none" stroke="currentColor" strokeWidth="0.6" />
    </svg>
  )
}
