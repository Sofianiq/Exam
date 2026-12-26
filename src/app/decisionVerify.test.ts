// المدقّق المستقل لقائمة القرار يكتشف كل خطأ يُدخل في نسخة من المطبوع (اختبار الطفرات، CLAUDE.md القسم 7)
import { describe, expect, it } from 'vitest'
import { createDemoDB } from '../data/demoSeed'
import { withRound1Rules } from '../lib/calc'
import type { DecisionGrant, MarkDecision } from '../lib/types'
import { buildDecisionBoard, decisionStats, grantItems, resultWord, type BoardInput, type DecisionRow } from './decisions'
import { verifyDecision, type PrintedDecision } from './decisionVerify'
import { runHealthCheck } from './health'

const db = createDemoDB()
const settings = withRound1Rules(db.settings, db.years)
const decision = { ...db.decisions[0], id: 'ق', marks: 10, letter_no: '1', letter_date: '2027-06-30' } as MarkDecision
const base: BoardInput = { decision, decisions: [...db.decisions, decision], grants: db.grants, subjects: db.subjects, students: db.students, grades: db.grades, settings, departments: db.departments }
const classOf = (r: DecisionRow) => `${r.student.department_id}|${r.student.stage}|${r.student.shift}`

/** ما يعرضه DecisionSheets لهذه الأسطر */
function printed(rows: DecisionRow[]): PrintedDecision {
  const keys = [...new Set(rows.map(classOf))]
  const n = (l: DecisionRow[]) => {
    const s = decisionStats(l)
    return { students: String(s.students), subjects: String(s.subjects), marks: String(s.marks) }
  }
  const effects = (l: DecisionRow[]) => Object.values(decisionStats(l).byBenefit).map(String)
  const groups = keys.map((key) => {
    const list = rows.filter((r) => classOf(r) === key)
    return {
      key,
      ...n(list),
      rows: list.map((r, i) => ({
        id: r.student.id,
        no: String(i + 1),
        name: r.student.full_name,
        used: String(r.used + r.usedBefore),
        from: resultWord(r.from),
        to: resultWord(r.to),
        lines: r.lines.map((x) => ({ subject: x.subject.name, term: x.subject.term === 1 ? 'الأول' : 'الثاني', before: String(x.before), marks: String(x.marks), after: String(x.after) })),
      })),
    }
  })
  return { groups, summary: [...keys.map((key) => ({ key, ...n(rows.filter((r) => classOf(r) === key)), effects: effects(rows.filter((r) => classOf(r) === key)) })), { key: 'total', ...n(rows), effects: effects(rows) }] }
}

const proposal: DecisionGrant[] = grantItems(buildDecisionBoard(base).candidates).map((x) => ({ ...x, decision_id: 'ق', round: 1, after: 50, created_at: '', created_by_name: null, approved_at: null, approved_by_name: null }))
const waiting: BoardInput = { ...base, grants: [...db.grants, ...proposal] }
const done: BoardInput = {
  ...base,
  grants: [...db.grants, ...proposal.map((g) => ({ ...g, approved_at: '2027-07-01' }))],
  grades: db.grades.map((g) => {
    const x = proposal.find((p) => p.subject_id === g.subject_id && p.student_id === g.student_id)
    return x ? { ...g, decision: x.marks } : g
  }),
}
const all = { inScope: () => true, years: db.years }

