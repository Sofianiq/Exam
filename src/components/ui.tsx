import { Loader2, X } from 'lucide-react'
import { isValidElement, cloneElement, forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { STATUS_LABEL } from '../lib/labels'
import type { ResultStatus } from '../lib/calc'
import type { SubjectStatus } from '../lib/types'

/*
 * مكوّنات واجهة «السجلّ» — المرجع: docs/design-system.md وصفحة /#/design.
 * القواعد: مقاسات الخط من السلم السبعي (caption…display)، والأوزان 400/500/600،
 * والزوايا 4–8px، والأيقونات 16 أو 20 بسُمك 1.5، والحركة 120–200ms، والحالة شكلٌ مع لون لا لونٌ وحده.
 * الواجهة البرمجية لكل مكوّن كما كانت، فلا تتغير أي صفحة تستعملها في سلوكها.
 */

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- الأزرار ---------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft' | 'gold' | 'success'
/*
 * لغة الأزرار: الزر مستطيل بزاوية 6px وظل خفيف يرفعه عن الورق، والشارة (الحالة) حبّة مستديرة بلا ظل،
 * فلا يلتبس فعلٌ بحالة. الأساسي مصمت بالأخضر، والثانوي ورقة بيضاء بإطار وأيقونة خضراء،
 * والشبحي نصٌّ أخضر للأفعال الثانوية جداً (إلغاء، لاحقاً).
 */
const VARIANTS: Record<Variant, string> = {
  primary: 'border border-primary-hover bg-primary font-semibold text-on-primary shadow-btn hover:bg-primary-hover',
  secondary:
    'border border-line-strong bg-surface text-ink shadow-btn-soft hover:border-primary/50 hover:bg-primary-soft hover:text-primary-text [&_svg]:text-primary-text',
  ghost: 'text-primary-text hover:bg-primary-soft',
  danger: 'border border-danger bg-danger font-semibold text-on-danger shadow-btn hover:brightness-95',
  'danger-soft': 'border border-danger/40 bg-surface text-danger shadow-btn-soft hover:bg-danger-soft',
  // الذهبي خيطٌ لا خلفيةٌ لنص أبيض (تباين الأبيض على الذهبي 3.2:1 فقط)
  gold: 'border border-gold bg-gold-soft text-gold-text shadow-btn-soft hover:border-gold-text',
  success: 'border border-success bg-success font-semibold text-on-success shadow-btn hover:brightness-95',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
  loading?: boolean
}

/** أصناف الزر، لتُستعمل أيضاً على رابط يبدو زراً (بدل وضع زر داخل رابط) */
export const buttonClass = (variant: Variant = 'secondary', size: 'sm' | 'md' | 'lg' = 'md', className?: string) =>
  cx(
    'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium',
    'transition-[color,background-color,border-color,box-shadow,transform] duration-[120ms] ease-out-quick [&_svg]:size-4 [&_svg]:shrink-0',
    'active:translate-y-px disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none max-sm:min-h-11',
    size === 'sm' && 'h-8 px-3 text-meta',
    size === 'md' && 'h-10 px-4 text-body',
    size === 'lg' && 'h-11 px-5 text-lead',
    VARIANTS[variant],
    className,
  )

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, loading, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} className={buttonClass(variant, size, className)} {...rest}>
      {loading ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </button>
  )
})

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'icon-btn inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-[120ms] ease-out-quick max-sm:size-11',
        'hover:bg-primary-soft hover:text-primary-text disabled:opacity-40 [&_svg]:size-5',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/** مفتاح لوحة المفاتيح كما يُكتب في التلميحات ودليل الاختصارات */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      dir="ltr"
      className={cx('inline-flex min-w-6 items-center justify-center rounded-sm border border-line border-b-2 bg-surface px-1.5 font-code text-caption text-muted', className)}
    >
      {children}
    </kbd>
  )
}

/* ---------- التحميل ---------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-primary', className)} />
}

/** سطر هيكلي يحجز مكان المحتوى أثناء التحميل */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx('block h-3 animate-pulse rounded-sm bg-surface-3', className)} />
}

