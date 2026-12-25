import type { CSSProperties } from 'react'

/**
 * الدرجة السابقة قبل القرار: في مربع يقطعه خط أحمر مائل. القياسات نسبةً إلى مقاس الخط،
 * فتظهر كما هي على الشاشة وفي الماستر شيت المطبوع وفي مفتاح القراءة.
 */
export function StruckGrade({ text, style }: { text: string; style?: CSSProperties }) {
  const w = Math.max(1.95, text.length * 0.6 + 0.75)
  const h = 1.5
  return (
    <span className="ms-old" style={{ ...style, width: `${w}em`, height: `${h}em` }} aria-label={`الدرجة قبل القرار ${text}`}>
      {text}
      <svg viewBox={`0 0 ${w * 100} ${h * 100}`} aria-hidden>
        <path d={`M-14 ${h * 100 + 9} L${w * 100 + 14} -9`} />
      </svg>
    </span>
  )
}
