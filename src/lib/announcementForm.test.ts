import { describe, expect, it } from 'vitest'
import { alertsByDefault, announcementText, audienceOf, audienceText, blankForm, formOf, inputOf, scheduleSummary, stagesText, type AnnouncementForm } from './announcementForm'
import { parseExams } from './examText'
import { eyebrowOf, factsOf, relDay, textBlocks } from './portalText'
import type { Announcement, AnnouncementClass, ScheduleSession } from './types'

const NOW = new Date('2026-12-31T09:00:00Z')
const DEPTS = [{ id: 'ans', name: 'تقنيات التخدير' }, { id: 'rad', name: 'تقنيات الأشعة والسونار' }]
const CLASSES: AnnouncementClass[] = [
  { department_id: 'ans', stage: 3, shift: 'morning', accounts: 100, former: 0, missing: 5 },
  { department_id: 'ans', stage: 1, shift: 'evening', accounts: 40, former: 3, missing: 0 },
  { department_id: 'rad', stage: 3, shift: 'morning', accounts: 60, former: 0, missing: 60 },
  { department_id: 'rad', stage: 2, shift: 'morning', accounts: 0, former: 0, missing: 7 },
]
const EXAMS: ScheduleSession[] = [{ d: '2027-01-02', t: '09:00', rows: [{ dept: 'ans', stage: 3, name: 'باطنية' }] }, { d: '2027-01-04', t: '09:00', shift: 'evening', rows: [{ dept: 'ans', stage: 1, name: 'كيمياء' }] }]
const form = (o: Partial<AnnouncementForm> = {}): AnnouncementForm => ({ ...blankForm({ audience: 'students', department_id: null }), title: 'عنوان', ...o })
const ok = (f: AnnouncementForm, prev?: Announcement) => {
  const r = inputOf(f, prev ?? null, NOW)
  if ('errors' in r) throw new Error(r.errors.join('، '))
  return r.input
}
const errors = (f: AnnouncementForm) => {
  const r = inputOf(f, null, NOW)
  return 'errors' in r ? r.errors : []
}
const saved = (f: AnnouncementForm, o: Partial<Announcement> = {}): Announcement => ({ ...ok(f), id: 'a', created_by: null, created_by_name: null, created_at: '2026-12-30T00:00:00Z', updated_at: '2026-12-30T00:00:00Z', revision: 1, ...o }) as Announcement

