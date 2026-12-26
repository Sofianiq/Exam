import { describe, expect, it } from 'vitest'
import plans from '../data/plans.json'
import { slipFit, type FitCourse } from './slipLayout'

type Row = [number, number, string, string | null, ...unknown[]]
const PLANS = plans as unknown as Record<string, Row[]>
const term = (dept: string, stage: number, t: number): FitCourse[] =>
  PLANS[dept].filter((x) => x[0] === stage && x[1] === t).map((x) => ({ name: x[2], en: x[3] ?? undefined, under: '3 وحدات · ناجح (د2)' }))
const many = (n: number, over: Partial<FitCourse> = {}): FitCourse[] => Array.from({ length: n }, (_, i) => ({ name: `مادة دراسية ${i + 1}`, en: `Course ${i + 1}`, under: '3 وحدات · ناجح', ...over }))

describe('قياسات نتيجة الطالب المطبوعة', () => {
  it('كل صفوف الخطط الدراسية: خط مقروء، والاسمان بالعربية والإنكليزية', () => {
    for (const dept of Object.keys(PLANS))
      for (const stage of [1, 2, 3, 4])
        for (const cols of [[term(dept, stage, 1), term(dept, stage, 2)], [term(dept, stage, 1)], [term(dept, stage, 2)]]) {
          const fit = slipFit(cols)
          expect(fit.sizes.map((c) => c.length)).toEqual(cols.map((c) => c.length))
          expect(fit.font, `${dept} ${stage}`).toBeGreaterThanOrEqual(8.4)
          // العرض هنا تقدير أوسع من الحقيقة؛ وبالخط نفسه لا ينزل أطول اسم في الخطط عن 8.8
          expect(Math.min(...fit.sizes.flat().map((x) => x.name))).toBeGreaterThanOrEqual(6.2)
        }
  })

  it('كلما زادت المواد صغر الخط، والملاحظات تُخصم من المكان', () => {
    const fits = [5, 8, 10, 12].map((n) => slipFit([many(n), many(n)]))
    const fonts = fits.map((x) => x.font)
    expect([...fonts].sort((a, b) => b - a)).toEqual(fonts)
    expect(fonts[0]).toBe(12.4)
    // ما يتجاوز عدد أي خطة دراسية (بيانات النظام السابق): الوحدات بجانب التقدير بدل أن يصغر الخط
    expect(fits.some((x) => x.inline)).toBe(false)
    expect(slipFit([many(16), many(13)])).toMatchObject({ inline: true, bilingual: false })
    const [free, tight] = [slipFit([many(9), many(9)]), slipFit([many(9), many(9)], 4)]
    expect(tight.font < free.font || tight.inline || !tight.bilingual).toBe(true)
  })

  it('اسم المادة يأخذ ما بقي في صفه هو، لا ما يتركه أعرض تقدير في العمود', () => {
    const long = { name: 'فحوصات شعاعية خاصة للجهاز الهضمي والعظام والأوعية', under: '4 وحدات · ناجح' }
    const wide = { name: 'اللغة العربية', under: 'وحدة واحدة · ناجح (الدور الثاني)' }
    const size = (rows: FitCourse[]) => slipFit([rows, rows]).sizes[0][0].name
    expect(size([long, wide])).toBe(size([long, { ...wide, under: long.under }]))
    expect(size([{ ...long, under: wide.under }, wide])).toBeLessThan(size([long, wide]))
  })

  it('الإنكليزية لكل المواد أو لا شيء منها', () => {
    expect(slipFit([many(6), many(6)]).bilingual).toBe(true)
    expect(slipFit([many(6), [...many(5), { name: 'مادة بلا ترجمة', under: '' }]]).bilingual).toBe(false)
    // ولا تُصغَّر المواد كثيراً من أجلها
    expect(slipFit([many(15), many(15)]).bilingual).toBe(false)
  })

  it('بلا مواد', () => {
    expect(slipFit([])).toMatchObject({ bilingual: false, sizes: [] })
    expect(slipFit([[]]).sizes).toEqual([[]])
  })
})
