import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Copy, ExternalLink, Send } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useSchemaOutdated } from '../app/queries'
import { backend } from '../data'
import { studentsText } from '../lib/format'
import code from '../../supabase/functions/push/index.ts?raw'
import { errorText, useConfirm, useToast } from './feedback'
import { Button, Callout, Card, CardHeader, Checkbox, Field, Input, Switch, buttonClass } from './ui'

/** حالة إشعارات الهاتف: هل رُبطت، ولمن فُتحت. فارغة قبل تحديث قاعدة البيانات إلى الإصدار 22 */
export function usePushOverview(enabled = true) {
  const outdated = useSchemaOutdated(enabled, 22)
  return { outdated, ...useQuery({ queryKey: ['push-overview'], queryFn: () => backend.pushOverview(), enabled: enabled && !outdated, staleTime: 60_000, retry: false, refetchInterval: (q) => (q.state.data?.checking ? 2000 : false) }) }
}

/** الإشعار بما يُنشر وبرد اللجنة: من الإصدار 23 لقاعدة البيانات، فلا يُوعد به قبله */
export function usePushNews(enabled = true) {
  const { data } = usePushOverview(enabled)
  return useSchemaOutdated(enabled, 23) ? undefined : data
}

/** إرسال ما دخل الطابور الآن. وإن تعذر يُذكر سببه، وتعيده المهمة الدورية. done: ما تم قبله */
export function usePushNow() {
  const toast = useToast()
  return useCallback((done: string) => backend.pushRun().then(() => undefined, (e: unknown) => toast.error(`${done}، ولم يُرسل إشعار الهاتف الآن. ${errorText(e)}`)), [toast])
}

/** خيار الإشعار داخل نافذة تأكيد: تُقرأ قيمته بعد التأكيد */
export function NotifyBox({ value, label }: { value: { current: boolean }; label: ReactNode }) {
  const [on, setOn] = useState(value.current)
  return <Checkbox checked={on} onChange={(v) => setOn((value.current = v))} label={label} />
}

const project = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '')?.[1]
/** رقم الشيفرة التي مع هذه النسخة: المنشورة قد تكون أقدم منها */
const CODE = Number(/const VERSION = (\d+)/.exec(code)?.[1] ?? 0)
const FUNCTIONS = `https://supabase.com/dashboard/project/${project ?? '_'}/functions`

