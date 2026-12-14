import { describe, expect, it } from 'vitest'
import type { GradeAppeal } from '../lib/types'
import { appealCounts, appealScopeText, filterAppeals } from './appeals'

const appeal = (id: string, status: GradeAppeal['status'], created_at: string, extra: Partial<GradeAppeal> = {}): GradeAppeal => ({
  id,
  student_id: `s-${id}`,
  term: 1,
  kind: 'results',
  subject_name: 'مادة تجريبية',
  reason: 'سبب تجريبي للطلب',
  status,
  response: null,
  created_at,
  updated_at: created_at,
  handled_by_name: null,
  handled_at: null,
  student: { id: `s-${id}`, full_name: `طالب ${id}`, department_id: 'd1', stage: 1, shift: 'morning', year_id: 'y', student_no: null },
  ...extra,
})

describe('طلبات إعادة النظر', () => {
  const list = [
    appeal('a', 'rejected', '2026-01-05T10:00:00Z'),
    appeal('b', 'pending', '2026-01-04T10:00:00Z'),
    appeal('c', 'reviewing', '2026-01-02T10:00:00Z', { subject_name: 'التشريح', student: { id: 's-c', full_name: 'أحمد علي', department_id: 'd2', stage: 1, shift: 'morning', year_id: 'y', student_no: '17' } }),
    appeal('d', 'accepted', '2026-01-06T10:00:00Z'),
  ]

  it('يعدّ الطلبات حسب الحالة ويحسب المفتوحة', () => {
    expect(appealCounts(list)).toEqual({ pending: 1, reviewing: 1, accepted: 1, rejected: 1, open: 2, all: 4 })
  })

  it('يعرض المفتوحة أولاً من الأقدم ثم المغلقة من الأحدث', () => {
    expect(filterAppeals(list, { status: 'all' }).map((a) => a.id)).toEqual(['c', 'b', 'd', 'a'])
    expect(filterAppeals(list, { status: 'open' }).map((a) => a.id)).toEqual(['c', 'b'])
    expect(filterAppeals(list, { status: 'accepted' }).map((a) => a.id)).toEqual(['d'])
  })

  it('يصفّي حسب القسم والبحث مع تطبيع الهمزات', () => {
    expect(filterAppeals(list, { status: 'all', dept: 'd2' }).map((a) => a.id)).toEqual(['c'])
    expect(filterAppeals(list, { status: 'all', q: 'احمد' }).map((a) => a.id)).toEqual(['c'])
    expect(filterAppeals(list, { status: 'all', q: 'التشريح' }).map((a) => a.id)).toEqual(['c'])
    expect(filterAppeals(list, { status: 'all', q: '17' }).map((a) => a.id)).toEqual(['c'])
  })

  it('يصف نطاق الطلب', () => {
    expect(appealScopeText({ term: 0, kind: 'results' })).toBe('النتيجة السنوية')
    expect(appealScopeText({ term: 2, kind: 'coursework' })).toBe('الفصل الثاني — درجة السعي')
  })
})
