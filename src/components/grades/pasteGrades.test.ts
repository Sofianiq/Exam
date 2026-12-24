import { describe, expect, it } from 'vitest'
import type { Student } from '../../lib/types'
import { pasteMessage, planPaste } from './pasteGrades'

const list = ['أحمد كريم جواد', 'زينب علي حسين', 'مريم سعد كاظم', 'نور هادي عباس'].map((full_name, i) => ({ id: `s${i + 1}`, full_name, seq: i + 1 }) as Student)
const got = (text: string, start = 0, shown = list) => {
  const p = planPaste(text, shown, start, list)
  return { ...p, rows: p.rows.map((r) => [r.student.id, ...r.cells]) }
}

describe('لصق الدرجات من Excel', () => {
  it('عمود الدرجات وحده: بالترتيب من الخلية المحددة، ومع الحالات الخاصة والخلايا الفارغة', () => {
    expect(got('20\n\nغ\n').rows).toEqual([
      ['s1', '20'],
      ['s2', ''],
      ['s3', 'غ'],
    ])
    expect(got('20\t5\n21\t6', 2).rows).toEqual([
      ['s3', '20', '5'],
      ['s4', '21', '6'],
    ])
  })
  it('الاسم مع الدرجة: تُطابَق بالأسماء مهما اختلف الترتيب والهمزات، مع العنوان والتسلسل', () => {
    const p = got('ت\tاسم الطالب\tالجنس\tالسعي\n1\tنور هادي عباس\tأنثى\t30\n2\tاحمد كريم جواد\tذكر\t25\n3\tزينب علي حسين\tأنثى\tغائب')
    expect(p).toMatchObject({ byName: true, unmatched: [], foreign: false })
    expect(p.rows).toEqual([
      ['s4', '30'],
      ['s1', '25'],
      ['s2', 'غائب'],
    ])
  })
  it('المطابقة بالأسماء تشمل القائمة كلها ولو كان الجدول مصفّى', () => {
    expect(got('مريم سعد كاظم\t17\nأحمد كريم جواد\t18', 0, [list[0]]).rows).toEqual([
      ['s3', '17'],
      ['s1', '18'],
    ])
  })
  it('من لم يُطابَق يُذكر اسمه ولا تُلصق درجته لغيره', () => {
    const p = got('أحمد كريم جواد\t10\nزينب علي حسين\t11\nطالب من صف آخر\t12')
    expect(p.rows).toHaveLength(2)
    expect(p.unmatched).toEqual(['طالب من صف آخر'])
    expect(pasteMessage(planPaste('أحمد كريم جواد\t10\nزينب علي حسين\t11\nطالب من صف آخر\t12', list, 0))).toMatchObject({ tone: 'warning' })
  })
  it('أسماء صف آخر: لا يُلصق شيء', () => {
    const p = got('سجاد جبار ناصر\t10\nحسن فاضل عبود\t11\nأحمد كريم جواد\t12')
    expect(p).toMatchObject({ foreign: true, rows: [] })
    expect(pasteMessage(planPaste('سجاد جبار ناصر\t10\nحسن فاضل عبود\t11', list, 0)).tone).toBe('error')
  })
  it('صفوف أكثر من القائمة: تنبيه بأن الترتيب قد يكون مختلفاً', () => {
    const p = planPaste('1\n2\n3\n4\n5\n6\n', list, 0)
    expect(p.overflow).toBe(2)
    expect(pasteMessage(p)).toMatchObject({ tone: 'warning' })
    expect(pasteMessage(planPaste('1\n2', list, 0))).toEqual({ tone: 'info', text: 'تم لصق درجات 2 طالب' })
  })
  it('اسمان متشابهان في الصف: لا يُخمَّن أيهما المقصود', () => {
    const twins = [...list, { id: 's5', full_name: 'احمد كريم جواد', seq: 5 } as Student]
    const p = planPaste('أحمد كريم جواد\t10\nزينب علي حسين\t11', twins, 0)
    expect(p.rows.map((r) => r.student.id)).toEqual(['s2'])
    expect(p.unmatched).toEqual(['أحمد كريم جواد'])
  })
})
