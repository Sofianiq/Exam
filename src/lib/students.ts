import type { Student } from './types'

/** ما يصل إلى التدريسي من سجل الطالب: ما تحتاجه قائمة السعي وحده، بلا رمز التحقق ولا الملاحظات وبيانات البوابة والحجب */
export const teacherStudent = (s: Omit<Student, 'notes' | 'verify_code'>): Student => ({
  id: s.id,
  year_id: s.year_id,
  department_id: s.department_id,
  stage: s.stage,
  shift: s.shift,
  seq: s.seq,
  full_name: s.full_name,
  status: s.status,
  student_no: s.student_no ?? null,
  gender: s.gender ?? null,
  notes: null,
  verify_code: '',
})