export function LoadingBlock({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return (
    <div role="status" className="px-5 py-10">
      <div className="mx-auto flex max-w-md flex-col gap-3">
        <Skeleton className="w-3/4" />
        <Skeleton />
        <Skeleton className="w-1/2" />
      </div>
      <p className="mt-5 text-center text-meta text-muted">{label}</p>
    </div>
  )
}

/* ---------- البطاقات والعناوين ---------- */

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('card', className)} {...rest}>
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
      <div className="flex min-w-0 items-center gap-2">
        {icon && <span className="text-faint [&_svg]:size-4">{icon}</span>}
        <div className="min-w-0">
          <h3 className="truncate text-lead font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-meta text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {crumbs && <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-meta text-muted print:text-xs">{crumbs}</div>}
        {/* العنوان بخط Markazi على الشاشة؛ وفي الطباعة كما كان */}
        <h1 className="font-display text-page font-semibold text-ink print:font-sans print:text-2xl print:font-bold">{title}</h1>
        {subtitle && <p className="mt-1 text-body text-muted print:text-sm">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/* ---------- الحالة: شكلٌ مع لون ---------- */

export type ShapeKind = 'dot' | 'half' | 'triangle' | 'ring' | 'diamond' | 'square' | 'dashed' | 'cross'

/** شكل الحالة (16 أو أصغر): يميّز الحالة لمن لا يميّز الألوان */
export function Shape({ kind, size = 10, className }: { kind: ShapeKind; size?: number; className?: string }) {
  const h = size / 2
  const body = {
    dot: <circle cx={h} cy={h} r={h - 0.5} fill="currentColor" />,
    half: (
      <>
        <circle cx={h} cy={h} r={h - 0.9} fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d={`M${h} 0.5 A${h - 0.5} ${h - 0.5} 0 0 0 ${h} ${size - 0.5} Z`} fill="currentColor" />
      </>
    ),
    triangle: <path d={`M${h} 0.8 L${size - 0.5} ${size - 0.8} L0.5 ${size - 0.8} Z`} fill="currentColor" />,
    ring: <circle cx={h} cy={h} r={h - 1} fill="none" stroke="currentColor" strokeWidth="1.5" />,
    diamond: <path d={`M${h} 0.5 L${size - 0.5} ${h} L${h} ${size - 0.5} L0.5 ${h} Z`} fill="currentColor" />,
    square: <rect x="1" y="1" width={size - 2} height={size - 2} fill="currentColor" />,
    dashed: <circle cx={h} cy={h} r={h - 1} fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.6" />,
    cross: <path d={`M1.2 1.2 L${size - 1.2} ${size - 1.2} M${size - 1.2} 1.2 L1.2 ${size - 1.2}`} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  }[kind]
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cx('shrink-0', className)}>
      {body}
    </svg>
  )
}

export type Tone = 'neutral' | 'primary' | 'gold' | 'danger' | 'warning' | 'success' | 'info' | 'pending'
const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-muted',
  primary: 'bg-primary-soft text-primary-text',
  gold: 'bg-gold-soft text-gold-text',
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-success-soft text-success',
  info: 'bg-info-soft text-info',
  pending: 'bg-pending-soft text-pending',
}
/** لون النص وحده لكل نبرة (لأشكال الحالة وخطوط البداية) */
export const TONE_INK: Record<Tone, string> = {
  neutral: 'text-draft',
  primary: 'text-primary-text',
  gold: 'text-gold',
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success',
  info: 'text-info',
  pending: 'text-pending',
}
/** لون خط البداية وحده (لا الإطار كله) */
const RULE_START: Record<Tone, string> = {
  neutral: 'border-s-line-strong',
  primary: 'border-s-primary',
  gold: 'border-s-gold',
  danger: 'border-s-danger',
  warning: 'border-s-warning',
  success: 'border-s-success',
  info: 'border-s-info',
  pending: 'border-s-pending',
}

