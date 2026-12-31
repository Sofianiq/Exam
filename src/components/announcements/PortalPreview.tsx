import { ArrowRight, ChevronLeft, ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'
import { stageLabel } from '../../lib/labels'
import { eyebrowOf, factsOf, relDay, textBlocks, type Fact } from '../../lib/portalText'
import { collegeNow, dateText, timeText, weekday, whenText } from '../../lib/schedule'
import type { AnnouncementInput, ExamRow, ScheduleSession, Shift } from '../../lib/types'
import { cx } from '../ui'
import './portal-preview.css'

// قوس بوابة الطالب: المنحنى نفسه في Gate.tsx في مستودعها
const C1 = [0.219, 0.386]
const C2 = [0.585, 0.798]
const HALF = Array.from({ length: 25 }, (_, i) => {
  const t = i / 24
  const [a, b, c] = [3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3]
  return [a * C1[0] + b * C2[0] + c, a * C1[1] + b * C2[1] + c]
})
const point = (side: 1 | -1, [x, y]: number[]) => `${(50 + side * 50 * x).toFixed(2)}% calc(var(--peak) * ${y.toFixed(4)})`
const CLIP = `polygon(${[...HALF.map((p) => point(1, p)), '100% 100%', '0% 100%', ...HALF.slice(1).reverse().map((p) => point(-1, p))].join(', ')})`
const EDGE = `M0 100C${100 - 100 * C2[0]} ${100 * C2[1]} ${100 - 100 * C1[0]} ${100 * C1[1]} 100 0C${100 + 100 * C1[0]} ${100 * C1[1]} ${100 + 100 * C2[0]} ${100 * C2[1]} 200 100`

/** الصف الذي تُعرض المعاينة بعينه */
export interface PreviewClass {
  dept: string
  stage: number
  shift: Shift
}
type Exam = ExamRow & Pick<ScheduleSession, 'd' | 't' | 'off'>
/** امتحانات الصف من الجدول، القادم أولاً، ثم المؤجل إلى إشعار آخر */
const examsFor = (a: AnnouncementInput, c: PreviewClass): Exam[] => {
  const all = (a.schedule ?? []).filter((s) => !s.shift || s.shift === c.shift).flatMap((s) => (s.rows ?? []).filter((r) => r.dept === c.dept && r.stage === c.stage).map((r) => ({ ...r, place: r.place ?? s.place, d: s.d, t: s.t, off: s.off })))
  return [...all.filter((e) => !e.off), ...all.filter((e) => e.off)]
}

const Phone = ({ bar, lit, children }: { bar: ReactNode; lit?: boolean; children: ReactNode }) => (
  <div className="pp" data-preview>
    <div className="pp-bar">{bar}</div>
    <div className="pp-page">
      {lit && (
        <svg className="pp-edge" viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden>
          <path d={EDGE} fill="none" stroke="currentColor" strokeWidth="4" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <div className="pp-gate" style={{ clipPath: CLIP }}>
        {children}
      </div>
    </div>
  </div>
)

const Facts = ({ facts }: { facts: Fact[] }) => (
  <dl className="pp-facts">
    {facts.map(([label, value]) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
)
const Tile = ({ d, off }: { d: string; off?: boolean }) => (
  <span className={cx('pp-tile', off && 'is-off')}>
    <span>{weekday(d)}</span>
    <b dir="ltr">
      {Number(d.slice(8))}/{Number(d.slice(5, 7))}
    </b>
  </span>
)
const ExamLine = ({ e }: { e: Exam }) => (
  <div className="pp-row">
    <Tile d={e.d} off={e.off} />
    <span className="min-w-0 flex-1">
      <b>{e.name}</b>
      {e.off ? <small className="is-warn">أُجّل إلى إشعار آخر</small> : <small>{[e.t && timeText(e.t), e.place].filter(Boolean).join(' · ') || dateText(e.d)}</small>}
      {e.was && !e.off && <small className="is-warn">الموعد السابق: {whenText(e.was)}</small>}
    </span>
  </div>
)
const Text = ({ text }: { text: string }) => (
  <div className="pp-text">
    {textBlocks(text).map((b, i) =>
      'items' in b ? (
        <b.kind key={i}>
          {b.items.map((x, j) => (
            <li key={j}>{x}</li>
          ))}
        </b.kind>
      ) : b.kind === 'h' ? (
        <h5 key={i}>{b.text}</h5>
      ) : (
        <p key={i}>{b.text}</p>
      ),
    )}
  </div>
)

/** القوس: ما يقوله الإعلان قبل فتحه وبعده */
function Arch({ a, c, edited, today, tag, children }: { a: AnnouncementInput; c: PreviewClass | null; edited: boolean; today: string; tag: boolean; children?: ReactNode }) {
  const title = (t: string) => <p className={cx('pp-headline', t.length > 60 && 'is-long')}>{t}</p>
  if (a.kind === 'exams') {
    const [e] = c ? examsFor(a, c) : []
    if (!e)
      return (
        <div className="pp-arch">
          <p className="pp-eyebrow">{c ? stageLabel(c.stage) : 'جدول الامتحانات'}</p>
          {title('لا امتحان في الجدول المنشور')}
          <p className="pp-meta">للتأكد: مقرر القسم</p>
          {children}
        </div>
      )
    const rel = relDay(e.d, today)
    const near = rel === 'اليوم' ? 'امتحان اليوم' : rel === 'غداً' ? 'امتحان الغد' : null
    const facts = factsOf(e, today)
    return (
      <div className="pp-arch">
        <p className="pp-eyebrow">
          {e.off ? 'أُجّل إلى إشعار آخر' : (near ?? 'الامتحان القادم')}
          {tag && <span className="pp-tag">{edited ? 'جدول معدّل' : 'جدول جديد'}</span>}
        </p>
        {title(e.name)}
        {e.off ? <p className="pp-meta">كان {whenText(e)}. يُعلن الموعد الجديد هنا</p> : <Facts facts={near ? facts.slice(1) : facts} />}
        {e.was && !e.off && <p className="pp-warn pt-2">تغيّر الموعد: كان {whenText(e.was)}</p>}
        {children}
      </div>
    )
  }
  const s = a.kind === 'event' ? a.schedule?.[0] : null
  return (
    <div className="pp-arch">
      <p className={cx('pp-eyebrow', a.level === 'urgent' && 'pp-bad', a.level === 'important' && 'pp-warn')}>{eyebrowOf(a.level, edited)}</p>
      {title(a.title)}
      {s ? <Facts facts={factsOf(s, today)} /> : <p className="pp-meta">الكلية · الآن</p>}
      {children}
    </div>
  )
}

/** ما يراه الطالب: أول ما يفتح التطبيق، ثم حين يفتح الإعلان */
export function PortalPreview({ a, cls, open, edited = false }: { a: AnnouncementInput; cls: PreviewClass | null; open: boolean; edited?: boolean }) {
  const today = collegeNow().d
  const exams = a.kind === 'exams' && cls ? examsFor(a, cls) : []
  if (!open)
    return (
      <Phone
        lit
        bar={
          <>
            <img src="./logo.png" alt="" />
            <span>
              صباح الخير، <b>الطالب</b>
            </span>
          </>
        }
      >
        <Arch a={a} c={cls} edited={edited} today={today} tag>
          <span className={cx('pp-btn', a.kind === 'exams' && 'is-quiet')}>
            {a.kind === 'exams' ? 'جدول الامتحانات' : 'قراءة الإعلان'} <ChevronLeft className="size-5" />
          </span>
        </Arch>
        {exams.length > 1 && (
          <div className="pp-block">
            <h4>الامتحانات التالية</h4>
            {exams.slice(1, 4).map((e, i) => (
              <ExamLine key={i} e={e} />
            ))}
          </div>
        )}
        <div className="pp-block" style={{ color: 'var(--soft)' }}>
          <h4 style={{ color: 'var(--ink)' }}>هذا العام</h4>
          {['سعي الفصل الأول', 'نتيجة الفصل الأول'].map((x) => (
            <div key={x} className="pp-row justify-between">
              {x}
              <small>بانتظار النشر</small>
            </div>
          ))}
        </div>
      </Phone>
    )
  return (
    <Phone
      bar={
        <>
          <ArrowRight className="size-5" />
          <b>{a.kind === 'exams' ? 'جدول الامتحانات' : 'الإعلان'}</b>
        </>
      }
    >
      <Arch a={a} c={cls} edited={edited} today={today} tag={false} />
      {exams.length > 0 && (
        <div className="pp-block">
          <h4>{stageLabel(cls!.stage)}</h4>
          {exams.map((e, i) => (
            <ExamLine key={i} e={e} />
          ))}
        </div>
      )}
      {a.body.trim() && (
        <div className="pp-block">
          <Text text={a.body} />
        </div>
      )}
      {a.link_url && (
        <div className="px-4.5">
          <span className="pp-btn">
            {a.link_label || 'فتح الرابط'} <ExternalLink className="size-5 -scale-x-100" />
          </span>
        </div>
      )}
    </Phone>
  )
}
