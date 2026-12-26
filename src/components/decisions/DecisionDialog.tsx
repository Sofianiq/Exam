import { useMemo, useState } from 'react'
import { impactByMarks, type BoardInput, type Impact } from '../../app/decisions'
import { useSession } from '../../app/session'
import { subjectsText } from '../../app/official'
import { backend } from '../../data'
import { SCOPE_LABEL, decisionTitle, letterText } from '../../lib/decisions'
import { marksText, studentsText } from '../../lib/format'
import { stageShort } from '../../lib/labels'
import { toLatinDigits } from '../../lib/parse'
import type { DecisionBook, DecisionInput, MarkDecision } from '../../lib/types'
import { useToast } from '../feedback'
import { Button, Callout, Checkbox, Field, Input, Modal, Segmented, Select, Textarea, cx } from '../ui'

const AUTHORITIES = ['وزارة التعليم العالي والبحث العلمي', 'مجلس الجامعة', 'مجلس الكلية']
const QUICK = [5, 10]

/** بيانات السنة التي يُحسب منها أثر القرار (null = لم تُحمَّل بعد) */
export type YearData = Omit<BoardInput, 'decision' | 'decisions' | 'grants'>

const blank = (year_id: string): DecisionInput => ({
  year_id,
  marks: 5,
  basis: 'student',
  round: 1,
  scope: 'all',
  stages: null,
  only_change: false,
  adds_to: null,
  authority: AUTHORITIES[0],
  letter_no: null,
  letter_date: null,
  council_ref: null,
  notes: null,
})

