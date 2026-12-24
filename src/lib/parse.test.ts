import { describe, expect, it } from 'vitest'
import { arabicPattern, cleanName, normalizeArabic, parseClipboardGrid, parseGender, parseGradeInput, parseNameList, parsePlanRows, parseStudentRows, splitDuplicates } from './parse'

describe('parseNameList', () => {
  it('keeps the pasted order and cleans spaces', () => {
    expect(parseNameList('  زينب  علي حسين \n\nاحمد   كريم جواد\r\n')).toEqual(['زينب علي حسين', 'احمد كريم جواد'])
  })
  it('accepts two columns copied from Excel (sequence + name)', () => {
    expect(parseNameList('1\tاحمد كريم جواد سعد\n2\tعلي حسن كاظم جاسم')).toEqual(['احمد كريم جواد سعد', 'علي حسن كاظم جاسم'])
  })
  it('strips leading numbering in Latin or Arabic digits', () => {
    expect(parseNameList('١- مريم سعد كاظم\n12. علي كريم جواد\n3) نور هادي')).toEqual(['مريم سعد كاظم', 'علي كريم جواد', 'نور هادي'])
  })
  it('ignores header rows and rows without letters', () => {
    expect(parseNameList('ت\tاسم الطالب\n1\t\n\t\n2\tعلي حسن')).toEqual(['علي حسن'])
  })
})

describe('parseStudentRows', () => {
  it('يقرأ الجنس والرقم الجامعي مع الاسم بأي ترتيب للأعمدة', () => {
    expect(parseStudentRows('ت\tاسم الطالب\tالجنس\tالرقم الجامعي\n1\tأحمد كريم جواد\tذكر\t٢٠٢٥٠٠٠١\n2\tزينب علي\tأنثى\t\n20250003\tنور هادي\tانثى')).toEqual([
      { name: 'أحمد كريم جواد', gender: 'male', student_no: '20250001' },
      { name: 'زينب علي', gender: 'female', student_no: null },
      { name: 'نور هادي', gender: 'female', student_no: '20250003' },
    ])
  })
  it('عمود الأسماء وحده: لا يُستنتج جنس ولا رقم', () => {
    expect(parseStudentRows('أحمد كريم')).toEqual([{ name: 'أحمد كريم', gender: null, student_no: null }])
    // التسلسل ليس رقماً جامعياً
    expect(parseStudentRows('120\tأحمد كريم')[0].student_no).toBeNull()
  })
  it('T20: «أنثى» بترميزين مختلفين أنثى في الحالتين', () => {
    expect(['أنثى'.normalize('NFC'), 'أنثى'.normalize('NFD'), 'انثى', 'أنثي'].map(parseGender)).toEqual(['female', 'female', 'female', 'female'])
    expect(['ذكر', 'Male', 'علي'].map(parseGender)).toEqual(['male', 'male', null])
    expect(cleanName('أحمد  علي '.normalize('NFD'))).toBe('أحمد علي'.normalize('NFC'))
  })
})

describe('arabicPattern: البحث عن الأسماء', () => {
  const find = (q: string, name: string) => new RegExp(arabicPattern(q), 'i').test(name)
  it('يجد الاسم مهما كُتبت الهمزة والتاء المربوطة والألف المقصورة والمسافات', () => {
    for (const [q, name] of [
      ['احمد', 'أحمد كريم'],
      ['أحمد', 'علي احمد'],
      ['ابراهيم', 'إبراهيم حسن'],
      ['فاطمه', 'فاطمة علي'],
      ['مصطفي', 'مصطفى جاسم'],
      ['عبدالله', 'كرار عبد الله'],
      ['عبد الله', 'عبدالله كرار'],
      ['علي حسن', 'علي  حسن كاظم'],
      ['احمد', 'أحمد كريم'.normalize('NFD')],
      ['Ali', 'ali hassan'],
    ])
      expect(find(q, name), `${q} ← ${name}`).toBe(true)
  })
  it('لا يخلط بين أسماء مختلفة، ولا يتأثر برموز خاصة في الطلب', () => {
    expect(find('احمد', 'محمد علي')).toBe(false)
    expect(find('علي', 'عباس')).toBe(false)
    expect(find('علي (كاظم)', 'علي كاظم')).toBe(true)
    expect(arabicPattern(' .*+()[]"\\ ')).toBe('')
  })
})

