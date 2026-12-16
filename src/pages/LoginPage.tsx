import { Eye, EyeOff, FlaskConical, LogIn, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useTheme } from '../app/hooks'
import { errorText } from '../components/feedback'
import { Guilloche } from '../components/Guilloche'
import { Button, Callout, Field, Input } from '../components/ui'
import { backend, isDemo } from '../data'
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../data/demoSeed'
import { ROLE_LABEL } from '../lib/labels'
import type { Profile } from '../lib/types'

export function LoginPage({ onLogin, notice }: { onLogin: (p: Profile) => void; notice?: string | null }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useTheme()

  const login = async (u = username, p = password) => {
    setErr(null)
    if (!u.trim() || !p) return setErr('يرجى إدخال اسم المستخدم وكلمة المرور')
    setBusy(true)
    try {
      onLogin(await backend.signIn(u, p))
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  /*
   * صفحة الدخول بلغة «السجلّ»: إطار شهادة مزدوج، ووردة غيلوشيه حول الشعار، والنموذج على ورقة بيضاء.
   * كل ما كان معروضاً باقٍ: الشعار والاسم والكلية والجامعة، وشارات المزايا الثلاث (صارت سطراً)،
   * والنموذج وزر إظهار كلمة المرور وتلميح النسيان، وحسابات الوضع التجريبي وكلمة مرورها، وسطرا الحقوق.
   */
  return (
    <div className="relative grid min-h-dvh bg-bg lg:grid-cols-2 lg:items-center lg:px-16 lg:py-14">
      <div aria-hidden="true" className="pointer-events-none absolute inset-4 hidden border border-gold lg:block" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-[21px] hidden border border-gold/50 lg:block" />

      <div className="relative hidden flex-col items-center text-center lg:flex">
        <div className="relative grid size-[26rem] place-items-center">
          <Guilloche size={416} className="absolute inset-0 text-gold" />
          <img src="./logo.png" alt="شعار كلية التقنيات الصحية والطبية" className="relative size-44" />
        </div>
        <h1 className="mt-6 font-display text-display leading-tight font-semibold text-ink">نظام إدارة اللجنة الامتحانية</h1>
        <p className="mt-2 text-lead text-muted">كلية التقنيات الصحية والطبية — جامعة السراج الأهلية</p>
        <p className="mt-2 text-meta text-gold-text">إدخال الدرجات · التدقيق والاعتماد · النتائج والتقارير</p>
      </div>

      <div className="relative flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <img src="./logo.png" alt="شعار الكلية" className="size-24" />
            <h1 className="mt-3 font-display text-page font-semibold text-ink">نظام اللجنة الامتحانية</h1>
            <p className="mt-1 text-meta text-muted">كلية التقنيات الصحية والطبية — جامعة السراج الأهلية</p>
          </div>

          <div className="rounded-lg border border-line-strong bg-surface px-6 py-7 sm:px-8">
            <h2 className="font-display text-page font-semibold text-ink">تسجيل الدخول</h2>
            <p className="mt-1 text-meta text-muted">بالحساب الذي سلّمته لك إدارة النظام أو مقرر القسم.</p>

            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void login()
              }}
            >
              {notice && <Callout tone="info">{notice}</Callout>}
              <Field label="اسم المستخدم" hint="بالأحرف اللاتينية كما سُلّم إليك">
                <Input
                  autoFocus
                  dir="ltr"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-11 text-left"
                />
              </Field>
              <Field label="كلمة المرور" error={err}>
                <div className="relative">
                  <Input
                    type={show ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 pe-11 text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted hover:text-ink"
                    aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                  </button>
                </div>
              </Field>
              <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} icon={<LogIn />}>
                دخول
              </Button>
              <p className="flex items-center justify-center gap-1.5 text-caption text-muted">
                <ShieldCheck className="size-4" /> نسيت كلمة المرور؟ تواصل مع مقرر القسم أو إدارة النظام
              </p>
            </form>
          </div>

          {isDemo && (
            <section className="mt-6 rounded-lg border border-gold/60 bg-surface p-4">
              <div className="flex items-center gap-2 text-meta font-semibold text-gold-text">
                <FlaskConical className="size-4" />
                نسخة تجريبية — اختر حساباً للدخول السريع
              </div>
              <p className="mt-1 text-caption text-muted">
                كلمة المرور لجميع الحسابات: <b dir="ltr" className="font-code font-medium text-ink">{DEMO_PASSWORD}</b>
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <button
                    key={a.username}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setUsername(a.username)
                      setPassword(DEMO_PASSWORD)
                      void login(a.username, DEMO_PASSWORD)
                    }}
                    className="rounded-md border border-line bg-bg px-3 py-2 text-start transition-colors duration-[120ms] hover:border-primary hover:bg-surface disabled:opacity-50"
                  >
                    <div className="text-body font-medium text-ink">{ROLE_LABEL[a.role]}</div>
                    <div className="text-caption text-muted">{a.hint}</div>
                  </button>
                ))}
              </div>
            </section>
          )}
          <p className="mt-10 text-center text-caption leading-relaxed text-muted lg:hidden">
            جامعة السراج الأهلية — إعداد وتطوير: م.م سفيان محمد
            <br />© {new Date().getFullYear()} — نظام إدارة اللجنة الامتحانية
          </p>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-8 hidden text-center text-caption leading-relaxed text-muted lg:block">
        جامعة السراج الأهلية — إعداد وتطوير: م.م سفيان محمد
        <br />© {new Date().getFullYear()} — نظام إدارة اللجنة الامتحانية
      </div>
    </div>
  )
}
