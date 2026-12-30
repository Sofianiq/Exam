import { describe, expect, it } from 'vitest'
import { buildRestoreSql, describeSnapshot, type Snapshot } from './restoreSql'

const snap: Snapshot = {
  exported_at: '2026-12-24T10:00:00Z',
  settings: [{ id: 1, pass_mark: 50 }],
  departments: [{ id: 'd1', name: 'التخدير' }],
  academic_years: [{ id: 'y1', label: '2026-2027' }],
  profiles: [{ id: 'p1', username: 'admin', full_name: 'مدير', role: 'admin', must_change_password: false }],
  students: [{ id: 's1', full_name: "طالب ' $j$ فاصلة", notes: null, portal_account_id: 'x' }],
  subjects: [{ id: 'u1', name: 'مادة' }],
  grades: Array.from({ length: 400 }, (_, i) => ({ subject_id: 'u1', student_id: `s${i}`, cw_theory: 20, note: null })),
}

describe('استعادة النسخة الاحتياطية', () => {
  it('تصف محتوى النسخة، وترفض ملفاً ناقصاً أو غريباً', () => {
    expect(describeSnapshot(snap)).toMatchObject({ ok: true, exportedAt: '2026-12-24T10:00:00Z' })
    expect(describeSnapshot({ students: [] })).toMatchObject({ ok: false })
    expect(describeSnapshot(null)).toMatchObject({ ok: false })
  })
  it('ملفات مرتبة: الفحص أولاً ثم الجداول حسب اعتمادها ثم التأكد من الأعداد', () => {
    const all = buildRestoreSql(snap, 1e9)
    expect(all).toHaveLength(1)
    const at = (t: string) => all[0].indexOf(t)
    const order = ['قاعدة البيانات ليست فارغة', "restore_rows('departments'", 'select public.restore_users(', "restore_rows('profiles'", "restore_rows('students'", "restore_rows('subjects'", "restore_rows('grades'", "restore_rows('settings'", 'from public.grades;\n  if v_n <> 400', 'drop function'].map(at)
    expect(order.every((x) => x >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
  it('النصوص الخاصة لا تكسر الملف، والقيم الفارغة وحسابات البوابة لا تُكتب', () => {
    const sql = buildRestoreSql(snap, 1e9)[0]
    expect(sql).toContain(`$j0$[{"id":"s1","full_name":"طالب ' $j$ فاصلة"}]$j0$`)
    expect(sql).not.toContain('portal_account_id')
    expect(sql).toContain('"must_change_password":true')
  })
  it('طلبة السنة الأقدم أولاً: من رُحّل يشير إلى سجله في السنة السابقة، وقد يقع في ملف آخر', () => {
    const years = [{ id: 'y2', label: '2027-2028' }, { id: 'y1', label: '2026-2027' }]
    const students = Array.from({ length: 200 }, (_, i) => (i % 2 ? { id: `old${i}`, year_id: 'y1', full_name: `قديم ${i}` } : { id: `new${i}`, year_id: 'y2', full_name: `جديد ${i}`, promoted_from: `old${i + 1}` }))
    const sql = buildRestoreSql({ ...snap, academic_years: years, students }, 30_000).join('')
    expect(sql.lastIndexOf('"id":"old')).toBeLessThan(sql.indexOf('"id":"new'))
    expect(sql.match(/"promoted_from":"old/g)).toHaveLength(100)
  })
  it('تُقسم البيانات الكبيرة على ملفات دون الحد', () => {
    const files = buildRestoreSql(snap, 12_000)
    expect(files.length).toBeGreaterThan(2)
    expect(files.join('').match(/"student_id"/g)).toHaveLength(400)
    expect(files[files.length - 1]).toContain('drop function')
  })
})