describe('التحقق من قائمة القرار قبل طباعتها', () => {
  it('المقترحة والمعتمدة كما يبنيهما النظام: بلا اختلاف', () => {
    const p = buildDecisionBoard(waiting)
    expect(p.proposed.length).toBeGreaterThan(8)
    expect(verifyDecision({ ...waiting, ...all, state: 'proposed' }, printed(p.proposed))).toEqual([])
    const a = buildDecisionBoard(done)
    expect(a.approved.length).toBe(p.proposed.length)
    expect(verifyDecision({ ...done, ...all, state: 'approved' }, printed(a.approved))).toEqual([])
    // نطاق قسم واحد
    const den = a.approved.filter((r) => r.student.department_id === 'd-den')
    expect(verifyDecision({ ...done, ...all, inScope: (x) => x.department_id === 'd-den', state: 'approved' }, printed(den))).toEqual([])
    expect(verifyDecision({ ...done, ...all, state: 'approved' }, printed(den)).length).toBeGreaterThan(0)
  })

  it('يكتشف كل خطأ متعمد في نسخة من المطبوع', () => {
    const rows = buildDecisionBoard(done).approved
    const mutate = (f: (p: PrintedDecision) => void) => {
      const p = structuredClone(printed(rows))
      f(p)
      return verifyDecision({ ...done, ...all, state: 'approved' }, p).length
    }
    expect(mutate(() => undefined)).toBe(0)
    const g = (p: PrintedDecision) => p.groups.find((x) => x.key.startsWith('d-den'))!
    const cases: ((p: PrintedDecision) => void)[] = [
      (p) => (g(p).rows[0].lines[0].before = '46'),
      (p) => (g(p).rows[0].lines[0].marks = '4'),
      (p) => (g(p).rows[0].lines[0].after = '51'),
      (p) => (g(p).rows[0].lines[0].term = 'الثاني'),
      (p) => (g(p).rows[0].lines[0].subject = 'مادة أخرى'),
      (p) => (g(p).rows[0].name = 'اسم آخر'),
      (p) => (g(p).rows[0].used = '8'),
      (p) => (g(p).rows[0].from = 'راسب'),
      (p) => (g(p).rows[0].to = 'مكمل'),
      (p) => g(p).rows[0].lines.pop(),
      (p) => g(p).rows.pop(),
      (p) => g(p).rows.push(structuredClone(g(p).rows[0])),
      (p) => (g(p).rows[1].no = '7'),
      (p) => (g(p).students = '9'),
      (p) => (g(p).marks = '1'),
      (p) => (p.summary.at(-1)!.subjects = '1'),
      (p) => (p.summary.at(-1)!.effects[0] = '9'),
      (p) => p.summary.pop(),
      (p) => p.groups.pop(),
    ]
    expect(cases.map(mutate).filter((n) => n === 0)).toEqual([])
  })

  it('ومن لا تتغير نتيجته في قرار يشترط تغيّرها', () => {
    const strict = { ...decision, only_change: true }
    const input = { ...waiting, decision: strict, decisions: [...db.decisions, strict] }
    const rows = buildDecisionBoard(input).proposed
    const same = rows.filter((r) => r.benefit === 'fewer' || r.benefit === 'open')
    expect(same.length).toBeGreaterThan(0)
    const found = verifyDecision({ ...input, ...all, state: 'proposed' }, printed(rows))
    expect(found.length).toBe(same.length)
    expect(found.every((x) => /يشترط الكتاب تغيّر النتيجة/.test(x))).toBe(true)
    // وما يقترحه النظام لقرار كهذا لا اختلاف فيه
    const fit = grantItems(buildDecisionBoard({ ...input, grants: db.grants }).candidates).map((x) => ({ ...proposal[0], ...x }))
    const ok = { ...input, grants: [...db.grants, ...fit] }
    expect(fit.length).toBeGreaterThan(0)
    expect(verifyDecision({ ...ok, ...all, state: 'proposed' }, printed(buildDecisionBoard(ok).proposed))).toEqual([])
  })

  it('وقرار الدور الثاني: من لا دور ثانياً له لا يُطبع فيه', () => {
    const second = { ...decision, round: 2 as const }
    const subjects = db.subjects.map((s) => (s.department_id === 'd-den' && s.stage === 1 ? { ...s, r2_status: 'approved' as const } : s))
    const den = new Map(subjects.filter((s) => s.r2_status === 'approved' && s.department_id === 'd-den').map((s) => [s.id, s]))
    // كل غير المجتاز أدى الدور الثاني وحصل على 48 (بامتحان كافٍ في الوزارية)
    const grades = db.grades.map((g) => {
      const s = den.get(g.subject_id)
      const cw = (g.cw_theory ?? 0) + (g.cw_practical ?? 0)
      const exam = (g.final_theory ?? 0) + (g.final_practical ?? 0)
      if (!s || cw + exam >= 50 || g.special) return g
      const practical = s.practical_max ? Math.min(s.practical_max, 10) : null
      return { ...g, r2_final_practical: practical, r2_final_theory: 48 - cw - (practical ?? 0) }
    })
    const at: BoardInput = { ...base, decision: second, decisions: [...db.decisions, second], subjects, grades }
    const list = grantItems(buildDecisionBoard(at).candidates).map<DecisionGrant>((x) => ({ ...proposal[0], ...x, round: 2 }))
    expect(list.length).toBeGreaterThan(3)
    const input = { ...at, grants: [...db.grants, ...list] }
    expect(verifyDecision({ ...input, ...all, state: 'proposed' }, printed(buildDecisionBoard(input).proposed))).toEqual([])
    // راسب في الدور الأول (أكثر من نصف المواد) أُدرج في القائمة
    const barred = db.students.find((st) => st.department_id === 'd-den' && den.size < 2 * grades.filter((g) => g.student_id === st.id && den.has(g.subject_id) && g.r2_final_theory != null).length)!
    const g = grades.find((x) => x.student_id === barred.id && den.has(x.subject_id) && x.r2_final_theory != null)!
    const wrong = { ...input, grants: [...input.grants, { ...proposal[0], subject_id: g.subject_id, student_id: barred.id, marks: 2, before: 48, round: 2 as const }] }
    const found = verifyDecision({ ...wrong, ...all, state: 'proposed' }, printed(buildDecisionBoard(wrong).proposed))
    expect(found.some((x) => x.startsWith(barred.full_name) && /راسب في الدور الأول ولا دور ثانياً له/.test(x))).toBe(true)
  })

  it('ويكتشف خطأ في البيانات نفسها: درجة تغيّرت بعد الاعتماد، أو تجاوز الحد', () => {
    const rows = buildDecisionBoard(done).approved
    const target = proposal.find((x) => x.student_id === 'st-den-3')!
    const grades = done.grades.map((g) => (g.subject_id === target.subject_id && g.student_id === target.student_id ? { ...g, final_theory: g.final_theory! + 1 } : g))
    expect(verifyDecision({ ...done, ...all, grades, state: 'approved' }, printed(rows)).join()).toMatch(/لا يساوي 50/)
    const small = { ...decision, marks: 5 }
    expect(verifyDecision({ ...done, ...all, decision: small, decisions: [...db.decisions, small], state: 'approved' }, printed(rows)).join()).toMatch(/استخدم 7 والحد 5/)
    // وفحص سلامة البيانات يذكرها بالاسم
    const health = (input: BoardInput) => runHealthCheck({ ...input, departments: db.departments, decisions: { decisions: input.decisions, grants: input.grants } }).issues.filter((i) => i.kind === 'decision_record')
    expect(health(done)).toEqual([])
    expect(health({ ...done, grades })[0].detail).toMatch(/الدرجة قبل القرار/)
    expect(health({ ...done, grants: db.grants })[0].detail).toMatch(/بلا كتاب مسجل/)
  })
})