describe('نموذج الإعلان', () => {
  it('إعلان عام للطلبة: بلا نهاية، ولكل المراحل، ومن وقته', () => {
    expect(ok(form({ body: ' نص ' }))).toEqual({ title: 'عنوان', body: 'نص', level: 'info', audience: 'students', department_id: null, pinned: false, kind: 'general', stages: null, shift: null, link_url: null, link_label: null, schedule: null, publish_at: null, expires_at: null })
    expect(ok(form({ stages: [3, 2], shift: 'morning', link_url: 'example.com/a', link_label: ' رابط ' }))).toMatchObject({ stages: [2, 3], shift: 'morning', link_url: 'https://example.com/a', link_label: 'رابط' })
    // إعلان الموظفين: بلا مراحل ولا نوع
    expect(ok(form({ audience: 'teachers', kind: 'exams', stages: [1], sessions: EXAMS }))).toMatchObject({ kind: 'general', stages: null, schedule: null })
  })

  it('الجدول: عنوانه من تاريخه ما لم يُكتب، ويختفي بعد آخر يوم، والمؤجل يبقيه', () => {
    const f = form({ kind: 'exams', title: '', sessions: [EXAMS[1], EXAMS[0], { d: '2027-01-09', t: null, rows: [] }] })
    expect(ok(f)).toMatchObject({ title: 'جدول الامتحانات: 2 – 4 كانون الثاني', kind: 'exams', expires_at: '2027-01-04T20:59:59.000Z' })
    expect(ok(f).schedule).toEqual(EXAMS)
    expect(ok({ ...f, title: 'امتحانات نصف السنة' }).title).toBe('امتحانات نصف السنة')
    expect(ok({ ...f, sessions: [{ ...EXAMS[0], off: true }] }).expires_at).toBeNull()
    expect(ok({ ...f, expires: 'date', expires_on: '2027-02-01' }).expires_at).toBe('2027-02-01T20:59:59.000Z')
    expect(ok({ ...f, expires: 'none' }).expires_at).toBeNull()
  })

  it('الموعد: تاريخه لازم، ووقته ومكانه اختياريان', () => {
    expect(errors(form({ kind: 'event' }))).toEqual(['حدد تاريخ الموعد'])
    expect(ok(form({ kind: 'event', event: { d: '2027-01-10', t: '', place: ' ' } }))).toMatchObject({ schedule: [{ d: '2027-01-10', t: null, place: null }], expires_at: '2027-01-10T20:59:59.000Z' })
  })

  it('ما لا يُنشر: بلا عنوان، أو صف ناقص، أو رابط غير صالح، أو وقت مضى', () => {
    expect(errors(form({ title: ' ' }))).toEqual(['اكتب عنوان الإعلان'])
    expect(errors(form({ kind: 'exams', sessions: [] }))).toEqual(['أضف إلى الجدول امتحاناً واحداً على الأقل'])
    expect(errors(form({ kind: 'exams', sessions: [{ d: '', rows: [{ dept: '', stage: 3, name: 'أحياء' }, { dept: 'ans', stage: 0, name: 'فيزياء' }] }] }))).toEqual(['حدد تاريخ كل يوم في الجدول', 'حدد القسم والمرحلة: أحياء، فيزياء'])
    expect(errors(form({ link_url: 'javascript:alert(1)' }))).toEqual(['الرابط غير صالح'])
    expect(errors(form({ link_url: 'رابط' }))).toEqual(['الرابط غير صالح'])
    expect(errors(form({ publish: 'later', publish_at: '2026-12-31T11:00' }))).toEqual(['وقت النشر مضى: اختر وقتاً لاحقاً أو «الآن»'])
    expect(ok(form({ publish: 'later', publish_at: '2026-12-31T20:00' })).publish_at).toBe('2026-12-31T17:00:00.000Z')
    expect(errors(form({ expires: 'date', expires_on: '2026-12-30' }))).toEqual(['تاريخ انتهاء العرض قبل وقت النشر'])
    expect(errors(form({ kind: 'exams', sessions: [{ d: '2026-12-01', rows: [{ dept: 'ans', stage: 1, name: 'س' }] }] }))).toEqual(['مضت مواعيد الجدول كلها: لن يظهر للطلبة'])
  })

  it('التعديل: ما حُفظ يعود كما كان، وإعلان نُشر في موعده يبقى تاريخه', () => {
    const a = saved(form({ kind: 'exams', title: 'جدول', sessions: EXAMS }))
    expect(formOf(a, NOW)).toMatchObject({ id: 'a', expires: 'auto', publish: 'now', title: 'جدول', sessions: EXAMS })
    expect(ok(formOf(a, NOW), a)).toMatchObject({ id: 'a', expires_at: a.expires_at, schedule: EXAMS })
    // العنوان الذي كُتب من التواريخ يتبعها حين تتغيّر، وما كتبه الناشر يبقى
    const auto = saved(form({ kind: 'exams', title: '', sessions: [EXAMS[0]] }))
    expect(auto.title).toBe('امتحانات السبت 2 كانون الثاني')
    expect(ok({ ...formOf(auto, NOW), sessions: [{ ...EXAMS[0], d: '2027-01-04' }] }, auto).title).toBe('امتحانات الاثنين 4 كانون الثاني')
    expect(ok({ ...formOf(a, NOW), sessions: [{ ...EXAMS[0], d: '2027-01-04' }] }, a).title).toBe('جدول')
    const past = saved(form(), { publish_at: '2026-12-30T10:00:00.000Z' })
    expect(ok(formOf(past, NOW), past).publish_at).toBe('2026-12-30T10:00:00.000Z')
    const later = saved(form({ publish: 'later', publish_at: '2027-01-01T08:00' }))
    expect(formOf(later, NOW)).toMatchObject({ publish: 'later', publish_at: '2027-01-01T08:00' })
    expect(formOf(saved(form({ expires: 'date', expires_on: '2027-03-01' })), NOW)).toMatchObject({ expires: 'date', expires_on: '2027-03-01' })
    // إعلان من قبل الإصدار 21
    expect(formOf({ ...saved(form()), kind: undefined, schedule: undefined, stages: undefined }, NOW)).toMatchObject({ kind: 'general', stages: [], shift: '' })
  })

  it('تغيّر موعد امتحان: يحمل موعده السابق، ويُنبَّه الطلبة ما لم يُلغَ التنبيه', () => {
    const a = saved(form({ kind: 'exams', title: 'جدول', sessions: EXAMS }))
    const f = formOf(a, NOW)
    const moved = { ...f, sessions: [{ ...EXAMS[0], d: '2027-01-03' }, EXAMS[1]] }
    expect(ok(moved, a)).toMatchObject({ revision: 2, schedule: [{ d: '2027-01-03', rows: [{ was: { d: '2027-01-02', t: '09:00' } }] }, {}] })
    expect(ok({ ...moved, alert: false }, a)).not.toHaveProperty('revision')
    expect(alertsByDefault(f, a)).toBe(false)
    expect(alertsByDefault({ ...f, title: 'عنوان آخر', body: 'نص' }, a)).toBe(false)
    expect(ok({ ...f, body: 'تعليمات', alert: true }, a).revision).toBe(2)
    expect(alertsByDefault({ ...f, sessions: [{ ...EXAMS[0], off: true }, EXAMS[1]] }, a)).toBe(true)
    expect(alertsByDefault({ ...f, level: 'urgent' }, a)).toBe(true)
    const e = saved(form({ kind: 'event', event: { d: '2027-01-10', t: '10:00', place: '' } }))
    expect(alertsByDefault({ ...formOf(e, NOW), event: { d: '2027-01-10', t: '11:00', place: '' } }, e)).toBe(true)
    // مجدول لم يُنشر بعد: لا أحد رآه ليُنبَّه، ولا موعد سابق يُذكر
    const hidden = saved(form({ kind: 'exams', title: 'ج', sessions: EXAMS, publish: 'later', publish_at: '2027-01-01T08:00' }))
    const edit = ok({ ...formOf(hidden, NOW), sessions: moved.sessions }, hidden)
    expect(edit).not.toHaveProperty('revision')
    expect(edit.schedule![0].rows![0].was).toBeUndefined()
  })
})

