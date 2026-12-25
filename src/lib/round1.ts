// الراسبون في الدور الأول (المادة 8 من تعليمات 11 لسنة 2026، CLAUDE.md القسم 3-ب): من لا يظهر في قوائم الدور الثاني.
// الحكم نفسه في calc.ts (round1Bar)، وما هنا جمع مواد كل صف ودرجات كل طالب.
import { computeRow, lackingTerm, round1Bar, type CalcSettings, type Round1Bar } from './calc'
import type { Grade, Settings, Student, Subject } from './types'

export const sameClass = (st: Student, x: Subject) => st.year_id === x.year_id && st.department_id === x.department_id && st.stage === x.stage && st.shift === x.shift

/**
 * من لا يحق لهم الدور الثاني وسببه (المادة 8، CLAUDE.md القسم 3-ب). تُمرَّر كل مواد الصفوف للفصلين معاً مع درجاتها،
 * لأن الحكم على الطالب يشمل مواده كلها لا المادة المعروضة وحدها. فارغة للسنوات السابقة للتعليمات.
 * لا يُحكم إلا من القوائم المعتمدة: درجة أو حالة في قائمة لم تُعتمد قد تتغير.
 */
export function barredFromRound2(subjects: Subject[], students: Student[], grades: Grade[], settings: Pick<Settings, 'round1_rules'> & CalcSettings): Map<string, Round1Bar> {
  const out = new Map<string, Round1Bar>()
  const byClass = new Map<string, Subject[]>()
  for (const x of subjects) {
    if (!settings.round1_rules?.[x.year_id]) continue
    const k = `${x.year_id}|${x.department_id}|${x.stage}|${x.shift}`
    byClass.set(k, [...(byClass.get(k) ?? []), x])
  }
  if (!byClass.size) return out
  const gmap = new Map(grades.map((g) => [`${g.subject_id}|${g.student_id}`, g]))
  for (const list of byClass.values()) {
    // النصف يُقاس بمواد الفصلين؛ فإن لم تُضف مواد أحدهما بعد يُطبَّق حكم الغياب وحده
    const scope = lackingTerm(list) ? 'term' : 'annual'
    for (const st of students) {
      if (st.status !== 'active' || !sameClass(st, list[0])) continue
      const bar = round1Bar(
        list.map((x) => computeRow(x, x.status === 'approved' ? gmap.get(`${x.id}|${st.id}`) : undefined, settings)),
        settings.round1_rules?.[list[0].year_id],
        scope,
      )
      if (bar) out.set(st.id, bar)
    }
  }
  return out
}
