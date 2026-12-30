import { describe, expect, it } from 'vitest'
import { applySaved } from '../../app/queries'
import type { Grade } from '../../lib/types'
import { ofStudents } from '../../lib/format'
import { DRAFT_MAX_AGE_MS, readDrafts, reconcile, writeDrafts } from './localDrafts'
import { toDraft } from './useGradeEditor'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), size: () => m.size }
}
const row = (cw: string, note = '') => ({ ...toDraft(), cw_theory: cw, note })

describe('التعديلات غير المحفوظة على الجهاز', () => {
  it('تُحفظ وتُقرأ، وتُحذف متى لم يبق شيء غير محفوظ', () => {
    const s = memory()
    writeDrafts('k', { a: { base: row(''), draft: row('20') } }, 1000, s)
    expect(readDrafts('k', 2000, s)?.rows.a.draft.cw_theory).toBe('20')
    writeDrafts('k', {}, 3000, s)
    expect(readDrafts('k', 4000, s)).toBeNull()
    expect(s.size()).toBe(0)
  })
  it('تُهمل بعد أسبوع، والبيانات التالفة لا تعطل الصفحة', () => {
    const s = memory()
    writeDrafts('k', { a: { base: row(''), draft: row('20') } }, 0, s)
    expect(readDrafts('k', DRAFT_MAX_AGE_MS + 1, s)).toBeNull()
    s.setItem('k', '{تالف')
    expect(readDrafts('k', 1, s)).toBeNull()
  })
  it('تُستعاد الحقول التي لم يغيّرها أحد بعد ذلك، ولا يُمحى تعديل أحدث', () => {
    const stored = { base: row('10', ''), draft: row('15', 'ملاحظة') }
    // لم يتغير شيء على الخادم
    expect(reconcile(stored, row('10', ''))).toEqual({ patch: { cw_theory: '15', note: 'ملاحظة' }, conflicts: [] })
    // عدّل غيره الدرجة: تُستعاد الملاحظة وحدها
    expect(reconcile(stored, row('12', ''))).toEqual({ patch: { note: 'ملاحظة' }, conflicts: ['cw_theory'] })
    // وصل التعديل فعلاً قبل الانقطاع: لا شيء يُستعاد
    expect(reconcile(stored, row('15', 'ملاحظة'))).toEqual({ patch: {}, conflicts: [] })
  })
  it('صياغة عدد الطلبة', () => {
    expect([1, 2, 5, 12].map(ofStudents)).toEqual(['طالب واحد', 'طالبين', '5 طلبة', '12 طالباً'])
  })
})

describe('كتابة المحفوظ في نسخ الدرجات المخزنة', () => {
  const g = (subject_id: string, student_id: string, cw: number | null): Grade => ({
    subject_id,
    student_id,
    cw_theory: cw,
    cw_practical: null,
    final_practical: null,
    final_theory: 33,
    special: null,
    note: null,
    r2_final_practical: null,
    r2_final_theory: null,
    r2_special: null,
    updated_at: 'قديم',
    updated_by: null,
  })
  it('تتغير الحقول المُرسلة للمادة نفسها وحدها، ويُضاف من لا سجل له', () => {
    const out = applySaved([g('s1', 'a', 10), g('s2', 'a', 10)], 's1', [{ student_id: 'a', cw_theory: 20 }, { student_id: 'b', cw_theory: 7 }], 'الآن')
    expect(out).toHaveLength(3)
    expect(out[0]).toMatchObject({ subject_id: 's1', cw_theory: 20, final_theory: 33, updated_at: 'الآن' })
    expect(out[1]).toMatchObject({ subject_id: 's2', cw_theory: 10, updated_at: 'قديم' })
    expect(out[2]).toMatchObject({ subject_id: 's1', student_id: 'b', cw_theory: 7, final_theory: null })
  })
})
