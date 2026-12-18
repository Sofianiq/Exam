// السعي: يُدخله التدريسي ويرفعه إلى اللجنة الامتحانية، وتعتمده اللجنة ثم يُنشر للطلبة.
// أدوات مشتركة بين الواجهة وطبقة البيانات (لا تمس قواعد احتساب النتيجة).
import { componentsOf, round2, type Scheme } from './calc'
import type { GradeInputKey, GradeValues } from './types'

/** حقول السعي */
export const CW_KEYS: readonly GradeInputKey[] = ['cw_theory', 'cw_practical']

/** ما يحفظه التدريسي: السعي، ومعه الغياب والحرمان والتأجيل والملاحظة (لا شيء من الامتحان النهائي) */
export const TEACHER_KEYS: readonly GradeInputKey[] = ['cw_theory', 'cw_practical', 'special', 'note']

/** كل حقول قائمة الدرجات التي يحفظها المستخدم */
export const INPUT_KEYS: readonly GradeInputKey[] = [
  'cw_theory',
  'cw_practical',
  'final_practical',
  'final_theory',
  'special',
  'note',
  'r2_final_practical',
  'r2_final_theory',
  'r2_special',
]

/** مكوّنات السعي في المادة (النظري، والعملي إن وُجد) */
export const courseworkComponents = (s: Scheme) => componentsOf(s).filter((c) => c.group === 'coursework')

/** هل أُدخل سعي الطالب كاملاً؟ (كل مكوّنات السعي في المادة) */
export function courseworkComplete(s: Scheme, v: Partial<Pick<GradeValues, 'cw_theory' | 'cw_practical'>> | undefined): boolean {
  return courseworkComponents(s).every((c) => v?.[c.key as 'cw_theory' | 'cw_practical'] != null)
}

/** مجموع السعي (null إذا كان ناقصاً) */
export function courseworkSum(s: Scheme, v: Partial<Pick<GradeValues, 'cw_theory' | 'cw_practical'>> | undefined): number | null {
  const comps = courseworkComponents(s)
  if (comps.length === 0) return null
  let sum = 0
  for (const c of comps) {
    const x = v?.[c.key as 'cw_theory' | 'cw_practical']
    if (x == null) return null
    sum += x
  }
  return round2(sum)
}

export interface CourseworkStats {
  count: number
  complete: number
  max: number | null
  min: number | null
  avg: number | null
}

/** إحصاءات السعي لقائمة طلبة (المستمرين فقط) */
export function courseworkStats(s: Scheme, rows: (Partial<Pick<GradeValues, 'cw_theory' | 'cw_practical'>> | undefined)[]): CourseworkStats {
  const sums = rows.map((v) => courseworkSum(s, v)).filter((x): x is number => x != null)
  return {
    count: rows.length,
    complete: rows.filter((v) => courseworkComplete(s, v)).length,
    max: sums.length ? Math.max(...sums) : null,
    min: sums.length ? Math.min(...sums) : null,
    avg: sums.length ? round2(sums.reduce((a, b) => a + b, 0) / sums.length) : null,
  }
}