export function Badge({ tone = 'neutral', children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-medium [&_svg]:size-4',
        TONES[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

/** وسم حالة: حبّة ملوّنة بلون الحالة الخفيف مع شكلها، فتُقرأ الحالة بالنظر ولا تشبه الزر */
/** wrap: لنص قد يطول (أسماء مواد)، فينزل إلى سطر ثانٍ بدل أن يدفع الصفحة خارج شاشة الهاتف */
export function StatusMark({ tone, shape, wrap, children, className }: { tone: Tone; shape: ShapeKind; wrap?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 px-2.5 py-0.5 text-caption font-medium', wrap ? 'rounded-lg text-start' : 'whitespace-nowrap rounded-full', TONES[tone], className)}>
      <Shape kind={shape} size={9} className={cx('shrink-0', TONE_INK[tone])} />
      {children}
    </span>
  )
}

export const STATUS_TONE: Record<SubjectStatus, Tone> = {
  draft: 'neutral',
  submitted: 'info',
  returned: 'warning',
  approved: 'success',
}
export const STATUS_SHAPE: Record<SubjectStatus, ShapeKind> = {
  draft: 'ring',
  submitted: 'half',
  returned: 'triangle',
  approved: 'dot',
}

/**
 * مفردات نتيجة الطالب (عرضٌ فقط، والتسميات من labels.ts): ناجح دائرة ممتلئة، ناجح بالتحميل نصف دائرة،
 * مكمل مثلث، راسب علامة ×، غير مكتملة حلقة متقطعة، لم تُرصد حلقة.
 */
export const RESULT_MARK: Record<ResultStatus, { tone: Tone; shape: ShapeKind }> = {
  pass: { tone: 'success', shape: 'dot' },
  pass_r2: { tone: 'success', shape: 'dot' },
  pass_carry: { tone: 'success', shape: 'half' },
  carry: { tone: 'warning', shape: 'triangle' },
  fail: { tone: 'danger', shape: 'cross' },
  incomplete: { tone: 'neutral', shape: 'dashed' },
  none: { tone: 'neutral', shape: 'ring' },
}

export function StatusBadge({ status }: { status: SubjectStatus }) {
  return (
    <StatusMark tone={STATUS_TONE[status]} shape={STATUS_SHAPE[status]}>
      {STATUS_LABEL[status]}
    </StatusMark>
  )
}

/* ---------- الأرقام والتقدم ---------- */

export function ProgressBar({ value, tone = 'primary', className }: { value: number; tone?: 'primary' | 'gold' | 'success'; className?: string }) {
  const v = Math.max(0, Math.min(1, value || 0))
  return (
    <div className={cx('h-1 w-full overflow-hidden rounded-[2px] bg-surface-3', className)} role="progressbar" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cx('h-full transition-[width] duration-200 ease-out-quick', tone === 'primary' && 'bg-primary', tone === 'gold' && 'bg-gold', tone === 'success' && 'bg-success')}
        style={{ width: `${v * 100}%` }}
      />
    </div>
  )
}

/**
 * رقم مع تسميته في بطاقة بيضاء صغيرة تنفصل عن الورق، بلا مربع أيقونة ملوّن،
 * والرقم بخط Markazi. الأيقونة (إن مُرّرت) صغيرة باهتة بجانب التسمية.
 * خاصية tone مقبولة للتوافق ولا تلوّن شيئاً: اللون للحالة وحدها لا لكل رقم.
 */
export function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: Tone }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <div className="flex items-center gap-1.5 text-meta text-muted [&_svg]:size-4 [&_svg]:text-faint">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 font-display text-page leading-none font-medium text-ink tabular-nums">{value}</div>
      {hint && <div className="mt-1.5 text-caption text-muted">{hint}</div>}
    </div>
  )
}

/**
 * صف أرقام مسطّر في إطار واحد (بدل صف بطاقات متكررة): تسمية صغيرة فوق رقم، وخطوط فاصلة بين الخلايا.
 * cols: أصناف أعمدة الشبكة حسب المقاس، مثل «grid-cols-2 sm:grid-cols-4».
 */