/** إشعارات الهاتف: الربط مرة واحدة، ثم التجربة على رقم دخول واحد، ثم فتحها لكل الطلبة */
export function PushCard() {
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const { data: ov, outdated, refetch, isFetching } = usePushOverview()
  const [login, setLogin] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => setLogin(ov?.test_login ?? ''), [ov?.test_login])

  const act = async (name: string, fn: () => Promise<string>) => {
    setBusy(name)
    try {
      toast.success(await fn())
      await qc.invalidateQueries({ queryKey: ['push-overview'] })
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(null)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('نُسخت الشيفرة: الصقها في Supabase')
    } catch {
      toast.error('تعذر النسخ من هذا المتصفح')
    }
  }
  const open = async (opened: boolean) => {
    if (
      !(await confirm(
        opened
          ? { title: 'فتح الإشعارات لكل الطلبة', message: 'يظهر لكل طالب خيار تفعيل الإشعارات في تطبيقه، ويصل ما تنشره بعدها إلى هاتف من فعّلها.', confirmText: 'فتح لكل الطلبة' }
          : { title: 'إيقاف الإشعارات', message: 'لا يصل إلى هواتف الطلبة إشعار حتى تفتحها من جديد. ويبقى كل شيء في التطبيق كما هو.', confirmText: 'إيقاف' },
      ))
    )
      return
    await act('open', async () => (await backend.pushSave(opened, ov?.test_login ?? null), opened ? 'فُتحت الإشعارات لكل الطلبة' : 'أُوقفت الإشعارات'))
  }

  return (
    <Card data-push={outdated ? 'outdated' : ov ? (ov.ready ? (ov.opened ? 'open' : 'test') : 'setup') : 'loading'}>
      <CardHeader
        title="إشعارات الهاتف"
        subtitle="تصل الإعلانات والنتائج والسعي إلى هاتف الطالب وإن كان التطبيق مغلقاً"
        icon={<BellRing className="size-5" />}
        actions={ov?.ready && <span className="text-meta text-muted">{ov.students ? `فعّلها ${studentsText(ov.students)}` : 'لم يفعّلها أحد بعد'}</span>}
      />
      <div className="p-5">
        {outdated ? (
          <Callout tone="info">تعمل بعد تشغيل ملف قاعدة البيانات الأحدث (الإصدار 22).</Callout>
        ) : !ov ? null : !ov.ready ? (
          <ol className="space-y-4">
            <Step n={1} title="انسخ شيفرة الإرسال">
              <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void copy()}>
                نسخ الشيفرة
              </Button>
            </Step>
            <Step
              n={2}
              title={
                <>
                  في Supabase اختر <bdi>Deploy a new function</bdi> ثم <bdi>Via Editor</bdi>. امسح ما في المحرر والصق الشيفرة، واكتب الاسم <bdi className="font-semibold">push</bdi>، ثم اضغط <bdi>Deploy function</bdi>
                </>
              }
            >
              <a className={buttonClass('secondary', 'sm')} href={FUNCTIONS} target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" /> فتح Supabase
              </a>
            </Step>
            <Step n={3} title="بعد اكتمال النشر اربطها بالنظام">
              <Button size="sm" variant="primary" loading={busy === 'setup'} onClick={() => void act('setup', async () => (await backend.pushSetup(), 'رُبطت الإشعارات. جرّبها الآن على هاتف واحد'))}>
                ربط الإشعارات
              </Button>
            </Step>
          </ol>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-3">
              <Field label="رقم الدخول للتجربة" hint="يظهر خيار الإشعارات لهذا الرقم وحده حتى تفتحها لكل الطلبة">
                <div className="flex gap-2">
                  <Input dir="ltr" inputMode="numeric" className="max-w-44" value={login} onChange={(e) => setLogin(e.target.value)} />
                  <Button loading={busy === 'login'} disabled={login.trim() === (ov.test_login ?? '')} onClick={() => void act('login', async () => (await backend.pushSave(ov.opened, login.trim() || null), 'حُفظ رقم التجربة'))}>
                    حفظ
                  </Button>
                </div>
              </Field>
              {ov.test_login && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Button
                    size="sm"
                    icon={<Send className="size-4" />}
                    loading={busy === 'test'}
                    disabled={!ov.test_phones}
                    onClick={() =>
                      void act('test', async () => {
                        const r = await backend.pushTest()
                        if (!r.ok) throw new Error('لم تقبل خدمة الإشعارات الإرسال. أوقف الإشعارات في تطبيق الهاتف ثم فعّلها، وأعد المحاولة.')
                        return 'أُرسل الإشعار التجريبي: انظر إلى الهاتف'
                      })
                    }
                  >
                    إرسال إشعار تجريبي
                  </Button>
                  {!ov.test_phones && (
                    <span className="text-caption text-muted">
                      ادخل إلى تطبيق الطالب بهذا الرقم وفعّل الإشعارات، ثم{' '}
                      <button type="button" className="text-primary-text underline" disabled={isFetching} onClick={() => void refetch()}>
                        تحديث
                      </button>
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line px-4 py-3">
                <div>
                  <div className="font-medium">مفتوحة لكل الطلبة</div>
                  <div className="text-xs text-muted">كل طالب يختار تفعيلها في هاتفه</div>
                </div>
                <Switch checked={ov.opened} disabled={!!busy} onChange={(v) => void open(v)} label="الإشعارات مفتوحة لكل الطلبة" />
              </div>
              {ov.version != null && ov.version < CODE && (
                <Callout tone="info" title="شيفرة الإرسال المنشورة أقدم من هذه النسخة">
                  <p>
                    انسخ الشيفرة، وافتح الوظيفة push في Supabase، وضعها مكان القديمة، ثم اضغط <bdi>Deploy updates</bdi>.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void copy()}>
                      نسخ الشيفرة
                    </Button>
                    <a className={buttonClass('secondary', 'sm')} href={FUNCTIONS} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" /> فتح Supabase
                    </a>
                  </div>
                </Callout>
              )}
              {ov.checking && <p className="text-caption text-muted">جارٍ التحقق من إرسال الإعلان المجدول…</p>}
              {!ov.checking && !(ov.scheduled && ov.reached) && (
                <Callout tone="warning" title="إشعار الإعلان المجدول لا يصل وحده في وقته">
                  <p>
                    {ov.scheduled ? (
                      <>
                        لا تصل قاعدة البيانات إلى الوظيفة. افتح الوظيفة push في Supabase، وأوقف خيار <bdi>Verify JWT</bdi> في إعداداتها، ثم أعد الربط.
                      </>
                    ) : (
                      <>
                        فعّل الإضافتين <bdi>pg_cron</bdi> و<bdi>pg_net</bdi> في Supabase (<bdi>Database</bdi> ثم <bdi>Extensions</bdi>)، ثم أعد الربط.
                      </>
                    )}{' '}
                    الإعلان المنشور «الآن» يصل إشعاره كالمعتاد.
                  </p>
                  <Button size="sm" className="mt-2" loading={busy === 'setup'} onClick={() => void act('setup', async () => (await backend.pushSetup(), 'أُعيد الربط'))}>
                    إعادة الربط
                  </Button>
                </Callout>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

function Step({ n, title, children }: { n: number; title: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-caption font-semibold tabular-nums">{n}</span>
      <div className="min-w-0 space-y-2">
        <p className="text-body text-ink">{title}</p>
        {children}
      </div>
    </li>
  )
}
