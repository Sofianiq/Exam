import type { ReactNode } from 'react'
import type { Settings } from '../lib/types'
import { cx } from './ui'

/**
 * ورقة رسمية A4 (CLAUDE.md القسم 12): الترويسة (الجهة يميناً، والشعار وسطاً، والعدد والتاريخ يساراً للملء اليدوي)،
 * والعنوان، والتواقيع، ورقم الصفحة. ومحتواها جداول of-* (index.css).
 */
export function PaperSheet({
  settings,
  section,
  label,
  title,
  sub,
  no,
  of,
  hidden,
  children,
}: {
  settings: Pick<Settings, 'university_name' | 'college_name' | 'committee_head_name' | 'dean_name'>
  section: string
  /** اسم الصفحة لقارئ الشاشة ولرسائل فحص التخطيط */
  label: string
  title: string
  sub: string
  no: number
  of: number
  hidden?: boolean
  children?: ReactNode
}) {
  const signs: [string, string | null][] = [
    ['رئيس اللجنة الامتحانية', settings.committee_head_name],
    ['عضو اللجنة الامتحانية', null],
    ['عميد الكلية', settings.dean_name],
  ]
  return (
    <section className={cx('of-sheet', hidden && 'hidden')} data-section={section} data-page={no} aria-label={`${label} — صفحة ${no} من ${of}`}>
      <header className="of-head">
        <div>
          <div>جمهورية العراق</div>
          <div>وزارة التعليم العالي والبحث العلمي</div>
          <div>{settings.university_name}</div>
          <div>{settings.college_name}</div>
          <div>اللجنة الامتحانية</div>
        </div>
        <img src="./logo.png" alt="" width={84} height={84} />
        <div className="of-ref">
          <div>العدد:</div>
          <div>التاريخ:&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/</div>
        </div>
      </header>
      <h2 className="of-title">{title}</h2>
      <p className="of-sub">{sub}</p>
      <div className="of-body">{children}</div>
      <footer>
        <div className="of-sign">
          {signs.map(([role, name]) => (
            <div key={role}>
              <div className="of-sign-name">{name}</div>
              <div>{role}</div>
            </div>
          ))}
        </div>
        <div className="of-meta">
          <span>
            صفحة {no} من {of}
          </span>
          {no === of && <span>إعداد: م.م سفيان محمد</span>}
        </div>
      </footer>
    </section>
  )
}

/** الفحص البصري آلياً: لا محتوى يغطي التواقيع أو يتجاوز حدود الصفحة، ولا نص يخرج من خانته */
export function layoutProblems(root: HTMLElement): string[] {
  const out: string[] = []
  for (const sheet of root.querySelectorAll<HTMLElement>('.of-sheet')) {
    if (sheet.offsetParent === null) continue
    const name = sheet.getAttribute('aria-label') ?? ''
    const body = sheet.querySelector<HTMLElement>('.of-body')!
    if (body.scrollHeight > body.clientHeight + 1 || sheet.scrollHeight > sheet.clientHeight + 1) out.push(`${name}: المحتوى يتجاوز حدود الصفحة`)
    if (body.scrollWidth > body.clientWidth + 1) out.push(`${name}: الجدول أعرض من الصفحة`)
    if ([...sheet.querySelectorAll<HTMLElement>('td')].some((c) => c.scrollWidth > c.clientWidth + 1)) out.push(`${name}: نص أطول من خانته`)
  }
  return out
}

/** لون هادئ لكل قسم؛ والمرحلة الأعلى أغمق في رأس القائمة (CLAUDE.md القسم 12). للمطبوعات وحدها */
const DEPT_COLORS = ['#2f5d7c', '#3f6b4f', '#7a5a2e', '#6b4a74', '#8a4b4b', '#3d6a70', '#5c5f33', '#4d5670']
export const deptColor = (departments: { id: string }[], id: string) => DEPT_COLORS[Math.max(0, departments.findIndex((d) => d.id === id)) % DEPT_COLORS.length]
export const deptTint = (hex: string, stage: number) => {
  const strength = 0.1 * Math.min(stage, 4) + 0.02
  return `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - Number.parseInt(hex.slice(i, i + 2), 16)) * strength)).join(' ')})`
}
