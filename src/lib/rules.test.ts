import { describe, expect, it } from 'vitest'
import { computeRow, gradeLabel, round2, roundHalfUp, summarizeStudent, type CalcSettings, type RowResult } from './calc'
import { fmtNum, fmtPct } from './format'
import type { GradeValues, SpecialCode } from './types'

/**
 * حالات الاختبار الإلزامية في CLAUDE.md (القسم 8) الخاصة باحتساب النجاح والرسوب والتحميل.
 * المادة: سعي من 40 + امتحان نهائي من 60. المادة الوزارية (التقويمية): يُشترط الامتحان ≥ 30 مع المجموع ≥ 50.
 * لا تُختبر هنا البنود التي تخص مصدر البيانات (T9–T10 إشارة moh غير موجودة في النظام، وT13–T15 وT20 وT27 وT31
 * وT33–T36: تُختبر في src/app/official.test.ts وhealth.test.ts وcarriedExams.test.ts وsrc/lib/parse.test.ts).
 */

const settings: CalcSettings & { max_failed_subjects: number } = {
  pass_mark: 50,
  grade_scale: [
    { min: 90, label: 'امتياز' },
    { min: 80, label: 'جيد جداً' },
    { min: 70, label: 'جيد' },
    { min: 60, label: 'متوسط' },
    { min: 50, label: 'مقبول' },
    { min: 0, label: 'ضعيف' },
  ],
  second_round_deduction: 0,
  max_failed_subjects: 2,
}

const NORMAL = { coursework_max: 40, cw_practical_max: 0, practical_max: 0, final_max: 60, final_min: null }
const MINISTERIAL = { ...NORMAL, final_min: 30 }

interface Subj {
  term: 1 | 2
  ministerial?: boolean
  cw: number | null
  exam: number | null
  special?: SpecialCode | null
  r2?: number | null
  r2Special?: SpecialCode | null
  units?: number
}

/** درجة مادة: السعي + امتحان الدور الأول، وامتحان الدور الثاني إن وُجد */
const grade = (s: Subj): Partial<GradeValues> => ({
  cw_theory: s.cw,
  final_theory: s.special ? null : s.exam,
  special: s.special ?? null,
  r2_final_theory: s.r2 ?? null,
  r2_special: s.r2Special ?? null,
})

const row = (s: Subj): RowResult => computeRow(s.ministerial ? MINISTERIAL : NORMAL, grade(s), settings)

/** النتيجة السنوية (الفصلان معاً) لطالب في مرحلة معينة */
function classify(subjects: Subj[], stage = 2) {
  const results = subjects.map(row)
  const meta = subjects.map((s, i) => ({ name: `مادة ${i + 1} (ف${s.term})`, units: 2, term: s.term }))
  return summarizeStudent(meta, results, settings, 'annual', stage)
}

const pass = (term: 1 | 2): Subj => ({ term, cw: 30, exam: 40 }) // 70
const fail = (term: 1 | 2, r2: number | null = 10): Subj => ({ term, cw: 20, exam: 20, r2 }) // 40، وفي الدور الثاني 20 + r2
const passes = (n: number, term: 1 | 2) => Array.from({ length: n }, () => pass(term))

