import { describe, expect, it } from 'vitest'
import { backupAgeDays, backupAgeText, backupDue } from './backup'

describe('تذكير النسخة الاحتياطية', () => {
  const now = new Date('2027-01-20T10:00:00Z').getTime()
  const ago = (days: number, hours = 0) => new Date(now - days * 86_400_000 - hours * 3_600_000).toISOString()

  it('يحسب عمر آخر نسخة بالأيام', () => {
    expect(backupAgeDays(null, now)).toBeNull()
    expect(backupAgeDays(ago(0, 5), now)).toBe(0)
    expect(backupAgeDays(ago(6, 23), now)).toBe(6)
  })

  it('يطلب نسخة جديدة كل أسبوع أو عند عدم وجود نسخة', () => {
    expect(backupDue(null, now)).toBe(true)
    expect(backupDue(ago(6, 23), now)).toBe(false)
    expect(backupDue(ago(7), now)).toBe(true)
    expect(backupDue(ago(30), now)).toBe(true)
  })

  it('يصف المدة بعربية سليمة', () => {
    expect(backupAgeText(null)).toBe('لم تُنزَّل أي نسخة بعد')
    expect(backupAgeText(0)).toBe('اليوم')
    expect(backupAgeText(1)).toBe('أمس')
    expect(backupAgeText(2)).toBe('منذ يومين')
    expect(backupAgeText(5)).toBe('منذ 5 أيام')
    expect(backupAgeText(12)).toBe('منذ 12 يوماً')
  })
})
