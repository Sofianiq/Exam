import { Bell, Check, Inbox, Printer, Search, Send, Settings } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useSession } from '../app/session'
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Checkbox,
  EmptyState,
  Field,
  IconButton,
  Input,
  Kbd,
  LoadingBlock,
  Modal,
  PageHeader,
  ProgressBar,
  RESULT_MARK,
  STATUS_SHAPE,
  STATUS_TONE,
  Segmented,
  Select,
  Shape,
  Skeleton,
  StatCard,
  StatusBadge,
  StatusMark,
  Switch,
  TONE_INK,
  Textarea,
  cx,
  type Tone,
} from '../components/ui'
import type { ResultStatus } from '../lib/calc'
import { yearLabel } from '../lib/format'
import { RESULT_SHORT, STATUS_LABEL } from '../lib/labels'
import type { SubjectStatus } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

/*
 * صفحة نظام التصميم (/#/design) لمدير النظام وحده: الرموز والمكوّنات حيّةً كما يرسمها التطبيق،
 * بالوضع الحالي (فاتح أو ليلي). لا أرقام توضيحية مختلقة: كل رقم هنا من الجلسة الحالية.
 * المرجع المكتوب: docs/design-system.md.
 */

/** يعيد القراءة عند تبديل الوضع الليلي (تغيّر صنف dark على الجذر) */
function useThemeTick() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const o = new MutationObserver(() => setTick((t) => t + 1))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return tick
}

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

function toRgb(v: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(v)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number]
  return null
}
function contrast(a: string, b: string): number | null {
  const x = toRgb(a)
  const y = toRgb(b)
  if (!x || !y) return null
  const lum = (c: [number, number, number]) => {
    const [r, g, bl] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(x), lum(y)].sort((m, n) => n - m)
  return (hi + 0.05) / (lo + 0.05)
}

const GROUPS: { title: string; items: [string, string, string?][] }[] = [
  {
    title: 'الأسطح والخطوط',
    items: [
      ['--bg', 'الورق (خلفية الصفحة)'],
      ['--surface', 'الوثيقة (الجداول والبطاقات)'],
      ['--surface-2', 'ورق ثانٍ (رؤوس الجداول، التمرير)'],
      ['--surface-3', 'مسار الأشرطة والشارات المحايدة'],
      ['--border', 'الخط الفاصل'],
      ['--border-strong', 'الخط القوي وحدود الحقول'],
    ],
  },
  {
    title: 'الحبر',
    items: [
      ['--text', 'النص الأساسي', '--bg'],
      ['--muted', 'النص الثانوي', '--bg'],
      ['--faint', 'النص الثالث والتلميحات', '--bg'],
    ],
  },
  {
    title: 'الأساسي والذهبي',
    items: [
      ['--primary', 'الأفعال والحالة النشطة', '--surface'],
      ['--on-primary', 'نص الزر الأساسي', '--primary'],
      ['--primary-soft', 'خلفية العنصر النشط'],
      ['--gold', 'الخيط والختم (لا خلفية لنص)'],
      ['--gold-text', 'الذهبي نصاً', '--surface'],
    ],
  },
  {
    title: 'الحالات',
    items: [
      ['--success', 'معتمدة · ناجح', '--surface'],
      ['--info', 'بانتظار التدقيق', '--surface'],
      ['--warning', 'معادة · مكمل', '--surface'],
      ['--danger', 'راسب · خطأ', '--surface'],
      ['--pending', 'بانتظار القرار', '--surface'],
      ['--draft', 'مسودة', '--surface'],
    ],
  },
]

const TYPE_SCALE: { cls: string; name: string; px: number; use: string; sample: string }[] = [
  { cls: 'font-display text-display font-medium', name: 'display', px: 56, use: 'الرقم الرئيس في الملخص (Markazi)', sample: '0123456789' },
  { cls: 'font-display text-page font-semibold', name: 'page', px: 32, use: 'عنوان الصفحة والأرقام في الدفتر (Markazi)', sample: 'لوحة المتابعة' },
  { cls: 'text-title font-semibold', name: 'title', px: 20, use: 'عنوان نافذة أو قسم كبير', sample: 'التدقيق والاعتماد' },
  { cls: 'text-lead font-semibold', name: 'lead', px: 16, use: 'عنوان بطاقة أو قسم', sample: 'متابعة الإنجاز حسب القسم' },
  { cls: 'text-body', name: 'body', px: 14, use: 'النص والجداول والأزرار', sample: 'أدخل الدرجات ثم أرسل القائمة إلى اللجنة' },
  { cls: 'text-meta text-muted', name: 'meta', px: 13, use: 'البيانات الثانوية والتسميات', sample: 'السنة الدراسية · القسم · المرحلة' },
  { cls: 'text-caption text-muted', name: 'caption', px: 12, use: 'رؤوس الأعمدة والشارات والتلميحات', sample: 'الدرجة النهائية' },
]

