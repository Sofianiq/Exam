import { beforeEach, describe, expect, it } from 'vitest'
import { buildKeptPlan, keptRows, linkKey, sameStageOf, type SubjectLinks } from '../app/kept'
import { buildPromotionPlan, promotionRows } from '../app/promotion'
import { DemoBackend } from './demoBackend'
import { DEMO_PASSWORD } from './demoSeed'

// يتحقق أن الوضع التجريبي يطبق نفس قواعد قاعدة البيانات
let b: DemoBackend
beforeEach(() => {
  b = new DemoBackend()
  b.resetDemo()
})
const login = (u: string) => b.signIn(u, DEMO_PASSWORD)

async function teacherSubject() {
  const me = await login('rad01')
  const subjects = await b.listSubjects({ year_id: 'y-2026', teacher_id: me.id })
  const draft = subjects.find((s) => s.status === 'draft' && s.term === 2)!
  const students = await b.listStudents(draft)
  return { me, draft, students }
}

describe('DemoBackend', () => {
  it('rejects wrong passwords', async () => {
    await expect(b.signIn('rad01', 'wrong')).rejects.toThrow(/غير صحيحة/)
  })

  it('shows teachers only their own subjects', async () => {
    const me = await login('rad01')
    const all = await b.listSubjects({ year_id: 'y-2026' })
    expect(all.length).toBeGreaterThan(0)
    expect(all.every((s) => s.teacher_ids.includes(me.id))).toBe(true)
  })

  it('saves grades, validates maxima and records the audit log', async () => {
    const { draft, students } = await teacherSubject()
    await b.saveGrades(draft.id, [{ student_id: students[0].id, cw_theory: 20, cw_practical: 12, final_practical: 20, final_theory: 30, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null }])
    const g = await b.getGrades([draft.id])
    expect(g).toHaveLength(1)
    // التدريسي يُدخل السعي فقط: تُهمل درجات الامتحان النهائي في طلبه
    expect(g[0]).toMatchObject({ cw_theory: 20, cw_practical: 12, final_practical: null, final_theory: null })
    await expect(
      b.saveGrades(draft.id, [{ student_id: students[1].id, cw_theory: 26, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null }]),
    ).rejects.toThrow(/بين 0 و 25/)
    await login('admin')
    const log = await b.listAudit({ action_prefix: 'grade.' })
    expect(log[0].action).toBe('grade.create')
  })

  it('سجل العمليات يبقى كاملاً وبلا حقول فارغة: ما مُسح تبقى قيمته السابقة، والصفر درجة', async () => {
    await login('admin')
    const [s] = (await b.listSubjects({ year_id: 'y-2026' })).filter((x) => x.status === 'draft' && x.cw_practical_max > 0 && x.department_id === 'd-ans')
    const [st] = (await b.listStudents(s)).filter((x) => x.status === 'active')
    await b.saveGrades(s.id, [{ student_id: st.id, cw_theory: 21, cw_practical: 0 }])
    await b.saveGrades(s.id, [{ student_id: st.id, cw_theory: null }])
    const [cleared, entered] = await b.listAudit({ action_prefix: 'grade.', limit: 2 })
    expect(entered.details).toMatchObject({ student_id: st.id, new: { cw_theory: 21, cw_practical: 0 } })
    expect([cleared.details!.old, cleared.details!.new]).toEqual([{ cw_theory: 21, cw_practical: 0 }, { cw_practical: 0 }])
    expect(JSON.stringify((await b.listAudit({ limit: 5000 })).filter((a) => a.id > entered.id - 1).map((a) => a.details))).not.toContain('null')
    // آخر نسخة احتياطية: عملية واحدة باسمها كاملاً
    await b.exportSnapshot()
    expect((await b.listAudit({ action: 'backup.export', limit: 1 })).map((a) => a.action)).toEqual(['backup.export'])
    expect(await b.listAudit({ action: 'backup' })).toEqual([])
  })

  it('enforces the entry lock for teachers but not for the assistant dean', async () => {
    const { draft, students } = await teacherSubject()
    await expect(b.setEntryOpen(false)).rejects.toThrow(/الإدارة العليا/)
    await login('vice')
    await b.setEntryOpen(false)
    await login('rad01')
    const row = { student_id: students[0].id, cw_theory: 10, cw_practical: null, final_practical: null, final_theory: null, special: null, note: null, r2_final_practical: null, r2_final_theory: null, r2_special: null }
    await expect(b.saveGrades(draft.id, [row])).rejects.toThrow(/مغلق/)
    await login('vice')
    await expect(b.saveGrades(draft.id, [row])).resolves.toBeTruthy()
  })

  it('runs the coursework workflow: the teacher submits, it locks, only the system admin reopens, the committee approves', async () => {
    const { draft, students } = await teacherSubject()
    const row = { student_id: students[0].id, cw_theory: 10 }
    await b.saveGrades(draft.id, [row])
    await expect(b.setSubjectStatus(draft.id, 'submitted')).rejects.toThrow(/أعضاء اللجنة/)
    await b.setCourseworkStatus(draft.id, 'submitted')
    await expect(b.saveGrades(draft.id, [{ ...row, cw_theory: 11 }])).rejects.toThrow(/مدير النظام/)
    await expect(b.setCourseworkStatus(draft.id, 'approved')).rejects.toThrow(/اللجنة/)
    for (const u of ['committee', 'dean', 'rad.head']) {
      await login(u)
      await expect(b.setCourseworkStatus(draft.id, 'returned', 'x')).rejects.toThrow(/مدير النظام/)
    }
    await login('admin')
    await expect(b.setCourseworkStatus(draft.id, 'returned')).rejects.toThrow(/ملاحظة/)
    await b.setCourseworkStatus(draft.id, 'returned', 'راجع السعي')
    await login('rad01')
    expect((await b.getSubject(draft.id))!).toMatchObject({ cw_status: 'returned', cw_note: 'راجع السعي' })
    await b.saveGrades(draft.id, [{ ...row, cw_theory: 11 }])
    await b.setCourseworkStatus(draft.id, 'submitted')
    await login('committee')
    await b.setCourseworkStatus(draft.id, 'approved')
    await login('rad01')
    await expect(b.saveGrades(draft.id, [{ ...row, cw_theory: 12 }])).rejects.toThrow(/معتمد/)
    await login('admin')
    const log = await b.listAudit({ action_prefix: 'subject.cw_' })
    expect(log.map((x) => x.action).sort()).toEqual(['subject.cw_approved', 'subject.cw_returned', 'subject.cw_submitted', 'subject.cw_submitted'])
  })

  it('runs the final-list workflow: the head enters the final exam and submits, the committee returns and approves', async () => {
    const { draft, students } = await teacherSubject()
    await login('rad.head')
    const row = { student_id: students[0].id, final_practical: 20, final_theory: 30 }
    await b.saveGrades(draft.id, [row])
    await b.setSubjectStatus(draft.id, 'submitted')
    await expect(b.saveGrades(draft.id, [{ ...row, final_theory: 31 }])).rejects.toThrow(/مرسلة/)
    await login('committee')
    await expect(b.setSubjectStatus(draft.id, 'returned')).rejects.toThrow(/ملاحظة/)
    await b.setSubjectStatus(draft.id, 'returned', 'راجع الدرجات')
    await login('rad.head')
    await b.saveGrades(draft.id, [{ ...row, final_theory: 31 }])
    await b.setSubjectStatus(draft.id, 'submitted')
    await login('committee')
    await b.setSubjectStatus(draft.id, 'approved')
    // اعتماد القائمة النهائية اعتماد لسعيها
    expect((await b.getSubject(draft.id))!.cw_status).toBe('approved')
    await login('dean')
    await expect(b.saveGrades(draft.id, [{ student_id: students[0].id, cw_theory: 11 }])).rejects.toThrow(/سبب/)
    await expect(b.saveGrades(draft.id, [{ student_id: students[0].id, cw_theory: 11 }], 'تصحيح')).resolves.toBeTruthy()
  })

  it('hides the final exam from teachers and keeps the fields entered by others', async () => {
    const { draft, students } = await teacherSubject()
    await login('rad.head')
    await b.saveGrades(draft.id, [{ student_id: students[0].id, final_practical: 20, final_theory: 30 }])
    await login('rad01')
    // التدريسي يسجّل الغياب والملاحظة مع السعي، ولا يُقبل منه الامتحان النهائي
    await b.saveGrades(draft.id, [{ student_id: students[0].id, cw_theory: 20, cw_practical: 12, final_theory: 0, special: 'absent', note: 'غائب عن الامتحان' }])
    const [g] = await b.getGrades([draft.id])
    expect(g).toMatchObject({ cw_theory: 20, cw_practical: 12, final_practical: null, final_theory: null, special: 'absent', note: 'غائب عن الامتحان' })
    const p = (await b.listProgress('y-2026')).find((x) => x.subject_id === draft.id)!
    expect(p.n_complete + p.n_pass + p.n_fail).toBe(0)
    await login('rad.head')
    const [h] = await b.getGrades([draft.id])
    expect(h).toMatchObject({ cw_theory: 20, cw_practical: 12, final_practical: 20, final_theory: 30, special: 'absent' })
    expect((await b.listProgress('y-2026')).find((x) => x.subject_id === draft.id)!.n_cw_complete).toBe(1)
    await expect(b.saveGrades(draft.id, [{ student_id: students[0].id, r2_final_theory: 30 }])).rejects.toThrow(/اعتماد نتائج الدور الأول/)
  })

  it('the teacher records special cases with the coursework; they lock with it once submitted', async () => {
    const { draft, students } = await teacherSubject()
    await b.saveGrades(draft.id, [{ student_id: students[1].id, special: 'banned', note: 'غياب متكرر' }])
    await b.setCourseworkStatus(draft.id, 'submitted')
    await expect(b.saveGrades(draft.id, [{ student_id: students[1].id, special: null }])).rejects.toThrow(/مرفوع/)
    await login('rad.head')
    // أعضاء اللجنة يعدّلون الحالة الخاصة بقواعد القائمة النهائية
    await expect(b.saveGrades(draft.id, [{ student_id: students[1].id, special: 'postponed' }])).resolves.toBeTruthy()
  })

  it('the exam committee enters the final exam like the assistant dean (even after closing) and approves directly, never the coursework', async () => {
    const { draft, students } = await teacherSubject()
    await login('vice')
    await b.setEntryOpen(false)
    await login('committee')
    await b.saveGrades(draft.id, [{ student_id: students[0].id, final_practical: 20, final_theory: 30 }])
    await expect(b.saveGrades(draft.id, [{ student_id: students[0].id, cw_theory: 20 }])).rejects.toThrow(/التدريسي/)
    await b.setSubjectStatus(draft.id, 'approved')
    expect((await b.getSubject(draft.id))!.status).toBe('approved')
    await expect(b.setSubjectStatus(draft.id, 'returned', 'x')).rejects.toThrow(/الإدارة العليا/)
  })

  it('publishes coursework once one subject is approved, never the mark of unapproved coursework', async () => {
    const { draft, students } = await teacherSubject()
    await login('admin')
    const k = { year_id: draft.year_id, department_id: draft.department_id, stage: draft.stage, shift: draft.shift }
    const subs = (await b.listSubjects({ ...k, term: draft.term })).filter((x) => x.coursework_max > 0)
    expect(subs.every((x) => x.cw_status !== 'approved')).toBe(true)
    const snap = (cw: number | null) => [{ student_id: students[0].id, data: { v: 1 as const, subjects: [{ name: draft.name, units: 3, cw, max: 40 }] } }]
    const pub = (cw: number | null) => b.portalPublish({ ...k, term: draft.term, kind: 'coursework', snapshots: snap(cw) })
    await expect(pub(null)).rejects.toThrow(/لم تعتمد اللجنة/)
    const other = subs.find((x) => x.id !== draft.id)!
    await b.setCourseworkStatus(other.id, 'approved')
    const ov = await b.portalOverview(k.year_id)
    const c = ov.changes.find((x) => x.department_id === k.department_id && x.stage === k.stage && x.shift === k.shift && x.term === draft.term)!
    expect([c.cw_approved, c.cw_subjects]).toEqual([1, subs.length])
    // السعي غير المعتمد يُنشر بلا درجة فقط
    await expect(pub(25)).rejects.toThrow(/لم تعتمده/)
    await expect(pub(null)).resolves.toEqual({ students: 1 })
  })

  it('lets heads add students in paste order and skips duplicates', async () => {
    await login('rad.head')
    const k = { year_id: 'y-2026', department_id: 'd-rad', stage: 1, shift: 'morning' as const }
    const r = await b.addStudents(k, ['زيد علي', 'سارة كريم', 'زيد علي'])
    expect(r).toEqual({ added: 2, skipped: ['زيد علي'] })
    expect((await b.listStudents(k)).map((s) => [s.seq, s.full_name])).toEqual([
      [1, 'زيد علي'],
      [2, 'سارة كريم'],
    ])
    await expect(b.addStudents({ ...k, department_id: 'd-ans' }, ['x y'])).rejects.toThrow(/صلاحية/)
  })

  it('lets heads create teacher accounts only in their department', async () => {
    await login('rad.head')
    const id = await b.createAccount({ username: 'rad99', password: 'abcdef12', full_name: 'تدريسي جديد', role: 'teacher', department_id: 'd-ans' })
    const p = (await b.listProfiles()).find((x) => x.id === id)!
    expect(p.department_id).toBe('d-rad')
    expect(p.must_change_password).toBe(true)
    await expect(b.createAccount({ username: 'rad98', password: 'abcdef12', full_name: 'مقرر', role: 'head', department_id: 'd-rad' })).rejects.toThrow(/صلاحية/)
    await b.signOut()
    await expect(b.signIn('rad99', 'abcdef12')).resolves.toMatchObject({ username: 'rad99' })
  })

  it('computes progress per subject', async () => {
    await login('admin')
    const prog = await b.listProgress('y-2026')
    const approved = prog.filter((p) => p.status === 'approved')
    expect(approved.length).toBeGreaterThan(0)
    expect(approved.every((p) => p.n_complete === p.n_students)).toBe(true)
  })

  it('enforces second-round rules', async () => {
    await login('cht.head')
    const subs = await b.listSubjects({ year_id: 'y-2026', department_id: 'd-cht', stage: 2, term: 1 })
    const settings = await b.getSettings()
    const { computeRow } = await import('../lib/calc')
    const grades = await b.getGrades(subs.map((x) => x.id))
    const gradeOf = (sub: string, st: string) => grades.find((g) => g.subject_id === sub && g.student_id === st)
    const students = await b.listStudents(subs[0])
    const failing = (x: (typeof subs)[number]) => students.find((st) => computeRow(x, gradeOf(x.id, st.id), settings).needsR2 && !grades.some((g) => g.student_id === st.id && g.special === 'absent'))
    const draftR2 = subs.find((x) => x.status === 'approved' && x.r2_status === 'draft' && failing(x))!
    const byStudent = new Map(students.map((st) => [st.id, gradeOf(draftR2.id, st.id)!]))
    const passer = students.find((st) => computeRow(draftR2, byStudent.get(st.id), settings).passed === true)!
    const failer = failing(draftR2)!
    const row = (id: string, extra: object) => ({ ...byStudent.get(id)!, student_id: id, ...extra })
    await expect(b.saveGrades(draftR2.id, [row(passer.id, { r2_final_theory: 20 })])).rejects.toThrow(/ناجح في الدور الأول/)
    await expect(b.saveGrades(draftR2.id, [row(failer.id, { cw_theory: 0 })])).rejects.toThrow(/معتمد/)
    await expect(b.saveGrades(draftR2.id, [row(failer.id, { r2_special: 'absent' })])).resolves.toBeTruthy()
    await b.setSubjectStatus(draftR2.id, 'submitted', null, 2)
    await expect(b.saveGrades(draftR2.id, [row(failer.id, { r2_special: null })])).rejects.toThrow(/الدور الثاني مرسلة/)
  })

  it('ships the CHT study plan and lets heads edit only their department', async () => {
    await login('cht.head')
    const plan = await b.listCurriculum('d-cht')
    expect(plan).toHaveLength(56)
    expect(plan.filter((c) => c.stage === 2 && c.term === 1).reduce((a, c) => a + c.units, 0)).toBe(24)
    await b.saveCurriculum({ department_id: 'd-cht', stage: 3, term: 1, sort: 1, name: 'مادة جديدة', name_en: null, category: null, language: null, theory_hours: 2, practical_hours: 2, units: 3, ministerial: true })
    await expect(
      b.saveCurriculum({ department_id: 'd-rad', stage: 1, term: 1, sort: 1, name: 'x', name_en: null, category: null, language: null, theory_hours: 1, practical_hours: 0, units: 1, ministerial: false }),
    ).rejects.toThrow(/صلاحية/)
  })

  it('ships the study plans of the four departments with official unit totals', async () => {
    await login('dean')
    const total = (await Promise.all(['d-ans', 'd-rad', 'd-den', 'd-cht'].map((d) => b.listCurriculum(d)))).map((x) => x.length)
    expect(total).toEqual([56, 55, 51, 56])
    const den = await b.listCurriculum('d-den')
    expect(den.filter((c) => c.stage === 4 && c.term === 2).reduce((a, c) => a + c.units, 0)).toBe(26)
  })

  it('hides all grades from teachers while entry is closed', async () => {
    const me = await login('rad01')
    const mine = await b.listSubjects({ year_id: 'y-2026', teacher_id: me.id })
    const withGrades = mine.find((s) => s.status === 'approved')!
    expect((await b.getGrades([withGrades.id])).length).toBeGreaterThan(0)
    await login('vice')
    await b.setEntryOpen(false)
    await login('rad01')
    expect(await b.getGrades([withGrades.id])).toHaveLength(0)
    expect((await b.listProgress('y-2026')).every((p) => p.n_complete === 0)).toBe(true)
    await login('rad.head')
    expect((await b.getGrades([withGrades.id])).length).toBeGreaterThan(0)
    await login('admin')
    await b.updateSettings({ hide_grades_when_closed: false })
    await login('rad01')
    expect((await b.getGrades([withGrades.id])).length).toBeGreaterThan(0)
  })

  it('publishes announcements to the right audience', async () => {
    await login('dean')
    await b.saveAnnouncement({ title: 'عام', body: '', level: 'urgent', department_id: null, audience: 'all', pinned: false, expires_at: null })
    await login('cht.head')
    await expect(b.saveAnnouncement({ title: 'للكلية', body: '', level: 'info', department_id: null, audience: 'all', pinned: false, expires_at: null })).rejects.toThrow(/صلاحية/)
    await b.saveAnnouncement({ title: 'لقسم صحة المجتمع', body: '', level: 'info', department_id: 'd-cht', audience: 'teachers', pinned: false, expires_at: null })
    await login('ans01')
    const titles = (await b.listAnnouncements()).map((a) => a.title)
    expect(titles).toContain('عام')
    expect(titles).not.toContain('لقسم صحة المجتمع')
    await expect(b.deleteAnnouncement((await b.listAnnouncements())[0].id)).rejects.toThrow(/صلاحية/)
    // تدريسي الأشعة المرتبط بقسم صحة المجتمع تصله إعلانات القسم
    await login('rad01')
    expect((await b.listAnnouncements()).map((a) => a.title)).toContain('لقسم صحة المجتمع')
  })

  it('إعلانات الطلبة: الجدول لقسم من ينشره، والمجدول لا يظهر قبل وقته، والتعديل المنبَّه إليه يعيد العدّ', async () => {
    const base = { body: '', level: 'info' as const, pinned: false, expires_at: null, audience: 'students' as const }
    const exams = (dept: string) => [{ d: '2027-01-02', t: '09:00', rows: [{ dept, stage: 1, name: '  كيمياء  عامة ' }, { dept, stage: 1, name: ' ' }] }]
    await login('cht.head')
    await expect(b.saveAnnouncement({ ...base, title: 'جدول', kind: 'exams', department_id: 'd-cht', schedule: exams('d-ans') })).rejects.toThrow(/لقسم آخر/)
    await expect(b.saveAnnouncement({ ...base, title: 'جدول', kind: 'exams', department_id: 'd-cht', schedule: [] })).rejects.toThrow(/امتحاناً واحداً/)
    await b.saveAnnouncement({ ...base, title: 'جدول القسم', kind: 'exams', department_id: 'd-cht', stages: [2], schedule: exams('d-cht') })
    const [mine] = (await b.listAnnouncements()).filter((a) => a.title === 'جدول القسم')
    expect(mine).toMatchObject({ kind: 'exams', stages: null, revision: 1, schedule: [{ rows: [{ name: 'كيمياء عامة' }] }] })
    // المقرر يعدّ طلبة قسمه وحدهم
    const classes = await b.announcementAudience()
    expect(new Set(classes.map((c) => c.department_id))).toEqual(new Set(['d-cht']))
    expect((await b.announcementReach()).find((r) => r.id === mine.id)).toEqual({ id: mine.id, accounts: classes.reduce((n, c) => n + c.accounts, 0), seen: 0, phones: null })
    await login('admin')
    await b.saveAnnouncement({ ...base, title: 'لاحقاً', audience: 'all', department_id: null, publish_at: new Date(Date.now() + 3600_000).toISOString() })
    expect((await b.listAnnouncements()).some((a) => a.title === 'لاحقاً')).toBe(true)
    await expect(b.saveAnnouncement({ ...base, title: 'رابط', department_id: null, link_url: 'javascript:1' })).rejects.toThrow(/https/)
    const { id, title, body, level, pinned, expires_at, audience, department_id, kind, schedule } = mine
    await b.saveAnnouncement({ id, title, body, level, pinned, expires_at, audience, department_id, kind, schedule, revision: 5 })
    expect((await b.listAnnouncements()).find((a) => a.id === id)).toMatchObject({ revision: 2, revised_at: expect.any(String) })
    // السجل يذكر الامتحان الذي تغيّر وحده
    await b.saveAnnouncement({ id, title, body, level, pinned, expires_at, audience, department_id, kind, schedule: [{ ...schedule![0], t: '11:00' }] })
    expect((await b.listAudit({ action: 'announcement.update', limit: 1 }))[0].details).toEqual({ old: { schedule: '2027-01-02 09:00 · تقنيات صحة المجتمع · المرحلة 1 · كيمياء عامة' }, new: { schedule: '2027-01-02 11:00 · تقنيات صحة المجتمع · المرحلة 1 · كيمياء عامة' } })
    // تعديل من نسخة أقدم للموقع لا يعرف الجدول: يبقى كما هو
    await b.saveAnnouncement({ id, title: 'جدول القسم', body, level, pinned, expires_at, audience, department_id })
    expect((await b.listAnnouncements()).find((a) => a.id === id)).toMatchObject({ kind: 'exams', revision: 2, schedule: [{ d: '2027-01-02' }] })
    await login('ans01')
    expect((await b.listAnnouncements()).map((a) => a.title)).not.toContain('لاحقاً')
    expect(await b.announcementReach()).toEqual([])
  })

  it('applies the ministerial (تقويمية) rule in the demo data', async () => {
    await login('dean')
    const subs = await b.listSubjects({ year_id: 'y-2026', department_id: 'd-cht' })
    const m = subs.find((s) => s.ministerial && s.term === 1)!
    expect(m).toMatchObject({ coursework_max: 40, practical_max: 0, final_max: 60, final_min: 30 })
  })

  it('links a teacher to several departments and lists their subjects there', async () => {
    const me = await login('rad01')
    const mine = await b.listSubjects({ year_id: 'y-2026', teacher_id: me.id })
    expect(new Set(mine.map((x) => x.department_id))).toEqual(new Set(['d-rad', 'd-cht']))
    await login('cht.head')
    const profiles = await b.listProfiles()
    const rad02 = profiles.find((p) => p.username === 'rad02')!
    await b.setTeacherDepartments(rad02.id, [...rad02.extra_department_ids, 'd-cht'])
    expect((await b.listProfiles()).find((p) => p.id === rad02.id)!.extra_department_ids).toEqual(['d-cht'])
    // المقرر لا يربط تدريسياً بقسم آخر غير قسمه
    await expect(b.setTeacherDepartments(rad02.id, ['d-cht', 'd-ans'])).rejects.toThrow(/صلاحية/)
    await b.setTeacherDepartments(rad02.id, [])
    expect((await b.listProfiles()).find((p) => p.id === rad02.id)!.extra_department_ids).toEqual([])
  })

  it('assigning a subject to a teacher from another department links them automatically', async () => {
    await login('cht.head')
    const rad03 = (await b.listProfiles()).find((p) => p.username === 'rad03')!
    await b.saveSubject({
      year_id: 'y-2026',
      department_id: 'd-cht',
      stage: 1,
      shift: 'morning',
      term: 1,
      name: 'مادة مشتركة',
      code: null,
      units: 2,
      teacher_ids: [rad03.id],
      coursework_max: 30,
      cw_practical_max: 0,
      practical_max: 0,
      sort: 1,
      ministerial: false,
      final_min: null,
    })
    expect((await b.listProfiles()).find((p) => p.id === rad03.id)!.extra_department_ids).toContain('d-cht')
  })

  it('verifies a printed result by its code without signing in, revealing approved subjects only', async () => {
    await login('dean')
    const st = (await b.listStudents({ year_id: 'y-2026', department_id: 'd-cht', stage: 2, shift: 'morning' }))[0]
    await b.signOut()
    const v = await b.verifyResult(st.verify_code.toLowerCase().replace(/(.{4})/g, '$1-'))
    expect(v?.student.full_name).toBe(st.full_name)
    const approved = v!.subjects.filter((x) => x.approved)
    expect(approved.length).toBeGreaterThan(0)
    expect(approved.every((x) => x.label != null || x.special != null)).toBe(true)
    expect(v!.subjects.filter((x) => !x.approved).every((x) => x.label == null && x.passed == null)).toBe(true)
    expect(JSON.stringify(v)).not.toMatch(/"(total|r2_total|override)"/)
    expect(await b.verifyResult('0000000000000000')).toBeNull()
  })
})

