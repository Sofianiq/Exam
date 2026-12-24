import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, BadgeCheck, ShieldX, EyeOff } from 'lucide-react'
import { buildVerifiedReport, overallGrade } from '../app/results'
import { CLEARED_TEXT, CLEARED_TITLE, clearedOf, formatCode } from '../components/ResultSlip'
import { Spinner, cx } from '../components/ui'
import { backend } from '../data'
import type { ResultStatus, RowResult } from '../lib/calc'
import { fmtDateTime, yearLabel } from '../lib/format'
import { SHIFT_LONG, SPECIAL_LABEL, STUDENT_STATUS_LABEL, TERM_LABEL, stageLabel } from '../lib/labels'

const STATUS_TEXT: Record<ResultStatus, string> = {
  pass: 'ناجح',
  pass_r2: 'ناجح (الدور الثاني)',
  pass_carry: 'ناجح بالتحميل',
  carry: 'مكمل',
  fail: 'راسب',
  incomplete: 'غير مكتملة',
  none: 'لم تُرصد بعد',
  undecided: 'بانتظار قرار اللجنة الامتحانية',
}
const STATUS_CLASS: Record<ResultStatus, string> = {
  pass: 'bg-[var(--v-navy-soft)] text-[var(--v-navy)] border-[var(--v-navy-line)]',
  pass_r2: 'bg-[var(--v-navy-soft)] text-[var(--v-navy)] border-[var(--v-navy-line)]',
  pass_carry: 'bg-[var(--v-warn-soft)] text-[var(--v-warn)] border-[var(--v-warn-line)]',
  carry: 'bg-[var(--v-warn-soft)] text-[var(--v-warn)] border-[var(--v-warn-line)]',
  fail: 'bg-[var(--v-bad-soft)] text-[var(--v-bad)] border-[var(--v-bad-line)]',
  incomplete: 'bg-[var(--v-bg)] text-[var(--v-muted)] border-[var(--v-line)]',
  none: 'bg-[var(--v-bg)] text-[var(--v-muted)] border-[var(--v-line)]',
  undecided: 'bg-[var(--v-warn-soft)] text-[var(--v-warn)] border-[var(--v-warn-line)]',
}