/** تسجيل قرار: شروطه كما في الكتاب، مع أثر كل حد على عدد المستفيدين قبل الحفظ */
export function DecisionDialog({ decision, book, data, onClose, onSaved }: { decision: MarkDecision | null; book: DecisionBook; data: YearData | null; onClose: () => void; onSaved: (id: string) => void }) {
  const s = useSession()
  const toast = useToast()
  const [d, setD] = useState<DecisionInput>(() => decision ?? blank(s.yearId))
  const [marks, setMarks] = useState(String(decision?.marks ?? 5))
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<DecisionInput>) => setD((x) => ({ ...x, ...p }))

  const value = Number(toLatinDigits(marks))
  const valid = Number.isInteger(value) && value >= 1 && value <= 50
  const setBoth = (n: number) => (setMarks(String(n)), set({ marks: n }))
  // شروط القرار تُقفل متى سُجلت به درجات (أو بقرار يُجمع معه)
  const locked = !!decision && book.grants.some((g) => g.decision_id === decision.id || book.decisions.some((x) => x.id === g.decision_id && x.adds_to === decision.id))
  const approved = !!decision && book.grants.some((g) => g.decision_id === decision.id && g.approved_at)
  const joinable = book.decisions.filter((x) => x.id !== decision?.id && x.round === d.round && x.basis === d.basis && !book.decisions.some((y) => y.adds_to === x.id && y.id !== decision?.id))
  const addsTo = joinable.some((x) => x.id === d.adds_to) ? d.adds_to : null
  const stageCount = Math.max(4, ...s.departments.map((x) => x.stages))

  const impact = useMemo(() => {
    if (!data || locked) return null
    const at = { ...d, adds_to: addsTo, id: decision?.id ?? 'new', marks: 1 } as MarkDecision
    return impactByMarks({ ...data, decision: at, decisions: book.decisions, grants: book.grants }, 10)
    // الحد نفسه لا يغيّر الجدول، فلا يُعاد حسابه مع كل رقم يُكتب
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, book, locked, decision?.id, d.basis, d.round, d.scope, d.stages, addsTo])
  const now = useMemo<Impact | null>(() => {
    if (!impact || !valid) return null
    if (value <= impact.length) return impact[value - 1]
    const at = { ...d, adds_to: addsTo, id: decision?.id ?? 'new', marks: value } as MarkDecision
    return impactByMarks({ ...data!, decision: at, decisions: book.decisions, grants: book.grants }, value)[value - 1]
  }, [impact, value, valid]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!valid) return toast.error('درجات القرار عدد صحيح بين 1 و50')
    setBusy(true)
    try {
      const id = await backend.saveDecision({ ...d, id: decision?.id, marks: value, adds_to: addsTo })
      toast.success(decision ? 'حُفظت بيانات القرار' : `سُجّل القرار: ${decisionTitle({ marks: value, basis: d.basis })}`)
      onSaved(id)
      onClose()
    } catch (e) {
      toast.error(e)
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissable={!busy}
      title={decision ? 'تعديل بيانات القرار' : 'تسجيل قرار درجات'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            إلغاء
          </Button>
          <Button variant="primary" loading={busy} disabled={!valid} onClick={() => void save()}>
            حفظ
          </Button>
        </>
      }
    >
      <form className="space-y-6" onSubmit={(e) => (e.preventDefault(), void save())} data-decision-dialog>
        {locked && (
          <Callout tone="info">سُجلت درجات بهذا القرار، فلا تتغير شروطه. بيانات الكتاب والملاحظات تُعدَّل في أي وقت.</Callout>
        )}

        <fieldset disabled={locked} className="space-y-4">
          <legend className="mb-3 text-body font-semibold text-ink">شروط القرار كما في الكتاب</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="عدد الدرجات" error={marks.trim() && !valid ? 'عدد صحيح بين 1 و50' : null}>
              <div className="flex gap-2">
                <Input
                  aria-label="عدد الدرجات"
                  data-autofocus
                  inputMode="numeric"
                  dir="ltr"
                  className="h-10 w-20 text-center text-lead font-semibold tabular-nums"
                  value={marks}
                  onChange={(e) => {
                    setMarks(e.target.value)
                    const n = Number(toLatinDigits(e.target.value))
                    if (Number.isInteger(n) && n >= 1 && n <= 50) set({ marks: n })
                  }}
                />
                {QUICK.map((n) => (
                  <Button key={n} type="button" variant={value === n ? 'primary' : 'secondary'} onClick={() => setBoth(n)}>
                    {n}
                  </Button>
                ))}
              </div>
            </Field>
            <Field label="الحد الأعلى">
              <Segmented<MarkDecision['basis']>
                value={d.basis}
                onChange={(basis) => !locked && set({ basis })}
                options={[
                  { value: 'student', label: 'للطالب، يُوزَّع على مواده', disabled: locked },
                  { value: 'subject', label: 'لكل مادة', disabled: locked },
                ]}
              />
            </Field>
            <Field label="الدور">
              <Segmented<MarkDecision['round']>
                value={d.round}
                onChange={(round) => !locked && set({ round })}
                options={[
                  { value: 1, label: 'الدور الأول', disabled: locked },
                  { value: 2, label: 'الدور الثاني', disabled: locked },
                ]}
              />
            </Field>
            <Field label="المواد المشمولة">
              <Select value={d.scope} onChange={(e) => set({ scope: e.target.value as MarkDecision['scope'] })}>
                {(Object.keys(SCOPE_LABEL) as MarkDecision['scope'][]).map((k) => (
                  <option key={k} value={k}>
                    {SCOPE_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-meta text-muted">المراحل:</span>
            <Checkbox checked={!d.stages} disabled={locked} onChange={(v) => set({ stages: v ? null : [stageCount] })} label="كلها" />
            {Array.from({ length: stageCount }, (_, i) => i + 1).map((n) => (
              <Checkbox
                key={n}
                checked={!!d.stages?.includes(n)}
                disabled={locked}
                onChange={(v) => {
                  const next = v ? [...(d.stages ?? []), n].sort() : (d.stages ?? []).filter((x) => x !== n)
                  set({ stages: next.length && next.length < stageCount ? next : null })
                }}
                label={stageShort(n)}
              />
            ))}
          </div>
          <Checkbox checked={d.only_change} disabled={locked} onChange={(only_change) => set({ only_change })} label="يشترط الكتاب أن تتغير نتيجة الطالب (لا يكفي أن تقل مواده غير المجتازة)" />
          {joinable.length > 0 && (
            <Field label="يُجمع مع قرار سابق" hint="عند الجمع يستفيد الطالب مما بقي له من القرار السابق أيضاً (5 ثم 5 = 10)">
              <Select value={addsTo ?? ''} disabled={locked} onChange={(e) => set({ adds_to: e.target.value || null })}>
                <option value="">لا يُجمع</option>
                {joinable.map((x) => (
                  <option key={x.id} value={x.id}>
                    {[decisionTitle(x), letterText(x)].filter(Boolean).join(' — ')}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </fieldset>

        {impact && <ImpactStrip impact={impact} value={valid ? value : 0} now={now} joined={!!addsTo} onPick={setBoth} />}

        <fieldset className="space-y-4">
          <legend className="mb-3 text-body font-semibold text-ink">الكتاب الرسمي</legend>
          <Field label="الجهة المصدرة">
            <Input list="decision-authorities" maxLength={200} value={d.authority ?? ''} onChange={(e) => set({ authority: e.target.value })} />
          </Field>
          <datalist id="decision-authorities">
            {AUTHORITIES.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="عدد الكتاب" hint={approved ? undefined : 'يُطلب قبل الاعتماد'}>
              <Input maxLength={100} value={d.letter_no ?? ''} onChange={(e) => set({ letter_no: e.target.value })} />
            </Field>
            <Field label="تاريخ الكتاب" hint={approved ? undefined : 'يُطلب قبل الاعتماد'}>
              <Input type="date" value={d.letter_date ?? ''} onChange={(e) => set({ letter_date: e.target.value || null })} />
            </Field>
          </div>
          <Field label="مصادقة مجلس الكلية (اختياري)">
            <Input maxLength={200} placeholder="مثال: المحضر 12 في 2027/07/01" value={d.council_ref ?? ''} onChange={(e) => set({ council_ref: e.target.value })} />
          </Field>
          <Field label="ملاحظات">
            <Textarea className="min-h-20" maxLength={2000} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
          </Field>
        </fieldset>
      </form>
    </Modal>
  )
}

/** كم طالباً ينجح في مادة أو أكثر عند كل حد من 1 إلى 10؛ والضغط على العمود يختاره */
function ImpactStrip({ impact, value, now, joined, onPick }: { impact: Impact[]; value: number; now: Impact | null; joined: boolean; onPick: (n: number) => void }) {
  const top = Math.max(1, ...impact.map((x) => x.students))
  return (
    <section className="rounded-lg border border-line px-4 py-3.5" data-impact>
      <p className="text-body text-ink">
        {now && now.students > 0 ? (
          <>
            {value ? marksText(value) : ''}
            {joined ? ' مع المتبقي من السابق' : ''}: يستفيد <b className="font-semibold">{studentsText(now.students)}</b>، وتنجح {now.students === 1 ? 'له' : now.students === 2 ? 'لهما' : 'لهم'} <b className="font-semibold">{subjectsText(now.subjects)}</b>
          </>
        ) : (
          'لا يوجد في القوائم المعتمدة من ينجح في مادة بهذا الحد'
        )}
      </p>
      <div className="mt-3 flex h-24 items-end gap-1.5" role="group" aria-label="عدد المستفيدين عند كل حد">
        {impact.map((x) => {
          const on = x.marks === value
          return (
            <button
              key={x.marks}
              type="button"
              onClick={() => onPick(x.marks)}
              aria-pressed={on}
              aria-label={`${marksText(x.marks)}: ${studentsText(x.students)}`}
              className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-sm"
            >
              <span className={cx('text-caption tabular-nums', on ? 'font-semibold text-ink' : 'text-muted')}>{x.students}</span>
              <span className={cx('w-full rounded-t-[2px] transition-colors duration-[120ms]', on ? 'bg-primary' : 'bg-surface-3 group-hover:bg-line-strong')} style={{ height: `${Math.max(3, (x.students / top) * 100)}%` }} />
              <span className={cx('text-caption tabular-nums', on ? 'font-semibold text-primary-text' : 'text-muted')}>{x.marks}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-1.5 text-caption text-muted">العمود: عدد المستفيدين، وتحته الحد. من القوائم المعتمدة الآن، قبل شرط تغيّر النتيجة إن وُجد.</p>
    </section>
  )
}