describe('حدود كل مستخدم (كما في قاعدة البيانات، الإصدار 16)', () => {
  it('التدريسي يتسلّم طلبة صفوفه بلا رمز التحقق والملاحظات، ولا يفتح سجل طالب', async () => {
    const { students, draft } = await teacherSubject()
    expect(students.length).toBeGreaterThan(5)
    expect(students.every((st) => st.full_name && st.verify_code === '' && st.notes === null && !('withheld_reason' in st))).toBe(true)
    expect((await b.listYearStudents('y-2026')).every((st) => st.verify_code === '')).toBe(true)
    expect(await b.getStudent(students[0].id)).toBeNull()
    expect(await b.searchStudents('y-2026', students[0].full_name)).toEqual([])
    // ومقرر القسم يرى سجل قسمه كاملاً
    await login('rad.head')
    expect((await b.listStudents(draft)).every((st) => st.verify_code.length === 16)).toBe(true)
  })

  it('مقرر قسم يدرّس في قسم آخر: طلبة مادته هناك كالتدريسي', async () => {
    const head = await login('rad.head')
    await login('admin')
    const [other] = await b.listSubjects({ year_id: 'y-2026', department_id: 'd-cht', stage: 2 })
    await b.saveSubject({ ...other, teacher_ids: [head.id] })
    await login('rad.head')
    const list = await b.listStudents(other)
    expect(list.length).toBeGreaterThan(0)
    expect(list.every((st) => st.verify_code === '')).toBe(true)
  })

  it('الفصل والوحدات ونوع المادة لا يغيّرها مقرر القسم في قائمة أُرسلت أو اعتُمدت، ويبقى له الاسم والتدريسيون', async () => {
    await login('rad.head')
    const approved = (await b.listSubjects({ year_id: 'y-2026', department_id: 'd-rad' })).find((x) => x.status === 'approved')!
    for (const change of [{ units: (approved.units ?? 0) + 1 }, { term: approved.term === 1 ? 2 : 1 }, { ministerial: !approved.ministerial }] as Partial<typeof approved>[]) {
      await expect(b.saveSubject({ ...approved, ...change })).rejects.toThrow(/قائمة مرسلة أو معتمدة/)
    }
    await expect(b.saveSubject({ ...approved, name: `${approved.name} (مصحح)`, teacher_ids: [] })).resolves.toMatchObject({ teacher_ids: [] })
    await login('vice')
    await expect(b.saveSubject({ ...approved, units: 9 })).resolves.toMatchObject({ units: 9 })
  })

  it('حذف السنة أو القسم لمدير النظام والعميد وحدهما، ويُسجَّل', async () => {
    await login('vice')
    const y = await b.createYear('2031-2032')
    await expect(b.deleteYear(y.id)).rejects.toThrow(/العميد/)
    await expect(b.deleteDepartment('d-cht')).rejects.toThrow(/العميد/)
    await login('dean')
    await b.deleteYear(y.id)
    expect((await b.listAudit({ action_prefix: 'year.' })).map((x) => x.action)).toEqual(['year.delete', 'year.create'])
  })

  it('كلمة المرور الجديدة 8 أحرف على الأقل', async () => {
    await login('admin')
    await expect(b.changeOwnPassword(DEMO_PASSWORD, 'abc1234')).rejects.toThrow(/8 أحرف/)
    await expect(b.resetPassword((await b.listProfiles()).find((p) => p.username === 'rad01')!.id, 'abc1234')).rejects.toThrow(/8 أحرف/)
    await expect(b.changeOwnPassword(DEMO_PASSWORD, 'abc12345')).resolves.toBeUndefined()
  })

  it('المنشور في البوابة يُعدّ قديماً متى تغيّر ما يؤثر في النتيجة، ولو لم تتغير درجة', async () => {
    const { isStalePublication } = await import('../app/portal')
    await login('admin')
    const approved = (await b.listSubjects({ year_id: 'y-2026', department_id: 'd-rad' })).find((x) => x.status === 'approved')!
    const { year_id, department_id, stage, shift, term } = approved
    const student = (await b.listStudents(approved)).find((x) => x.status === 'active')!
    const later = () => new Promise((r) => setTimeout(r, 3))
    const publish = async () => {
      await later()
      await b.portalPublish({ year_id, department_id, stage, shift, term, kind: 'results', snapshots: [{ student_id: student.id, data: { v: 1 } as never }] })
      await later()
    }
    const stale = async () => {
      const o = await b.portalOverview(year_id)
      const own = <T extends { department_id: string; stage: number; shift: string }>(list: T[]) => list.filter((x) => x.department_id === department_id && x.stage === stage && x.shift === shift)
      return isStalePublication(own(o.publications).find((x) => x.term === term && x.kind === 'results'), own(o.changes))
    }
    const after = async (change: () => Promise<unknown>) => {
      await publish()
      expect(await stale()).toBe(false)
      await change()
      return stale()
    }
    expect(await after(() => b.saveSubject({ ...approved, teacher_ids: [] }))).toBe(false)
    expect(await after(() => b.saveSubject({ ...approved, units: 9 }))).toBe(true)
    expect(await after(() => b.saveSubject({ ...approved, units: 9, name: 'اسم مصحح' }))).toBe(true)
    expect(await after(() => b.updateStudent(student.id, { notes: 'ملاحظة' }))).toBe(false)
    expect(await after(() => b.updateStudent(student.id, { status: 'postponed' }))).toBe(true)
    expect(await after(() => b.setYearExceptions(year_id, { allow_r2_over_half: true, allow_r2_absent: false }))).toBe(true)
    expect(await after(() => b.updateSettings({ idle_minutes: 45 }))).toBe(false)
    expect(await after(() => b.updateSettings({ second_round_deduction: 5 }))).toBe(true)
  })
})

