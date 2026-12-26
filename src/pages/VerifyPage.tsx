import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, BadgeCheck, ShieldX, EyeOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { keepNumber } from '../app/textFit'
import { verifiedView, type VerifiedView } from '../app/verified'
import { CLEARED_TITLE, SEALED_STATUSES, formatCode, statusWords, type SlipModel, type SlipRow } from '../components/ResultSlip'
import { RESULT_MARK, Shape, Spinner, cx } from '../components/ui'
import { backend } from '../data'
import { counted, fmtDateTime, yearLabel } from '../lib/format'
import { SHIFT_LONG, TERM_LABEL, stageLabel } from '../lib/labels'
import type { VerifiedResult } from '../lib/types'

const GREEN = 'border-[var(--v-brand-line)] bg-[var(--v-brand-soft)] text-[var(--v-brand)]'
const AMBER = 'border-[var(--v-warn-line)] bg-[var(--v-warn-soft)] text-[var(--v-warn)]'
const RED = 'border-[var(--v-bad-line)] bg-[var(--v-bad-soft)] text-[var(--v-bad)]'
/** غير المحسومة وحالة القيد ليست نتيجة: إطار متقطع بلا لون، كما في الورقة */
const OPEN = 'border-dashed border-[var(--v-line)] bg-[var(--v-bg)] text-[var(--v-muted)]'
const HEAD_CLASS: Record<SlipModel['status'], string> = {
  pass: GREEN,
  pass_r2: GREEN,
  pass_carry: AMBER,
  carry: AMBER,
  fail: RED,
  incomplete: OPEN,
  none: OPEN,
  withdrawn: OPEN,
  postponed: OPEN,
}
const NOTE_CLASS: Record<SlipRow['tone'], string> = { ok: 'text-[var(--v-ok)]', carry: 'text-[var(--v-warn)]', fail: 'text-[var(--v-bad)]', muted: 'text-[var(--v-muted)]' }

/** أسماء المواد متصلة، ولا ينفرد رقم المادة في سطر */
const names = (list: string[]) => list.map((x) => keepNumber(x)).join('، ')