/** صفحة عامة يفتحها رمز QR المطبوع على النتيجة: تعرض النتيجة المعتمدة من قاعدة البيانات مباشرة */
export function VerifyPage({ code }: { code: string }) {
  const q = useQuery({ queryKey: ['verify', code], queryFn: () => backend.verifyResult(code), retry: 0, staleTime: 60_000 })
  const v = q.data
  const report = v ? buildVerifiedReport(v) : null
  const pending = v ? v.subjects.filter((x) => !x.approved).length : 0
  const approved = v ? v.subjects.length - pending : 0

  return (
    <div className="verify-page min-h-dvh bg-[var(--v-bg)] text-[var(--v-ink)]">
      <header className="bg-[var(--v-navy)] text-[var(--v-paper)]">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-5">
          <img src="./logo.png" alt="شعار الجامعة" className="size-16 shrink-0 rounded-full bg-[var(--v-paper)] p-0.5" />
          <div className="min-w-0">
            <div className="text-lead font-semibold">{v?.settings.university_name ?? 'جامعة السراج الأهلية'}</div>
            <div className="text-sm text-[var(--v-paper)]/75">{v?.settings.college_name ?? 'كلية التقنيات الصحية والطبية'} — اللجنة الامتحانية</div>
          </div>
        </div>
        <div className="h-1 bg-[var(--v-gold)]" />
      </header>

      <main className="mx-auto max-w-3xl px-4 py-7">
        <h1 className="mb-5 text-center font-display text-page font-semibold text-[var(--v-navy)]">التحقق من نتيجة الامتحانات النهائية</h1>

        {q.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner className="text-[var(--v-navy)]" />
          </div>
        ) : q.isError ? (
          <Notice tone="warn" icon={<AlertTriangle className="size-5" />} title="تعذر الاتصال بالخادم">
            يرجى المحاولة مرة أخرى بعد قليل.
          </Notice>
        ) : !v || !report ? (
          <Notice tone="bad" icon={<ShieldX className="size-5" />} title="رمز التحقق غير صحيح">
            لم يُعثر على نتيجة بالرمز <b dir="ltr">{formatCode(code.replace(/[^0-9A-Za-z]/g, '').toUpperCase())}</b>. تأكد من مسح الرمز المطبوع على النتيجة الأصلية، وأي
            اختلاف بين الورقة وهذه الصفحة يعني أن الورقة غير صادرة من النظام.
          </Notice>
        ) : v.withheld ? (
          <div className="space-y-5">
            <Notice tone="warn" icon={<EyeOff className="size-5" />} title="النتيجة محجوبة مؤقتاً">
              نتيجة هذا الطالب محجوبة حالياً بقرار من اللجنة الامتحانية، ولا تُعرض تفاصيلها حتى رفع الحجب. لأي استفسار راجع اللجنة الامتحانية في الكلية.
            </Notice>
            <section className="rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)] p-5">
              <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
                <Info label="اسم الطالب" value={v.student.full_name} wide />
                <Info label="القسم" value={v.department?.name ?? '—'} />
                <Info label="المرحلة" value={stageLabel(v.student.stage).replace('المرحلة ', '')} />
                <Info label="العام الدراسي" value={yearLabel(v.year ?? undefined) || '—'} />
              </dl>
            </section>
          </div>
        ) : (
          <div className="space-y-5">
            <Notice
              tone={pending || !approved ? 'warn' : 'ok'}
              icon={pending || !approved ? <AlertTriangle className="size-5" /> : <BadgeCheck className="size-5" />}
              title={!approved ? 'لا توجد نتيجة معتمدة بعد' : pending ? 'نتيجة موثقة جزئياً' : 'النتيجة موثقة'}
            >
              {!approved
                ? 'رمز التحقق صحيح ويعود إلى الطالب أدناه، لكن اللجنة الامتحانية لم تعتمد له أي درجة بعد.'
                : pending
                ? `البيانات أدناه صادرة من نظام اللجنة الامتحانية، وما زالت ${pending} ${pending === 1 ? 'مادة' : 'مواد'} بانتظار الاعتماد.`
                : 'البيانات أدناه صادرة مباشرة من نظام اللجنة الامتحانية وهي المعتمدة رسمياً. قارنها بالورقة المطبوعة.'}
            </Notice>

            <section className="rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)] p-5">
              <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
                <Info label="اسم الطالب" value={v.student.full_name} wide />
                <Info label="القسم" value={v.department?.name ?? '—'} />
                <Info label="المرحلة" value={stageLabel(v.student.stage).replace('المرحلة ', '')} />
                <Info label="الدراسة" value={SHIFT_LONG[v.student.shift].replace('الدراسة ', '')} />
                <Info label="العام الدراسي" value={yearLabel(v.year ?? undefined) || '—'} />
                {v.student.status !== 'active' && <Info label="حالة القيد" value={STUDENT_STATUS_LABEL[v.student.status]} />}
              </dl>
            </section>

            {report.sections.map((sec) => (
              <section key={sec.term} className="overflow-hidden rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)]">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--v-navy)] px-4 py-2.5 text-[var(--v-paper)]">
                  <h2 className="font-semibold">{TERM_LABEL[sec.term]}</h2>
                  <span className="text-sm text-[var(--v-paper)]/80">
                    التقدير العام: <b className="text-[var(--v-paper)]">{overallGrade(sec.summary) ?? '—'}</b>
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-[var(--v-bg)] text-xs text-[var(--v-muted)]">
                        <th className="px-4 py-2 text-start font-medium">المادة الدراسية</th>
                        <th className="px-3 py-2 font-medium">الوحدات</th>
                        <th className="px-3 py-2 font-medium">التقدير</th>
                        <th className="px-3 py-2 font-medium">النتيجة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sec.items.map(({ subject, result }) => (
                        <tr key={subject.name} className="border-t border-[var(--v-line-soft)]">
                          <td className="px-4 py-2">{subject.name}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{subject.units ?? '—'}</td>
                          <td className="px-3 py-2 text-center font-semibold text-[var(--v-navy)]">
                            {!subject.approved ? '—' : result.finalSpecial ? SPECIAL_LABEL[result.finalSpecial] : (result.finalLabel ?? '—')}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <SubjectState approved={subject.approved} r={result} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <StatusBar status={sec.summary.status} failed={failedOf(sec.summary)} cleared={clearedIn(sec.items)} />
              </section>
            ))}

            {report.sections.length > 1 && (
              <section className="rounded-xl border border-[var(--v-line)] bg-[var(--v-paper)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-semibold text-[var(--v-navy)]">النتيجة السنوية</h2>
                  <span className="text-sm">
                    التقدير العام السنوي: <b className="text-[var(--v-navy)]">{overallGrade(report.annual) ?? '—'}</b>
                  </span>
                </div>
                <div className="mt-3">
                  <StatusBar status={report.annual.status} failed={failedOf(report.annual)} cleared={clearedIn(report.sections.flatMap((x) => x.items))} boxed />
                </div>
              </section>
            )}

            {!pending && approved > 0 && (
              <div className="flex flex-col items-center gap-1 pt-1">
                <img src="./seal.png" alt="ختم: معتمد من اللجنة الامتحانية" width={132} height={132} className="-rotate-[9deg] opacity-95 select-none" draggable={false} />
                <span className="text-xs font-semibold text-[var(--v-ok)]">نتيجة معتمدة من اللجنة الامتحانية</span>
              </div>
            )}

            <p className="text-center text-xs text-[var(--v-muted)]">
              رمز التحقق: <b dir="ltr">{formatCode(v.code)}</b> — وقت التحقق: {fmtDateTime(new Date())}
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

const clearedIn = (items: { subject: { name: string }; result: RowResult }[]) => clearedOf(items.map((x) => ({ name: x.subject.name, result: x.result })))

function failedOf(s: { status: ResultStatus; finalFailed: string[]; r1Failed: string[]; pendingR2: string[] }) {
  if (s.status === 'fail') return s.finalFailed.length ? s.finalFailed : s.r1Failed
  if (s.status === 'carry') return s.pendingR2.length ? s.pendingR2 : s.r1Failed
  if (s.status === 'pass_carry' || s.status === 'undecided') return s.finalFailed
  return []
}

function SubjectState({ approved, r }: { approved: boolean; r: RowResult }) {
  if (!approved) return <span className="text-xs text-[var(--v-faint)]">بانتظار الاعتماد</span>
  if (r.finalPassed === true) return <span className="font-medium text-[var(--v-ok)]">{r.carried ? 'ناجح (تحميل)' : r.finalRound === 2 ? 'ناجح (د2)' : 'ناجح'}</span>
  if (r.finalPassed === false) return <span className="font-medium text-[var(--v-bad)]">{r.needsR2 && !r.r2Complete ? 'غير مجتاز' : 'راسب'}</span>
  return <span className="text-[var(--v-faint)]">—</span>
}

function StatusBar({ status, failed, cleared, boxed }: { status: ResultStatus; failed: string[]; cleared: ReturnType<typeof clearedOf>; boxed?: boolean }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-x-4 gap-y-1 border px-4 py-2.5 text-sm', STATUS_CLASS[status], boxed ? 'rounded-lg' : 'border-x-0 border-b-0')}>
      <span>
        حالة الطالب: <b>{cleared && status === 'pass_r2' ? CLEARED_TEXT : STATUS_TEXT[status]}</b>
      </span>
      {failed.length > 0 && (
        <span>
          {status === 'fail' ? 'المواد الراسب فيها' : status === 'pass_carry' ? 'المواد المحملة' : status === 'undecided' ? 'المواد غير المجتازة' : 'المواد المكمل فيها'}: {failed.join('، ')}
        </span>
      )}
      {cleared && (
        <span>
          {CLEARED_TITLE}: {cleared.names.join('، ')} — امتحان {yearLabel(cleared.year)}
        </span>
      )}
    </div>
  )
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cx('flex gap-2', wide && 'sm:col-span-2')}>
      <dt className="text-[var(--v-muted)]">{label}:</dt>
      <dd className={cx('font-semibold', wide && 'text-lead text-[var(--v-navy)]')}>{value}</dd>
    </div>
  )
}

function Notice({ tone, icon, title, children }: { tone: 'ok' | 'warn' | 'bad'; icon: React.ReactNode; title: string; children: React.ReactNode }) {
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