describe('splitDuplicates', () => {
  it('detects duplicates despite hamza/taa marbuta differences', () => {
    const r = splitDuplicates(
      ['أحمد علي', 'فاطمة حسن', 'فاطمه حسن', 'زيد'].map((name) => ({ name })),
      ['احمد علي'],
    )
    expect(r.fresh.map((x) => x.name)).toEqual(['فاطمة حسن', 'زيد'])
    expect(r.dup.map((x) => x.name)).toEqual(['أحمد علي', 'فاطمه حسن'])
  })
  it('normalizes Arabic', () => {
    expect(normalizeArabic('إسراء  مُحسّن')).toBe('اسراء محسن')
  })
})

describe('parseGradeInput', () => {
  it('parses numbers including Arabic-Indic digits and decimal comma', () => {
    expect(parseGradeInput('17', 25)).toEqual({ kind: 'number', value: 17 })
    expect(parseGradeInput('١٧٫٤', 25)).toEqual({ kind: 'number', value: 17 })
    expect(parseGradeInput('12,75', 25)).toEqual({ kind: 'number', value: 13 })
  })
  it('T31: الدرجة تُجبر لأقرب عدد صحيح عند الإدخال، ولا تتجاوز الحد', () => {
    const v = (t: string, max = 40) => parseGradeInput(t, max)
    expect(['19.5', '19.4', '0.5', '39.99', '19.49'].map((t) => (v(t) as { value: number }).value)).toEqual([20, 19, 1, 40, 19])
    expect(v('40.2').kind).toBe('error')
    expect(v('22.5', 22.5)).toEqual({ kind: 'number', value: 22 })
  })
  it('rejects values above the maximum and non-numbers', () => {
    expect(parseGradeInput('26', 25).kind).toBe('error')
    expect(parseGradeInput('abc', 25).kind).toBe('error')
    expect(parseGradeInput('-3', 25).kind).toBe('error')
  })
  it('recognizes special codes', () => {
    expect(parseGradeInput('غ', 25)).toEqual({ kind: 'special', code: 'absent' })
    expect(parseGradeInput('غائب', 25)).toEqual({ kind: 'special', code: 'absent' })
    expect(parseGradeInput('ح', 25)).toEqual({ kind: 'special', code: 'banned' })
    expect(parseGradeInput('مؤجل', 25)).toEqual({ kind: 'special', code: 'postponed' })
  })
  it('treats blanks as empty', () => {
    expect(parseGradeInput('  ', 25)).toEqual({ kind: 'empty' })
  })
})

describe('parseClipboardGrid', () => {
  it('splits Excel clipboard data into rows and cells', () => {
    expect(parseClipboardGrid('17\t13\r\n11\t9\r\n')).toEqual([
      ['17', '13'],
      ['11', '9'],
    ])
  })
})

describe('parsePlanRows', () => {
  it('reads rows copied from the study-plan table in Word', () => {
    const text = [
      'ت\tاسم المادة\tLecture name\tنوعها\tلغة التدريس\tن\tع\tالمجموع\tعدد الوحدات',
      '1\tعلم التغذية 1\tNutrition 1\tتخصصية / اساسية\tEnglish\t2\t4\t6\t4',
      '3\tعلم الدوائيات 1\tPharmacology 1\tتخصصية / مساعدة\tEnglish\t2\t2\t4\t3',
      '7\tجرائم نظام البعث في العراق\tCrimes of The Baath Regime in Iraq\tعامة\tالعربية\t2\t-\t2\t2',
      '\t\t\t\t\t14\t20\t34\t24',
    ].join('\n')
    expect(parsePlanRows(text)).toEqual([
      { name: 'علم التغذية 1', name_en: 'Nutrition 1', category: 'تخصصية / اساسية', language: 'English', theory_hours: 2, practical_hours: 4, units: 4, ministerial: false },
      { name: 'علم الدوائيات 1', name_en: 'Pharmacology 1', category: 'تخصصية / مساعدة', language: 'English', theory_hours: 2, practical_hours: 2, units: 3, ministerial: false },
      { name: 'جرائم نظام البعث في العراق', name_en: 'Crimes of The Baath Regime in Iraq', category: 'عامة', language: 'العربية', theory_hours: 2, practical_hours: 0, units: 2, ministerial: false },
    ])
  })
})
