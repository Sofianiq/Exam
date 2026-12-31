import { useQuery, useQueryClient } from '@tanstack/react-query'
import { printPage, usePrinting } from '../app/print'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ClipboardPen,
  CloudOff,
  EyeOff,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  Lock,
  PencilLine,
  Printer,
  RotateCcw,
  Search,
  Send,
  Undo2,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useParams, useSearchParams } from 'react-router-dom'
import { registerSaver } from '../app/pendingSaves'
import { classKeyOf, patchSavedGrades, useGrades, useInvalidate, useStudents, useSubjects } from '../app/queries'
import { effectiveRow } from '../app/results'
import { useSession } from '../app/session'
import { useConfirm, useToast } from '../components/feedback'
import { LoadError, failedQueries } from '../components/LoadError'
import { AttendancePrint } from '../components/grades/AttendancePrint'
import { CourseworkBadge, CourseworkStaffBar, CourseworkTeacherPanel } from '../components/grades/CourseworkPanel'
import { CourseworkPrint } from '../components/grades/CourseworkPrint'
import { GradeGrid } from '../components/grades/GradeGrid'
import { pasteMessage, type PastePlan, type PasteUndo } from '../components/grades/pasteGrades'
import { draftKey } from '../components/grades/localDrafts'
import { Round2Grid } from '../components/grades/Round2Grid'
import { SubjectPrint } from '../components/grades/SubjectPrint'
import { useGradeEditor } from '../components/grades/useGradeEditor'
import { Button, Callout, Card, Checkbox, Figures, Kbd, LoadingBlock, PageHeader, ProgressBar, Segmented, Shape, StatusBadge, StatusMark, cx } from '../components/ui'
import { backend } from '../data'
import { bandCounts, finalStats, sheetStats } from '../lib/calc'
import { markText } from '../lib/carried'
import { courseworkComplete, courseworkStats } from '../lib/coursework'
import { displayName, fmtDateTime, fmtNum, fmtPct, fmtTime, ofStudents, studentsText, yearLabel } from '../lib/format'
import { BAR_LABEL, CW_STATUS_LABEL, SHIFT_LABEL, SPECIAL_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import { barredFromRound2 } from '../lib/round1'
import { canViewAll, courseworkActions, courseworkEditBlock, gradeEditBlock, gradeEditBlockR2, gradesHiddenFor, isTeacherOnly, workflowActions } from '../lib/perm'
import type { GradeRowInput, Round, SpecialCode, Subject, SubjectStatus } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/**
 * لكل مادة نسخة مستقلة من الصفحة (key): الانتقال من مادة إلى أخرى للصف نفسه لا يحمل معه
 * درجات لم تُحفظ أو سبب تعديل أو بحثاً، فلا تُحفظ درجة مادة في مادة أخرى.
 */
export function GradeSheetPage() {
  const { subjectId = '' } = useParams()
  return <GradeSheet key={subjectId} subjectId={subjectId} />
}

function GradeSheet({ subjectId }: { subjectId: string }) {
  const printing = usePrinting()
  const [printWhat, setPrintWhat] = useState<'grades' | 'attendance'>('grades')
  // بعد الطباعة يعود Ctrl+P إلى طباعة قائمة الدرجات
  useEffect(() => {
    if (!printing) setPrintWhat('grades')
  }, [printing])
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const qc = useQueryClient()
  const subjectQ = useQuery({
    queryKey: ['subject', subjectId],
    queryFn: () => backend.getSubject(subjectId),
    enabled: !!subjectId,
    // عرض فوري من قائمة المواد المحمّلة مسبقاً ريثما تصل نسخة محدثة
    placeholderData: () => {
      for (const [, list] of qc.getQueriesData<Subject[]>({ queryKey: ['subjects'] })) {
        const hit = list?.find((x) => x.id === subjectId)
        if (hit) return hit
      }
      return undefined
    },
  })
  const subject = subjectQ.data ?? undefined
  const studentsQ = useStudents(subject ? classKeyOf(subject) : null)
  const gradesQ = useGrades(subject ? [subject.id] : [])
  const dept = s.deptById(subject?.department_id)
  const [reason, setReason] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [highlight, setHighlight] = useState(false)
  const [acting, setActing] = useState(false)
  const [sp, setSp] = useSearchParams()
  // التدريسي يُدخل السعي فقط ويرفعه إلى اللجنة؛ الامتحان النهائي (والدور الثاني) لا يصله أصلاً
  const teacherView = isTeacherOnly(s.profile)
  const round: Round = !teacherView && sp.get('round') === '2' ? 2 : 1
  const setRound = (r: Round) => {
    const next = new URLSearchParams(sp)
    if (r === 2) next.set('round', '2')
    else next.delete('round')
    setSp(next, { replace: true })
  }

  // بعد كل حفظ: تُكتب القيم المحفوظة في كل نسخ الدرجات المخزنة في الذاكرة (هذه المادة، الماستر شيت، النتائج) فلا تظهر
  // القيم القديمة عند العودة إلى الصفحة، وتُعلَّم كقديمة لتُجلب من الخادم عند فتحها (دون إعادة جلب الجدول المفتوح)
  const onSaved = useCallback(
    (rows: GradeRowInput[], at: string) => {
      patchSavedGrades(qc, subjectId, rows, at)
      void invalidate('progress', 'audit')
      void qc.invalidateQueries({ queryKey: ['grades'], refetchType: 'none' })
    },
    [invalidate, qc, subjectId],
  )
  const editor = useGradeEditor({
    subject,
    students: studentsQ.data,
    grades: gradesQ.data,
    settings: s.settings,
    reason,
    onSaved,
    courseworkOnly: teacherView,
    storageKey: draftKey(s.profile.id, subjectId),
  })

  const block = !subject ? 'loading' : round === 1 ? gradeEditBlock(s.profile, subject, s.settings, dept) : gradeEditBlockR2(s.profile, subject, s.settings, dept)
  const cwBlock = !subject ? 'loading' : courseworkEditBlock(s.profile, subject, s.settings, dept)
  const roundStatus = round === 1 ? subject?.status : subject?.r2_status
  const roundNote = round === 1 ? subject?.status_note : subject?.r2_note
  // تعديل القائمة المعتمدة (أو السعي المعتمد) بصلاحية الإدارة العليا يتطلب ذكر السبب
  const finNeedsReason = roundStatus === 'approved' && block == null
  const cwNeedsReason = round === 1 && cwBlock == null && (subject?.cw_status === 'approved' || subject?.status === 'approved')
  const approvedEdit = finNeedsReason || cwNeedsReason
  // لا يُسمح بالتعديل قبل وصول حالة المادة المحدثة والدرجات المسجلة من الخادم (جدول لم يُحمَّل ليس جدولاً فارغاً)
  const pending = subjectQ.isPlaceholderData || !gradesQ.data || !studentsQ.data
  const lockCw = round === 2 || cwBlock != null || (cwNeedsReason && !reason) || pending
  const lockFin = teacherView || block != null || (finNeedsReason && !reason) || pending
  const readOnly = round === 2 ? lockFin : lockCw && lockFin
  const actions = subject ? workflowActions(s.profile, subject, s.settings, dept, round) : null
  const cwActions = subject ? courseworkActions(s.profile, subject, s.settings, dept) : null

  const students = useMemo(() => studentsQ.data ?? [], [studentsQ.data])
  const numberOf = useMemo(() => new Map(students.map((st, i) => [st.id, i + 1])), [students])
  const shown = useMemo(() => {
    const t = normalizeArabic(search)
    return students.filter((st) => {
      if (t && !normalizeArabic(st.full_name).includes(t)) return false
      if (onlyMissing) {
        const p = editor.parsed[st.id]
        return st.status === 'active' && !p?.result.kept && !(teacherView && subject ? courseworkComplete(subject, p?.values) : p?.result.complete)
      }
      return true
    })
  }, [students, search, onlyMissing, editor.parsed, teacherView, subject])

  // المستوفي للمادة من سنة سابقة لا يؤديها: لا يُعدّ من طلبتها ولا من الناقص (CLAUDE.md القسم 3-هـ)
  const active = students.filter((st) => st.status === 'active' && !editor.parsed[st.id]?.result.kept)
  const results = active.map((st) => editor.parsed[st.id]?.result).filter((r): r is NonNullable<typeof r> => !!r)
  const stats = sheetStats(results)
  const bands = bandCounts(results.map((r) => r.total), s.settings.grade_scale)
  const incomplete = active.length - stats.complete
  // السعي: يُحسب من قيمه وحدها (ما يراه التدريسي)
  const cwStats = subject ? courseworkStats(subject, active.map((st) => editor.parsed[st.id]?.values)) : null
  const cwIncomplete = cwStats ? cwStats.count - cwStats.complete : 0
  // المادة 8 من تعليمات 11 لسنة 2026: من لا يحق لهم الدور الثاني يُعرفون من مواد الصف كلها لا من هذه المادة وحدها
  const checkBar = !teacherView && !!subject && !!s.settings.round1_rules?.[subject.year_id] && (round === 2 || subject.status === 'approved')
  const classSubjectsQ = useSubjects(subject ? classKeyOf(subject) : { year_id: '' }, checkBar)
  const classGradesQ = useGrades(checkBar ? (classSubjectsQ.data ?? []).map((x) => x.id) : [])
  const barLoading = checkBar && (!classSubjectsQ.data || !classGradesQ.data)
  const barFailed = checkBar ? failedQueries(classSubjectsQ, classGradesQ) : []
  const barred = useMemo(
    () => (checkBar && classSubjectsQ.data && classGradesQ.data ? barredFromRound2(classSubjectsQ.data, students, classGradesQ.data, s.settings) : new Map<string, never>()),
    [checkBar, classSubjectsQ.data, classGradesQ.data, students, s.settings],
  )
  const failedR1 = useMemo(() => students.filter((st) => st.status === 'active' && editor.parsed[st.id]?.result.complete && editor.parsed[st.id]?.result.needsR2), [students, editor.parsed])
  // الدور الثاني: الطلبة غير الناجحين في الدور الأول فقط، عدا من لا يحق لهم
  const r2Students = useMemo(() => failedR1.filter((st) => !barred.has(st.id)), [failedR1, barred])
  const r2Barred = failedR1.filter((st) => barred.has(st.id))
  const r2Shown = useMemo(() => {
    const t = normalizeArabic(search)
    return r2Students.filter((st) => !t || normalizeArabic(st.full_name).includes(t))
  }, [r2Students, search])
  const r2Results = r2Students.map((st) => editor.parsed[st.id].result)
  const r2Missing = r2Results.filter((r) => !r.r2Complete).length
  const r2Passed = r2Results.filter((r) => r.r2Complete && r.finalPassed).length
  // من حُدّثت درجته في هذه المادة بامتحان تحميل في سنة لاحقة
  const later = (subject ? (gradesQ.data ?? []) : []).flatMap((g) => {
    const r = g.carried ? effectiveRow(subject!, g, s.settings).result : null
    if (!r?.carried) return []
    const { before, year } = r.carried
    const name = students.find((st) => st.id === g.student_id)?.full_name ?? ''
    return [{ id: g.student_id, name, text: `${markText(before.finalTotal, before.finalSpecial)} ← ${markText(r.finalTotal, r.finalSpecial)}، ${yearLabel(year)}` }]
  })
  const teachers = subject?.teacher_ids.map((id) => displayName(s.profileById(id))).filter(Boolean).join(' + ') ?? ''

  // حماية التعديلات غير المحفوظة
  const editorRef = useRef(editor)
  editorRef.current = editor
  const confirmRef = useRef(confirm)
  confirmRef.current = confirm
  const blocker = useBlocker(({ currentLocation, nextLocation }) => editorRef.current.dirtyCount > 0 && currentLocation.pathname !== nextLocation.pathname)
  const blockerRef = useRef(blocker)
  blockerRef.current = blocker
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let cancelled = false
    void (async () => {
      const ok = await editorRef.current.flush()
      if (cancelled) return
      if (ok) return blockerRef.current.proceed?.()
      const leave = await confirmRef.current({
        title: 'تغييرات غير محفوظة',
        message:
          editorRef.current.invalidCount > 0
            ? 'توجد درجات بقيم غير صحيحة (باللون الأحمر) لم تُحفظ. هل تريد مغادرة الصفحة وتجاهلها؟'
            : 'توجد درجات لم تُحفظ بسبب تعذر الاتصال. إن بقيت في الصفحة ستُعاد المحاولة تلقائياً؛ وإن غادرت الآن فستُهمل. هل تريد المغادرة؟',
        confirmText: 'مغادرة دون حفظ',
        danger: true,
      })
      if (cancelled) return
      if (leave) {
        editorRef.current.discard()
        blockerRef.current.proceed?.()
      } else blockerRef.current.reset?.()
    })()
    return () => {
      cancelled = true
    }
  }, [blocker.state])

  // تسجيل الخروج يحفظ المعلَّق أولاً (الخروج لا يمر بتنبيه المغادرة)
  useEffect(() => registerSaver(() => editorRef.current.flush()), [])

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (editorRef.current.dirtyCount > 0) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void editorRef.current.flush()
      }
    }
    // حفظ فوري عند إخفاء الصفحة (تبديل التبويب أو إغلاق التطبيق على الهاتف)
    const onHide = () => {
      if (document.visibilityState === 'hidden') void editorRef.current.flush()
    }
    // إعادة محاولة الحفظ تلقائياً عند عودة الاتصال
    const onOnline = () => {
      if (editorRef.current.dirtyCount > 0) void editorRef.current.flush()
    }
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('keydown', onKey)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  if (subjectQ.isLoading || (subject && (studentsQ.isLoading || gradesQ.isLoading))) return <LoadingBlock label="جارٍ تحميل قائمة الدرجات…" />
  const failed = failedQueries(subjectQ, studentsQ, gradesQ)
  if (failed.length) return <LoadError queries={failed} title="تعذر تحميل قائمة الدرجات" />
  if (!subject) return <NotFoundPage title="المادة غير موجودة" message="قد تكون المادة محذوفة أو غير مسندة إليك." />
  if (gradesHiddenFor(s.profile, s.settings, dept)) {
    return (
      <div>
        <PageHeader title={subject.name} subtitle={`${dept?.name ?? ''} — ${TERM_LABEL[subject.term]}`} />
        <Card className="mx-auto max-w-xl px-6 py-10 text-center">
          <EyeOff className="mx-auto mb-3 size-5 text-faint" />
          <h2 className="text-title font-semibold text-ink">الدرجات محجوبة</h2>
          <p className="mt-2 text-body text-muted">
            أُغلق إدخال الدرجات من قبل الإدارة، وانتهت بذلك مهمة التدريسي في هذه المادة. درجات الطلبة سرية لدى اللجنة الامتحانية ولا يمكن عرضها حتى يُعاد فتح
            الإدخال.
          </p>
        </Card>
      </div>
    )
  }

  const refresh = () => invalidate('subject', 'subjects', 'progress', 'audit', 'grades')

  const onPaste = (plan: PastePlan, undo: PasteUndo) => {
    const m = pasteMessage(plan)
    if (m.tone === 'error') toast.error(m.text)
    else toast[m.tone](m.text, { label: 'تراجع', run: () => undo.forEach(([id, before]) => editor.update(id, before)) })
  }

  /** يحفظ المعلَّق قبل الإرسال أو الرفع، ويبيّن السبب الحقيقي إن تعذر (قيم غير صحيحة أو اتصال) */
  const flushBefore = async (what: string) => {
    if (await editor.flush()) return true
    const ed = editorRef.current
    toast.error(ed.invalidCount > 0 ? `صحح الخلايا المظللة باللون الأحمر قبل ${what}` : `توجد درجات لم تُحفظ بعد، ولا يمكن ${what} قبل حفظها. تحقق من الاتصال ثم أعد المحاولة.`)
    return false
  }

  const doSubmit = async () => {
    if (!(await flushBefore('الإرسال'))) return
    setHighlight(true)
    const missingNow = round === 1 ? incomplete : r2Missing
    const ok = await confirm({
      title: round === 1 ? 'إرسال القائمة إلى اللجنة الامتحانية' : 'إرسال نتائج الدور الثاني إلى اللجنة',
      message: (
        <div className="space-y-2">
          {missingNow > 0 && (
            <div className="rounded-lg bg-warning-soft px-3 py-2 text-warning">
              <b>تنبيه:</b> يوجد {studentsText(missingNow)} بدرجات ناقصة. يمكنك تسجيل حالة خاصة لهم (غائب/محروم/مؤجل).
            </div>
          )}
          {round === 1 && subject.coursework_max > 0 && subject.cw_status !== 'approved' && (
            <div className="rounded-lg bg-info-soft px-3 py-2 text-info">
              <b>السعي:</b> {CW_STATUS_LABEL[subject.cw_status]} — لم تعتمده اللجنة بعد، ويُعتمد مع اعتماد القائمة.
            </div>
          )}
          <p>بعد الإرسال لن تتمكن من تعديل الدرجات إلا إذا أعادت اللجنة القائمة إليك.</p>
        </div>
      ),
      confirmText: missingNow > 0 ? 'إرسال رغم النقص' : 'إرسال',
    })
    if (!ok) return
    await act(() => backend.setSubjectStatus(subject.id, 'submitted', null, round), 'تم إرسال القائمة إلى اللجنة الامتحانية')
  }

  const act = async (fn: () => Promise<void>, msg: string) => {
    setActing(true)
    try {
      await fn()
      toast.success(msg)
      await refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setActing(false)
    }
  }

  const doApprove = async () => {
    const missingNow = round === 1 ? incomplete : r2Missing
    if (missingNow > 0) setHighlight(true)
    const ok = await confirm({
      title: round === 1 ? 'اعتماد القائمة' : 'اعتماد نتائج الدور الثاني',
      message:
        missingNow > 0 ? (
          <span className="text-warning">تنبيه: يوجد {studentsText(missingNow)} بدرجات ناقصة. هل تريد الاعتماد رغم ذلك؟</span>
        ) : (
          'بعد الاعتماد تُغلق القائمة ولا يمكن تعديلها إلا من الإدارة العليا مع ذكر السبب.'
        ),
      confirmText: 'اعتماد',
    })
    if (ok) await act(() => backend.setSubjectStatus(subject.id, 'approved', null, round), 'تم اعتماد القائمة')
  }

  const doReturn = async () => {
    const note = await confirm({
      title: roundStatus === 'approved' ? 'إعادة فتح قائمة معتمدة' : 'إعادة القائمة للتعديل',
      message: 'ستُعاد القائمة إلى مقرر القسم ليعدّل درجات الامتحان النهائي ثم يعيد إرسالها.',
      input: { label: 'ملاحظة اللجنة (تظهر لمقرر القسم)', required: true, multiline: true, placeholder: 'مثال: يرجى مراجعة درجات العملي للطلبة…' },
      confirmText: 'إعادة القائمة',
    })
    if (typeof note === 'string') await act(() => backend.setSubjectStatus(subject.id, 'returned', note, round), 'تمت إعادة القائمة للتعديل')
  }

  const doDraft = async () => {
    const note = await confirm({
      title: 'إعادة القائمة إلى مسودة',
      input: { label: 'سبب الإجراء', required: true },
      confirmText: 'تأكيد',
    })
    if (typeof note === 'string') await act(() => backend.setSubjectStatus(subject.id, 'draft', note, round), 'أُعيدت القائمة إلى مسودة')
  }

  // ---------- السعي ----------
  const doSubmitCw = async () => {
    if (!(await flushBefore('الرفع'))) return
    setHighlight(true)
    const ok = await confirm({
      title: 'رفع السعي إلى اللجنة الامتحانية',
      message: (
        <div className="space-y-2">
          {cwIncomplete > 0 && (
            <div className="rounded-lg bg-warning-soft px-3 py-2 text-warning">
              <b>تنبيه:</b> لم يُدخل سعي {ofStudents(cwIncomplete)}.
            </div>
          )}
          <p>بعد الرفع يُقفل السعي ولا يمكنك تعديله إلا إذا أعاد مدير النظام فتحه لك.</p>
        </div>
      ),
      confirmText: cwIncomplete > 0 ? 'رفع رغم النقص' : 'رفع السعي',
    })
    if (ok) await act(() => backend.setCourseworkStatus(subject.id, 'submitted'), 'تم رفع السعي إلى اللجنة الامتحانية')
  }

  const doApproveCw = async () => {
    const ok = await confirm({
      title: 'اعتماد السعي',
      message:
        cwIncomplete > 0 ? (
          <span className="text-warning">تنبيه: لم يُدخل سعي {ofStudents(cwIncomplete)}. هل تريد اعتماد السعي رغم ذلك؟</span>
        ) : (
          'بعد الاعتماد يصبح السعي جاهزاً للنشر للطلبة، ولا يُعدَّل إلا من الإدارة العليا مع ذكر السبب.'
        ),
      confirmText: 'اعتماد السعي',
    })
    if (ok) await act(() => backend.setCourseworkStatus(subject.id, 'approved'), 'تم اعتماد السعي')
  }

  const doReopenCw = async () => {
    const note = await confirm({
      title: 'إعادة فتح السعي للتدريسي',
      message: 'سيتمكن التدريسي من تعديل السعي ثم رفعه إلى اللجنة من جديد.',
      input: { label: 'ملاحظة مدير النظام (تظهر للتدريسي)', required: true, multiline: true, placeholder: 'مثال: يرجى تصحيح سعي الطالب…' },
      confirmText: 'إعادة الفتح',
    })
    if (typeof note === 'string') await act(() => backend.setCourseworkStatus(subject.id, 'returned', note), 'أُعيد فتح السعي للتدريسي')
  }

  const startApprovedEdit = async () => {
    const r = await confirm({
      title: 'تعديل قائمة معتمدة',
      message: 'سيُسجَّل كل تعديل في سجل العمليات مع الدرجة القديمة والجديدة وسبب التعديل.',
      input: { label: 'سبب التعديل', required: true, placeholder: 'مثال: تصحيح خطأ في جمع درجة الطالب…' },
      confirmText: 'بدء التعديل',
    })
    if (typeof r === 'string') setReason(r)
  }

  const exportExcel = async () => {
    try {
      if (teacherView) {
        const { exportCourseworkXlsx } = await import('../lib/excel')
        await exportCourseworkXlsx({
          settings: s.settings,
          deptName: dept?.name ?? '',
          yearLabel: yearLabel(s.years.find((y) => y.id === subject.year_id)?.label),
          subject,
          teachers,
          students,
          values: Object.fromEntries(students.map((st) => [st.id, editor.parsed[st.id]?.values])),
          stats: cwStats!,
        })
        void backend.logEvent('report.export', `تصدير Excel (السعي) — ${subject.name}`)
        return
      }
      const { exportSubjectXlsx } = await import('../lib/excel')
      await exportSubjectXlsx({
        settings: s.settings,
        deptName: dept?.name ?? '',
        yearLabel: yearLabel(s.years.find((y) => y.id === subject.year_id)?.label),
        subject,
        teachers,
        students,
        rows: editor.parsed,
        stats: finalStats(results),
      })
      void backend.logEvent('report.export', `تصدير Excel — ${subject.name}`)
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          crumbs={
            <>
              {(canViewAll(s.profile) || s.profile.role === 'head') && dept ? (
                <>
                  <Link to={`/departments/${dept.id}`} className="hover:text-ink">
                    {dept.name}
                  </Link>
                  <ChevronLeft className="size-4" />
                  <Link to={`/class/${dept.id}/${subject.stage}/${subject.shift}?term=${subject.term}`} className="hover:text-ink">
                    {stageLabel(subject.stage)} — {SHIFT_LABEL[subject.shift]}
                  </Link>
                </>
              ) : (
                <Link to="/my-subjects" className="hover:text-ink">
                  موادي
                </Link>
              )}
              <ChevronLeft className="size-4" />
              <span>{TERM_LABEL[subject.term]}</span>
            </>
          }
          title={subject.name}
          subtitle={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {dept?.name} — {stageLabel(subject.stage)} — {SHIFT_LABEL[subject.shift]} — {TERM_LABEL[subject.term]}
              </span>
              <span className="text-faint">|</span>
              <span>التدريسي: {teachers || 'غير محدد'}</span>
            </span>
          }
          actions={
            <>
              {teacherView ? <CourseworkBadge status={subject.cw_status} prefix="السعي: " /> : <StatusBadge status={subject.status} />}
              {!teacherView && subject.status === 'approved' && r2Students.length > 0 && (
                <StatusMark tone="gold" shape="diamond">
                  الدور الثاني: {studentsText(r2Students.length)} — <StatusInline status={subject.r2_status} />
                </StatusMark>
              )}
              <Button size="sm" icon={<Printer className="size-4" />} onClick={() => {
                void backend.logEvent('report.print', `طباعة — ${subject.name}`)
                setPrintWhat('grades')
                printPage()
              }}>
                طباعة / PDF
              </Button>
              <Button size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={() => void exportExcel()}>
                Excel
              </Button>
            </>
          }
        />

        {!teacherView && (subject.status === 'approved' || round === 2 || r2Students.length > 0) && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Segmented<Round>
              value={round}
              onChange={setRound}
              options={[
                { value: 1, label: 'الدور الأول' },
                { value: 2, label: `الدور الثاني (${r2Students.length})`, disabled: subject.status !== 'approved' && round !== 2 },
              ]}
            />
            {round === 2 ? (
              <>
                <span className="text-xs text-muted">السعي الفصلي ثابت، ويُعاد إدخال درجة الامتحان النهائي فقط للطلبة غير الناجحين في الدور الأول.</span>
                {r2Students.length > 0 && (
                  <Button
                    size="sm"
                    className="ms-auto"
                    icon={<ClipboardPen className="size-4" />}
                    data-attendance-print
                    disabled={barLoading}
                    onClick={() => {
                      void backend.logEvent('report.print', `قائمة حضور الدور الثاني — ${subject.name}`)
                      setPrintWhat('attendance')
                      printPage()
                    }}
                  >
                    قائمة الحضور
                  </Button>
                )}
              </>
            ) : (
              subject.status !== 'approved' && (
                <span className="text-xs text-muted">يُفتح إدخال درجات الدور الثاني بعد اعتماد نتائج الدور الأول من اللجنة الامتحانية.</span>
              )
            )}
          </div>
        )}

        {/* السعي: للتدريسي مراحل الرفع وعلامة الاكتمال، ولأعضاء اللجنة حالته مع الاعتماد وإعادة الفتح */}
        {teacherView && subject.cw_status === 'returned' && subject.cw_note && (
          <Callout tone="warning" icon={<Undo2 className="size-4" />} title="أعاد مدير النظام فتح السعي لك" className="mb-4">
            {subject.cw_note}
            {subject.cw_reviewed_at && <span className="ms-2 text-xs opacity-75">({fmtDateTime(subject.cw_reviewed_at)})</span>}
          </Callout>
        )}
        {teacherView && subject.coursework_max > 0 && cwStats && (
          <CourseworkTeacherPanel
            subject={subject}
            complete={cwStats.complete}
            count={cwStats.count}
            canSubmit={!!cwActions?.submit && !pending}
            blockedBy={(subject.cw_status === 'draft' || subject.cw_status === 'returned') && cwBlock && cwBlock !== 'loading' ? cwBlock : null}
            acting={acting}
            onSubmit={() => void doSubmitCw()}
          />
        )}
        {!teacherView && round === 1 && subject.coursework_max > 0 && cwStats && cwActions && (
          <CourseworkStaffBar
            subject={subject}
            complete={cwStats.complete}
            count={cwStats.count}
            submittedBy={displayName(s.profileById(subject.cw_submitted_by ?? '')) || null}
            actions={pending ? { submit: false, approve: false, reopen: false } : cwActions}
            acting={acting}
            onSubmit={() => void doSubmitCw()}
            onApprove={() => void doApproveCw()}
            onReopen={() => void doReopenCw()}
          />
        )}

        {/* شريط الحالة والإجراءات */}
        <Card className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
            <span>
              السعي <b className="font-semibold text-ink tabular-nums">{subject.coursework_max}</b>
              {subject.cw_practical_max > 0 ? <span className="tabular-nums"> ({subject.coursework_max - subject.cw_practical_max}+{subject.cw_practical_max})</span> : ''}
            </span>
            {!teacherView && subject.practical_max > 0 && (
              <>
                <span className="text-faint">·</span>
                <span>
                  العملي النهائي <b className="font-semibold text-ink tabular-nums">{subject.practical_max}</b>
                </span>
              </>
            )}
            {!teacherView && (
              <>
                <span className="text-faint">·</span>
                <span>
                  {subject.practical_max > 0 ? 'النظري النهائي' : 'الامتحان النهائي'} <b className="font-semibold text-ink tabular-nums">{subject.final_max}</b>
                </span>
              </>
            )}
            {!teacherView && subject.ministerial && (
              <StatusMark tone="gold" shape="diamond">
                تقويمية (وزارية): يُشترط {subject.final_min ?? '—'} من {subject.final_max} في الامتحان النهائي
              </StatusMark>
            )}
          </div>
          {round === 1 && !teacherView && (
            <div className="flex items-center gap-2 text-meta whitespace-nowrap text-muted">
              <span>
                مكتمل <b className="font-semibold text-ink tabular-nums">{stats.complete}</b> من <span className="tabular-nums">{stats.count}</span>
              </span>
              <ProgressBar value={stats.count ? stats.complete / stats.count : 0} tone={stats.count && stats.complete >= stats.count ? 'success' : 'primary'} className="w-24" />
            </div>
          )}
          <SaveIndicator editor={editor} readOnly={readOnly} />
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {actions?.submit && !readOnly && (
              <Button variant="primary" size="sm" icon={<Send className="size-4" />} loading={acting} onClick={() => void doSubmit()}>
                إرسال القائمة إلى اللجنة
              </Button>
            )}
            {actions?.approve && (
              <Button variant="success" size="sm" icon={<CheckCircle2 className="size-4" />} loading={acting} onClick={() => void doApprove()}>
                اعتماد القائمة
              </Button>
            )}
            {actions?.giveBack && (
              <Button variant="secondary" size="sm" icon={<Undo2 className="size-4" />} loading={acting} onClick={() => void doReturn()}>
                {roundStatus === 'approved' ? 'إعادة فتح' : 'إعادة للتعديل'}
              </Button>
            )}
            {actions?.toDraft && roundStatus !== 'approved' && (
              <Button variant="ghost" size="sm" icon={<RotateCcw className="size-4" />} loading={acting} onClick={() => void doDraft()}>
                إلى مسودة
              </Button>
            )}
          </div>
        </Card>

        {!teacherView && roundStatus === 'returned' && roundNote && (
          <Callout tone="warning" icon={<Undo2 className="size-4" />} title="القائمة معادة من اللجنة الامتحانية" className="mb-4">
            {roundNote}
            {round === 1 && subject.reviewed_at && <span className="ms-2 text-xs opacity-75">({fmtDateTime(subject.reviewed_at)})</span>}
          </Callout>
        )}
        {!teacherView && block && block !== 'loading' && block !== 'ليست لديك صلاحية على درجات هذه المادة' && (
          <Callout tone={roundStatus === 'approved' ? 'success' : 'info'} icon={<Lock className="size-4" />} className="mb-4" title="القائمة للعرض فقط">
            {block}
          </Callout>
        )}
        {approvedEdit && !reason && (
          <Callout tone="success" icon={<CheckCircle2 className="size-4" />} className="mb-4" title={finNeedsReason ? 'هذه القائمة معتمدة' : 'السعي معتمد من اللجنة الامتحانية'}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{finNeedsReason ? 'يمكنك بصلاحيتك تعديلها مع تسجيل السبب في سجل العمليات.' : 'يمكنك بصلاحيتك تعديله مع تسجيل السبب في سجل العمليات.'}</span>
              <Button size="sm" icon={<PencilLine className="size-4" />} onClick={() => void startApprovedEdit()}>
                تعديل مع ذكر السبب
              </Button>
            </div>
          </Callout>
        )}
        {approvedEdit && reason && (
          <Callout tone="gold" icon={<PencilLine className="size-4" />} className="mb-4">
            وضع تعديل القائمة المعتمدة — السبب: <b>{reason}</b>
          </Callout>
        )}

        {editor.recoverable && (
          <Callout tone="warning" icon={<History className="size-4" />} className="mb-4" title="تعديلات من جلسة سابقة لم تصل إلى الخادم">
            <div className="flex flex-wrap items-center justify-between gap-3" data-recover-drafts>
              <span>
                {editor.recoverable.count > 0 && (
                  <>
                    حُفظت على هذا الجهاز تعديلات على درجات {ofStudents(editor.recoverable.count)} بتاريخ <span className="tabular-nums">{fmtDateTime(editor.recoverable.at)}</span>.{' '}
                  </>
                )}
                {editor.recoverable.count > 0 && readOnly && 'القائمة مقفلة الآن؛ يمكن استعادتها متى أُتيح تعديلها.'}
              </span>
              <span className="flex gap-2">
                {editor.recoverable.count > 0 && !readOnly && (
                  <Button size="sm" variant="primary" onClick={editor.restorePrevious}>
                    استعادتها وحفظها
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={editor.forgetPrevious}>
                  {editor.recoverable.count > 0 ? 'تجاهلها' : 'إخفاء'}
                </Button>
              </span>
            </div>
            {editor.recoverable.conflicts.length > 0 && (
              <div className="mt-2" data-recover-conflicts>
                عدّل مستخدم آخر الخلايا التالية بعد ذلك، فأُبقي على المسجل الآن. راجعها:
                <ul className="mt-1 list-disc ps-5">
                  {editor.recoverable.conflicts.slice(0, 8).map((c) => (
                    <li key={`${c.studentId}-${c.field}`}>
                      <span className="text-ink">{students.find((st) => st.id === c.studentId)?.full_name}</span> — {FIELD_LABEL[c.field]}: كتبتَ «{valueText(c.mine)}» والمسجل الآن «{valueText(c.current)}»
                    </li>
                  ))}
                  {editor.recoverable.conflicts.length > 8 && <li>و{editor.recoverable.conflicts.length - 8} غيرها</li>}
                </ul>
              </div>
            )}
          </Callout>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
            <input className="field ps-9" placeholder="بحث باسم الطالب…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {round === 1 && <Checkbox checked={onlyMissing} onChange={setOnlyMissing} label={`عرض الناقص فقط (${teacherView ? cwIncomplete : incomplete})`} />}
          {round === 1 && <Checkbox checked={highlight} onChange={setHighlight} label="تظليل الخلايا الناقصة" />}
          {!readOnly && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
              <Info className="size-4 shrink-0 text-faint" />
              <span>الصق من Excel: عمود الدرجات بترتيب القائمة، أو الاسم مع الدرجة فتُطابَق بالأسماء</span>
              <span>«غ» غائب بلا عذر، «ح» محروم، «م» مؤجل بعذر</span>
              <span className="flex items-center gap-1">
                الأسهم و<Kbd>Enter</Kbd> للتنقل
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Ctrl S</Kbd> للحفظ
              </span>
            </span>
          )}
        </div>

        {students.length === 0 ? (
          <Callout tone="warning" icon={<AlertTriangle className="size-4" />} title="لا يوجد طلبة في هذا الصف">
            يجب على مقرر القسم إضافة أسماء الطلبة أولاً من صفحة «قائمة الطلبة».
          </Callout>
        ) : round === 2 ? (
          barFailed.length > 0 ? (
            <LoadError queries={barFailed} title="تعذر التحقق ممن يحق لهم الدور الثاني" />
          ) : barLoading ? (
            <LoadingBlock label="جارٍ التحقق ممن يحق لهم الدور الثاني…" />
          ) : r2Students.length === 0 ? (
            <Callout tone="success" icon={<CheckCircle2 className="size-4" />} title="لا يوجد طلبة للدور الثاني">
              {r2Barred.length ? 'كل من لم يجتز هذه المادة راسب في الدور الأول.' : 'جميع الطلبة ناجحون في الدور الأول لهذه المادة.'}
            </Callout>
          ) : (
            <div className="card relative max-h-[calc(100dvh-14rem)] min-h-60 overflow-auto scrollbar-thin">
              <Round2Grid
                subject={subject}
                students={r2Shown}
                numberOf={numberOf}
                drafts={editor.drafts}
                parsed={editor.parsed}
                readOnly={readOnly}
                onChange={editor.update}
                roster={r2Students}
                onPaste={onPaste}
                noPostpone={!!s.settings.round1_rules?.[subject.year_id]}
              />
            </div>
          )
        ) : (
          <div className="card relative max-h-[calc(100dvh-14rem)] min-h-80 overflow-auto scrollbar-thin">
            <GradeGrid
              subject={subject}
              students={shown}
              numberOf={numberOf}
              drafts={editor.drafts}
              parsed={editor.parsed}
              readOnly={readOnly}
              lock={{ coursework: lockCw, final: lockFin }}
              courseworkOnly={teacherView}
              highlightMissing={highlight}
              dirtyIds={editor.dirtyIds}
              onChange={editor.update}
              roster={students}
              onPaste={onPaste}
            />
          </div>
        )}

        {round === 2 && !barLoading && r2Barred.length > 0 && (
          <p className="mt-3 text-meta text-muted" data-r2-barred>
            لا يحق لهم الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026):{' '}
            {r2Barred.map((st, i) => (
              <Fragment key={st.id}>
                {i > 0 && '، '}
                <Link to={`/student/${st.id}`} className="font-medium text-ink hover:text-primary-text hover:underline">
                  {st.full_name}
                </Link>{' '}
                ({BAR_LABEL[barred.get(st.id)!]})
              </Fragment>
            ))}
            . الغائب بعذر مشروع يُسجَّل «مؤجلاً» في الدور الأول فيعود إلى القائمة.
          </p>
        )}

        {/* السجل كما اعتُمد في سنته؛ وما حُدّث بعده بامتحان تحميل يُذكر تحته */}
        {later.length > 0 && (
          <p className="mt-3 text-meta text-muted" data-carried-later>
            حُدّثت لاحقاً بامتحان التحميل (والقائمة أعلاه كما اعتُمدت في سنتها):{' '}
            {later.map((x, i) => (
              <Fragment key={x.id}>
                {i > 0 && '، '}
                <Link to={`/student/${x.id}`} className="font-medium text-ink hover:text-primary-text hover:underline">
                  {x.name}
                </Link>{' '}
                ({x.text})
              </Fragment>
            ))}
          </p>
        )}

        {/* الإحصائيات */}
        {round === 2 && (
          <Figures
            className="mt-4"
            items={[
              { label: 'طلبة الدور الثاني', value: r2Students.length },
              { label: 'أُدخلت درجاتهم', value: `${r2Students.length - r2Missing}/${r2Students.length}` },
              { label: 'ناجحون في الدور الثاني', value: r2Passed, tone: 'success' },
              { label: 'غير ناجحين', value: r2Results.filter((r) => r.r2Complete && !r.finalPassed).length, tone: 'danger' },
            ]}
          />
        )}
        {teacherView && cwStats && (
          <Figures
            className="mt-4"
            cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
            items={[
              { label: 'عدد الطلبة', value: cwStats.count },
              { label: 'أُدخل سعيهم', value: `${cwStats.complete}/${cwStats.count}` },
              { label: 'حالات خاصة', value: stats.special, tone: 'warning' },
              { label: 'أعلى / أدنى', value: cwStats.max == null ? '—' : `${fmtNum(cwStats.max)} / ${fmtNum(cwStats.min)}` },
              { label: 'معدل السعي', value: cwStats.avg == null ? '—' : fmtNum(cwStats.avg) },
            ]}
          />
        )}
        <Figures
          className={cx('mt-4', (round === 2 || teacherView) && 'hidden')}
          cols="grid-cols-2 sm:grid-cols-4 xl:grid-cols-8"
          items={[
            { label: 'عدد الطلبة', value: stats.count },
            { label: 'مكتمل', value: `${stats.complete}/${stats.count}` },
            { label: 'الناجحون', value: stats.pass, tone: 'success' },
            { label: 'الراسبون', value: stats.fail, tone: 'danger' },
            { label: 'حالات خاصة', value: stats.special, tone: 'warning' },
            { label: 'أعلى / أدنى', value: stats.max == null ? '—' : `${fmtNum(stats.max)} / ${fmtNum(stats.min)}` },
            { label: 'المعدل', value: stats.avg == null ? '—' : fmtNum(stats.avg) },
            { label: 'نسبة النجاح', value: fmtPct(stats.passRate) },
          ]}
        />
        {round === 1 && !teacherView && stats.graded > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
            <span className="font-medium">توزيع التقديرات:</span>
            {bands.map((b) => (
              <span key={b.label} className={b.min >= s.settings.pass_mark ? '' : 'text-danger'}>
                {b.label} <span className="tabular-nums">({b.min}–{b.upper})</span>: <b className={cx('font-semibold tabular-nums', b.min >= s.settings.pass_mark ? 'text-ink' : 'text-danger')}>{b.count}</b>
              </span>
            ))}
          </p>
        )}
      </div>

      {printing &&
        (printWhat === 'attendance' ? (
          <AttendancePrint sheets={[{ subject, students: r2Students, teachers }]} />
        ) : teacherView && cwStats ? (
          <CourseworkPrint subject={subject} students={students} parsed={editor.parsed} stats={cwStats} teachers={teachers} />
        ) : (
          <SubjectPrint subject={subject} students={students} parsed={editor.parsed} stats={finalStats(results)} teachers={teachers} />
        ))}
    </div>
  )
}