/** صفحة عامة يفتحها رمز QR المطبوع على النتيجة: تعرض النتيجة المعتمدة من قاعدة البيانات مباشرة */
export function VerifyPage({ code }: { code: string }) {
  const q = useQuery({ queryKey: ['verify', code], queryFn: () => backend.verifyResult(code), retry: 0, staleTime: 60_000 })
  const v = q.data
  const view = v && !v.withheld ? verifiedView(v) : null
  const none = !!view && view.open === view.total

  return (
    <div className="verify-page min-h-dvh bg-[var(--v-bg)] text-[var(--v-ink)]">
      <header className="bg-[var(--v-brand)] text-[var(--v-paper)]">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-5">
          <img src="./logo.png" alt="شعار الجامعة" className="size-16 shrink-0 rounded-full bg-[var(--v-paper)] p-0.5" />
          <div className="min-w-0">
            <div className="text-lead font-semibold">{v?.settings.university_name ?? 'جامعة السراج الأهلية'}</div>
            <div className="text-sm text-[var(--v-paper)]/75">{v?.settings.college_name ?? 'كلية التقنيات الصحية والطبية'} — اللجنة الامتحانية</div>
          </div>
        </div>
        <div className="h-1 bg-[var(--v-gold)]" />
      </header>

      <main className="mx-auto max-w-3xl px-4 py-5 sm:py-7">
        <h1 className="mb-4 text-center font-display text-title font-semibold text-[var(--v-brand)] sm:mb-5 sm:text-page">التحقق من نتيجة الامتحانات النهائية</h1>

        {q.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner className="text-[var(--v-brand)]" />
          </div>
        ) : q.isError ? (
          <Notice tone="warn" icon={<AlertTriangle className="size-5" />} title="تعذر الاتصال بالخادم">
            يرجى المحاولة مرة أخرى بعد قليل.
          </Notice>
        ) : !v ? (
          <Notice tone="bad" icon={<ShieldX className="size-5" />} title="رمز التحقق غير صحيح">
            لم يُعثر على نتيجة بالرمز <b className="font-semibold" dir="ltr">{formatCode(code.replace(/[^0-9A-Za-z]/g, '').toUpperCase())}</b>. تأكد من مسح الرمز المطبوع على النتيجة الأصلية، وأي
            اختلاف بين الورقة وهذه الصفحة يعني أن الورقة غير صادرة من النظام.
          </Notice>
        ) : !view ? (
          <div className="space-y-4 sm:space-y-5">
            <Notice tone="warn" icon={<EyeOff className="size-5" />} title="النتيجة محجوبة مؤقتاً">
              نتيجة هذا الطالب محجوبة حالياً بقرار من اللجنة الامتحانية، ولا تُعرض تفاصيلها حتى رفع الحجب. لأي استفسار راجع اللجنة الامتحانية في الكلية.
            </Notice>
            <StudentCard v={v} />
          </div>
        ) : (
          <div className="space-y-4 sm:space-y-5">
            <Notice
              tone={none || view.open ? 'warn' : 'ok'}
              icon={none || view.open ? <AlertTriangle className="size-5" /> : <BadgeCheck className="size-5" />}
              title={none ? 'لا توجد نتيجة معتمدة بعد' : view.open ? 'نتيجة موثقة جزئياً' : 'النتيجة موثقة'}
            >
              {none
                ? 'رمز التحقق صحيح ويعود إلى الطالب أدناه، لكن اللجنة الامتحانية لم تعتمد له أي درجة بعد.'
                : view.open
                  ? `البيانات أدناه صادرة من نظام اللجنة الامتحانية، وما زالت ${counted(view.open, 'مادة واحدة', 'مادتان', 'مواد', 'مادة')} بانتظار الاعتماد.`
                  : 'البيانات أدناه صادرة مباشرة من نظام اللجنة الامتحانية وهي المعتمدة رسمياً. قارنها بالورقة المطبوعة.'}
            </Notice>

            <StudentCard v={v}>
              <Verdict view={view} />
            </StudentCard>

            {/* نتيجة الفصل وصفية: المعتمد هو السنوية (CLAUDE.md القسم 4) */}
            {view.scope === 0 && SEALED_STATUSES.has(view.head.status) && (
              <p className="px-1 text-sm text-[var(--v-muted)]">نتيجة كل فصل للاطلاع، والمعتمدة هي المذكورة أعلاه.</p>
            )}

            {view.terms.map((t) => (
              <section key={t.term} className="break-inside-avoid overflow-hidden rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 bg-[var(--v-brand)] px-4 py-2.5 text-[var(--v-paper)]">
                  <h2 className="font-semibold">{TERM_LABEL[t.term]}</h2>
                  {t.result && <TermResult m={t.result} />}
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[var(--v-bg)] text-xs text-[var(--v-muted)]">
                      <th className="py-2 ps-4 pe-2 text-start font-medium">المادة الدراسية</th>
                      <th className="px-2 py-2 font-medium sm:px-3">الوحدات</th>
                      <th className="px-2 py-2 font-medium sm:px-3">التقدير</th>
                      <th className="py-2 ps-2 pe-4 font-medium sm:ps-3">النتيجة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.rows.map((r) => (
                      <tr key={r.name} className="border-t border-[var(--v-line-soft)]">
                        <td className="py-2 ps-4 pe-2">{keepNumber(r.name)}</td>
                        <td className="px-2 py-2 text-center tabular-nums sm:px-3">{r.units ?? '—'}</td>
                        <td className="px-2 py-2 text-center font-semibold whitespace-nowrap sm:px-3">{r.label}</td>
                        <td className={cx('py-2 ps-2 pe-4 text-center sm:ps-3', r.open ? 'text-xs text-[var(--v-faint)]' : cx('font-medium', NOTE_CLASS[r.tone]))}>
                          {r.open ? 'بانتظار الاعتماد' : r.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}

            {view.sealed && (
              <div className="flex flex-col items-center gap-1 pt-1">
                <img src="./seal.png" alt="ختم: معتمد من اللجنة الامتحانية" width={132} height={132} className="-rotate-[9deg] opacity-95 select-none" draggable={false} />
                <span className="text-xs font-semibold text-[var(--v-ok)]">نتيجة معتمدة من اللجنة الامتحانية</span>
              </div>
            )}

            <p className="text-center text-xs text-[var(--v-muted)]">
              رمز التحقق: <b className="font-semibold" dir="ltr">{formatCode(v.code)}</b> — وقت التحقق: {fmtDateTime(new Date())}
            </p>
          </div>
        )}
      </main>
      {/* صفحة عامة يفتحها الطالب أو ولي أمره: لا رابط فيها إلى نظام اللجنة */}
      <footer className="pb-8 text-center text-xs leading-relaxed text-[var(--v-faint)]">
        نظام إدارة اللجنة الامتحانية — إعداد وتطوير: م.م سفيان محمد
      </footer>
    </div>
  )
}

/** الطالب: اسمه، ثم حالته، ثم بيانات قيده */
function StudentCard({ v, children }: { v: VerifiedResult; children?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)]">
      <h2 className="px-4 pt-4 pb-3 text-title font-semibold text-[var(--v-brand)] sm:px-5">{v.student.full_name}</h2>
      {children}
      <dl className={cx('grid grid-cols-2 gap-x-4 gap-y-2 px-4 pb-4 text-sm sm:flex sm:flex-wrap sm:gap-x-8 sm:px-5', !!children && 'pt-3.5')}>
        <Info label="القسم" value={v.department?.name ?? '—'} wide />
        <Info label="المرحلة" value={stageLabel(v.student.stage).replace('المرحلة ', '')} />
        {!v.withheld && <Info label="الدراسة" value={SHIFT_LONG[v.student.shift].replace('الدراسة ', '')} />}
        <Info label="العام الدراسي" value={yearLabel(v.year ?? undefined) || '—'} wide />
      </dl>
    </section>
  )
}

/** حالة الطالب: أول ما يُقرأ في الصفحة، بنص الورقة المطبوعة */
function Verdict({ view: { head: m, title, notes } }: { view: VerifiedView }) {
  const [word, detail] = statusWords(m)
  const shape = m.status === 'withdrawn' || m.status === 'postponed' ? 'ring' : RESULT_MARK[m.status].shape
  return (
    <div className={cx('border-y px-4 py-3 sm:px-5', HEAD_CLASS[m.status])} data-verdict={m.status}>
      {/* الحالة هي الجواب، والتقدير بعدها بخط أصغر على السطر نفسه */}
      <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-4">
        <div className="contents">
          <dt className="row-start-1 text-meta">{title}</dt>
          <dd className="row-start-2 font-display text-page font-semibold">
            <Shape kind={shape} size={14} className="me-2 inline-block" />
            {word}
            {detail && <small className="text-title font-medium"> ({detail})</small>}
          </dd>
        </div>
        {m.overallLabel && (
          <div className="contents">
            <dt className="row-start-1 text-meta">التقدير العام</dt>
            <dd className="row-start-2 font-display text-title font-semibold">{m.overallLabel}</dd>
          </div>
        )}
      </dl>
      {(m.failed.length > 0 || m.cleared || notes.length > 0) && (
        <div className="mt-1.5 space-y-0.5 text-sm text-[var(--v-ink)]">
          {m.failed.length > 0 && (
            <p>
              <b className="font-semibold">{m.failedTitle}:</b> {names(m.failed)}
            </p>
          )}
          {m.cleared && (
            <p>
              <b className="font-semibold">{CLEARED_TITLE}:</b> {names(m.cleared.names)} — امتحان {yearLabel(m.cleared.year)}
            </p>
          )}
          {notes.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </div>
      )}
    </div>
  )
}

/** نتيجة الفصل في رأس جدوله */
function TermResult({ m }: { m: SlipModel }) {
  if (!SEALED_STATUSES.has(m.status)) return <p className="text-sm text-[var(--v-paper)]/80">{m.statusText}</p>
  return (
    <p className="flex flex-wrap gap-x-4 text-sm text-[var(--v-paper)]/80">
      <span>
        نتيجة الفصل: <b className="font-semibold text-[var(--v-paper)]">{m.statusText}</b>
      </span>
      {m.overallLabel && (
        <span>
          التقدير العام: <b className="font-semibold text-[var(--v-paper)]">{m.overallLabel}</b>
        </span>
      )}
    </p>
  )
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cx('flex gap-2', wide && 'col-span-2')}>
      <dt className="text-[var(--v-muted)]">{label}:</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  )
}

function Notice({ tone, icon, title, children }: { tone: 'ok' | 'warn' | 'bad'; icon: ReactNode; title: string; children: ReactNode }) {
  const cls =
    tone === 'ok' ? 'border-[var(--v-ok-line)] bg-[var(--v-ok-soft)] text-[var(--v-ok)]' : tone === 'warn' ? 'border-[var(--v-warn-line)] bg-[var(--v-warn-soft)] text-[var(--v-warn)]' : 'border-[var(--v-bad-line)] bg-[var(--v-bad-soft)] text-[var(--v-bad)]'
  return (
    <div className={cx('flex items-start gap-3 rounded-xl border px-4 py-3.5', cls)}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div>
        <div className="font-bold">{title}</div>
        <div className="mt-0.5 text-sm leading-relaxed">{children}</div>
      </div>
    </div>
  )
}
