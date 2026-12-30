import { describe, expect, it } from 'vitest'
import { canManageRole, canManageUser, courseworkActions, courseworkEditBlock, gradeEditBlock, gradeEditBlockR2, manageableRoles, subjectLocks, workflowActions } from './perm'
import type { Role } from './types'

const who = (role: Role, department_id: string | null = null, id = `u-${role}`) => ({ id, role, department_id })
type St = 'draft' | 'submitted' | 'returned' | 'approved'
const subject = (status: St = 'draft', r2_status: St = 'draft') => ({ department_id: 'rad', teacher_ids: ['t1'], status, r2_status })
const cwSubject = (cw_status: St = 'draft', status: St = 'draft', coursework_max = 40) => ({ ...subject(status), cw_status, coursework_max })
const open = { entry_open: true }
const closed = { entry_open: false }

describe('subjectLocks', () => {
  it('ما يغيّر قائمة أُرسلت أو اعتُمدت للإدارة العليا وحدها', () => {
    const head = who('head', 'rad')
    expect(subjectLocks(head, null)).toEqual({ result: false, scheme: false })
    expect(subjectLocks(head, cwSubject('returned', 'returned'))).toEqual({ result: false, scheme: false })
    // السعي مرسل وحده: يُقفل توزيع الدرجات دون الوحدات والفصل
    expect(subjectLocks(head, cwSubject('submitted'))).toEqual({ result: false, scheme: true })
    expect(subjectLocks(head, cwSubject('approved', 'submitted'))).toEqual({ result: true, scheme: true })
    expect(subjectLocks(head, cwSubject('draft', 'approved'))).toEqual({ result: true, scheme: true })
    expect(subjectLocks(who('assistant_dean'), cwSubject('approved', 'approved'))).toEqual({ result: false, scheme: false })
  })
})

describe('gradeEditBlock', () => {
  it('lets the department head (committee member) enter the final exam of a draft while entry is open', () => {
    expect(gradeEditBlock(who('head', 'rad'), subject(), open, open)).toBeNull()
  })
  it('never lets the teacher enter the final exam: coursework only', () => {
    expect(gradeEditBlock(who('teacher', 'rad', 't1'), subject(), open, open)).toMatch(/السعي فقط/)
    expect(gradeEditBlock(who('teacher', 'rad', 't1'), subject('returned'), open, open)).toMatch(/السعي فقط/)
  })
  it('blocks teachers not assigned to the subject', () => {
    expect(gradeEditBlock(who('teacher', 'rad', 't2'), subject(), open, open)).toMatch(/صلاحية/)
  })
  it('blocks heads of other departments', () => {
    expect(gradeEditBlock(who('head', 'ans'), subject(), open, open)).toMatch(/صلاحية/)
    expect(gradeEditBlock(who('head', 'rad'), subject(), open, open)).toBeNull()
  })
  it('blocks everyone except senior management when entry is closed', () => {
    expect(gradeEditBlock(who('head', 'rad'), subject(), closed, open)).toMatch(/مغلق/)
    expect(gradeEditBlock(who('head', 'rad'), subject(), open, closed)).toMatch(/مغلق لهذا القسم/)
    expect(gradeEditBlock(who('assistant_dean'), subject(), closed, closed)).toBeNull()
    expect(gradeEditBlock(who('admin'), subject('approved'), closed, open)).toBeNull()
  })
  it('blocks edits after submission or approval', () => {
    expect(gradeEditBlock(who('head', 'rad'), subject('submitted'), open, open)).toMatch(/مرسلة/)
    expect(gradeEditBlock(who('head', 'rad'), subject('approved'), open, open)).toMatch(/معتمدة/)
    expect(gradeEditBlock(who('head', 'rad'), subject('returned'), open, open)).toBeNull()
  })
  it('lets the exam committee enter the final exam anywhere and anytime (like the assistant dean), never the coursework', () => {
    expect(gradeEditBlock(who('committee'), subject(), open, open)).toBeNull()
    expect(gradeEditBlock(who('committee'), subject('submitted'), closed, closed)).toBeNull()
    expect(gradeEditBlockR2(who('committee'), subject('approved'), closed, open)).toBeNull()
    expect(courseworkEditBlock(who('committee'), cwSubject('draft'), open, open)).toMatch(/التدريسي/)
  })
})

describe('workflowActions', () => {
  it('committee approves submitted sheets and, like senior management, the lists it enters directly; it never reopens approved ones', () => {
    expect(workflowActions(who('committee'), subject('submitted'), open, open)).toMatchObject({ approve: true, giveBack: true, toDraft: false })
    expect(workflowActions(who('committee'), subject('draft'), open, open)).toMatchObject({ approve: true, giveBack: false })
    expect(workflowActions(who('committee'), subject('approved'), open, open).giveBack).toBe(false)
  })
  it('senior management can reopen approved sheets', () => {
    expect(workflowActions(who('dean'), subject('approved'), open, open)).toMatchObject({ giveBack: true, toDraft: true })
  })
  it('department head submits the final list but not after closing', () => {
    expect(workflowActions(who('head', 'rad'), subject('draft'), open, open).submit).toBe(true)
    expect(workflowActions(who('head', 'rad'), subject('draft'), closed, open).submit).toBe(false)
  })
  it('teacher never submits the final list (he submits the coursework)', () => {
    expect(workflowActions(who('teacher', 'rad', 't1'), subject('draft'), open, open).submit).toBe(false)
  })
})