describe('المادة 8 من تعليمات 11 لسنة 2026 (كما في قاعدة البيانات)', () => {
  it('الغائب بلا عذر لا يدخل الدور الثاني ولا يُعدّ فيه، إلا باستثناء وزاري للسنة', async () => {
    await login('committee')
    const subs = await b.listSubjects({ year_id: 'y-2026', department_id: 'd-rad', stage: 2, term: 1 })
    const grades = await b.getGrades(subs.map((x) => x.id))
    const away = grades.find((g) => g.special === 'absent' && subs.some((x) => x.id === g.subject_id && x.r2_status === 'draft'))!
    const needed = async () => (await b.listProgress('y-2026')).find((p) => p.subject_id === away.subject_id)!.n_r2_needed
    const r2 = { student_id: away.student_id, r2_special: 'banned' as const }
    const before = await needed()
    await expect(b.saveGrades(away.subject_id, [r2], 'سبب')).rejects.toThrow(/بلا عذر/)
    await expect(b.setYearExceptions('y-2026', { allow_r2_over_half: false, allow_r2_absent: true })).rejects.toThrow(/العميد/)
    await login('dean')
    await expect(b.setYearExceptions('y-2025', { allow_r2_over_half: true, allow_r2_absent: true })).rejects.toThrow(/2026-2027/)
    await b.setYearExceptions('y-2026', { allow_r2_over_half: false, allow_r2_absent: true })
    expect(await needed()).toBe(before + 1)
    await expect(b.saveGrades(away.subject_id, [{ student_id: away.student_id, r2_special: 'postponed' }], 'سبب')).rejects.toThrow(/لا يجوز تأجيل/)
    await expect(b.saveGrades(away.subject_id, [r2], 'سبب')).resolves.toBeTruthy()
    expect((await b.listAudit({ action_prefix: 'settings.year' }))[0].details).toMatchObject({ old: { allow_r2_absent: false }, new: { allow_r2_absent: true } })
  })
})

