/** منطق تذكير النسخة الاحتياطية الدورية (دوال نقية تُختبر بمعزل عن الواجهة) */

/** المدة الموصى بها بين نسختين احتياطيتين */
export const BACKUP_EVERY_DAYS = 7

/** عدد الأيام منذ آخر نسخة (null إن لم تُنزَّل أي نسخة) */
export function backupAgeDays(lastAt: string | null | undefined, now = Date.now()): number | null {
  if (!lastAt) return null
  return Math.max(0, Math.floor((now - new Date(lastAt).getTime()) / 86_400_000))
}

/** حان وقت نسخة جديدة: لا توجد نسخة، أو مضى أسبوع أو أكثر على آخرها */
export function backupDue(lastAt: string | null | undefined, now = Date.now(), every = BACKUP_EVERY_DAYS): boolean {
  const age = backupAgeDays(lastAt, now)
  return age == null || age >= every
}

/** «اليوم»، «أمس»، «منذ 3 أيام»، «منذ 12 يوماً» */
export function backupAgeText(days: number | null): string {
  if (days == null) return 'لم تُنزَّل أي نسخة بعد'
  if (days === 0) return 'اليوم'
  if (days === 1) return 'أمس'
  if (days === 2) return 'منذ يومين'
  return `منذ ${days} ${days <= 10 ? 'أيام' : 'يوماً'}`
}
