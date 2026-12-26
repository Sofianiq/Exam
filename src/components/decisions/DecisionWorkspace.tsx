import { Check, FileSpreadsheet, ListPlus, Pencil, Printer, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { buildDecisionBoard, grantItems, resultWord, type Benefit, type BoardInput, type DecisionRow, type Picks } from '../../app/decisions'
import { verifyDecision, type PrintedDecision } from '../../app/decisionVerify'
import { subjectsText } from '../../app/official'
import { printPage } from '../../app/print'
import { useInvalidate } from '../../app/queries'
import { useSession } from '../../app/session'
import { backend } from '../../data'
import { SCOPE_LABEL, decisionTitle, hasLetter, letterDate, letterText } from '../../lib/decisions'
import { marksText, studentsText, yearLabel } from '../../lib/format'
import { SHIFT_LABEL, TERM_LABEL, stageShort } from '../../lib/labels'
import { normalizeArabic } from '../../lib/parse'
import { canApproveDecisions, canPrepareDecisions } from '../../lib/perm'
import type { DecisionBook, GrantKey, MarkDecision, Shift, Student } from '../../lib/types'
import { useConfirm, useToast } from '../feedback'
import { Button, Callout, Card, EmptyState, Figures, Input, LoadingBlock, Segmented, Select, StatusMark, cx } from '../ui'
import type { YearData } from './DecisionDialog'
import { DecisionSheets } from './DecisionSheets'
import { DecisionStatsView } from './DecisionStatsView'
import { DecisionTable, ExcludedTable, benefitOptions, type Selection } from './DecisionTable'
import { PicksDialog } from './PicksDialog'

type Tab = 'candidates' | 'proposed' | 'approved' | 'excluded' | 'stats'
const TAB_LABEL: Record<Tab, string> = { candidates: 'المرشحون', proposed: 'قائمة المصادقة', approved: 'المعتمدون', excluded: 'لا يشملهم', stats: 'الإحصاءات' }

/** اختيار الطلبة: ما لم يُلمس يأخذ القيمة الابتدائية (المرشحون كلهم مختارون، والمعتمدون لا أحد) */
function useSelection(initial: boolean): Selection {
  const [touched, setTouched] = useState<ReadonlyMap<string, boolean>>(new Map())
  return {
    has: (id) => touched.get(id) ?? initial,
    set: (ids, on) =>
      setTouched((m) => {
        const next = new Map(m)
        ids.forEach((id) => next.set(id, on))
        return next
      }),
  }
}

const totals = (rows: DecisionRow[]) => ({ students: rows.length, subjects: rows.reduce((a, r) => a + r.lines.length, 0), marks: rows.reduce((a, r) => a + r.used, 0) })
const totalsText = (rows: DecisionRow[]) => {
  const t = totals(rows)
  return `${studentsText(t.students)}، ${subjectsText(t.subjects)}، ${marksText(t.marks)}`
}
const keysOf = (rows: DecisionRow[], ok: (x: DecisionRow['lines'][number]) => boolean = () => true): GrantKey[] => rows.flatMap((r) => r.lines.filter(ok).map((x) => ({ subject_id: x.subject.id, student_id: r.student.id })))

/** عمل قرار واحد: من يستفيد ← قائمة المصادقة ← الاعتماد، مع ما لا يشمله والإحصاءات والطباعة */
export function DecisionWorkspace({ decision, book, data, onEdit, onDeleted }: { decision: MarkDecision; book: DecisionBook; data: YearData; onEdit: () => void; onDeleted: () => void }) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const invalidate = useInvalidate()
  const prepare = canPrepareDecisions(s.profile)
  const approver = canApproveDecisions(s.profile)
  const isHead = s.profile.role === 'head'

  const [dept, setDept] = useState('')
  const [stage, setStage] = useState(0)
  const [shift, setShift] = useState<Shift | ''>('')
  const [q, setQ] = useState('')
  const [benefit, setBenefit] = useState<Benefit | ''>('')
  const [view, setView] = useState<'table' | 'sheets'>('table')
  const [picks, setPicks] = useState<Picks>(new Map())
  const [editing, setEditing] = useState<DecisionRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [read, setRead] = useState<{ rows: DecisionRow[]; printed: PrintedDecision; layout: string[] } | null>(null)
  const chosen = { candidates: useSelection(true), proposed: useSelection(true), approved: useSelection(false) }

  const input = useMemo<BoardInput>(() => ({ ...data, decision, decisions: book.decisions, grants: book.grants }), [data, decision, book])
  const board = useMemo(() => buildDecisionBoard(input, picks), [input, picks])
  // يُفتح على أول تبويب فيه عمل: ما ينتظر الاعتماد لمن يعتمد، ثم المرشحون لمن يُعدّ القائمة، ثم المعتمدون
  const [current, setTab] = useState<Tab>(() =>
    approver && board.proposed.length ? 'proposed' : prepare && board.candidates.length ? 'candidates' : board.proposed.length ? 'proposed' : board.approved.length ? 'approved' : 'candidates',
  )

  const inScope = useCallback((x: { department_id: string; stage: number; shift: string }) => (!dept || x.department_id === dept) && (!stage || x.stage === stage) && (!shift || x.shift === shift), [dept, stage, shift])
  const scoped = useMemo(
    () => ({
      candidates: board.candidates.filter((r) => inScope(r.student)),
      proposed: board.proposed.filter((r) => inScope(r.student)),
      approved: board.approved.filter((r) => inScope(r.student)),
      excluded: board.excluded.filter((r) => inScope(r.student)),
    }),
    [board, inScope],
  )
  const word = normalizeArabic(q)
  const found = <T extends { student: Student }>(rows: T[]) => (word ? rows.filter((r) => normalizeArabic(r.student.full_name).includes(word)) : rows)
  const listTab = current === 'candidates' || current === 'proposed' || current === 'approved' ? current : null
  const shown = listTab ? found(scoped[listTab]).filter((r) => current !== 'candidates' || !benefit || r.benefit === benefit) : []
  const selected = listTab ? shown.filter((r) => chosen[listTab].has(r.student.id)) : []
  const stale = scoped.proposed.flatMap((r) => r.lines.filter((x) => x.problem).map((x) => ({ subject_id: x.subject.id, student_id: r.student.id })))
  const printable = (current === 'proposed' || current === 'approved') && scoped[current].length > 0
  const sheets = printable && view === 'sheets'

  const allDepts = !dept && !isHead
  const classText = (st: Student) => [allDepts ? s.deptById(st.department_id)?.name : null, `المرحلة ${stageShort(st.stage)}`, SHIFT_LABEL[st.shift]].filter(Boolean).join(' — ')
  const scopeText = [dept || isHead ? `قسم ${s.deptById(dept || (s.profile.department_id ?? ''))?.name ?? ''}` : 'كل الأقسام', stage ? `المرحلة ${stageShort(stage)}` : '', shift ? SHIFT_LABEL[shift] : ''].filter(Boolean).join(' — ')
  const title = `${decisionTitle(decision)} (الدور ${decision.round === 1 ? 'الأول' : 'الثاني'})`
  const stages = [...new Set(data.subjects.filter((x) => !dept || x.department_id === dept).map((x) => x.stage))].sort()

  /** تنفيذ عملية على القرار ثم تحديث كل ما يعتمد على الدرجات */
  const run = async (work: () => Promise<number>, done: (n: number) => string, next?: Tab, touchesGrades = false) => {
    setBusy(true)
    try {
      const n = await work()
      toast.success(done(n))
      if (next) setTab(next)
      setPicks(new Map())
    } catch (e) {
      toast.error(e)
    } finally {
      await invalidate('decisions', 'audit', ...(touchesGrades ? ['grades', 'progress', 'history', 'portal'] : []))
      setBusy(false)
    }
  }

  const propose = () => run(() => backend.proposeGrants(decision.id, grantItems(selected)), () => `أُضيف ${studentsText(selected.length)} إلى قائمة المصادقة`, 'proposed')

  const approve = async () => {
    const rows = selected.map((r) => ({ ...r, lines: r.lines.filter((x) => !x.problem) })).filter((r) => r.lines.length)
    const ok = await confirm({
      title: 'اعتماد درجات القرار',
      message: (
        <>
          <b className="text-ink">{totalsText(rows.map((r) => ({ ...r, used: r.lines.reduce((a, x) => a + x.marks, 0) })))}</b>، بموجب {letterText(decision)}.
          <br />
          تُضاف الدرجات إلى سجلات الطلبة فتصبح كل مادة 50، وتظهر الدرجة السابقة مشطوبة في الماستر شيت. ويمكن الإلغاء لاحقاً بذكر السبب.
        </>
      ),
      confirmText: 'اعتماد',
    })
    if (ok) await run(() => backend.approveGrants(decision.id, keysOf(rows)), (n) => `اعتُمدت درجات القرار في ${subjectsText(n)}`, 'approved', true)
  }

  const remove = async () => {
    if (await confirm({ title: 'إزالة من قائمة المصادقة', message: `يُزال ${studentsText(selected.length)} من القائمة، ويعودون إلى المرشحين. لم تُضف إليهم درجات بعد.`, confirmText: 'إزالة', danger: true }))
      await run(() => backend.removeGrants(decision.id, keysOf(selected)), (n) => `أُزيلت ${subjectsText(n)} من القائمة`)
  }

  const revoke = async () => {
    const reason = await confirm({
      title: 'إلغاء درجات القرار',
      message: (
        <>
          <b className="text-ink">{totalsText(selected)}</b>: تعود درجة كل مادة كما كانت قبل القرار، ويُسجَّل الإلغاء وسببه.
        </>
      ),
      input: { label: 'السبب', required: true },
      confirmText: 'إلغاء الدرجات',
      cancelText: 'تراجع',
      danger: true,
    })
    if (typeof reason === 'string') await run(() => backend.revokeGrants(decision.id, keysOf(selected), reason), (n) => `أُلغيت درجات القرار في ${subjectsText(n)}`, undefined, true)
  }

  const destroy = async () => {
    const waiting = book.grants.filter((g) => g.decision_id === decision.id).length
    if (!(await confirm({ title: 'حذف القرار', message: `يُحذف «${title}»${waiting ? ` ومعه قائمة المصادقة (${subjectsText(waiting)})` : ''}. لا أثر لذلك في أي درجة.`, confirmText: 'حذف', danger: true }))) return
    setBusy(true)
    try {
      await backend.deleteDecision(decision.id)
      toast.success('حُذف القرار')
      await invalidate('decisions', 'audit')
      onDeleted()
    } catch (e) {
      toast.error(e)
      setBusy(false)
    }
  }

  const exportExcel = async (rows: DecisionRow[], name: string) => {
    try {
      const { exportTableXlsx } = await import('../../lib/excel')
      await exportTableXlsx({
        settings: s.settings,
        title: `${name} — ${title} — ${s.year?.label ?? ''}`,
        subtitle: [scopeText, decision.authority, letterText(decision)].filter(Boolean).join(' — '),
        sheet: 'درجات القرار',
        headers: ['ت', 'اسم الطالب', 'القسم', 'المرحلة', 'الدراسة', 'المادة', 'الفصل', 'قبل القرار', 'الإضافة', 'بعد القرار', 'مجموع ما استخدمه', 'الحد', 'النتيجة قبل', 'النتيجة بعد', 'الاعتماد'],
        widths: [5, 30, 22, 9, 10, 32, 12, 10, 9, 10, 12, 7, 14, 14, 24],
        rows: rows.flatMap((r, i) =>
          r.lines.map((x) => [
            i + 1,
            r.student.full_name,
            s.deptById(r.student.department_id)?.name ?? '',
            stageShort(r.student.stage),
            SHIFT_LABEL[r.student.shift],
            x.subject.name,
            TERM_LABEL[x.subject.term],
            x.before,
            x.marks,
            x.after,
            r.used + r.usedBefore,
            r.cap,
            resultWord(r.from),
            resultWord(r.to),
            x.grant?.approved_at ? `${x.grant.approved_by_name ?? ''} ${letterDate(x.grant.approved_at)}` : '',
          ]),
        ),
        filename: `درجات القرار ${s.year?.label ?? ''} - ${name}.xlsx`,
      })
      void backend.logEvent('report.export', `تصدير ${name}: ${title} — ${scopeText}`)
    } catch (e) {
      toast.error(e)
    }
  }

  // المدقّق يعمل على ما رُسم فعلاً في الصفحات، فلا تُطبع قائمة تخالف الدرجات الخام
  const printedRows = sheets ? scoped[current as 'proposed' | 'approved'] : null
  const onReady = useCallback((printed: PrintedDecision, layout: string[]) => printedRows && setRead({ rows: printedRows, printed, layout }), [printedRows])
  const differences = useMemo(() => {
    if (!read || read.rows !== printedRows) return null
    return [...verifyDecision({ ...input, state: current as 'proposed' | 'approved', inScope, years: s.years }, read.printed), ...read.layout]
  }, [read, printedRows, input, current, inScope, s.years])
  const print = () => {
    void backend.logEvent('report.print', `طباعة ${TAB_LABEL[current]}: ${title} — ${scopeText}`)
    printPage()
  }

  const counts: Record<Tab, number | null> = { candidates: scoped.candidates.length, proposed: scoped.proposed.length, approved: scoped.approved.length, excluded: scoped.excluded.length, stats: null }
  const done = totals(scoped.approved)
  const changed = scoped.approved.filter((r) => r.benefit !== 'fewer' && r.benefit !== 'open').length

  return (
    <div className="space-y-5" data-decision={decision.id}>
      <div className="no-print space-y-5">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
            <div className="min-w-0">
              <h2 className="font-display text-title font-semibold text-ink">{title}</h2>
              <p className="mt-0.5 text-body text-muted">
                {hasLetter(decision) ? (
                  <>
                    {decision.authority && `${decision.authority} — `}
                    <bdi>{letterText(decision)}</bdi>
                  </>
                ) : (
                  'لم يُسجَّل عدد الكتاب وتاريخه بعد، ويُطلبان قبل الاعتماد'
                )}
              </p>
            </div>
            {prepare && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={<Pencil />} onClick={onEdit}>
                  {hasLetter(decision) ? 'تعديل' : 'إكمال بيانات الكتاب'}
                </Button>
                {!book.grants.some((g) => g.decision_id === decision.id && g.approved_at) && (
                  <Button size="sm" variant="danger-soft" icon={<Trash2 />} disabled={busy} onClick={() => void destroy()}>
                    حذف
                  </Button>
                )}
              </div>
            )}
          </div>
          <Facts decision={decision} book={book} />
        </Card>

        <Figures
          cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
          items={[
            { label: 'يمكن أن يستفيدوا', value: scoped.candidates.length },
            { label: 'بانتظار المصادقة', value: scoped.proposed.length, tone: scoped.proposed.length ? 'warning' : undefined },
            { label: 'اعتُمدت درجاتهم', value: done.students, tone: done.students ? 'success' : undefined },
            { label: 'مواد نجحت بالقرار', value: done.subjects },
            { label: 'درجات استُخدمت', value: done.marks },
            { label: 'تغيّرت نتيجتهم', value: changed },
          ]}
        />

        <Card>
          <div className="flex gap-1 overflow-x-auto border-b border-line px-2" role="tablist" aria-label="قوائم القرار">
            {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={current === t}
                data-decision-tab={t}
                onClick={() => (setTab(t), setView('table'))}
                className={cx(
                  '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-3 text-body font-medium whitespace-nowrap transition max-sm:min-h-11',
                  current === t ? 'border-primary text-primary-text' : 'border-transparent text-muted hover:text-ink',
                )}
              >
                {TAB_LABEL[t]}
                {counts[t] != null && <span className={cx('min-w-6 rounded-full px-1.5 text-center text-caption tabular-nums', current === t ? 'bg-primary-soft text-primary-text' : 'bg-surface-3 text-muted')}>{counts[t]}</span>}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3">
            {!isHead && (
              <Select aria-label="القسم" className="w-auto min-w-44" value={dept} onChange={(e) => (setDept(e.target.value), setStage(0))}>
                <option value="">كل الأقسام</option>
                {s.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
            <Select aria-label="المرحلة" className="w-auto" value={stage} onChange={(e) => setStage(Number(e.target.value))}>
              <option value={0}>كل المراحل</option>
              {stages.map((n) => (
                <option key={n} value={n}>
                  المرحلة {stageShort(n)}
                </option>
              ))}
            </Select>
            <Select aria-label="الدراسة" className="w-auto" value={shift} onChange={(e) => setShift(e.target.value as Shift | '')}>
              <option value="">الصباحية والمسائية</option>
              <option value="morning">{SHIFT_LABEL.morning}</option>
              <option value="evening">{SHIFT_LABEL.evening}</option>
            </Select>
            {current === 'candidates' && benefitOptions(scoped.candidates).length > 1 && (
              <Select aria-label="أثر القرار" className="w-auto" value={benefit} onChange={(e) => setBenefit(e.target.value as Benefit | '')}>
                <option value="">كل من يستفيد</option>
                {benefitOptions(scoped.candidates).map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label} ({b.n})
                  </option>
                ))}
              </Select>
            )}
            {current !== 'stats' && !sheets && (
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-faint" />
                <Input className="ps-9" placeholder="اسم الطالب" aria-label="بحث باسم الطالب" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            )}
            {printable && (
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <Segmented<'table' | 'sheets'>
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'table', label: 'الجدول' },
                    { value: 'sheets', label: 'معاينة الطباعة' },
                  ]}
                />
                <Button icon={<FileSpreadsheet />} onClick={() => void exportExcel(scoped[current as 'proposed' | 'approved'], TAB_LABEL[current])}>
                  Excel
                </Button>
              </div>
            )}
          </div>

          {sheets ? (
            <div className="space-y-4 px-5 py-4">
              <PrintCheck differences={differences} onPrint={print} />
            </div>
          ) : (
            <>
              {listTab && shown.length > 0 && ((prepare && listTab !== 'approved') || (approver && listTab === 'approved')) && (
                <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface-2/50 px-5 py-3" data-selected={selected.length}>
                  <p className="text-meta text-muted">{selected.length ? <>المختار: <b className="font-semibold text-ink">{totalsText(selected)}</b></> : listTab === 'approved' ? 'اختر من تريد إلغاء درجاته' : 'لم تختر أحداً'}</p>
                  <div className="ms-auto flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
                    {listTab === 'candidates' && (
                      <Button variant="primary" icon={<ListPlus />} loading={busy} disabled={!selected.length} onClick={() => void propose()}>
                        إضافة إلى قائمة المصادقة
                      </Button>
                    )}
                    {listTab === 'proposed' && (
                      <>
                        <Button variant="danger-soft" icon={<X />} disabled={busy || !selected.length} onClick={() => void remove()}>
                          إزالة
                        </Button>
                        {approver && (
                          <Button variant="primary" icon={<Check />} loading={busy} disabled={!selected.some((r) => r.lines.some((x) => !x.problem)) || !hasLetter(decision)} onClick={() => void approve()}>
                            اعتماد
                          </Button>
                        )}
                      </>
                    )}
                    {listTab === 'approved' && (
                      <Button variant="danger-soft" icon={<RotateCcw />} loading={busy} disabled={!selected.length} onClick={() => void revoke()}>
                        إلغاء الدرجات
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {current === 'proposed' && scoped.proposed.length > 0 && (
                <div className="space-y-3 px-5 pt-4 empty:hidden">
                  {!hasLetter(decision) && prepare && (
                    <Callout tone="warning" title="أدخل عدد الكتاب وتاريخه قبل الاعتماد">
                      <button type="button" className="text-primary-text hover:underline" onClick={onEdit}>
                        إكمال بيانات الكتاب
                      </button>
                    </Callout>
                  )}
                  {!approver && prepare && <Callout tone="info">بعد مصادقة مجلس الكلية يعتمد القائمةَ مدير النظام أو العميد أو معاونه. وحتى تُعتمد لا أثر لها في أي نتيجة.</Callout>}
                  {stale.length > 0 && (
                    <Callout tone="danger" title={`تغيّرت ${subjectsText(stale.length)} بعد إعداد القائمة، فلا تُعتمد`}>
                      أزلها ثم أضف أصحابها من جديد من تبويب «المرشحون».{' '}
                      {prepare && (
                        <button type="button" className="text-primary-text hover:underline" disabled={busy} onClick={() => void run(() => backend.removeGrants(decision.id, stale), (n) => `أُزيلت ${subjectsText(n)}`, 'candidates')}>
                          إزالتها الآن
                        </button>
                      )}
                    </Callout>
                  )}
                </div>
              )}
              {listTab ? (
                shown.length ? (
                  <DecisionTable
                    rows={shown}
                    basis={decision.basis}
                    classText={classText}
                    selection={(listTab === 'approved' ? approver : prepare) ? chosen[listTab] : null}
                    onPick={listTab === 'candidates' && prepare ? setEditing : undefined}
                    approved={listTab === 'approved'}
                  />
                ) : (
                  <Empty tab={listTab} filtered={scoped[listTab].length > 0 || board[listTab].length > 0} hasOthers={board.proposed.length + board.approved.length > 0} />
                )
              ) : current === 'excluded' ? (
                found(scoped.excluded).length ? (
                  <ExcludedTable rows={found(scoped.excluded)} classText={classText} />
                ) : (
                  <EmptyState title="لا أحد">كل من لم يجتز مادة في القوائم المعتمدة ضمن هذا النطاق يشمله القرار.</EmptyState>
                )
              ) : (
                <DecisionStatsView rows={scoped} decision={decision} classText={classText} />
              )}
            </>
          )}
        </Card>
      </div>

      {sheets ? (
        <>
          {differences?.length !== 0 && <p className="print-only">لا تُطبع القائمة قبل مطابقتها للدرجات. افتح الصفحة وعالج الملاحظات المذكورة فيها.</p>}
          <div className={differences?.length === 0 ? undefined : 'no-print'} data-decision-sheets>
            <DecisionSheets
              decision={decision}
              decisions={book.decisions}
              state={current as 'proposed' | 'approved'}
              rows={scoped[current as 'proposed' | 'approved']}
              settings={s.settings}
              year={yearLabel(s.year?.label)}
              departments={s.departments}
              onReady={onReady}
            />
          </div>
        </>
      ) : (
        <p className="print-only">للطباعة افتح «معاينة الطباعة» في قائمة المصادقة أو المعتمدين.</p>
      )}

      {editing && (
        <PicksDialog
          row={editing}
          input={input}
          onClose={() => setEditing(null)}
          onApply={(ids) => setPicks((m) => new Map(m).set(editing.student.id, ids))}
          onReset={() =>
            setPicks((m) => {
              const next = new Map(m)
              next.delete(editing.student.id)
              return next
            })
          }
        />
      )}
    </div>
  )
}

/** شروط القرار ومرجعه في سطور قصيرة */
function Facts({ decision: d, book }: { decision: MarkDecision; book: DecisionBook }) {
  const prev = book.decisions.find((x) => x.id === d.adds_to)
  const next = book.decisions.find((x) => x.adds_to === d.id)
  const items: [string, ReactNode][] = [
    ['يشمل', [SCOPE_LABEL[d.scope], d.stages ? `المرحلة ${d.stages.map(stageShort).join(' و')}` : 'كل المراحل'].join('، ')],
    ['من يستفيد', d.only_change ? 'من تتغير نتيجته فقط' : 'من تتغير نتيجته أو تقل مواده غير المجتازة'],
    ...(prev ? ([['يُجمع مع', `${decisionTitle(prev)} — ${letterText(prev)}`]] as [string, ReactNode][]) : []),
    ...(next ? ([['يُجمع معه', `${decisionTitle(next)} — ${letterText(next)}`]] as [string, ReactNode][]) : []),
    ...(d.council_ref ? ([['مصادقة مجلس الكلية', d.council_ref]] as [string, ReactNode][]) : []),
    ...(d.notes ? ([['ملاحظات', d.notes]] as [string, ReactNode][]) : []),
  ]
  return (
    <dl className="grid gap-x-8 gap-y-2.5 px-5 pt-3 pb-4 text-body sm:grid-cols-2" data-decision-facts>
      {items.map(([k, v]) => (
        <div key={k} className={cx('flex gap-2', k === 'ملاحظات' && 'sm:col-span-2')}>
          <dt className="shrink-0 text-muted">{k}:</dt>
          <dd className="min-w-0 whitespace-pre-line text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function PrintCheck({ differences, onPrint }: { differences: string[] | null; onPrint: () => void }) {
  if (!differences) return <LoadingBlock label="جارٍ التحقق من القائمة…" />
  return (
    <div data-decision-verify={differences.length ? 'blocked' : 'ok'}>
      <div className="flex flex-wrap items-center gap-3">
        {differences.length ? (
          <StatusMark tone="danger" shape="cross">
            الطباعة متوقفة
          </StatusMark>
        ) : (
          <StatusMark tone="success" shape="dot">
            مطابقة للدرجات
          </StatusMark>
        )}
        <span className="text-meta text-muted">أُعيد احتساب كل درجة ونتيجة من الدرجات الخام وقورنت بما في الصفحات أدناه. الاختلافات: {differences.length}</span>
        <Button variant="primary" className="ms-auto max-sm:w-full" icon={<Printer />} disabled={differences.length > 0} onClick={onPrint}>
          طباعة / PDF
        </Button>
      </div>
      {differences.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 ps-5 text-meta text-danger">
          {differences.slice(0, 12).map((x) => (
            <li key={x}>{x}</li>
          ))}
          {differences.length > 12 && <li>و{differences.length - 12} غيرها</li>}
        </ul>
      )}
    </div>
  )
}

function Empty({ tab, filtered, hasOthers }: { tab: 'candidates' | 'proposed' | 'approved'; filtered: boolean; hasOthers: boolean }) {
  if (filtered) return <EmptyState title="لا أحد في هذا النطاق">غيّر القسم أو المرحلة أو البحث.</EmptyState>
  if (tab === 'candidates')
    return (
      <EmptyState title={hasOthers ? 'أُضيف كل المرشحين' : 'لا يوجد من يستفيد من القرار الآن'}>
        {hasOthers ? 'لا يوجد غيرهم في القوائم المعتمدة. يظهر هنا من يستجد بعد اعتماد قوائم أخرى.' : 'تُقرأ القوائم المعتمدة وحدها. راجع تبويب «لا يشملهم» لمعرفة سبب كل مادة، أو انتظر اعتماد بقية القوائم.'}
      </EmptyState>
    )
  return tab === 'proposed' ? <EmptyState title="قائمة المصادقة فارغة">أضف إليها من تبويب «المرشحون»، ثم اطبعها لمجلس الكلية واعتمدها بعد المصادقة.</EmptyState> : <EmptyState title="لم تُعتمد درجات بهذا القرار بعد" />
}
