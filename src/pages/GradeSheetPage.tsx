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
  Info,
  Loader2,
  Lock,
  PencilLine,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  Undo2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useParams, useSearchParams } from 'react-router-dom'
import { classKeyOf, useGrades, useInvalidate, useStudents } from '../app/queries'
import { useSession } from '../app/session'
import { useConfirm, useToast } from '../components/feedback'
import { AttendancePrint } from '../components/grades/AttendancePrint'
import { GradeGrid } from '../components/grades/GradeGrid'
import { Round2Grid } from '../components/grades/Round2Grid'
import { SubjectPrint } from '../components/grades/SubjectPrint'
import { useGradeEditor } from '../components/grades/useGradeEditor'
import { Badge, Button, Callout, Card, Checkbox, LoadingBlock, PageHeader, Segmented, StatusBadge, cx } from '../components/ui'
import { backend } from '../data'
import { bandCounts, sheetStats } from '../lib/calc'
import { displayName, fmtDateTime, fmtNum, fmtPct, fmtTime, yearLabel } from '../lib/format'
import { SHIFT_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'
import { normalizeArabic } from '../lib/parse'
import { canViewAll, gradeEditBlock, gradeEditBlockR2, gradesHiddenFor, workflowActions } from '../lib/perm'
import type { Round, Subject, SubjectStatus } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function GradeSheetPage() {
  const printing = usePrinting()
  const [printWhat, setPrintWhat] = useState<'grades' | 'attendance'>('grades')
  // بعد الطباعة يعود Ctrl+P إلى طباعة قائمة الدرجات
  useEffect(() => {
    if (!printing) setPrintWhat('grades')
  }, [printing])
  const { subjectId } = useParams()
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const qc = useQueryClient()
  const subjectQ = useQuery({
    queryKey: ['subject', subjectId],
    queryFn: () => backend.getSubject(subjectId!),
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
  const round: Round = sp.get('round') === '2' ? 2 : 1
  const setRound = (r: Round) => {
    const next = new URLSearchParams(sp)
    if (r === 2) next.set('round', '2')
    else next.delete('round')
    setSp(next, { replace: true })
  }

  // بعد كل حفظ: تُعلَّم كل نسخ الدرجات المخزنة (هذه المادة، الماستر شيت، النتائج) كقديمة فتُجلب من جديد عند فتحها،
  // دون إعادة جلب الجدول المفتوح نفسه (المسودات فيه هي الأحدث)
  const onSaved = useCallback(() => {
    void invalidate('progress', 'audit')
    void qc.invalidateQueries({ queryKey: ['grades'], refetchType: 'none' })
  }, [invalidate, qc])
  const editor = useGradeEditor({ subject, students: studentsQ.data, grades: gradesQ.data, settings: s.settings, reason, onSaved })

  const block = !subject ? 'loading' : round === 1 ? gradeEditBlock(s.profile, subject, s.settings, dept) : gradeEditBlockR2(s.profile, subject, s.settings, dept)
  const roundStatus = round === 1 ? subject?.status : subject?.r2_status
  const roundNote = round === 1 ? subject?.status_note : subject?.r2_note
  const approvedEdit = roundStatus === 'approved' && block == null
  // لا يُسمح بالتعديل قبل وصول حالة المادة المحدثة من الخادم
  const readOnly = block != null || (approvedEdit && !reason) || subjectQ.isPlaceholderData
  const actions = subject ? workflowActions(s.profile, subject, s.settings, dept, round) : null

  const students = useMemo(() => studentsQ.data ?? [], [studentsQ.data])
  const numberOf = useMemo(() => new Map(students.map((st, i) => [st.id, i + 1])), [students])
  const shown = useMemo(() => {
    const t = normalizeArabic(search)
    return students.filter((st) => {
      if (t && !normalizeArabic(st.full_name).includes(t)) return false
      if (onlyMissing) {
        const r = editor.parsed[st.id]?.result
        return st.status === 'active' && !r?.complete
      }
      return true
    })
  }, [students, search, onlyMissing, editor.parsed])

  const active = students.filter((st) => st.status === 'active')
  const results = active.map((st) => editor.parsed[st.id]?.result).filter((r): r is NonNullable<typeof r> => !!r)
  const stats = sheetStats(results)
  const bands = bandCounts(results.map((r) => r.total), s.settings.grade_scale)
  const incomplete = active.length - stats.complete
  // الدور الثاني: الطلبة غير الناجحين في الدور الأول فقط
  const r2Students = useMemo(
    () => students.filter((st) => st.status === 'active' && editor.parsed[st.id]?.result.complete && editor.parsed[st.id]?.result.needsR2),
    [students, editor.parsed],
  )
  const r2Shown = useMemo(() => {
    const t = normalizeArabic(search)
    return r2Students.filter((st) => !t || normalizeArabic(st.full_name).includes(t))
  }, [r2Students, search])
  const r2Results = r2Students.map((st) => editor.parsed[st.id].result)
  const r2Missing = r2Results.filter((r) => !r.r2Complete).length
  const r2Passed = r2Results.filter((r) => r.r2Complete && r.finalPassed).length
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
        message: 'توجد درجات لم تُحفظ (قيم غير صحيحة أو خطأ في الاتصال). هل تريد مغادرة الصفحة وتجاهلها؟',
        confirmText: 'مغادرة دون حفظ',
        danger: true,
      })
      if (cancelled) return
      if (leave) blockerRef.current.proceed?.()
      else blockerRef.current.reset?.()
    })()
    return () => {
      cancelled = true
    }
  }, [blocker.state])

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
  if (!subject) return <NotFoundPage title="المادة غير موجودة" message="قد تكون المادة محذوفة أو غير مسندة إليك." />
  if (gradesHiddenFor(s.profile, s.settings, dept)) {
    return (
      <div>
        <PageHeader title={subject.name} subtitle={`${dept?.name ?? ''} — ${TERM_LABEL[subject.term]}`} />
        <Card className="mx-auto max-w-xl px-6 py-10 text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-surface-2 text-muted">
            <EyeOff className="size-7" />
          </div>
          <h2 className="text-lg font-bold">الدرجات محجوبة</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            أُغلق إدخال الدرجات من قبل الإدارة، وانتهت بذلك مهمة التدريسي في هذه المادة. درجات الطلبة سرية لدى اللجنة الامتحانية ولا يمكن عرضها حتى يُعاد فتح
            الإدخال.
          </p>
        </Card>
      </div>
    )
  }

  const refresh = () => invalidate('subject', 'subjects', 'progress', 'audit', 'grades')

  const doSubmit = async () => {
    if (!(await editor.flush())) return toast.error('صحح الخلايا المظللة باللون الأحمر قبل الإرسال')
    setHighlight(true)
    const missingNow = round === 1 ? incomplete : r2Missing
    const ok = await confirm({
      title: round === 1 ? 'إرسال القائمة إلى اللجنة الامتحانية' : 'إرسال نتائج الدور الثاني إلى اللجنة',
      message: (
        <div className="space-y-2">
          {missingNow > 0 && (
            <div className="rounded-lg bg-warning-soft px-3 py-2 text-warning">
              <b>تنبيه:</b> يوجد {missingNow} طالب بدرجات ناقصة. يمكنك تسجيل حالة خاصة لهم (غائب/محروم/مؤجل).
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
          <span className="text-warning">تنبيه: يوجد {missingNow} طالب بدرجات ناقصة. هل تريد الاعتماد رغم ذلك؟</span>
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
      message: 'ستُعاد القائمة إلى التدريسي ليتمكن من التعديل ثم إعادة الإرسال.',
      input: { label: 'ملاحظة اللجنة (تظهر للتدريسي)', required: true, multiline: true, placeholder: 'مثال: يرجى مراجعة درجات العملي للطلبة…' },
      confirmText: 'إعادة القائمة',
    })
    if (typeof note === 'string') await act(() => backend.setSubjectStatus(subject.id, 'returned', note, round), 'تمت إعادة القائمة إلى التدريسي')
  }

  const doDraft = async () => {
    const note = await confirm({
      title: 'إعادة القائمة إلى مسودة',
      input: { label: 'سبب الإجراء', required: true },
      confirmText: 'تأكيد',
    })
    if (typeof note === 'string') await act(() => backend.setSubjectStatus(subject.id, 'draft', note, round), 'أُعيدت القائمة إلى مسودة')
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
      const { exportSubjectXlsx } = await import('../lib/excel')
      await exportSubjectXlsx({
        settings: s.settings,
        deptName: dept?.name ?? '',
        yearLabel: yearLabel(s.years.find((y) => y.id === subject.year_id)?.label),
        subject,
        teachers,
        students,
        rows: editor.parsed,
        stats,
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
                  <ChevronLeft className="size-3" />
                  <Link to={`/class/${dept.id}/${subject.stage}/${subject.shift}?term=${subject.term}`} className="hover:text-ink">
                    {stageLabel(subject.stage)} — {SHIFT_LABEL[subject.shift]}
                  </Link>
                </>
              ) : (
                <Link to="/my-subjects" className="hover:text-ink">
                  موادي
                </Link>
              )}
              <ChevronLeft className="size-3" />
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
              <StatusBadge status={subject.status} />
              {subject.status === 'approved' && r2Students.length > 0 && (
                <Badge tone="gold">
                  الدور الثاني: {r2Students.length} طالب — <StatusInline status={subject.r2_status} />
                </Badge>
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

        {(subject.status === 'approved' || round === 2 || r2Students.length > 0) && (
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

        {/* شريط الحالة والإجراءات */}
        <Card className="mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge tone="primary">السعي {subject.coursework_max}{subject.cw_practical_max > 0 ? ` (${subject.coursework_max - subject.cw_practical_max}+${subject.cw_practical_max})` : ''}</Badge>
            {subject.practical_max > 0 && <Badge tone="primary">العملي النهائي {subject.practical_max}</Badge>}
            <Badge tone="primary">{subject.practical_max > 0 ? 'النظري النهائي' : 'الامتحان النهائي'} {subject.final_max}</Badge>
            {subject.ministerial && (
              <Badge tone="gold">
                تقويمية (وزارية): يُشترط {subject.final_min ?? '—'} من {subject.final_max} في الامتحان النهائي
              </Badge>
            )}
          </div>
          <SaveIndicator editor={editor} readOnly={readOnly} />
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {actions?.submit && !readOnly && (
              <Button variant="primary" size="sm" icon={<Send className="size-4" />} loading={acting} onClick={() => void doSubmit()}>
                إرسال إلى اللجنة
              </Button>
            )}
            {actions?.approve && (
              <Button variant="success" size="sm" icon={<CheckCircle2 className="size-4" />} loading={acting} onClick={() => void doApprove()}>
                اعتماد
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

        {roundStatus === 'returned' && roundNote && (
          <Callout tone="warning" icon={<Undo2 className="size-4.5" />} title="القائمة معادة من اللجنة الامتحانية" className="mb-4">
            {roundNote}
            {round === 1 && subject.reviewed_at && <span className="ms-2 text-xs opacity-75">({fmtDateTime(subject.reviewed_at)})</span>}
          </Callout>
        )}
        {block && block !== 'loading' && block !== 'ليست لديك صلاحية على درجات هذه المادة' && (
          <Callout tone={roundStatus === 'approved' ? 'success' : 'info'} icon={<Lock className="size-4.5" />} className="mb-4" title="القائمة للعرض فقط">
            {block}
          </Callout>
        )}
        {approvedEdit && !reason && (
          <Callout tone="success" icon={<CheckCircle2 className="size-4.5" />} className="mb-4" title="هذه القائمة معتمدة">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>يمكنك بصلاحيتك تعديلها مع تسجيل السبب في سجل العمليات.</span>
              <Button size="sm" icon={<PencilLine className="size-4" />} onClick={() => void startApprovedEdit()}>
                تعديل مع ذكر السبب
              </Button>
            </div>
          </Callout>
        )}
        {approvedEdit && reason && (
          <Callout tone="gold" icon={<PencilLine className="size-4.5" />} className="mb-4">
            وضع تعديل القائمة المعتمدة — السبب: <b>{reason}</b>
          </Callout>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
            <input className="field ps-9" placeholder="بحث باسم الطالب…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {round === 1 && <Checkbox checked={onlyMissing} onChange={setOnlyMissing} label={`عرض الناقص فقط (${incomplete})`} />}
          {round === 1 && <Checkbox checked={highlight} onChange={setHighlight} label="تظليل الخلايا الناقصة" />}
          {!readOnly && (
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <Info className="size-3.5" /> الصق عموداً من Excel مباشرة • «غ» غائب، «ح» محروم، «م» مؤجل • الأسهم وEnter للتنقل • Ctrl+S للحفظ
            </span>
          )}
        </div>

        {students.length === 0 ? (
          <Callout tone="warning" icon={<AlertTriangle className="size-4.5" />} title="لا يوجد طلبة في هذا الصف">
            يجب على مقرر القسم إضافة أسماء الطلبة أولاً من صفحة «قائمة الطلبة».
          </Callout>
        ) : round === 2 ? (
          r2Students.length === 0 ? (
            <Callout tone="success" icon={<CheckCircle2 className="size-4.5" />} title="لا يوجد طلبة للدور الثاني">
              جميع الطلبة ناجحون في الدور الأول لهذه المادة.
            </Callout>
          ) : (
            <div className="card max-h-[calc(100dvh-14rem)] min-h-60 overflow-auto scrollbar-thin">
              <Round2Grid
                subject={subject}
                students={r2Shown}
                numberOf={numberOf}
                drafts={editor.drafts}
                parsed={editor.parsed}
                readOnly={readOnly}
                onChange={editor.update}
                onPasteRows={(n) => toast.info(`تم لصق درجات ${n} طالب`)}
              />
            </div>
          )
        ) : (
          <div className="card max-h-[calc(100dvh-14rem)] min-h-80 overflow-auto scrollbar-thin">
            <GradeGrid
              subject={subject}
              students={shown}
              numberOf={numberOf}
              drafts={editor.drafts}
              parsed={editor.parsed}
              readOnly={readOnly}
              highlightMissing={highlight}
              onChange={editor.update}
              onPasteRows={(n) => toast.info(`تم لصق درجات ${n} طالب`)}
            />
          </div>
        )}

        {/* الإحصائيات */}
        {round === 2 && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MiniStat label="طلبة الدور الثاني" value={r2Students.length} />
            <MiniStat label="أُدخلت درجاتهم" value={`${r2Students.length - r2Missing}/${r2Students.length}`} />
            <MiniStat label="ناجحون في الدور الثاني" value={r2Passed} tone="text-success" />
            <MiniStat label="غير ناجحين" value={r2Results.filter((r) => r.r2Complete && !r.finalPassed).length} tone="text-danger" />
          </div>
        )}
        <div className={cx('mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8', round === 2 && 'hidden')}>
          <MiniStat label="عدد الطلبة" value={stats.count} />
          <MiniStat label="مكتمل" value={`${stats.complete}/${stats.count}`} />
          <MiniStat label="الناجحون" value={stats.pass} tone="text-success" />
          <MiniStat label="الراسبون" value={stats.fail} tone="text-danger" />
          <MiniStat label="حالات خاصة" value={stats.special} tone="text-warning" />
          <MiniStat label="أعلى / أدنى" value={stats.max == null ? '—' : `${fmtNum(stats.max)} / ${fmtNum(stats.min)}`} />
          <MiniStat label="المعدل" value={stats.avg == null ? '—' : fmtNum(stats.avg)} />
          <MiniStat label="نسبة النجاح" value={fmtPct(stats.passRate)} />
        </div>
        {round === 1 && stats.graded > 0 && (
          <Card className="mt-3 flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
            <span className="font-semibold text-muted">توزيع التقديرات:</span>
            {bands.map((b) => (
              <Badge key={b.label} tone={b.min >= s.settings.pass_mark ? 'primary' : 'danger'}>
                {b.label} ({b.min}–{b.upper}): <b className="tabular-nums">{b.count}</b>
              </Badge>
            ))}
          </Card>
        )}
      </div>

      {printing &&
        (printWhat === 'attendance' ? (
          <AttendancePrint sheets={[{ subject, students: r2Students, teachers }]} />
        ) : (
          <SubjectPrint subject={subject} students={students} parsed={editor.parsed} stats={stats} teachers={teachers} />
        ))}
    </div>
  )
}

function MiniStat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[0.7rem] text-muted">{label}</div>
      <div className={cx('text-lg font-bold tabular-nums', tone)}>{value}</div>
    </div>
  )
}

function SaveIndicator({ editor, readOnly }: { editor: ReturnType<typeof useGradeEditor>; readOnly: boolean }) {
  if (readOnly && editor.dirtyCount === 0) {
    return editor.lastSaved ? <span data-save-state="readonly" className="text-xs text-muted">آخر تحديث: {fmtDateTime(editor.lastSaved)}</span> : null
  }
  if (editor.saving)
    return (
      <span data-save-state="saving" className="flex items-center gap-1.5 text-xs text-info">
        <Loader2 className="size-3.5 animate-spin" /> جارٍ الحفظ…
      </span>
    )
  if (editor.saveError)
    return (
      <span data-save-state="error" className="flex items-center gap-2 text-xs text-danger">
        <CloudOff className="size-3.5" /> لم يتم الحفظ: {editor.saveError}
        <button className="font-semibold underline" onClick={() => void editor.save()}>
          إعادة المحاولة
        </button>
      </span>
    )
  if (editor.invalidCount > 0)
    return (
      <span data-save-state="invalid" className="flex items-center gap-1.5 text-xs text-danger">
        <AlertTriangle className="size-3.5" /> {editor.invalidCount} طالب بقيم غير صحيحة لن تُحفظ حتى تصحيحها
      </span>
    )
  if (editor.dirtyCount > 0)
    return (
      <span data-save-state="pending" className="flex items-center gap-1.5 text-xs text-gold-text">
        <Save className="size-3.5" /> تغييرات بانتظار الحفظ…
      </span>
    )
  return editor.lastSaved ? (
    <span data-save-state="saved" className="flex items-center gap-1.5 text-xs text-success">
      <CheckCircle2 className="size-3.5" /> محفوظ — {fmtTime(editor.lastSaved)}
    </span>
  ) : (
    <span className="text-xs text-muted">الحفظ تلقائي أثناء الإدخال</span>
  )
}

function StatusInline({ status }: { status: SubjectStatus }) {
  return <b>{{ draft: 'قيد الإدخال', submitted: 'بانتظار التدقيق', returned: 'معادة', approved: 'معتمدة' }[status]}</b>
}
