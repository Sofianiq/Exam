import { describe, expect, it } from 'vitest'
import { FONT, fitText, keepNumber, lineCount, textWidth } from './textFit'

describe('مقاس خط يتسع به النص في خليته', () => {
  it('النص القصير بأكبر مقاس، والطويل يصغر حتى تتسع له الأسطر، ولا ينزل عن الحد الأدنى', () => {
    expect(fitText('فيزياء', 30, 2, 11)).toBe(11)
    const long = 'حقوق الإنسان والديمقراطية وجرائم نظام البعث في العراق'
    const [two, four] = [fitText(long, 24, 2, 11), fitText(long, 24, 4, 11)]
    expect(two).toBeLessThan(four)
    expect(two).toBeGreaterThanOrEqual(5.5)
    expect(fitText(long.repeat(9), 10, 1, 11)).toBe(5.5)
  })

  it('لا كلمة أعرض من الخلية: الكلمة العريضة الحروف تصغر أكثر من مثلها طولاً', () => {
    const [narrow, wide] = ['الادارات', 'مصطلحات'].map((w) => fitText(w, 14, 3, 12))
    expect(wide).toBeLessThan(narrow)
    expect(textWidth('مصطلحات', FONT.plexBold) * wide * (25.4 / 72)).toBeLessThanOrEqual(14)
  })

  it('المسافة غير القابلة للكسر تُبقي الرقم مع كلمته', () => {
    // «العربية 1» وحدة واحدة: لا تتسع في عرض يكفي «العربية» وحدها
    expect(fitText('اللغة العربية\u00a01', 12, 2, 12)).toBeLessThan(fitText('اللغة العربية 1', 12, 3, 12))
    expect(keepNumber('اسس اجهزة التخدير 2')).toBe('اسس اجهزة التخدير\u00a02')
    expect(keepNumber('Medical Terminology (2)', 3)).toBe('Medical Terminology\u00a0(2)')
    expect(keepNumber('Medical Terminology (2)')).toBe('Medical Terminology (2)')
    expect(keepNumber('فيزياء عامة')).toBe('فيزياء عامة')
  })

  it('عدد أسطر الملاحظة كما يكسرها المتصفح: كلمة كاملة تنزل إن لم تتسع، لا قسمة العرض الكلي', () => {
    const word = 'التخدير'
    const one = textWidth(word, FONT.markaziBold) * 10 * (25.4 / 72) * 1.03
    expect(lineCount(word, one + 0.1, 10, FONT.markaziBold)).toBe(1)
    // ثلاث كلمات في عرض كلمة ونصف: مجموعها سطران بالقسمة، وثلاثة أسطر فعلاً
    expect(lineCount([word, word, word].join(' '), one * 1.5, 10, FONT.markaziBold)).toBe(3)
    expect(lineCount([word, word, word].join(' '), one * 4, 10, FONT.markaziBold)).toBe(1)
  })
})