describe('CLAUDE.md القسم 8: النجاح والرسوب والتحميل', () => {
  it('T1: كل المواد ≥ 50 دون دور ثانٍ ← ناجح من الدور الأول', () => {
    const s = classify([...passes(4, 1), ...passes(4, 2)])
    expect(s.status).toBe('pass')
    expect(s.r1Failed).toHaveLength(0)
  })

  it('T2: رسب في مادة ثم حصل على 55 في الدور الثاني ← ناجح من الدور الثاني', () => {
    const s = classify([...passes(3, 1), { term: 1, cw: 20, exam: 20, r2: 35 }, ...passes(4, 2)])
    expect(row({ term: 1, cw: 20, exam: 20, r2: 35 }).finalTotal).toBe(55)
    expect(s.status).toBe('pass_r2')
  })

  it('T3: درجة نهائية 50 بالضبط ← ناجح', () => {
    expect(row({ term: 1, cw: 20, exam: 30 }).finalPassed).toBe(true)
    expect(classify([{ term: 1, cw: 20, exam: 30 }, ...passes(3, 1), ...passes(4, 2)]).status).toBe('pass')
  })

  it('T4: درجة نهائية 49 في مادة واحدة ← ناجح بالتحميل (1)', () => {
    const s = classify([...passes(3, 1), { term: 1, cw: 19, exam: 30, r2: 30 }, ...passes(4, 2)])
    expect(s.status).toBe('pass_carry')
    expect(s.finalFailed).toHaveLength(1)
  })

  it('T5: مادة في الفصل الأول + مادة في الفصل الثاني ← ناجح بالتحميل (2)', () => {
    const s = classify([...passes(3, 1), fail(1), ...passes(3, 2), fail(2)])
    expect(s.status).toBe('pass_carry')
    expect(s.finalFailed).toHaveLength(2)
  })

  it('T6: مادتان في الفصل الأول + مادة في الفصل الثاني ← راسب (العدّ للفصلين معاً)', () => {
    expect(classify([...passes(2, 1), fail(1), fail(1), ...passes(3, 2), fail(2)]).status).toBe('fail')
  })

  it('T7: ثلاث مواد في الفصل الثاني فقط ← راسب', () => {
    expect(classify([...passes(4, 1), pass(2), fail(2), fail(2), fail(2)]).status).toBe('fail')
  })

  it('T8: مكمل في 4 مواد واجتاز 3 منها في الدور الثاني ← ناجح بالتحميل (1)', () => {
    const subjects = [...passes(2, 1), fail(1, 35), fail(1, 35), ...passes(2, 2), fail(2, 35), fail(2, 10)]
    const s = classify(subjects)
    expect(s.r1Failed).toHaveLength(4)
    expect(s.status).toBe('pass_carry')
    expect(s.finalFailed).toHaveLength(1)
  })

  it('T8 (قبل الدور الثاني): الإخفاق في 4 مواد في الدور الأول ← مكمل وليس راسباً بعد', () => {
    const before = classify([...passes(2, 1), fail(1, null), fail(1, null), ...passes(2, 2), fail(2, null), fail(2, null)])
    expect(before.status).toBe('carry')
    expect(before.pendingR2).toHaveLength(4)
  })

  it('مكمل وقد ثبت رسوبه في 3 مواد بعد دورها الثاني ← راسب حتى لو بقيت مادة بانتظار دورها الثاني', () => {
    expect(classify([...passes(2, 1), fail(1), fail(1), ...passes(2, 2), fail(2), fail(2, null)]).status).toBe('fail')
  })

  it('T11: الفصل الأول ناجح والفصل الثاني كل درجاته صفر ← راسب', () => {
    const zero = (): Subj => ({ term: 2, cw: 0, exam: 0, r2: 0 })
    expect(classify([...passes(4, 1), zero(), zero(), zero(), zero()]).status).toBe('fail')
  })

  it('T12: كل درجات الفصلين صفر ← راسب', () => {
    const zero = (term: 1 | 2): Subj => ({ term, cw: 0, exam: 0, r2: 0 })
    expect(classify([zero(1), zero(1), zero(2), zero(2)]).status).toBe('fail')
  })

  it('الغياب عن الامتحان = مادة غير مجتازة', () => {
    const absent: Subj = { term: 1, cw: 30, exam: null, special: 'absent', r2Special: 'absent' }
    expect(row(absent).finalPassed).toBe(false)
    expect(classify([absent, ...passes(3, 1), ...passes(4, 2)]).status).toBe('pass_carry')
  })

  it('T16: مواد فصل واحد فقط من الفصلين ← لا تُحتسب النتيجة السنوية (لا ناجح ولا راسب)', () => {
    for (const only of [passes(5, 1), passes(5, 2), [fail(1), fail(1), fail(1)]]) {
      const s = classify(only)
      expect(s.status).toBe('incomplete')
      expect(s.average).toBeNull()
      expect(s.sum).toBeNull()
    }
    expect(classify(passes(5, 1)).statusText).toBe('النتيجة السنوية غير محتسبة: لا مواد مسجلة للفصل الثاني')
    // نتيجة الفصل الواحد (وصفية) تُحسب كالمعتاد
    const term = passes(3, 1)
    expect(summarizeStudent(term.map((s, i) => ({ name: `م${i}`, units: 2, term: s.term })), term.map(row), settings, 'term', 1).status).toBe('pass')
  })

  it('T17: درجة غير مُدخلة لا تُعامل صفراً ← النتيجة غير مكتملة', () => {
    const s = classify([{ term: 1, cw: 30, exam: null }, ...passes(3, 1), ...passes(4, 2)])
    expect(s.status).toBe('incomplete')
    expect(s.missing).toBe(1)
  })

  it('T19: مكمل في مادة ثم نجح فيها ولا مواد أخرى ← ناجح من الدور الثاني (لا الأول)', () => {
    expect(classify([fail(1, 35), ...passes(3, 1), ...passes(4, 2)]).status).toBe('pass_r2')
  })

  it('T18: مجموع كسري يُجبر لأقرب عدد صحيح: 49.5 ← 50 مجتازة، و49.4 ← 49 غير مجتازة', () => {
    const up = row({ term: 1, cw: 19.5, exam: 30 })
    expect(up).toMatchObject({ total: 50, passed: true })
    const down = row({ term: 1, cw: 19.4, exam: 30 })
    expect(down).toMatchObject({ total: 49, passed: false })
    expect(row({ term: 1, cw: 30.5, exam: 30.5 }).total).toBe(61)
    // الدور الثاني بالقاعدة نفسها
    expect(row({ term: 1, cw: 19.5, exam: 10, r2: 30 })).toMatchObject({ finalTotal: 50, finalPassed: true })
  })

  it('T32: المعدل السنوي موزون بوحدات كل مواد الفصلين معاً، لا متوسط معدلي الفصلين، ولا يُجبر', () => {
    const a = [...Array.from({ length: 5 }, () => ({ term: 1 as const, cw: 25, exam: 35, units: 4 })), { term: 2 as const, cw: 30, exam: 50, units: 4 }]
    const s = summarizeStudent(a.map((x, i) => ({ name: `م${i}`, units: x.units, term: x.term })), a.map(row), settings, 'annual', 1)
    expect(s.average).toBe(63.33)
    expect(s.averageLabel).toBe('متوسط')
    expect(gradeLabel(79.99, settings.grade_scale)).toBe('جيد')
  })

  it('T21: مادة وزارية سعي 30 + امتحان 25 = 55 ← غير مجتازة ← ناجح بالتحميل (1)', () => {
    const m: Subj = { term: 1, ministerial: true, cw: 30, exam: 25, r2: 25 }
    expect(row(m).finalTotal).toBe(55)
    expect(row(m).finalPassed).toBe(false)
    expect(classify([m, ...passes(3, 1), ...passes(4, 2)]).status).toBe('pass_carry')
  })

  it('T22: مادة وزارية سعي 30 + امتحان 31 = 61 ← مجتازة', () => {
    expect(row({ term: 1, ministerial: true, cw: 30, exam: 31 }).finalPassed).toBe(true)
  })

  it('T23: مادة وزارية سعي 15 + امتحان 30 = 45 ← غير مجتازة', () => {
    expect(row({ term: 1, ministerial: true, cw: 15, exam: 30 }).finalPassed).toBe(false)
  })

  it('T24: مادة وزارية سعي 20 + امتحان 30 = 50 ← مجتازة (الحدّان بالضبط)', () => {
    expect(row({ term: 1, ministerial: true, cw: 20, exam: 30 }).finalPassed).toBe(true)
  })

  it('T25: مادة غير وزارية سعي 30 + امتحان 25 = 55 ← مجتازة', () => {
    expect(row({ term: 1, cw: 30, exam: 25 }).finalPassed).toBe(true)
  })

  it('T26: مادتان وزاريتان امتحانهما < 30 + مادة عادية < 50 ← راسب (3)', () => {
    const m: Subj = { term: 1, ministerial: true, cw: 35, exam: 25, r2: 25 }
    expect(classify([m, m, fail(2), ...passes(2, 1), ...passes(3, 2)]).status).toBe('fail')
  })

  it('T28: طالب في المرحلة الثالثة لم يجتز مادتين ← ناجح بالتحميل', () => {
    expect(classify([fail(1), fail(2), ...passes(3, 1), ...passes(3, 2)], 3).status).toBe('pass_carry')
  })

  it('T29: طالب في المرحلة الرابعة لم يجتز مادة واحدة ← ليس «ناجح بالتحميل» أبداً (بانتظار قرار اللجنة)', () => {
    const s = classify([fail(1), ...passes(3, 1), ...passes(4, 2)], 4)
    expect(s.status).not.toBe('pass_carry')
    expect(s.status).toBe('undecided')
    expect(s.finalFailed).toHaveLength(1)
  })

  it('المرحلة الرابعة: ثلاث مواد فأكثر أيضاً بانتظار قرار اللجنة (القرار المعلّق 1)', () => {
    expect(classify([fail(1), fail(1), fail(2), ...passes(2, 1), ...passes(3, 2)], 4).status).toBe('undecided')
  })

  it('المرحلة الرابعة قبل الدور الثاني ← مكمل', () => {
    expect(classify([fail(1, null), ...passes(3, 1), ...passes(4, 2)], 4).status).toBe('carry')
  })

  it('T30: طالب في المرحلة الرابعة اجتاز كل المواد ← ناجح', () => {
    expect(classify([...passes(4, 1), ...passes(4, 2)], 4).status).toBe('pass')
  })

  it('خصم الدور الثاني لا يغيّر حالة النجاح', () => {
    const results = [{ term: 1 as const, cw: 20, exam: 20, r2: 35 }, ...passes(3, 1)].map((s) =>
      computeRow(NORMAL, grade(s), { ...settings, second_round_deduction: 10 }),
    )
    expect(results[0].finalTotal).toBe(50)
    expect(summarizeStudent(results.map((_, i) => ({ name: `م${i}`, units: 2 })), results, settings, 'annual', 2).status).toBe('pass_r2')
  })
})

