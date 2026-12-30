import { ArrowDown, ArrowDownAZ, ArrowUp, ChevronsUp, ClipboardPaste, IdCard, Pencil, Printer, Trash2, Users } from 'lucide-react'
import { printPage, usePrinting } from '../app/print'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useInvalidate, useStudents } from '../app/queries'
import { useSession } from '../app/session'
import { backend } from '../data'
import { nameKey } from '../app/health'
import { byName } from '../app/official'
import { sourceYearOf } from '../app/promotion'
import { GENDER_LABEL, STUDENT_STATUS_LABEL } from '../lib/labels'
import { cleanName, parseStudentRows, splitDuplicates, toLatinDigits, type Gender } from '../lib/parse'
import { canManageDepartment, canSeeDepartment } from '../lib/perm'
import type { ClassKey, Student, StudentStatus } from '../lib/types'
import { useConfirm, useToast } from './feedback'
import { PrintHeader, PrintSignatures } from './PrintParts'
import { LoadError, failedQueries } from './LoadError'
import { Button, Callout, Card, EmptyState, Field, IconButton, Input, LoadingBlock, Modal, Select, Textarea, buttonClass, cx, StatusMark } from './ui'
import { ofStudents, studentsText, yearLabel } from '../lib/format'

export function StudentsTab({ classKey }: { classKey: ClassKey }) {
  const printing = usePrinting()
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const q = useStudents(classKey)
  const list = q.data ?? []
  const manage = canManageDepartment(s.profile, classKey.department_id)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [edit, setEdit] = useState<Student | null>(null)
  const [busyMove, setBusyMove] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const active = list.filter((x) => x.status === 'active').length
  const noGender = list.filter((x) => !x.gender).length
  const hasNumbers = list.some((x) => x.student_no)
  const alphabetical = useMemo(() => [...(q.data ?? [])].sort((a, b) => byName({ id: a.id, name: a.full_name }, { id: b.id, name: b.full_name })).map((x) => x.id), [q.data])
  const sorted = list.every((x, i) => x.id === alphabetical[i])
  const previous = sourceYearOf(s.years, s.years.find((y) => y.id === classKey.year_id))

  const setGender = async (st: Student, gender: Gender) => {
    try {
      await backend.setStudentDetails([{ id: st.id, gender }])
      await invalidate('students')
    } catch (e) {
      toast.error(e)
    }
  }

  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir
    if (j < 0 || j >= list.length) return
    const ids = list.map((x) => x.id)
    ;[ids[idx], ids[j]] = [ids[j], ids[idx]]
    return reorder(ids)
  }

  const sortByName = async () => {
    const ok = await confirm({
      title: 'ترتيب الطلبة هجائياً',
      message: 'يتغير تسلسل طلبة هذا الصف في كل القوائم والماستر شيت، ولا تتغير درجاتهم. الترتيب الحالي لا يُستعاد بعد ذلك إلا يدوياً.',
      confirmText: 'ترتيب هجائي',
    })
    if (ok) await reorder(alphabetical)
  }

  const reorder = async (ids: string[]) => {
    setBusyMove(true)
    try {
      await backend.reorderStudents(ids)
      await invalidate('students', 'grades')
    } catch (e) {
      toast.error(e)
    } finally {
      setBusyMove(false)
    }
  }

  const remove = async (st: Student) => {
    const ok = await confirm({
      title: 'حذف طالب',
      message: (
        <>
          هل تريد حذف الطالب <b>{st.full_name}</b> من القائمة؟ إذا كانت لديه درجات مسجلة فالأفضل تغيير حالته إلى «منسحب».
        </>
      ),
      confirmText: 'حذف',
      danger: true,
    })
    if (!ok) return
    try {
      await backend.deleteStudent(st.id)
      toast.success('تم حذف الطالب')
      void invalidate('students', 'progress', 'grades')
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <>
      <Card className="no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h3 className="font-semibold">قائمة الطلبة</h3>
            <p className="text-xs text-muted">
              {studentsText(list.length)}، والمستمرون منهم {active}. التسلسل ثابت كما أُدخل ولا يتغير تلقائياً.
              {noGender > 0 && ` ${noGender} بلا جنس مسجل (تحتاجه القوائم الرسمية والإحصاءات).`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {list.length > 0 && (
              <Button size="sm" icon={<Printer className="size-4" />} onClick={printPage}>
                طباعة القائمة
              </Button>
            )}
            {manage && !sorted && (
              <Button size="sm" icon={<ArrowDownAZ className="size-4" />} loading={busyMove} onClick={() => void sortByName()}>
                ترتيب هجائي
              </Button>
            )}
            {manage && list.length > 0 && (
              <Button size="sm" icon={<IdCard className="size-4" />} onClick={() => setDetailsOpen(true)}>
                الجنس والرقم الجامعي
              </Button>
            )}
            {manage && (
              <Button size="sm" variant="primary" icon={<ClipboardPaste className="size-4" />} onClick={() => setPasteOpen(true)}>
                إضافة طلبة (نسخ ولصق)
              </Button>
            )}
          </div>
        </div>
        {q.isLoading ? (
          <LoadingBlock />
        ) : failedQueries(q).length ? (
          <LoadError queries={failedQueries(q)} title="تعذر تحميل قائمة الطلبة" />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5" />}
            title="لا يوجد طلبة في هذا الصف"
            action={
              manage && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" icon={<ClipboardPaste className="size-4" />} onClick={() => setPasteOpen(true)}>
                    لصق أسماء الطلبة
                  </Button>
                  {previous && (
                    <Link to="/promotion" className={buttonClass('secondary')}>
                      <ChevronsUp /> ترحيل طلبة {yearLabel(previous.label)}
                    </Link>
                  )}
                </div>
              )
            }
          >
            انسخ عمود الأسماء من ملف Excel أو Google Sheets أو Word والصقه دفعة واحدة. يُحفظ الترتيب كما هو.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-12 text-center">ت</th>
                  <th>اسم الطالب</th>
                  <th>الجنس</th>
                  {hasNumbers && <th>الرقم الجامعي</th>}
                  <th>الحالة</th>
                  <th>ملاحظات</th>
                  {manage && <th className="w-40" />}
                </tr>
              </thead>
              <tbody>
                {list.map((st, i) => (
                  <tr key={st.id} className={cx(st.status !== 'active' && 'opacity-60')}>
                    <td className="text-center tabular-nums text-muted">{i + 1}</td>
                    <td className="font-medium">
                      {manage || canSeeDepartment(s.profile, classKey.department_id) ? (
                        <Link to={`/student/${st.id}`} className="hover:text-primary-text hover:underline">
                          {st.full_name}
                        </Link>
                      ) : (
                        st.full_name
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      {st.gender ? (
                        GENDER_LABEL[st.gender]
                      ) : manage ? (
                        <span className="inline-flex gap-1" data-set-gender>
                          {(['male', 'female'] as Gender[]).map((g) => (
                            <Button key={g} size="sm" variant="ghost" aria-label={`${st.full_name}: ${GENDER_LABEL[g]}`} onClick={() => void setGender(st, g)}>
                              {GENDER_LABEL[g]}
                            </Button>
                          ))}
                        </span>
                      ) : (
                        <span className="text-faint">غير مسجل</span>
                      )}
                    </td>
                    {hasNumbers && <td className="tabular-nums text-muted">{st.student_no}</td>}
                    <td>
                      <StatusMark tone={st.status === 'active' ? 'success' : st.status === 'withdrawn' ? 'danger' : 'warning'} shape={st.status === 'active' ? 'dot' : st.status === 'withdrawn' ? 'cross' : 'triangle'}>
                        {STUDENT_STATUS_LABEL[st.status]}
                      </StatusMark>
                    </td>
                    <td className="text-sm text-muted">{st.notes}</td>
                    {manage && (
                      <td>
                        <div className="flex justify-end">
                          <IconButton label="نقل للأعلى" disabled={busyMove || i === 0} onClick={() => void move(i, -1)}>
                            <ArrowUp className="size-4" />
                          </IconButton>
                          <IconButton label="نقل للأسفل" disabled={busyMove || i === list.length - 1} onClick={() => void move(i, 1)}>
                            <ArrowDown className="size-4" />
                          </IconButton>
                          <IconButton label="تعديل" onClick={() => setEdit(st)}>
                            <Pencil className="size-4" />
                          </IconButton>
                          <IconButton label="حذف" className="hover:bg-danger-soft! hover:text-danger!" onClick={() => void remove(st)}>
                            <Trash2 className="size-4" />
                          </IconButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* نسخة الطباعة — تُرسم عند الطباعة فقط */}
      {printing && (
      <div className="print-only">
        <PrintHeader classKey={classKey} title="قائمة أسماء الطلبة" />
        <table className="print-table">
          <thead>
            <tr>
              <th style={{ width: '8%' }}>ت</th>
              <th>اسم الطالب</th>
              <th style={{ width: '15%' }}>الحالة</th>
              <th style={{ width: '25%' }}>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            {list.map((st, i) => (
              <tr key={st.id}>
                <td>{i + 1}</td>
                <td className="name">{st.full_name}</td>
                <td>{STUDENT_STATUS_LABEL[st.status]}</td>
                <td>{st.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <PrintSignatures labels={['مقرر القسم', 'رئيس القسم']} />
      </div>
      )}

      <PasteStudentsDialog open={pasteOpen} onClose={() => setPasteOpen(false)} classKey={classKey} existing={list.map((x) => x.full_name)} />
      <EditStudentDialog student={edit} onClose={() => setEdit(null)} />
      <StudentDetailsDialog open={detailsOpen} onClose={() => setDetailsOpen(false)} students={list} />
    </>
  )
}

function PasteStudentsDialog({ open, onClose, classKey, existing }: { open: boolean; onClose: () => void; classKey: ClassKey; existing: string[] }) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(() => splitDuplicates(parseStudentRows(text), existing), [text, existing])
  const withDetails = parsed.fresh.filter((x) => x.gender || x.student_no)

  const save = async () => {
    if (parsed.fresh.length === 0) return
    setBusy(true)
    try {
      const r = await backend.addStudents(
        classKey,
        parsed.fresh.map((x) => x.name),
      )
      if (withDetails.length) {
        const ids = new Map((await backend.listStudents(classKey)).map((x) => [x.full_name, x.id]))
        await backend.setStudentDetails(
          withDetails.flatMap((x) => {
            const id = ids.get(x.name)
            return id ? [{ id, ...(x.gender ? { gender: x.gender } : {}), ...(x.student_no ? { student_no: x.student_no } : {}) }] : []
          }),
        )
      }
      toast.success(`تمت إضافة ${ofStudents(r.added)}${r.skipped.length ? ` (تم تجاهل ${r.skipped.length} مكرر)` : ''}`)
      setText('')
      void invalidate('students', 'progress')
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="إضافة طلبة بالنسخ واللصق"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" loading={busy} disabled={parsed.fresh.length === 0} onClick={save}>
            إضافة {parsed.fresh.length ? ofStudents(parsed.fresh.length) : 'الطلبة'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Field label="الصق أسماء الطلبة هنا (اسم في كل سطر)" hint="الصق عمود الأسماء من Excel أو Google Sheets، ومعه إن وُجد: التسلسل والجنس (ذكر/أنثى) والرقم الجامعي. تُحذف الأرقام والفراغات الزائدة تلقائياً.">
            <Textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-80 font-medium"
              placeholder={'احمد علي حسين كاظم\nزينب محمد جاسم عبد الله\n…'}
            />
          </Field>
        </div>
        <div>
          <div className="label">المعاينة — سيُضاف الطلبة بهذا الترتيب بعد آخر طالب ({existing.length})</div>
          <div className="h-80 overflow-y-auto rounded-lg border border-line bg-surface-2/50">
            {parsed.fresh.length === 0 && parsed.dup.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted">ستظهر الأسماء هنا بعد اللصق</p>
            ) : (
              <ol className="divide-y divide-line text-sm">
                {parsed.fresh.map((x, i) => (
                  <li key={`f${i}`} className="flex gap-3 px-3 py-1.5">
                    <span className="w-8 text-end tabular-nums text-muted">{existing.length + i + 1}</span>
                    <span className="flex-1">{x.name}</span>
                    <span className="text-xs text-muted tabular-nums">{[x.gender && GENDER_LABEL[x.gender], x.student_no].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
                {parsed.dup.map((x, i) => (
                  <li key={`d${i}`} className="flex gap-3 bg-warning-soft px-3 py-1.5 text-warning">
                    <span className="w-8 text-end">—</span>
                    <span className="flex-1">{x.name}</span>
                    <span className="text-xs">مكرر — سيتم تجاهله</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {parsed.dup.length > 0 && (
            <Callout tone="warning" className="mt-3">
              {parsed.dup.length} اسم مكرر (موجود في القائمة أو مكتوب مرتين) ولن يُضاف.
            </Callout>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function EditStudentDialog({ student, onClose }: { student: Student | null; onClose: () => void }) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [name, setName] = useState('')
  const [status, setStatus] = useState<StudentStatus>('active')
  const [notes, setNotes] = useState('')
  const [gender, setGender] = useState<Gender | ''>('')
  const [no, setNo] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  if (student && loadedFor !== student.id) {
    setLoadedFor(student.id)
    setName(student.full_name)
    setStatus(student.status)
    setNotes(student.notes ?? '')
    setGender(student.gender ?? '')
    setNo(student.student_no ?? '')
  }
  if (!student && loadedFor) setLoadedFor(null)

  const save = async () => {
    if (!student) return
    setBusy(true)
    try {
      await backend.updateStudent(student.id, { full_name: cleanName(name), status, notes: notes.trim() || null, gender: gender || null, student_no: toLatinDigits(no).trim() || null })
      toast.success('تم حفظ بيانات الطالب')
      void invalidate('students', 'progress')
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!student}
      onClose={onClose}
      size="sm"
      title="تعديل بيانات الطالب"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            حفظ
          </Button>
        </>
      }
    >
      <form
        className="space-y-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="الاسم الرباعي">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="الجنس">
            <Select value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
              <option value="">غير مسجل</option>
              <option value="male">{GENDER_LABEL.male}</option>
              <option value="female">{GENDER_LABEL.female}</option>
            </Select>
          </Field>
          <Field label="الرقم الجامعي">
            <Input value={no} inputMode="numeric" dir="ltr" className="text-start" onChange={(e) => setNo(e.target.value)} />
          </Field>
        </div>
        <Field label="الحالة" hint="الطالب المنسحب أو المؤجل لا يُحتسب في نسب الإنجاز والنجاح">
          <Select value={status} onChange={(e) => setStatus(e.target.value as StudentStatus)}>
            {Object.entries(STUDENT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="ملاحظات">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

type Match = { student: Student; gender: Gender | null; student_no: string | null }

/** يطابق الصفوف الملصقة بأسماء طلبة الصف: لا يُعدَّل إلا من طابق اسمه طالباً واحداً، ولا تُمحى قيمة موجودة بخلية فارغة */
function matchDetails(text: string, students: Student[]) {
  const byKey = new Map<string, Student[]>()
  for (const st of students) byKey.set(nameKey(st.full_name), [...(byKey.get(nameKey(st.full_name)) ?? []), st])
  const changes: Match[] = []
  const unknown: string[] = []
  let same = 0
  for (const row of parseStudentRows(text)) {
    const found = byKey.get(nameKey(row.name)) ?? []
    if (found.length !== 1) unknown.push(row.name)
    else {
      const st = found[0]
      const gender = row.gender && row.gender !== st.gender ? row.gender : null
      const student_no = row.student_no && row.student_no !== st.student_no ? row.student_no : null
      if (gender || student_no) changes.push({ student: st, gender, student_no })
      else same++
    }
  }
  return { changes, unknown, same }
}

function StudentDetailsDialog({ open, onClose, students }: { open: boolean; onClose: () => void; students: Student[] }) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const { changes, unknown, same } = useMemo(() => matchDetails(text, students), [text, students])

  const save = async () => {
    setBusy(true)
    try {
      const n = await backend.setStudentDetails(changes.map((c) => ({ id: c.student.id, ...(c.gender ? { gender: c.gender } : {}), ...(c.student_no ? { student_no: c.student_no } : {}) })))
      toast.success(`حُفظت بيانات ${ofStudents(n)}`)
      setText('')
      void invalidate('students')
      onClose()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  const value = (now: string | null | undefined, next: string | null) =>
    next ? (
      now ? (
        <>
          <span className="text-muted line-through">{now}</span> {next}
        </>
      ) : (
        next
      )
    ) : (
      ''
    )

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="الجنس والرقم الجامعي"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" loading={busy} disabled={changes.length === 0} onClick={save} data-save-details>
            حفظ بيانات {changes.length ? ofStudents(changes.length) : 'الطلبة'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="الصق الأعمدة من Excel: الاسم والجنس والرقم الجامعي"
          hint="بأي ترتيب، ويكفي عمود الاسم مع أحدهما. تُطابَق الصفوف بالأسماء (لا فرق بين أ وا، ولا بين ة وه)، ولا تُمحى قيمة مسجلة إذا كانت خليتها فارغة."
        >
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} className="min-h-80 font-medium" placeholder={'احمد علي حسين كاظم\tذكر\t20250001\nزينب محمد جاسم\tأنثى\t20250002\n…'} />
        </Field>
        <div>
          <div className="label">المعاينة</div>
          <div className="h-80 overflow-y-auto rounded-lg border border-line bg-surface-2/50">
            {changes.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted">{text.trim() ? 'لا يوجد ما يتغير في الصفوف الملصقة' : 'ستظهر البيانات هنا بعد اللصق'}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody className="divide-y divide-line">
                  {changes.map((c) => (
                    <tr key={c.student.id}>
                      <td className="px-3 py-1.5">{c.student.full_name}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{value(c.student.gender && GENDER_LABEL[c.student.gender], c.gender && GENDER_LABEL[c.gender])}</td>
                      <td className="px-3 py-1.5 tabular-nums whitespace-nowrap">{value(c.student.student_no, c.student_no)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {(unknown.length > 0 || same > 0) && (
            <p className="mt-2 text-meta text-muted">
              {same > 0 && `${same} بلا تغيير. `}
              {unknown.length > 0 && (
                <span className="text-warning">
                  {unknown.length} لم يُطابَق اسمه بطالب واحد في هذا الصف: {unknown.slice(0, 6).join('، ')}
                  {unknown.length > 6 && ` و${unknown.length - 6} غيرهم`}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