describe('امتحان المواد المحمل بها (كما في قاعدة البيانات)', () => {
  /** محمل بمادة لم تُدخل درجتها بعد، من السنة السابقة في البيانات التجريبية */
  const waiting = { subject_id: 'sb-prev-2', student_id: 'st-prev-7', exam_year_id: 'y-2026' }
  const gradeOf = async (k: { subject_id: string; student_id: string }) => (await b.getGrades([k.subject_id])).find((g) => g.student_id === k.student_id)!
  const full = { cw_theory: 20, cw_practical: 10, final_practical: 15, final_theory: 20 }

  it('مقرر القسم يُدخل ولا يعتمد، والدرجة غير المعتمدة لا تمس سجل الطالب', async () => {
    await login('cht.head')
    await b.saveCarried(waiting, { ...full, cw_theory: 19.5 })
    expect((await b.listCarried([waiting.subject_id])).find((c) => c.student_id === waiting.student_id)).toMatchObject({ cw_theory: 20, approved_round: 0, exam_year: '2026-2027' })
    expect((await gradeOf(waiting)).carried ?? null).toBeNull()
    await expect(b.saveCarried(waiting, {}, true)).rejects.toThrow(/اللجنة الامتحانية/)
    await b.setEntryOpen(false).catch(() => undefined)
    await login('vice')
    await b.setEntryOpen(false)
    await login('cht.head')
    await expect(b.saveCarried(waiting, { cw_theory: 21 })).rejects.toThrow(/مغلق/)
    await login('ans.head')
    await expect(b.saveCarried(waiting, full)).rejects.toThrow(/صلاحية/)
    expect(await b.listCarried([waiting.subject_id])).toHaveLength(0)
    await login('rad01')
    await expect(b.saveCarried(waiting, full)).rejects.toThrow(/صلاحية/)
  })

  it('الاعتماد يحل الدرجة محل القديمة، وإلغاؤه يعيدها، والسجل الأصلي لا يُمس', async () => {
    await login('committee')
    const before = await gradeOf(waiting)
    await b.saveCarried(waiting, full, true)
    const after = await gradeOf(waiting)
    expect(after).toMatchObject({ cw_theory: before.cw_theory, final_theory: before.final_theory, r2_final_theory: before.r2_final_theory })
    expect(after.carried).toMatchObject({ ...full, approved_round: 1, approved_by_name: expect.stringContaining('سارة') })
    await expect(b.saveCarried(waiting, { cw_theory: 25 })).rejects.toThrow(/معتمدة/)
    await expect(b.deleteCarried(waiting)).rejects.toThrow(/معتمدة/)
    await expect(b.reopenCarried(waiting, ' ')).rejects.toThrow(/سبب/)
    await b.reopenCarried(waiting, 'خطأ في الإدخال')
    expect((await gradeOf(waiting)).carried ?? null).toBeNull()
    await b.deleteCarried(waiting)
    expect((await b.listCarried([waiting.subject_id])).some((c) => c.student_id === waiting.student_id)).toBe(false)
    await login('admin')
    expect((await b.listAudit({ action_prefix: 'carried.' })).map((a) => a.action)).toEqual(['carried.delete', 'carried.reopen', 'carried.approve'])
  })

  it('يرفض من اجتاز المادة، والسنة نفسها، والاعتماد الجماعي كله إن كان أحدها ناقصاً', async () => {
    await login('committee')
    await expect(b.saveCarried({ ...waiting, student_id: 'st-prev-1' }, full)).rejects.toThrow(/مجتاز/)
    await expect(b.saveCarried({ ...waiting, exam_year_id: 'y-2025' }, full)).rejects.toThrow(/لاحقة/)
    // الراسب (4 مواد) يعيد سنته ولا امتحان تحميل له
    await expect(b.saveCarried({ ...waiting, subject_id: 'sb-prev-1', student_id: 'st-prev-15' }, full)).rejects.toThrow(/ناجحاً بالتحميل/)
    const entered = { subject_id: 'sb-prev-1', student_id: 'st-prev-7', exam_year_id: 'y-2026' }
    await b.saveCarried(waiting, { cw_theory: 20 })
    await expect(b.approveCarried([entered, waiting])).rejects.toThrow(/أكمل/)
    expect((await gradeOf(entered)).carried ?? null).toBeNull()
    expect(await b.approveCarried([entered])).toBe(1)
    expect((await gradeOf(entered)).carried).toMatchObject({ approved_round: 1 })
  })

  it('صفحة التحقق تعرض الامتحان المعتمد، والنسخة الاحتياطية تشمله', async () => {
    await login('admin')
    const st = (await b.getStudent('st-prev-3'))!
    const v = (await b.verifyResult(st.verify_code))!
    expect(v.subjects[0]).toMatchObject({ r2_passed: false, carried: { year: '2026-2027', label: 'متوسط', passed: true, r2_approved: false } })
    expect((await b.exportSnapshot()).carried_grades).toHaveLength(3)
    // حذف سنة الامتحان يحذف امتحاناتها
    await b.deleteYear('y-2026')
    expect(await b.listCarried(['sb-prev-1'])).toHaveLength(0)
  })
})