describe('CLAUDE.md القسم 6: التقريب ROUND_HALF_UP', () => {
  it('النسب لمنزلة عشرية واحدة، و0.05 تُقرَّب للأعلى رغم التمثيل الثنائي للأعداد', () => {
    expect(fmtPct(23 / 80)).toBe('28.8%') // 28.75
    expect(fmtPct(41 / 80)).toBe('51.3%') // 51.25
    expect(fmtPct(102 / 160)).toBe('63.8%') // 63.75
    expect(fmtPct(578 / 587)).toBe('98.5%')
    expect(fmtPct(1)).toBe('100.0%')
    expect(fmtPct(0)).toBe('0.0%')
    expect(fmtPct(null)).toBe('—')
  })
  it('كل نسبة ممكنة حتى 700 طالب تطابق الحساب بالأعداد الصحيحة', () => {
    const wrong: string[] = []
    for (let n = 1; n <= 700; n++)
      for (let k = 0; k <= n; k++) {
        // ⌊(k/n × 1000) + 0.5⌋ بالأعداد الصحيحة وحدها
        const tenths = Math.floor((2000 * k + n) / (2 * n))
        if (fmtPct(k / n) !== `${Math.floor(tenths / 10)}.${tenths % 10}%`) wrong.push(`${k}/${n}`)
      }
    expect(wrong).toEqual([])
  })
  it('المعدل لمنزلتين: 64.225 ← 64.23', () => {
    expect(round2(2569 / 40)).toBe(64.23)
    expect(round2(2599 / 40)).toBe(64.98)
    expect(roundHalfUp(59.995, 2)).toBe(60)
    expect(roundHalfUp(-2.5, 0)).toBe(-3)
    expect(fmtNum(2569 / 40)).toBe('64.23')
    expect(fmtNum(70)).toBe('70')
  })
})
