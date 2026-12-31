// ما تقوله بوابة الطالب عن الإعلان: للمعاينة قبل النشر. نسخة مطابقة لما في مستودع البوابة (src/lib/announce.ts وview.ts)،
// فأي تغيير هناك يُنقل إلى هنا
import { counted } from './format'
import { dateText, daysBetween, timeText, weekday } from './schedule'
import type { AnnouncementLevel, When } from './types'

/** «اليوم»، «غداً»، «بعد 3 أيام»؛ ولما بعد أسبوعين التاريخ وحده يكفي */
export function relDay(d: string, today: string): string | null {
  const n = daysBetween(today, d)
  if (n === -1) return 'أمس'
  if (n < 0 || n >= 14) return null
  return ['اليوم', 'غداً', 'بعد غد'][n] ?? (n === 7 ? 'بعد أسبوع' : `بعد ${counted(n, 'يوم', 'يومين', 'أيام', 'يوماً')}`)
}

export type Fact = [label: string, value: string]
export function factsOf(w: When & { place?: string | null }, today: string): Fact[] {
  const rel = relDay(w.d, today)
  return [...(rel ? [['الموعد', rel] as Fact] : []), [weekday(w.d), dateText(w.d)], ...(w.t ? [['الساعة', timeText(w.t)] as Fact] : []), ...(w.place ? [['المكان', w.place] as Fact] : [])]
}

export const eyebrowOf = (level: AnnouncementLevel, edited: boolean) => (level === 'urgent' ? 'إعلان عاجل' : edited ? 'تعديل على إعلان' : level === 'important' ? 'إعلان مهم' : 'إعلان جديد')

export type TextBlock = { kind: 'p' | 'h'; text: string } | { kind: 'ul' | 'ol'; items: string[] }
const BULLET = /^[•●▪◦‣∙·*✓✔►\-–—]\s*(?=\S)/u
const NUMBER = /^\(?\d{1,2}\s*[.)\-–]\s*(?=[^\d\s])/u
/** عناوين وقوائم وفقرات من النص العادي: سطر قصير تتبعه قائمة أو ينتهي بنقطتين عنوان، وما يبدأ بعلامة أو رقم قائمة */
export function textBlocks(text: string): TextBlock[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  const kind = (l: string | undefined) => (!l ? null : NUMBER.test(l) ? 'ol' : BULLET.test(l) ? 'ul' : 'p')
  const out: TextBlock[] = []
  let open = false
  lines.forEach((l, i) => {
    const k = kind(l)
    if (!k) return void (open = false)
    const last = out[out.length - 1]
    if (k !== 'p') {
      const item = l.replace(k === 'ol' ? NUMBER : BULLET, '')
      if (open && last?.kind === k) last.items.push(item)
      else out.push({ kind: k, items: [item] })
    } else {
      const next = lines[i + 1]
      const listed = kind(next) === 'ul' || kind(next) === 'ol'
      if (l.length <= 45 && !/[.،!؟]$/.test(l) && (listed || (/[:：]$/.test(l) && !!next))) {
        out.push({ kind: 'h', text: l.replace(/\s*[:：]$/, '') })
        open = false
        return
      }
      if (open && last?.kind === 'p') last.text += `\n${l}`
      else out.push({ kind: 'p', text: l })
    }
    open = true
  })
  return out
}