describe('درجات القرار (كما في قاعدة البيانات)', () => {
  /** الطالب الثالث في صف الأسنان: 47 و48 و48 (مثال القواعد) */
  const student_id = 'st-den-3'
  const values = { year_id: 'y-2026', marks: 10, basis: 'student', round: 1, scope: 'all', stages: null, only_change: false, adds_to: null, authority: 'وزارة التعليم العالي والبحث العلمي', letter_no: '1234', letter_date: '2027-06-30', council_ref: null, notes: null } as const
  const lacking = async () => {
    const { computeRow } = await import('../lib/calc')
    const subjects = await b.listSubjects({ year_id: 'y-2026', department_id: 'd-den', stage: 1 })
    const settings = await b.getSettings()
    return (await b.getGrades(subjects.map((x) => x.id)))
      .filter((g) => g.student_id === student_id)
      .flatMap((g) => {
        const total = computeRow(subjects.find((x) => x.id === g.subject_id)!, g, settings).total!
        return total < 50 ? [{ subject_id: g.subject_id, student_id, before: total, marks: 50 - total }] : []
      })
  }
  const gradeOf = async (subject_id: string) => (await b.getGrades([subject_id])).find((g) => g.student_id === student_id)!

  it('T51: المقترح لا أثر له، والاعتماد يجعل المواد الثلاث 50 بسبع درجات من عشر', async () => {
    await login('committee')
    const items = await lacking()
    expect(items.map((x) => x.before).sort()).toEqual([47, 48, 48])
    const id = await b.saveDecision({ ...values, letter_no: null, letter_date: null })
    expect(await b.proposeGrants(id, items)).toBe(3)
    expect((await gradeOf(items[0].subject_id)).decision ?? null).toBeNull()
    await expect(b.approveGrants(id, items)).rejects.toThrow(/مدير النظام والعميد/)
    await login('dean')
    await expect(b.approveGrants(id, items)).rejects.toThrow(/عدد الكتاب وتاريخه/)
    await b.saveDecision({ ...values, id })
    expect(await b.approveGrants(id, items)).toBe(3)
    expect(await lacking()).toEqual([])
    const { grants } = await b.listDecisions('y-2026')
    const mine = grants.filter((g) => g.student_id === student_id)
    expect([mine.reduce((a, g) => a + g.marks, 0), mine.every((g) => g.approved_at && g.after === 50 && g.approved_by_name)]).toEqual([7, true])
    const [log] = await b.listAudit({ action_prefix: 'decision.approve' })
    expect(log.details).toMatchObject({ students: 1, subjects: 3, marks: 7 })
    expect((log.details as { items: { before: number }[] }).items.map((x) => x.before).sort()).toEqual([47, 48, 48])
  })

  it('T56: لا تُعدَّل درجة لها قرار قبل إلغائه، والإلغاء بسبب يعيد الدرجة', async () => {
    await login('admin')
    const items = await lacking()
    const id = await b.saveDecision(values)
    await b.proposeGrants(id, items)
    await b.approveGrants(id, items)
    const edit = [{ student_id, final_theory: 20 }]
    await expect(b.saveGrades(items[0].subject_id, edit, 'تصحيح')).rejects.toThrow(/درجة قرار معتمدة/)
    await expect(b.saveGrades(items[0].subject_id, [{ student_id, note: 'ملاحظة' }], 'تصحيح')).resolves.toBeTruthy()
    await expect(b.deleteDecision(id)).rejects.toThrow(/درجات معتمدة/)
    await expect(b.saveDecision({ ...values, id, marks: 5 })).rejects.toThrow(/فلا تتغير شروطه/)
    await expect(b.saveDecision({ ...values, id, letter_no: ' ' })).rejects.toThrow(/فلا يُحذف عدد الكتاب/)
    await expect(b.revokeGrants(id, items, ' ')).rejects.toThrow(/سبب/)
    expect(await b.revokeGrants(id, items, 'خطأ')).toBe(3)
    expect((await lacking()).length).toBe(3)
    await expect(b.saveGrades(items[0].subject_id, edit, 'تصحيح')).resolves.toBeTruthy()
    // ما تغيّرت درجته بعد إعداده لا يُعتمد
    await b.proposeGrants(id, [items[1]])
    await b.saveGrades(items[1].subject_id, [{ student_id, final_theory: 1 }], 'تصحيح')
    await expect(b.approveGrants(id, [items[1]])).rejects.toThrow(/تغيّرت الدرجة/)
    expect(await b.removeGrants(id, items)).toBe(1)
    await b.deleteDecision(id)
  })

  it('القائمة كلها أو لا شيء، ولا تتجاوز حد الطالب، والجمع مع قرار سابق', async () => {
    await login('committee')
    const items = await lacking()
    const five = await b.saveDecision({ ...values, marks: 5 })
    await expect(b.proposeGrants(five, items)).rejects.toThrow(/والمتاح/)
    expect((await b.listDecisions('y-2026')).grants.some((g) => g.decision_id === five)).toBe(false)
    const small = items.filter((x) => x.marks === 2)
    await b.proposeGrants(five, small)
    // 4 من 5، والثالثة تحتاج 3: يسعها قرار ثانٍ بخمس درجات مجموع مع الأول
    const rest = items.filter((x) => x.marks === 3)
    const next = await b.saveDecision({ ...values, marks: 5, letter_no: '2', adds_to: five })
    expect(await b.proposeGrants(next, rest)).toBe(1)
    await expect(b.proposeGrants(next, small)).rejects.toThrow(/لها درجة قرار مسجلة/)
    await expect(b.deleteDecision(five)).rejects.toThrow(/يُجمع مع هذا القرار/)
    await expect(b.saveDecision({ ...values, id: five, marks: 5, adds_to: next })).rejects.toThrow(/مع نفسه/)
    await expect(b.saveDecision({ ...values, id: five, marks: 5, round: 2 })).rejects.toThrow(/فلا يتغير دوره/)
    await expect(b.saveDecision({ ...values, marks: 0 })).rejects.toThrow(/بين 1 و50/)
  })

  it('الاطلاع والصلاحيات: مقرر القسم لقسمه وحده ولا يُعدّ، والتدريسي لا شيء', async () => {
    await login('cht.head')
    const cht = await b.listDecisions('y-2026')
    expect([cht.decisions.length, cht.grants.length]).toEqual([1, 3])
    await expect(b.saveDecision(values)).rejects.toThrow(/اللجنة الامتحانية/)
    await login('den.head')
    expect((await b.listDecisions('y-2026')).grants).toEqual([])
    await login('rad01')
    expect((await b.listDecisions('y-2026')).decisions).toEqual([])
    await login('admin')
    const snap = await b.exportSnapshot()
    expect([(snap.mark_decisions as unknown[]).length, (snap.decision_grants as unknown[]).length]).toEqual([1, 3])
  })
})