describe('second round', () => {
  it('opens round-2 entry only after round 1 is approved', () => {
    const t = who('head', 'rad')
    expect(gradeEditBlockR2(t, subject('submitted'), open, open)).toMatch(/اعتماد نتائج الدور الأول/)
    expect(gradeEditBlockR2(t, subject('approved'), open, open)).toBeNull()
    expect(gradeEditBlockR2(t, subject('approved', 'submitted'), open, open)).toMatch(/الدور الثاني مرسلة/)
    expect(gradeEditBlockR2(t, subject('approved'), closed, open)).toMatch(/مغلق/)
  })
  it('is entered by the committee, never by the teacher', () => {
    expect(gradeEditBlockR2(who('teacher', 'rad', 't1'), subject('approved'), open, open)).toMatch(/السعي فقط/)
    expect(workflowActions(who('teacher', 'rad', 't1'), subject('approved'), open, open, 2).submit).toBe(false)
  })
  it('has its own workflow', () => {
    const t = who('head', 'rad')
    expect(workflowActions(t, subject('approved'), open, open, 2).submit).toBe(true)
    expect(workflowActions(t, subject('approved'), open, open, 1).submit).toBe(false)
    expect(workflowActions(who('committee'), subject('approved', 'submitted'), open, open, 2).approve).toBe(true)
    expect(workflowActions(who('committee'), subject('draft', 'submitted'), open, open, 2).approve).toBe(false)
  })
})

describe('coursework', () => {
  const t1 = who('teacher', 'rad', 't1')
  it('the assigned teacher enters coursework while it is a draft or reopened', () => {
    expect(courseworkEditBlock(t1, cwSubject('draft'), open, open)).toBeNull()
    expect(courseworkEditBlock(t1, cwSubject('returned'), open, open)).toBeNull()
    expect(courseworkEditBlock(who('teacher', 'rad', 't2'), cwSubject('draft'), open, open)).toMatch(/صلاحية/)
    expect(courseworkEditBlock(t1, cwSubject('draft'), closed, open)).toMatch(/مغلق/)
  })
  it('locks the coursework once submitted (only the system admin reopens it) or approved', () => {
    expect(courseworkEditBlock(t1, cwSubject('submitted'), open, open)).toMatch(/مدير النظام/)
    expect(courseworkEditBlock(t1, cwSubject('approved'), open, open)).toMatch(/معتمد/)
    expect(courseworkEditBlock(who('head', 'rad'), cwSubject('submitted'), open, open)).toMatch(/مرفوع/)
    expect(courseworkEditBlock(who('dean'), cwSubject('approved'), closed, open)).toBeNull()
  })
  it('locks the coursework when the final list is submitted or approved', () => {
    expect(courseworkEditBlock(t1, cwSubject('draft', 'submitted'), open, open)).toMatch(/مرسلة/)
    expect(courseworkEditBlock(t1, cwSubject('draft', 'approved'), open, open)).toMatch(/معتمدة/)
  })
  it('the teacher submits; the committee approves submitted coursework; senior management may approve directly', () => {
    expect(courseworkActions(t1, cwSubject('draft'), open, open)).toEqual({ submit: true, approve: false, reopen: false })
    expect(courseworkActions(t1, cwSubject('returned'), open, open).submit).toBe(true)
    expect(courseworkActions(t1, cwSubject('submitted'), open, open)).toEqual({ submit: false, approve: false, reopen: false })
    expect(courseworkActions(who('committee'), cwSubject('submitted'), open, open).approve).toBe(true)
    expect(courseworkActions(who('committee'), cwSubject('draft'), open, open).approve).toBe(false)
    expect(courseworkActions(who('admin'), cwSubject('draft'), open, open)).toMatchObject({ submit: false, approve: true })
  })
  it('only the system admin reopens submitted or approved coursework, before the final list is sent', () => {
    expect(courseworkActions(who('admin'), cwSubject('submitted'), open, open).reopen).toBe(true)
    expect(courseworkActions(who('admin'), cwSubject('approved'), open, open).reopen).toBe(true)
    expect(courseworkActions(who('admin'), cwSubject('approved', 'approved'), open, open).reopen).toBe(false)
    for (const r of ['dean', 'assistant_dean', 'committee', 'head'] as Role[]) {
      expect(courseworkActions(who(r, 'rad'), cwSubject('submitted'), open, open).reopen).toBe(false)
    }
  })
  it('has nothing to do for a subject without coursework', () => {
    expect(courseworkActions(t1, cwSubject('draft', 'draft', 0), open, open)).toEqual({ submit: false, approve: false, reopen: false })
  })
})

describe('account management', () => {
  it('follows the role hierarchy', () => {
    expect(manageableRoles(who('admin'))).toContain('admin')
    expect(manageableRoles(who('dean'))).not.toContain('admin')
    expect(manageableRoles(who('assistant_dean'))).toEqual(['committee', 'head', 'teacher'])
    expect(manageableRoles(who('teacher'))).toEqual([])
  })
  it('limits heads to teachers of their own department', () => {
    const head = who('head', 'rad')
    expect(canManageRole(head, 'teacher', 'rad')).toBe(true)
    expect(canManageRole(head, 'teacher', 'ans')).toBe(false)
    expect(canManageRole(head, 'head', 'rad')).toBe(false)
    expect(canManageUser(head, who('teacher', 'rad', 'x'))).toBe(true)
    expect(canManageUser(head, who('teacher', 'ans', 'y'))).toBe(false)
  })
  it('never manages own account through admin tools', () => {
    const a = who('admin')
    expect(canManageUser(a, a)).toBe(false)
  })
})
