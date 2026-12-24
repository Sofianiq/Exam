import { Check, ChevronLeft, RotateCcw, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { CarriedExamItem } from '../../app/carriedExams'
import { useSession } from '../../app/session'
import { backend } from '../../data'
import { componentsOf, R2_OF, type RowResult } from '../../lib/calc'
import { carriedKey, carriedResult, carriedSubject, EMPTY_CARRIED, markText, nextCarried } from '../../lib/carried'
import { fmtDateTime, fmtNum, unitsLabel, yearLabel } from '../../lib/format'
import { SPECIAL_LABEL, TERM_LABEL } from '../../lib/labels'
import { parseGradeInput } from '../../lib/parse'
import { canApproveCarried, carriedEditBlock } from '../../lib/perm'
import type { AcademicYear, CarriedKey, CarriedValues, GradeComponent, R2Component, SpecialCode, Subject } from '../../lib/types'
import { useConfirm, useToast } from '../feedback'
import { Button, Callout, Field, Input, Modal, Select, StatusMark, cx } from '../ui'

type MarkKey = GradeComponent | R2Component
type Draft = Record<MarkKey, string> & { special: SpecialCode | ''; r2_special: SpecialCode | ''; note: string }

const draftOf = (v: CarriedValues): Draft => ({
  cw_theory: fmtNum(v.cw_theory),
  cw_practical: fmtNum(v.cw_practical),
  final_practical: fmtNum(v.final_practical),
  final_theory: fmtNum(v.final_theory),
  r2_final_practical: fmtNum(v.r2_final_practical),
  r2_final_theory: fmtNum(v.r2_final_theory),
  special: v.special ?? '',
  r2_special: v.r2_special ?? '',
  note: v.note ?? '',
})

/** سطر يفسّر النتيجة بقواعد المادة: لماذا اجتاز أو لم يجتز، وكيف وصل المجموع إلى الدرجة النهائية */
function explain(r: RowResult, subject: Subject): string {
  if (r.finalSpecial) return `${SPECIAL_LABEL[r.finalSpecial]} عن الامتحان`
  if (r.finalTotal == null) return ''
  const exam = r.finalRound === 2 ? r.r2FinalSum : r.finalSum
  const sum = `سعي ${fmtNum(r.coursework)} + امتحان ${fmtNum(exam)}`
  if (r.finalBelowMin) return `${sum} — الامتحان ${fmtNum(exam)} أقل من ${subject.final_min} (مادة وزارية)`
  if (r.finalRound === 2 && r.r2Raw != null && r.r2Raw !== r.r2Total) return `${sum} = ${fmtNum(r.r2Raw)}، يُخصم منها ${fmtNum(r.r2Raw - (r.r2Total ?? 0))} (الدور الثاني)`
  return sum
}

/**
 * إدخال درجات امتحان مادة محمل بها: الدرجة السابقة بجانب الجديدة، والنتيجة تُحسب مع الكتابة.
 * الدور الأول أولاً؛ وبعد اعتماده يُفتح الدور الثاني لمن لم يجتز. المعتمد مقفل حتى يُلغى اعتماده.
 */
export function CarriedExamDialog({
  item,
  examYear,
  onNext,
  onClose,
  onSaved,
}: {
  item: CarriedExamItem
  examYear: AcademicYear
  /** ينتقل إلى الطالب التالي الذي يحتاج إدخالاً؛ null إن لم يبقَ غيره */
  onNext: (() => void) | null
  onClose: () => void
  onSaved: (approved: boolean) => void
}) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { student, subject, row, previous } = item
  const saved = row ?? EMPTY_CARRIED
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved))
  const [busy, setBusy] = useState<'save' | 'approve' | 'undo' | null>(null)
  const form = useRef<HTMLFormElement>(null)

  const comps = componentsOf(subject)
  const exams = comps.filter((c) => c.group === 'final')
  const round = row?.approved_round ?? 0
  const approvedResult = row && round > 0 ? carriedResult(subject, { ...row, ...(round === 2 ? {} : { r2_final_practical: null, r2_final_theory: null, r2_special: null }) }, s.settings) : null
  const locked = round === 2 || (round === 1 && !!approvedResult?.finalPassed)
  const block = carriedEditBlock(s.profile, subject.department_id, s.settings, s.deptById(subject.department_id))
  const reviewer = canApproveCarried(s.profile)
  const readOnly = locked || !!block
  const inR2 = round === 1 && !locked

  // ما كُتب ← قيم، مع خطأ كل خانة على حدة
  const { values, errors } = useMemo(() => {
    const values: CarriedValues = { ...EMPTY_CARRIED, special: draft.special || null, r2_special: draft.r2_special || null, note: draft.note.trim() || null }
    const errors: Partial<Record<MarkKey, string>> = {}
    const read = (key: MarkKey, max: number) => {
      const p = parseGradeInput(draft[key], max)
      if (p.kind === 'number') values[key] = p.value
      else if (p.kind === 'error') errors[key] = p.message
      else if (p.kind === 'special') errors[key] = 'اختر الحالة من «حالة الامتحان»'
    }
    for (const c of comps) {
      read(c.key, c.max)
      const r2 = R2_OF[c.key]
      if (r2) read(r2, c.max)
    }
    return { values, errors }
  }, [draft, comps])
  const invalid = Object.keys(errors).length > 0
  const patch = Object.fromEntries((Object.keys(EMPTY_CARRIED) as (keyof CarriedValues)[]).filter((f) => (values[f] ?? null) !== (saved[f] ?? null)).map((f) => [f, values[f]])) as Partial<CarriedValues>
  const dirty = invalid || Object.keys(patch).length > 0
  const draftSave = nextCarried(subject, row, patch, s.settings, { name: student.full_name })
  const draftApprove = nextCarried(subject, row, patch, s.settings, { name: student.full_name, approve: true })
  const result = invalid ? null : carriedResult(subject, 'error' in draftSave ? values : draftSave.values, s.settings)
  const shown = locked ? approvedResult : result
  const settled = !!shown && (shown.finalTotal != null || shown.finalSpecial != null) && !(inR2 && !shown.r2Complete)

  const key: CarriedKey = carriedKey({ subject_id: subject.id, student_id: student.id, exam_year_id: examYear.id })
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }))
  const done = (approved: boolean) => {
    onSaved(approved)
    if (onNext) onNext()
    else onClose()
  }

  const save = async (approve: boolean) => {
    const next = approve ? draftApprove : draftSave
    if (invalid) return toast.error('صحّح الخانات المعلّمة أولاً')
    if (!approve && !dirty) return done(false)
    if ('error' in next) return toast.error(next.error)
    setBusy(approve ? 'approve' : 'save')
    try {
      await backend.saveCarried(key, patch, approve)
      const r = carriedResult(subject, next.values, s.settings)
      toast.success(
        approve
          ? `اعتُمدت درجة ${student.full_name}: ${markText(r.finalTotal, r.finalSpecial)} بدل ${markText(previous.total, previous.special)}${r.finalPassed ? '' : '، ولم يجتز المادة'}`
          : `حُفظت درجة ${student.full_name}، وتنتظر الاعتماد`,
      )
      done(approve)
    } catch (e) {
      toast.error(e)
      setBusy(null)
    }
  }

  const undo = async () => {
    const reason = await confirm({
      title: round === 2 ? 'إلغاء اعتماد الدور الثاني' : 'إلغاء اعتماد الدرجة',
      message: (
        <>
          تعود الدرجة السابقة ({markText(previous.total, previous.special)}) إلى سجل <b className="text-ink">{student.full_name}</b>، وتبقى الدرجات المدخلة محفوظة للتعديل
          {round === 1 && (row?.r2_final_theory != null || row?.r2_final_practical != null || row?.r2_special) ? '، وتُحذف درجات الدور الثاني التي لم تُعتمد' : ''}.
        </>
      ),
      input: { label: 'السبب', required: true },
      confirmText: 'إلغاء الاعتماد',
      cancelText: 'تراجع',
      danger: true,
    })
    if (typeof reason !== 'string') return
    setBusy('undo')
    try {
      await backend.reopenCarried(key, reason)
      toast.success('أُلغي الاعتماد')
      onSaved(true)
      onClose()
    } catch (e) {
      toast.error(e)
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!(await confirm({ title: 'حذف الإدخال', message: `تُحذف الدرجات المدخلة لـ ${student.full_name} في «${subject.name}»، ولم تُعتمد بعد.`, confirmText: 'حذف', danger: true }))) return
    setBusy('undo')
    try {
      await backend.deleteCarried(key)
      toast.success('حُذف الإدخال')
      onSaved(false)
      onClose()
    } catch (e) {
      toast.error(e)
      setBusy(null)
    }
  }

  const close = async () => {
    if (busy) return
    if (dirty && !readOnly && !(await confirm({ title: 'لم تُحفظ الدرجة', message: 'ما كتبته في هذه النافذة يُفقد عند إغلاقها.', confirmText: 'إغلاق دون حفظ', cancelText: 'متابعة الإدخال', danger: true }))) return
    onClose()
  }

  // Enter ينقل إلى الخانة التالية، ومن آخر خانة يحفظ
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const cells = [...(form.current?.querySelectorAll<HTMLInputElement>('input[data-mark]:not(:disabled)') ?? [])]
    const next = cells[cells.indexOf(e.currentTarget) + 1]
    if (next) {
      next.focus()
      next.select()
    } else void save(false)
  }

  const markInput = (k: MarkKey, label: string, max: number, disabled: boolean, autoFocus = false) => (
    <Field key={k} label={label} hint={`من ${fmtNum(max)}`} error={errors[k]}>
      <Input
        data-mark={k}
        data-autofocus={autoFocus || undefined}
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        className="text-center text-lead font-semibold tabular-nums"
        value={draft[k]}
        disabled={disabled}
        onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)}
        onBlur={(e) => {
          // «غ» تصبح حالة الامتحان، والدرجة تُكتب عدداً صحيحاً (19.5 ← 20)
          const p = parseGradeInput(e.target.value, max)
          const exam = k.includes('final')
          if (p.kind === 'special' && exam) set({ [k]: '', [k.startsWith('r2') ? 'r2_special' : 'special']: p.code } as Partial<Draft>)
          else if (p.kind === 'number') set({ [k]: fmtNum(p.value) } as Partial<Draft>)
        }}
        onKeyDown={onEnter}
      />
    </Field>
  )
  const specialSelect = (k: 'special' | 'r2_special', disabled: boolean) => (
    <Field label="حالة الامتحان">
      <Select value={draft[k]} disabled={disabled} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)}>
        <option value="">أدّى الامتحان</option>
        {(Object.keys(SPECIAL_LABEL) as SpecialCode[]).map((c) => (
          <option key={c} value={c}>
            {SPECIAL_LABEL[c]}
          </option>
        ))}
      </Select>
    </Field>
  )
  const lockR1 = readOnly || round > 0
  const firstEmpty = comps.find((c) => !draft[c.key])?.key ?? comps[0]?.key

  return (
    <Modal
      open
      size="lg"
      onClose={() => void close()}
      title={
        <>
          {student.full_name}
          <span className="mt-0.5 block text-meta font-normal text-muted">
            {subject.name} — {TERM_LABEL[subject.term]}
            {subject.units ? ` — ${unitsLabel(subject.units)}` : ''} — امتحان {yearLabel(examYear.label)}
          </span>
        </>
      }
      footer={
        <>
          <div className="me-auto flex flex-wrap gap-2">
            {round > 0 && reviewer && !block && (
              <Button variant="danger-soft" size="sm" icon={<RotateCcw />} loading={busy === 'undo'} disabled={!!busy} onClick={() => void undo()}>
                {round === 1 && !locked ? 'إلغاء اعتماد الدور الأول' : 'إلغاء الاعتماد'}
              </Button>
            )}
            {row && round === 0 && !block && (
              <Button variant="danger-soft" size="sm" icon={<Trash2 />} disabled={!!busy} onClick={() => void remove()}>
                حذف الإدخال
              </Button>
            )}
          </div>
          {readOnly ? (
            <Button variant="primary" onClick={onClose}>
              إغلاق
            </Button>
          ) : (
            <>
              {reviewer && (
                <Button
                  icon={<Check />}
                  loading={busy === 'approve'}
                  disabled={!!busy || invalid || 'error' in draftApprove}
                  title={'error' in draftApprove ? draftApprove.error : undefined}
                  onClick={() => void save(true)}
                >
                  حفظ واعتماد
                </Button>
              )}
              <Button variant="primary" loading={busy === 'save'} disabled={!!busy || (!dirty && !onNext)} onClick={() => void save(false)}>
                {onNext ? (
                  <>
                    {dirty ? 'حفظ والتالي' : 'التالي'} <ChevronLeft />
                  </>
                ) : (
                  'حفظ'
                )}
              </Button>
            </>
          )}
        </>
      }
    >
      <form ref={form} className="space-y-5" onSubmit={(e) => e.preventDefault()} data-carried-dialog>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line">
          <Compare label="الدرجة السابقة" value={markText(previous.total, previous.special)} mark={<StatusMark tone="danger" shape="cross">غير مجتاز</StatusMark>} note={previous.year ? `امتحان التحميل ${yearLabel(previous.year)}` : `السنة الدراسية ${yearLabel(s.years.find((y) => y.id === subject.year_id)?.label)}`} />
          <Compare
            label="الدرجة الجديدة"
            value={settled ? markText(shown.finalTotal, shown.finalSpecial) : '—'}
            mark={
              settled && shown ? (
                shown.finalPassed ? (
                  <StatusMark tone="success" shape="dot">مجتاز</StatusMark>
                ) : (
                  <StatusMark tone="danger" shape="cross">غير مجتاز</StatusMark>
                )
              ) : null
            }
            note={settled && shown ? explain(shown, carriedSubject(subject)) : inR2 ? 'أدخل درجة الدور الثاني' : 'تظهر بعد إكمال الدرجات'}
          />
        </div>

        {block && <Callout tone="warning">{block}</Callout>}
        {subject.ministerial && subject.final_min != null && !locked && (
          <p className="text-meta text-muted">
            مادة وزارية: يُشترط {fmtNum(subject.final_min)} من {fmtNum(subject.final_max + subject.practical_max)} في الامتحان، إضافة إلى مجموع {s.settings.pass_mark}.
          </p>
        )}

        <fieldset>
          <legend className="mb-3 flex items-center gap-2 text-body font-semibold text-ink">
            الدور الأول
            {round > 0 && <StatusMark tone="success" shape="dot">معتمد</StatusMark>}
          </legend>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
            {comps.map((c) => markInput(c.key, c.label, c.max, lockR1 || (c.group === 'final' && !!draft.special), !lockR1 && c.key === firstEmpty))}
            {(!lockR1 || draft.special) && specialSelect('special', lockR1)}
          </div>
        </fieldset>

        {round > 0 && (inR2 || row?.r2_special != null || row?.r2_final_theory != null || row?.r2_final_practical != null) && (
          <fieldset>
            <legend className="mb-3 flex items-center gap-2 text-body font-semibold text-ink">
              الدور الثاني
              {round === 2 ? <StatusMark tone="success" shape="dot">معتمد</StatusMark> : <span className="text-meta font-normal text-muted">السعي ثابت ويُعاد الامتحان النهائي فقط</span>}
            </legend>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
              {exams.map((c, i) => markInput(R2_OF[c.key]!, c.label, c.max, readOnly || !!draft.r2_special, !readOnly && i === 0))}
              {(!readOnly || draft.r2_special) && specialSelect('r2_special', readOnly)}
            </div>
          </fieldset>
        )}

        {(!readOnly || draft.note) && (
          <Field label="ملاحظة (اختيارية)">
            <Input value={draft.note} maxLength={500} disabled={readOnly} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        )}

        {row && (
          <p className="text-caption text-muted">
            آخر حفظ: {row.updated_by_name ?? '—'}، {fmtDateTime(row.updated_at)}
            {row.approved_at && round > 0 ? ` · الاعتماد: ${row.approved_by_name ?? '—'}، ${fmtDateTime(row.approved_at)}` : ''}
          </p>
        )}
      </form>
    </Modal>
  )
}

function Compare({ label, value, mark, note }: { label: string; value: string; mark: ReactNode; note: string }) {
  return (
    <div className="min-w-0 bg-surface px-4 py-3">
      <div className="text-caption text-muted">{label}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cx('font-display text-page leading-none font-medium tabular-nums text-ink')}>{value}</span>
        {mark}
      </div>
      <div className="mt-1.5 min-h-4 text-caption text-muted">{note}</div>
    </div>
  )
}