export function Figures({
  items,
  cols = 'grid-cols-2 sm:grid-cols-4',
  className,
}: {
  items: { label: ReactNode; value: ReactNode; tone?: 'success' | 'danger' | 'warning' }[]
  cols?: string
  className?: string
}) {
  return (
    <dl className={cx('grid gap-px overflow-hidden rounded-lg border border-line bg-line', cols, className)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0 bg-surface px-4 py-2.5">
          <dt className="truncate text-caption text-muted">{it.label}</dt>
          <dd className={cx('mt-0.5 text-lead font-semibold tabular-nums', it.tone ? TONE_INK[it.tone] : 'text-ink')}>{it.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const TONE_BG: Record<Tone, string> = {
  neutral: 'bg-line-strong',
  primary: 'bg-primary',
  gold: 'bg-gold',
  danger: 'bg-danger',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  pending: 'bg-pending',
}

/** شريط توزيع الحالات: أجزاء متناسبة، وتحتها لكل حالة شكلها وعددها وتسميتها */
export function StatusBar({ parts, className }: { parts: { label: ReactNode; value: number; tone: Tone; shape: ShapeKind }[]; className?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  return (
    <div className={className}>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-[2px] bg-surface-3" aria-hidden="true">
        {total > 0 && parts.map((p, i) => p.value > 0 && <span key={i} className={cx('min-w-1', TONE_BG[p.tone])} style={{ flex: p.value }} />)}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-meta text-muted">
        {parts.map((p, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <Shape kind={p.shape} size={10} className={TONE_INK[p.tone]} />
            <b className="text-lead font-semibold text-ink tabular-nums">{p.value}</b>
            {p.label}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-faint [&_svg]:size-5">{icon}</div>}
      <h3 className="text-lead font-semibold text-ink">{title}</h3>
      {children && <p className="mt-1 max-w-md text-body text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/* ---------- الإدخال ---------- */

export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; disabled?: boolean }[]
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <div className={cx('inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-line-strong bg-surface p-0.5 shadow-btn-soft', className)} role="tablist">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            'whitespace-nowrap rounded-[5px] font-medium transition-colors duration-[120ms] ease-out-quick disabled:opacity-40 max-sm:min-h-11',
            size === 'sm' ? 'px-2.5 py-1 text-caption' : 'px-3.5 py-1.5 text-meta',
            // المختار مصمت بالأخضر فلا يُخطأ، وغير المختار نصٌّ هادئ يتلوّن عند المرور
            o.value === value ? 'bg-primary font-semibold text-on-primary shadow-btn' : 'text-muted hover:bg-primary-soft hover:text-primary-text',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** حقل بتسمية مرتبطة به: الضغط على التسمية ينقل إلى الحقل، وقارئ الشاشة يقرأ التسمية والتوضيح والخطأ معه */
export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  const auto = useId()
  const child = isValidElement<{ id?: string; 'aria-describedby'?: string }>(children) ? children : null
  const id = child?.props.id ?? auto
  const note = error || hint ? `${id}-note` : undefined
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={child ? id : undefined}>
          {label}
        </label>
      )}
      {child ? cloneElement(child, { id, 'aria-describedby': child.props['aria-describedby'] ?? note, ...(error ? { 'aria-invalid': true } : {}) }) : children}
      {error ? (
        <p id={note} className="mt-1 text-caption text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={note} className="mt-1 text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx('field', className)} {...rest} />
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx('field pe-8', className)} {...rest}>
      {children}
    </select>
  )
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx('field min-h-24 leading-7', className)} {...rest} />
})

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  const id = useId()
  return (
    <label htmlFor={id} className={cx('inline-flex items-center gap-2 text-body max-sm:min-h-11', disabled ? 'opacity-50' : 'cursor-pointer')}>
      <input id={id} type="checkbox" className="size-4 shrink-0 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-[160ms] ease-out-quick disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-line-strong',
      )}
    >
      <span
        className={cx(
          'inline-block size-5 rounded-full bg-surface shadow-[0_0_0_1px_var(--border-strong)] transition-transform duration-[160ms] ease-out-quick',
          checked ? '-translate-x-5.5' : '-translate-x-0.5',
        )}
      />
    </button>
  )
}

/* ---------- النوافذ والتنبيهات ---------- */

/** النوافذ المفتوحة بالترتيب: مفتاح Escape يغلق العليا وحدها، ويعود تمرير الصفحة بعد إغلاق آخرها */
const openModals: object[] = []
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  dismissable = true,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  dismissable?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  // يُحفظ آخر onClose في مرجع حتى لا يُعاد تشغيل التأثير (ونقل التركيز إلى أول حقل) مع كل ضغطة مفتاح
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const t = setTimeout(() => {
      if (panel.current?.contains(document.activeElement)) return
      const el = panel.current?.querySelector<HTMLElement>('[data-autofocus], input:not([type=hidden]):not([disabled]), textarea, select')
      ;(el ?? panel.current)?.focus()
    }, 30)
    const self = {}
    openModals.push(self)
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== self) return
      if (e.key === 'Escape' && dismissable) closeRef.current()
      if (e.key !== 'Tab' || !panel.current) return
      // التنقل بمفتاح Tab يبقى داخل النافذة
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      const first = items[0]
      const last = items[items.length - 1]
      const at = document.activeElement
      const outside = !panel.current.contains(at)
      if (!first || !last) return
      if (e.shiftKey ? at === first || at === panel.current || outside : at === last || outside) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(self), 1)
      if (!openModals.length) document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [open, dismissable])
  if (!open) return null
  return createPortal(
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-[rgb(8_16_12/0.5)] p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && dismissable && onClose()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cx(
          'animate-pop flex max-h-[92vh] w-full flex-col rounded-t-lg border border-line bg-surface shadow-pop outline-none sm:rounded-lg',
          size === 'sm' && 'sm:max-w-md',
          size === 'md' && 'sm:max-w-lg',
          size === 'lg' && 'sm:max-w-2xl',
          size === 'xl' && 'sm:max-w-4xl',
          size === '2xl' && 'sm:max-w-6xl',
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="text-lead font-semibold text-ink">{title}</h2>
          {dismissable && (
            <IconButton label="إغلاق" onClick={onClose} className="-me-2">
              <X />
            </IconButton>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** تنبيه داخل الصفحة: خط عند البداية بلون النبرة، والنص بالحبر ليبقى مقروءاً */
export function Callout({ tone = 'info', icon, title, children, className }: { tone?: Tone; icon?: ReactNode; title?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex gap-3 rounded-md border border-line border-s-[3px] bg-surface px-4 py-3 text-body text-ink', RULE_START[tone], className)}>
      {icon && <div className={cx('mt-0.5 shrink-0 [&_svg]:size-4', TONE_INK[tone])}>{icon}</div>}
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title ? 'mt-0.5' : null, 'text-muted')}>{children}</div>}
      </div>
    </div>
  )
}