describe('من يصله، وكيف يُلخَّص', () => {
  it('عدد الطلبة: من لهم حساب في البوابة، ومن لا يصلهم', () => {
    // من لم يُسجَّل في السنة الحالية يصله العام وحده
    expect(audienceOf(form(), CLASSES)).toEqual({ reach: 203, missing: 72, former: 0, exams: null })
    expect(audienceOf(form({ department_id: 'ans', stages: [3] }), CLASSES)).toMatchObject({ reach: 100, missing: 5 })
    expect(audienceOf(form({ shift: 'evening' }), CLASSES)).toMatchObject({ reach: 40, missing: 0, former: 3 })
    // الجدول يصل إلى أقسامه كلها، وفيه امتحان لبعضهم
    expect(audienceOf(form({ kind: 'exams', stages: [1], sessions: [EXAMS[0]] }), CLASSES)).toEqual({ reach: 140, missing: 5, former: 3, exams: 100 })
  })

  it('وصف المستلمين والجدول', () => {
    expect([[], [2], [2, 3], [1, 2, 3]].map(stagesText)).toEqual(['كل المراحل', 'المرحلة الثانية', 'المرحلتان الثانية والثالثة', 'المراحل الأولى والثانية والثالثة'])
    expect(audienceText(ok(form({ stages: [2], shift: 'morning', department_id: 'rad' })), DEPTS)).toBe('الأشعة والسونار · المرحلة الثانية · الدراسة الصباحية')
    expect(audienceText(ok(form()), DEPTS)).toBe('كل الأقسام والمراحل')
    expect(audienceText(ok(form({ kind: 'exams', sessions: EXAMS })), DEPTS)).toBe('التخدير · المرحلتان الأولى والثالثة')
    expect(scheduleSummary(EXAMS)).toBe('امتحانان في يومين، من السبت 2 كانون الثاني إلى الاثنين 4 كانون الثاني')
    expect(scheduleSummary([EXAMS[0]])).toBe('امتحان واحد، السبت 2 كانون الثاني، 9:00 صباحاً')
    expect(scheduleSummary([{ ...EXAMS[0], off: true }])).toBe('امتحان واحد، السبت 2 كانون الثاني، 9:00 صباحاً، أُجّل إلى إشعار آخر')
  })

  it('النص الجاهز للنسخ يُقرأ جدولاً كما كان، ومعه رابط البوابة', () => {
    const text = announcementText({ ...ok(form({ kind: 'exams', title: 'امتحانات السبت', body: 'الحضور مبكراً', sessions: [EXAMS[0]] })) }, DEPTS, 'https://portal.example/')
    expect(text).toBe('امتحانات السبت\n\nالسبت 2/1/2027\nالساعة 9:00 صباحاً\n\nالمرحلة الثالثة\n• التخدير: باطنية\n\nالحضور مبكراً\n\nيرى كل طالب امتحانه في بوابة الطالب:\nhttps://portal.example/')
    expect(parseExams(text, DEPTS, '2026-12-31').sessions).toEqual([{ d: '2027-01-02', t: '09:00', rows: [{ dept: 'ans', stage: 3, name: 'باطنية' }] }])
    expect(announcementText(ok(form({ kind: 'event', title: 'ندوة', event: { d: '2027-01-10', t: '10:00', place: 'القاعة' }, link_url: 'https://a.example' })), DEPTS, null)).toBe('ندوة\n\nالأحد 10 كانون الثاني 2027، 10:00 صباحاً\nالمكان: القاعة\n\nhttps://a.example')
  })
})

describe('المعاينة تقول ما تقوله البوابة', () => {
  it('الموعد والعناوين والقوائم', () => {
    expect(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-07', '2027-01-20'].map((d) => relDay(d, '2026-12-31'))).toEqual(['اليوم', 'غداً', 'بعد غد', 'بعد 3 أيام', 'بعد أسبوع', null])
    expect(factsOf({ d: '2027-01-02', t: '09:00', place: 'قاعة 2' }, '2026-12-31')).toEqual([['الموعد', 'بعد غد'], ['السبت', '2 كانون الثاني'], ['الساعة', '9:00 صباحاً'], ['المكان', 'قاعة 2']])
    expect(textBlocks('المستمسكات المطلوبة\n• هوية\n• صورة\n\nمع التوفيق')).toEqual([{ kind: 'h', text: 'المستمسكات المطلوبة' }, { kind: 'ul', items: ['هوية', 'صورة'] }, { kind: 'p', text: 'مع التوفيق' }])
    expect([eyebrowOf('urgent', true), eyebrowOf('important', false), eyebrowOf('info', false), eyebrowOf('info', true)]).toEqual(['إعلان عاجل', 'إعلان مهم', 'إعلان جديد', 'تعديل على إعلان'])
  })
})