describe('ترحيل الطلبة إلى السنة الجديدة (كما في قاعدة البيانات)', () => {
  /** الخطة كما تبنيها الصفحة: 2025-2026 ← 2026-2027، وصفها المسائي لم يُسجَّل طلبته بعد */
  const load = async () => {
    const [from, target] = ['y-2025', 'y-2026'].map((id) => ({ id, label: id === 'y-2025' ? '2025-2026' : '2026-2027' }))
    const subjects = await b.listSubjects({ year_id: from.id })
    const students = await b.listYearStudents(target.id)
    const plan = buildPromotionPlan({
      from: { year: from, subjects, students: await b.listYearStudents(from.id), grades: await b.getGrades(subjects.map((x) => x.id)) },
      earlier: [], target: { year: target, students }, settings: await b.getSettings(), departments: await b.listDepartments(),
    })
    return { plan, seen: students.map((x) => x.id), evening: plan.classes.find((c) => c.department.id === 'd-cht' && c.shift === 'evening')! }
  }
  const go = (x: Awaited<ReturnType<typeof load>>, choices = {}) => b.promoteStudents('y-2025', 'y-2026', promotionRows(x.plan, choices, new Set()), x.seen)
  const second = { year_id: 'y-2026', department_id: 'd-cht', stage: 2, shift: 'evening' as const }
  const first = { year_id: 'y-2025', department_id: 'd-cht', stage: 1, shift: 'evening' as const }

  it('الناجح والمحمل إلى الثانية، والراسب في الأولى، ومن ينتظر القرار لا يُضاف قبله، ثم التراجع', async () => {
    await login('cht.head')
    const x = await load()
    expect(x.plan.differences).toEqual([])
    expect(x.plan.classes.map((c) => [c.shift, c.items.length])).toEqual([['morning', 18], ['evening', 14]])
    expect(x.plan.classes[0].items.filter((i) => i.state === 'conflict').map((i) => i.reasons[0])).toEqual(['راسب في 2025-2026، ومسجل في المرحلة الثانية'])
    expect(x.evening.items.map((i) => i.state).join(' ')).toBe('next next next next next next next stay ask ask next withdrawn next ask')
    expect(await go(x)).toBe(10)
    const added = await b.listStudents(second)
    expect(added.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(added[2]).toMatchObject({ full_name: x.evening.items[2].student.full_name, gender: x.evening.items[2].student.gender, notes: null, status: 'active', promoted_from: x.evening.items[2].student.id })
    const again = await load()
    expect(again.evening.items.map((i) => i.state).join(' ')).toBe('registered registered registered registered registered registered registered registered ask ask registered withdrawn registered ask')
    expect(again.evening.items.filter((i) => i.promoted)).toHaveLength(10)
    // قرار المستخدم لمن في السنة الجديدة اسم قريب من اسمه
    expect(await go(again, { [again.evening.items[13].student.id]: 'next' })).toBe(1)
    const [log] = await b.listAudit({ action_prefix: 'student.promote' })
    expect(log.details).toMatchObject({ stage: 1, shift: 'evening', students: [{ result: 'pass', move: 'next', reason: expect.stringContaining('اسم قريب') }] })
    expect(await b.undoPromotion(first)).toBe(11)
    expect(await b.listStudents(second)).toEqual([])
    await expect(b.undoPromotion(first)).rejects.toThrow(/لم يُرحَّل/)
  })

  it('T67: نتيجة تغيّرت بعد المراجعة، أو طالب أُضيف بعدها، يرفض الترحيل كله', async () => {
    await login('admin')
    const x = await load()
    const [subject] = await b.listSubjects(first)
    await b.saveGrades(subject.id, [{ student_id: x.evening.items[0].student.id, final_practical: 0, final_theory: 0 }], 'تصحيح')
    await expect(go(x)).rejects.toThrow(/نتائج تغيّرت.*كانت: ناجح، وهي الآن: لم تُحسم/)
    expect(await b.listStudents(second)).toEqual([])
    const fresh = await load()
    await b.addStudents(second, ['طالب أضيف الآن'])
    await expect(go(fresh)).rejects.toThrow(/بعد فتح هذه الصفحة/)
    expect(await b.listStudents(second)).toHaveLength(1)
  })

  it('T59 وT60 وT63: وجهة لا تجيزها النتيجة، ومن سُجل برقمه الجامعي، وغير السنة التالية', async () => {
    await login('admin')
    const x = await load()
    const [ok, fail] = [x.evening.items[0].student, x.evening.items[7].student]
    const send = (rows: Parameters<typeof b.promoteStudents>[2], to = 'y-2026') => b.promoteStudents('y-2025', to, rows, x.seen)
    await expect(send([{ id: fail.id, result: 'fail', move: 'next', reason: 'سبب' }])).rejects.toThrow(/لا تجيزها/)
    await expect(send([{ id: ok.id, result: 'pass', move: 'stay', reason: null }])).rejects.toThrow(/لا تجيزها/)
    await expect(send([])).rejects.toThrow(/لم يُختر/)
    await expect(send([{ id: ok.id, result: 'pass', move: 'next', reason: null }], 'y-2025')).rejects.toThrow(/التالية مباشرة/)
    await b.setStudentDetails([{ id: ok.id, student_no: '777' }, { id: x.seen[0], student_no: '777' }])
    await expect(send([{ id: ok.id, result: 'pass', move: 'next', reason: null }])).rejects.toThrow(/من قبل/)
  })

  it('T68: لا تراجع بعد إدخال درجة في السنة الجديدة', async () => {
    await login('admin')
    await go(await load())
    const [st] = await b.listStudents(second)
    const subject = await b.saveSubject({ ...second, term: 1, name: 'مادة جديدة', code: null, units: 2, teacher_ids: [], coursework_max: 40, cw_practical_max: 0, practical_max: 0, sort: 1, ministerial: false, final_min: null })
    await b.saveGrades(subject.id, [{ student_id: st.id, cw_theory: 30 }])
    await expect(b.undoPromotion(first)).rejects.toThrow(new RegExp(`بعد إدخال درجات.*${st.full_name}`))
    await b.saveGrades(subject.id, [{ student_id: st.id, cw_theory: null }])
    expect(await b.undoPromotion(first)).toBe(10)
  })

  it('الصلاحية هي صلاحية إضافة الطلبة للقسم', async () => {
    await login('admin')
    const x = await load()
    for (const who of ['den.head', 'committee', 'rad01']) {
      await login(who)
      await expect(go(x)).rejects.toThrow(/صلاحية/)
      await expect(b.undoPromotion(first)).rejects.toThrow(/صلاحية/)
    }
  })
})

describe('المواد المستوفاة للراسب المعيد (كما في قاعدة البيانات، القسم 3-هـ)', () => {
  const [Y25, Y26] = [{ id: 'y-2025', label: '2025-2026' }, { id: 'y-2026', label: '2026-2027' }]
  /** المعيدون كما تعرضهم صفحة «ترحيل الطلبة»: الأول ينتظر التثبيت، والثاني ثُبّتت مواده؛ ومعهما عائد من تأجيل الفصل الثاني */
  const load = async (links: SubjectLinks = {}) => {
    const subjects = await b.listSubjects({ year_id: Y25.id })
    const now = await b.listSubjects({ year_id: Y26.id })
    const from = { year: Y25, subjects, students: await b.listYearStudents(Y25.id), grades: await b.getGrades(subjects.map((x) => x.id)) }
    const settings = await b.getSettings()
    const plan = buildPromotionPlan({ from, earlier: [], target: { year: Y26, students: await b.listYearStudents(Y26.id) }, settings, departments: await b.listDepartments() })
    const repeaters = sameStageOf(plan.classes.flatMap((c) => c.items))
    const list = buildKeptPlan({ repeaters, from, now: { subjects: now, grades: await b.getGrades(now.map((x) => x.id)) }, settings, links })
    const repeating = list.filter((x) => x.outcome === 'fail')
    return { list: repeating, waiting: repeating.find((x) => x.keep.length)!, settled: repeating.find((x) => x.kept.length)!, away: list.find((x) => x.outcome === 'postponed')!, subjects, now }
  }

  it('T69 وT74 وT75: يثبّت ما اجتازه، ويمسح ما أُدخل له قبله، ويطابق مادة تغيّر اسمها', async () => {
    await login('committee')
    const x = await load()
    expect(x.list).toHaveLength(2)
    expect([x.waiting.keep.length, x.waiting.repeat.length, x.waiting.spare.map((s) => s.name)]).toEqual([11, 5, ['مبادئ الحاسوب']])
    expect(x.waiting.repeat.filter((r) => r.unmatched).map((r) => r.subject.name)).toEqual(['أساسيات الحاسوب'])
    expect(x.waiting.keep.filter((k) => k.entered).map((k) => k.subject.name)).toEqual(['البايولوجي'])
    expect([x.settled.kept.length, x.settled.keep.length]).toEqual([12, 0])
    expect((await b.repeaterAlerts(Y26.id)).map((a) => [a.student_id, a.waiting, a.stale]).sort()).toEqual([[x.waiting.record.id, true, 0], [x.away.record.id, true, 0]].sort())
    // يختار المستخدم مقابل المادة التي تغيّر اسمها، فتصير لمن ثُبّتت مواده أيضاً
    const link = { [linkKey(x.waiting.repeat.find((r) => r.unmatched)!.subject, x.waiting.student)]: x.waiting.spare[0].id }
    const y = await load(link)
    expect(y.list.map((p) => p.keep.length).sort((a, c) => a - c)).toEqual([1, 12])
    expect(await b.keepPassed(keptRows(y.list))).toBe(13)
    const z = await load()
    expect(z.list.map((p) => [p.keep.length, p.kept.length, p.repeat.length]).sort()).toEqual([[0, 12, 4], [0, 13, 3]])
    expect((await b.repeaterAlerts(Y26.id)).map((a) => a.student_id)).toEqual([x.away.record.id])
    const g = (await b.getGrades([x.waiting.keep.find((k) => k.entered)!.subject.id])).find((r) => r.student_id === x.waiting.record.id)!
    expect(g).toMatchObject({ cw_theory: null, cw_practical: null, kept_year: '2025-2026', kept_student_id: x.waiting.student.id })
    await login('admin')
    const logs = await b.listAudit({ action_prefix: 'student.keep' })
    expect(logs).toHaveLength(2)
    expect(JSON.stringify(logs.map((l) => l.details))).toMatch(/"entered":\{"cw_theory":\d+,"cw_practical":\d+\}/)
  })

  it('T76: درجة تغيّرت بعد المراجعة، أو مادة رسب فيها، ترفض القائمة كلها', async () => {
    await login('admin')
    const { waiting } = await load()
    const rows = keptRows([waiting])
    const [first] = rows
    await expect(b.keepPassed([{ ...first, mark: first.mark + 1 }, ...rows.slice(1)])).rejects.toThrow(/لم تُثبَّت أي مادة.*الآن/)
    const lost = waiting.repeat.find((r) => !r.unmatched)!
    const lostFrom = (await b.listSubjects({ year_id: Y25.id })).find((s) => s.name === lost.subject.name && s.department_id === 'd-ans')!
    await expect(b.keepPassed([...rows, { ...first, subject_id: lost.subject.id, from_subject_id: lostFrom.id, mark: 50 }])).rejects.toThrow(/لم يجتز/)
    await expect(b.keepPassed([...rows, first])).rejects.toThrow(/مكررة/)
    await expect(b.keepPassed([{ ...first, from_subject_id: rows[1].from_subject_id, mark: rows[1].mark }, rows[1]])).rejects.toThrow(/مقابلة لمادة أخرى/)
    await expect(b.keepPassed([])).rejects.toThrow(/لا مواد/)
    // من ليس راسباً
    const passed = (await b.listYearStudents(Y25.id)).find((s) => s.department_id === 'd-ans' && s.id !== waiting.student.id)!
    await expect(b.keepPassed([{ ...first, from_id: passed.id }])).rejects.toThrow(/ليسا للطالب نفسه/)
    expect((await load()).waiting.keep).toHaveLength(11)
  })

  it('T77: لا تُدخل درجة في مادة مستوفاة قبل إلغاء تثبيتها بسبب، ثم تعود فارغة', async () => {
    await login('admin')
    const { settled } = await load()
    const { subject } = settled.kept[0]
    const row = { student_id: settled.record.id, cw_theory: 10 }
    await expect(b.saveGrades(subject.id, [row])).rejects.toThrow(/مستوفٍ لهذه المادة من 2025-2026/)
    const key = { student_id: settled.record.id, subject_id: subject.id }
    await expect(b.releaseKept([key], ' ')).rejects.toThrow(/سبب/)
    expect(await b.releaseKept([key], 'ثُبّتت خطأً')).toBe(1)
    await expect(b.releaseKept([key], 'مرة ثانية')).rejects.toThrow(/ليست مثبتة/)
    await b.saveGrades(subject.id, [row])
    expect((await b.getGrades([subject.id])).find((g) => g.student_id === settled.record.id)).toMatchObject({ cw_theory: 10, kept_year: null, final_override: null })
    // أُلغي قصداً: لا ينتظر التثبيت، ولا يعيده «تثبيت الكل»
    expect((await b.repeaterAlerts(Y26.id)).some((a) => a.student_id === settled.record.id)).toBe(false)
    const again = (await load()).list.find((p) => p.record.id === settled.record.id)!
    expect([again.keep.length, again.released.map((x) => x.subject.id)]).toEqual([0, [subject.id]])
    const [log] = await b.listAudit({ action_prefix: 'student.release' })
    expect(log.details).toMatchObject({ reason: 'ثُبّتت خطأً' })
  })

  it('T78: المستوفي خارج طلبة المادة، ويعرفه تدريسيها بلا درجته', async () => {
    await login('admin')
    const { settled } = await load()
    const { subject } = settled.kept[0]
    const p = (await b.listProgress(Y26.id)).find((x) => x.subject_id === subject.id)!
    expect([p.n_students, p.n_kept]).toEqual([11, 1])
    const owner = (await b.listProfiles()).find((x) => x.id === subject.teacher_ids[0])!
    await login(owner.username)
    expect((await b.getGrades([subject.id])).find((g) => g.student_id === settled.record.id)).toMatchObject({ kept_year: '2025-2026', final_override: null })
    await expect(b.saveGrades(subject.id, [{ student_id: settled.record.id, cw_theory: 10 }])).rejects.toThrow(/مستوفٍ/)
    expect(await b.repeaterAlerts(Y26.id)).toEqual([])
  })

  it('مادة أُضيفت إلى صفه بعد التثبيت تعيد التنبيه إن كان قد اجتازها', async () => {
    await login('admin')
    const { settled } = await load()
    const first = settled.kept[0]
    expect((await b.repeaterAlerts(Y26.id)).some((a) => a.student_id === settled.record.id)).toBe(false)
    const { id: _id, ...copy } = first.subject
    await b.deleteSubject(first.subject.id)
    await b.saveSubject({ ...copy, code: null })
    expect((await b.repeaterAlerts(Y26.id)).find((a) => a.student_id === settled.record.id)).toMatchObject({ waiting: true, stale: 0 })
  })

  it('T81 وT83 وT84: العائد من تأجيل الفصل الثاني تبقى له درجات الفصل الأول وحدها، وبشرط أن يجتازه كله', async () => {
    await login('committee')
    const { away, subjects } = await load()
    expect([away.keep.length, away.repeat.length, away.blocked, away.spare.map((s) => s.name)]).toEqual([8, 8, null, ['مبادئ الحاسوب']])
    expect(away.keep.every((x) => x.subject.term === 1 && x.year === '2025-2026')).toBe(true)
    // درجة من الفصل الثاني لا تُنقل، ولو أُدخلت له قبل تأجيله ناجحة
    const rows = keptRows([away])
    const second = subjects.find((s) => s.department_id === 'd-ans' && s.term === 2 && s.name === 'التشريح 2')!
    const target = away.repeat.find((x) => x.subject.name === second.name)!.subject
    await login('admin')
    await b.saveGrades(second.id, [{ student_id: away.student.id, cw_theory: 20, cw_practical: 12, final_practical: 20, final_theory: 30 }], 'قبل تأجيله')
    await expect(b.keepPassed([...rows, { ...rows[0], subject_id: target.id, from_subject_id: second.id, mark: 82 }])).rejects.toThrow(/فلا تبقى له درجة «التشريح 2» من الفصل الثاني/)
    // مادة من الفصل الأول لم تعد مجتازة: لا يبقى له شيء
    const { from } = away.keep[0]
    const was = (await b.getGrades([from.id])).find((g) => g.student_id === away.student.id)!
    await b.saveGrades(from.id, [{ student_id: away.student.id, final_theory: 0, final_practical: 0 }], 'تصحيح')
    await expect(b.keepPassed(rows.slice(1))).rejects.toThrow(/مؤجل في 2025-2026 ولم يجتز كل مواد الفصل الأول/)
    expect((await load()).away).toMatchObject({ keep: [], blocked: `لم يجتز من مواد الفصل الأول: ${from.name}` })
    expect((await b.repeaterAlerts(Y26.id)).some((a) => a.student_id === away.record.id)).toBe(false)
    await b.saveGrades(from.id, [{ student_id: away.student.id, final_theory: was.final_theory, final_practical: was.final_practical }], 'إعادتها')
    expect(await b.keepPassed(rows)).toBe(8)
    const after = (await load()).away
    expect([after.keep.length, after.kept.length]).toEqual([0, 8])
    // صُحّحت بعد التثبيت: كل ما ثُبّت له يحتاج إلى مراجعة
    await b.saveGrades(from.id, [{ student_id: away.student.id, final_theory: 0, final_practical: 0 }], 'تصحيح')
    expect((await b.repeaterAlerts(Y26.id)).find((a) => a.student_id === away.record.id)).toMatchObject({ waiting: false, stale: 8 })
    expect((await load()).away.broken).toHaveLength(8)
  })

  it('الأصل الذي تغيّر بعد التثبيت يظهر للمراجعة، والصلاحية للإدارة واللجنة ومقرر القسم', async () => {
    await login('admin')
    const { settled, waiting } = await load()
    const { from } = settled.kept[0]
    const g = (await b.getGrades([from.id])).find((x) => x.student_id === settled.student.id)!
    await b.saveGrades(from.id, [{ student_id: settled.student.id, final_theory: g.final_theory! + 1 }], 'تصحيح')
    expect((await b.repeaterAlerts(Y26.id)).find((a) => a.student_id === settled.record.id)).toMatchObject({ waiting: false, stale: 1 })
    const rows = keptRows([waiting])
    for (const who of ['cht.head', 'rad01']) {
      await login(who)
      await expect(b.keepPassed(rows)).rejects.toThrow(/صلاحية/)
      await expect(b.releaseKept([{ student_id: rows[0].student_id, subject_id: rows[0].subject_id }], 'سبب')).rejects.toThrow(/صلاحية/)
      expect(await b.repeaterAlerts(Y26.id)).toEqual([])
    }
  })
})