const TONES: Tone[] = ['neutral', 'primary', 'gold', 'success', 'info', 'warning', 'danger', 'pending']
const TONE_LABEL: Record<Tone, string> = {
  neutral: 'محايد',
  primary: 'أساسي',
  gold: 'ذهبي',
  success: 'نجاح',
  info: 'معلومة',
  warning: 'تنبيه',
  danger: 'خطر',
  pending: 'بانتظار',
}
const SUBJECT_STATUSES: SubjectStatus[] = ['approved', 'submitted', 'returned', 'draft']
const RESULT_ORDER: ResultStatus[] = ['pass', 'pass_r2', 'pass_carry', 'carry', 'fail', 'undecided', 'incomplete', 'none']

function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="border-t border-line-strong pt-4">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lead font-semibold text-ink">{title}</h2>
        {note && <p className="text-meta text-muted">{note}</p>}
      </div>
      {children}
    </section>
  )
}

function Swatch({ name, label, on }: { name: string; label: string; on?: string }) {
  const value = cssVar(name)
  const ratio = on ? contrast(value, cssVar(on)) : null
  return (
    <div className="min-w-0">
      <div className="h-12 rounded-sm border border-line" style={{ background: `var(${name})` }} />
      <div className="mt-1.5 truncate text-meta font-medium text-ink">{label}</div>
      <div className="flex items-center justify-between gap-2 text-caption text-muted">
        <code dir="ltr" className="font-code">
          {name} {value}
        </code>
        {ratio !== null && (
          <span dir="ltr" className={cx('font-code', ratio >= 4.5 ? 'text-success' : 'text-danger')}>
            {ratio.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  )
}

export function DesignPage() {
  const s = useSession()
  useThemeTick()
  const [seg, setSeg] = useState<'a' | 'b' | 'c'>('a')
  const [check, setCheck] = useState(true)
  const [sw, setSw] = useState(true)
  const [modal, setModal] = useState(false)
  const dark = document.documentElement.classList.contains('dark')
  if (s.profile.role !== 'admin') return <NotFoundPage />
  const openDepts = s.departments.filter((d) => d.entry_open).length

  return (
    <div className="space-y-10 pb-10">
      <PageHeader
        title="نظام التصميم"
        crumbs={<span>السجلّ · المرجع الحي للرموز والمكوّنات</span>}
        subtitle={`الوضع الحالي: ${dark ? 'الليلي' : 'الفاتح'} — بدّله من زر الوضع في الشريط العلوي لمراجعة الوضع الآخر.`}
      />

      <Section id="colors" title="الألوان" note="القيم تُقرأ حيّة من الرموز؛ الرقم بجانب ألوان النص نسبة التباين على خلفيته (الحد الأدنى 4.5)">
        <div className="space-y-6">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <h3 className="mb-2 text-meta font-semibold text-muted">{g.title}</h3>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {g.items.map(([name, label, on]) => (
                  <Swatch key={name} name={name} label={label} on={on} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="type" title="الخط" note="سبعة مقاسات فقط، والأوزان 400 و500 و600. العربية بخط IBM Plex Sans Arabic، والعناوين والأرقام الكبيرة بخط Markazi Text، والرموز بخط IBM Plex Mono">
        <div className="divide-y divide-line">
          {TYPE_SCALE.map((t) => (
            <div key={t.name} className="grid items-baseline gap-2 py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
              <div>
                <code dir="ltr" className="font-code text-caption text-ink">
                  text-{t.name} · {t.px}px
                </code>
                <div className="text-caption text-muted">{t.use}</div>
              </div>
              <div className={cx('min-w-0 truncate text-ink', t.cls)}>{t.sample}</div>
            </div>
          ))}
          <div className="grid items-baseline gap-2 py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <code dir="ltr" className="font-code text-caption text-ink">
              font-code
            </code>
            <div dir="ltr" className="text-start font-code text-body text-ink">
              {s.profile.username} · {yearLabel(s.year?.label)}
            </div>
          </div>
        </div>
      </Section>

      <Section id="space" title="المسافات والزوايا والحركة">
        <div className="grid gap-8 lg:grid-cols-3">
          <div>
            <h3 className="mb-2 text-meta font-semibold text-muted">المسافات (مضاعفات 4px)</h3>
            <div className="space-y-1.5">
              {[4, 8, 12, 16, 24, 32, 48].map((n) => (
                <div key={n} className="flex items-center gap-3 text-caption text-muted">
                  <code dir="ltr" className="w-10 font-code">
                    {n}px
                  </code>
                  <span className="h-2 bg-primary" style={{ width: n * 3 }} />
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-meta font-semibold text-muted">الزوايا</h3>
            <div className="flex gap-4">
              {[
                ['rounded-sm', '4px — الشارات والحقول الصغيرة'],
                ['rounded-md', '6px — الأزرار والحقول'],
                ['rounded-lg', '8px — البطاقات والنوافذ'],
              ].map(([c, l]) => (
                <div key={c} className="text-center text-caption text-muted">
                  <div className={cx('mx-auto mb-1.5 size-14 border border-line-strong bg-surface', c)} />
                  {l}
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-meta font-semibold text-muted">الحركة</h3>
            <ul className="space-y-1 text-meta text-muted">
              <li>120ms — تمرير ولون الأزرار والحقول</li>
              <li>160ms — ظهور النوافذ والمفاتيح</li>
              <li>200ms — الأشرطة والانتقالات الأكبر</li>
              <li>
                المنحنى <code className="font-code">ease-out-quick</code>، وتُلغى الحركة كلها عند تفعيل «تقليل الحركة»
              </li>
            </ul>
          </div>
        </div>
      </Section>

      <Section id="icons" title="الأيقونات" note="مكتبة lucide بسُمك 1.5، بمقاسين فقط: 16 داخل الأزرار والنصوص، و20 في الأزرار المستقلة والشريط العلوي">
        <div className="flex flex-wrap items-center gap-6 text-ink">
          <span className="flex items-center gap-3 [&_svg]:size-4">
            <Search />
            <Printer />
            <Send />
            <Check />
            <code className="font-code text-caption text-muted">16</code>
          </span>
          <span className="flex items-center gap-3 [&_svg]:size-5">
            <Search />
            <Bell />
            <Settings />
            <Inbox />
            <code className="font-code text-caption text-muted">20</code>
          </span>
        </div>
      </Section>

      <Section id="status" title="الحالات" note="الحالة شكلٌ مع لون، فلا يعتمد تمييزها على اللون وحده؛ والتسميات من labels.ts كما هي">
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-meta font-semibold text-muted">حالة قائمة المادة</h3>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_STATUSES.map((st) => (
                <StatusBadge key={st} status={st} />
              ))}
            </div>
            <ul className="mt-3 space-y-1 text-meta text-muted">
              {SUBJECT_STATUSES.map((st) => (
                <li key={st} className="flex items-center gap-2">
                  <Shape kind={STATUS_SHAPE[st]} className={TONE_INK[STATUS_TONE[st]]} />
                  {STATUS_LABEL[st]}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-meta font-semibold text-muted">نتيجة الطالب</h3>
            <div className="flex flex-wrap gap-2">
              {RESULT_ORDER.map((r) => (
                <StatusMark key={r} tone={RESULT_MARK[r].tone} shape={RESULT_MARK[r].shape}>
                  {RESULT_SHORT[r]}
                </StatusMark>
              ))}
            </div>
          </div>
        </div>
      </Section>

      <Section id="buttons" title="الأزرار">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<Send />}>
              إرسال إلى اللجنة
            </Button>
            <Button icon={<Printer />}>طباعة</Button>
            <Button variant="ghost">إلغاء</Button>
            <Button variant="gold">تنزيل نسخة احتياطية</Button>
            <Button variant="success" icon={<Check />}>
              اعتماد
            </Button>
            <Button variant="danger">حذف</Button>
            <Button variant="danger-soft">إعادة للتعديل</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm">
              صغير
            </Button>
            <Button variant="primary">متوسط</Button>
            <Button variant="primary" size="lg">
              كبير
            </Button>
            <Button variant="primary" loading>
              جارٍ الحفظ
            </Button>
            <Button disabled>معطّل</Button>
            <IconButton label="بحث">
              <Search />
            </IconButton>
            <IconButton label="الإشعارات">
              <Bell />
            </IconButton>
          </div>
          <p className="flex flex-wrap items-center gap-2 text-meta text-muted">
            مفاتيح الاختصار تُكتب هكذا: <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd> للبحث، و<Kbd>?</Kbd> لدليل الاختصارات.
          </p>
        </div>
      </Section>

      <Section id="badges" title="الشارات والتنبيهات" note="الشارة للحالة فقط؛ والتنبيه خطٌّ عند البداية بلون النبرة والنص بالحبر">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="flex flex-wrap content-start gap-2">
            {TONES.map((t) => (
              <Badge key={t} tone={t}>
                {TONE_LABEL[t]}
              </Badge>
            ))}
          </div>
          <div className="space-y-3">
            <Callout tone="info" title="معلومة">
              تنبيه داخل الصفحة لمعلومة تساعد على الإكمال.
            </Callout>
            <Callout tone="warning" title="تنبيه">
              أمر يحتاج انتباهاً قبل المتابعة.
            </Callout>
            <Callout tone="danger" title="خطأ">
              تعذّر الإجراء؛ النص يقول ما حدث وما العمل.
            </Callout>
          </div>
        </div>
      </Section>

      <Section id="forms" title="الحقول">
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Field label="حقل نصي" hint="نص مساعد تحت الحقل">
            <Input placeholder="اكتب هنا" />
          </Field>
          <Field label="حقل فيه خطأ" error="القيمة تتجاوز الحد الأعلى">
            <Input defaultValue="—" />
          </Field>
          <Field label="القسم">
            <Select defaultValue={s.departments[0]?.id}>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="نص طويل" className="md:col-span-2">
            <Textarea placeholder="ملاحظات" />
          </Field>
          <div className="space-y-3">
            <Checkbox checked={check} onChange={setCheck} label="مربع اختيار" />
            <div className="flex items-center gap-3 text-body">
              <Switch checked={sw} onChange={setSw} label="مفتاح" /> مفتاح تشغيل
            </div>
            <Segmented
              value={seg}
              onChange={setSeg}
              options={[
                { value: 'a', label: 'مريح' },
                { value: 'b', label: 'مضغوط' },
                { value: 'c', label: 'معطّل', disabled: true },
              ]}
            />
          </div>
        </div>
      </Section>

      <Section id="data" title="البيانات" note="الأرقام هنا من الجلسة الحالية، لا أمثلة مختلقة">
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
          <StatCard label="الأقسام العلمية" value={s.departments.length} />
          <StatCard label="أقسام إدخالها مفتوح" value={openDepts} hint={`من أصل ${s.departments.length}`} />
          <StatCard label="السنوات الدراسية" value={s.years.length} />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardHeader title="جدول" subtitle="رأس بخط صغير، وخطوط فاصلة أفقية، والأرقام بمحاذاة ثابتة" />
            <table className="table-base">
              <thead>
                <tr>
                  <th>القسم</th>
                  <th>الرمز</th>
                  <th>المراحل</th>
                  <th>الإدخال</th>
                </tr>
              </thead>
              <tbody>
                {s.departments.map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium">{d.name}</td>
                    <td dir="ltr" className="text-end font-code text-muted">
                      {d.code}
                    </td>
                    <td className="tabular-nums">{d.stages}</td>
                    <td>
                      <StatusMark tone={d.entry_open ? 'success' : 'danger'} shape={d.entry_open ? 'square' : 'cross'}>
                        {d.entry_open ? 'مفتوح' : 'مغلق'}
                      </StatusMark>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="space-y-5">
            <div>
              <h3 className="mb-2 text-meta font-semibold text-muted">شريط التقدم: فارغ، جزئي، مكتمل</h3>
              <div className="space-y-3">
                <ProgressBar value={0} />
                <ProgressBar value={0.5} />
                <ProgressBar value={1} tone="success" />
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-meta font-semibold text-muted">أسطر هيكلية أثناء التحميل</h3>
              <div className="space-y-2">
                <Skeleton className="w-2/3" />
                <Skeleton />
                <Skeleton className="w-1/3" />
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section id="states" title="الحالات الفارغة والتحميل والنوافذ">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <EmptyState icon={<Inbox />} title="لا توجد طلبات بعد">
              تظهر هنا طلبات إعادة النظر حين يرسلها الطلبة من البوابة.
            </EmptyState>
          </Card>
          <Card>
            <LoadingBlock />
          </Card>
          <Card className="flex items-center justify-center p-6">
            <Button variant="primary" onClick={() => setModal(true)}>
              فتح نافذة
            </Button>
          </Card>
        </div>
        <Modal
          open={modal}
          onClose={() => setModal(false)}
          title="نافذة"
          footer={
            <>
              <Button variant="ghost" onClick={() => setModal(false)}>
                إلغاء
              </Button>
              <Button variant="primary" onClick={() => setModal(false)}>
                تأكيد
              </Button>
            </>
          }
        >
          <p className="text-body text-muted">حافة 8px، وخط فاصل، وظل للتمييز عن الصفحة فقط، وحركة ظهور 160ms.</p>
        </Modal>
      </Section>
    </div>
  )
}