const FIELD_LABEL: Partial<Record<string, string>> = {
  cw_theory: 'السعي',
  cw_practical: 'السعي العملي',
  final_practical: 'العملي النهائي',
  final_theory: 'الامتحان النهائي',
  special: 'الحالة الخاصة',
  note: 'الملاحظة',
  r2_final_practical: 'العملي النهائي (الدور الثاني)',
  r2_final_theory: 'الامتحان النهائي (الدور الثاني)',
  r2_special: 'حالة الدور الثاني',
}
const valueText = (v: string) => (v === '' ? 'فارغ' : (SPECIAL_LABEL[v as SpecialCode] ?? v))

/** حالة الحفظ الحية: شكل ولون ونص لكل حالة (الحالات والنصوص كما كانت، وdata-save-state للاختبارات) */
function SaveIndicator({ editor, readOnly }: { editor: ReturnType<typeof useGradeEditor>; readOnly: boolean }) {
  const base = 'flex items-center gap-1.5 text-meta'
  if (readOnly && editor.dirtyCount === 0) {
    return editor.lastSaved ? (
      <span data-save-state="readonly" className={cx(base, 'text-muted')}>
        آخر تحديث: <span className="tabular-nums">{fmtDateTime(editor.lastSaved)}</span>
      </span>
    ) : null
  }
  if (editor.saving)
    return (
      <span data-save-state="saving" className={cx(base, 'text-info')}>
        <Loader2 className="size-4 animate-spin" /> جارٍ الحفظ…
      </span>
    )
  if (editor.saveError)
    return (
      <span data-save-state="error" className={cx(base, 'font-medium text-danger')}>
        <CloudOff className="size-4" /> لم يتم الحفظ: {editor.saveError}
        <button className="font-semibold underline" onClick={() => void editor.save()}>
          إعادة المحاولة الآن
        </button>
      </span>
    )
  if (editor.invalidCount > 0)
    return (
      <span data-save-state="invalid" className={cx(base, 'font-medium text-danger')}>
        <AlertTriangle className="size-4" /> {studentsText(editor.invalidCount)} بقيم غير صحيحة لن تُحفظ حتى تصحيحها
      </span>
    )
  if (editor.dirtyCount > 0)
    return (
      <span data-save-state="pending" className={cx(base, 'text-gold-text')}>
        <Shape kind="diamond" size={8} className="text-gold" /> تغييرات بانتظار الحفظ…
      </span>
    )
  return editor.lastSaved ? (
    <span data-save-state="saved" className={cx(base, 'text-ink')}>
      <Shape kind="dot" size={8} className="text-success" /> محفوظ — <span className="tabular-nums">{fmtTime(editor.lastSaved)}</span>
    </span>
  ) : (
    <span className={cx(base, 'text-muted')}>الحفظ تلقائي أثناء الإدخال</span>
  )
}

function StatusInline({ status }: { status: SubjectStatus }) {
  return <b>{{ draft: 'قيد الإدخال', submitted: 'بانتظار التدقيق', returned: 'معادة', approved: 'معتمدة' }[status]}</b>
}
