import { useQueryClient } from '@tanstack/react-query'
import { Building2, CalendarRange, DatabaseBackup, FileJson, GraduationCap, Pencil, Plus, RotateCcw, Save, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { backupAgeDays, backupAgeText, backupDue } from '../app/backup'
import { useSession } from '../app/session'
import { useBackupDownload, useLastBackup } from '../app/useBackup'
import { useConfirm, useToast } from '../components/feedback'
import { Button, Callout, Card, CardHeader, Checkbox, Field, IconButton, Input, Modal, PageHeader, cx, StatusMark } from '../components/ui'
import { RestoreDialog } from '../components/RestoreDialog'
import { backend, isDemo } from '../data'
import type { DemoBackend } from '../data/demoBackend'
import { REGULATION_FROM } from '../lib/calc'
import { fmtDateTime, yearLabel } from '../lib/format'
import { canEditSettings } from '../lib/perm'
import type { AcademicYear, Department, GradeBand, Settings } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function SettingsPage() {
  const s = useSession()
  if (!canEditSettings(s.profile)) return <NotFoundPage />
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="الإعدادات" subtitle="إعدادات الكلية وقواعد احتساب النتائج والسنوات الدراسية والأقسام" />
      <GeneralSettings />
      <div className="grid gap-6 lg:grid-cols-2">
        <YearsCard />
        <BackupCard />
      </div>
      <DepartmentsCard />
    </div>
  )
}

function GeneralSettings() {
  const s = useSession()
  const toast = useToast()
  const qc = useQueryClient()
  const [form, setForm] = useState<Settings>(() => structuredClone(s.settings))
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }))
  const scale = [...form.grade_scale].sort((a, b) => b.min - a.min)
  const setBand = (i: number, patch: Partial<GradeBand>) => set('grade_scale', scale.map((b, j) => (j === i ? { ...b, ...patch } : b)))

  const save = async () => {
    if (form.grade_scale.some((b) => !b.label.trim() || Number.isNaN(b.min))) return toast.error('أكمل جدول التقديرات')
    if (!form.grade_scale.some((b) => b.min === 0)) return toast.error('يجب أن يبدأ أدنى تقدير من الصفر')
    setBusy(true)
    try {
      await backend.updateSettings({
        university_name: form.university_name.trim(),
        college_name: form.college_name.trim(),
        pass_mark: Number(form.pass_mark),
        idle_minutes: Number(form.idle_minutes),
        second_round_cap: form.second_round_cap == null || Number.isNaN(form.second_round_cap) ? null : Number(form.second_round_cap),
        max_failed_subjects: Number(form.max_failed_subjects),
        second_round_deduction: Math.max(0, Number(form.second_round_deduction) || 0),
        hide_grades_when_closed: form.hide_grades_when_closed,
        dean_name: form.dean_name?.trim() || null,
        committee_head_name: form.committee_head_name?.trim() || null,
        grade_scale: scale.map((b) => ({ min: Number(b.min), label: b.label.trim() })),
      })
      await qc.invalidateQueries({ queryKey: ['settings'] })
      void qc.invalidateQueries({ queryKey: ['progress'] })
      toast.success('تم حفظ الإعدادات')
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="الإعدادات العامة وقواعد الاحتساب"
        icon={<GraduationCap className="size-4" />}
        actions={
          <Button variant="primary" size="sm" icon={<Save className="size-4" />} loading={busy} onClick={save}>
            حفظ الإعدادات
          </Button>
        }
      />
      <div className="grid gap-6 p-5 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label="اسم الجامعة">
            <Input value={form.university_name} onChange={(e) => set('university_name', e.target.value)} />
          </Field>
          <Field label="اسم الكلية">
            <Input value={form.college_name} onChange={(e) => set('college_name', e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="اسم عميد الكلية (مع اللقب)" hint="يُطبع أسفل النتيجة مكان توقيع العميد">
              <Input value={form.dean_name ?? ''} placeholder="مثال: أ.د. ..." onChange={(e) => set('dean_name', e.target.value)} />
            </Field>
            <Field label="اسم رئيس اللجنة الامتحانية" hint="يُطبع أسفل النتيجة مكان توقيع اللجنة">
              <Input value={form.committee_head_name ?? ''} placeholder="مثال: م.د. ..." onChange={(e) => set('committee_head_name', e.target.value)} />
            </Field>
          </div>
          <Callout tone="info" title="قواعد ثابتة">
            كل درجة عدد صحيح: نصف درجة فأكثر تُجبر إلى الأعلى وما دونها يُهمل (49.5 ← 50، و49.4 ← 49). والمعدل = مجموع (الدرجة × الوحدات) ÷ مجموع الوحدات لمواد الفصلين معاً، ولا يُجبر.
          </Callout>
          <div className="grid grid-cols-2 gap-3">
            <Field label="درجة النجاح">
              <Input type="number" min={0} max={100} dir="ltr" className="text-center" value={form.pass_mark} onChange={(e) => set('pass_mark', Number(e.target.value))} />
            </Field>
            <Field label="الخروج التلقائي بعد خمول (دقيقة)">
              <Input type="number" min={5} max={600} dir="ltr" className="text-center" value={form.idle_minutes} onChange={(e) => set('idle_minutes', Number(e.target.value))} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="الحد الأقصى لمواد التحميل" hint="من بقي عليه هذا العدد أو أقل بعد الدور الثاني (للفصلين معاً) ناجح بالتحميل، وأكثر منه راسب">
              <Input type="number" min={0} max={10} dir="ltr" className="text-center" value={form.max_failed_subjects} onChange={(e) => set('max_failed_subjects', Number(e.target.value))} />
            </Field>
            <Field label="خصم الدور الثاني (درجة)" hint="يُخصم من الناجح في الدور الثاني دون النزول عن درجة النجاح، ولا يُخصم من المؤجل بعذر">
              <Input
                type="number"
                min={0}
                max={50}
                dir="ltr"
                className="text-center"
                value={form.second_round_deduction}
                onChange={(e) => set('second_round_deduction', Number(e.target.value))}
              />
            </Field>
            <Field label="سقف درجة الدور الثاني" hint="اتركه فارغاً بدون سقف (لا يطبق على المؤجل بعذر)">
              <Input
                type="number"
                min={0}
                max={100}
                dir="ltr"
                className="text-center"
                placeholder="بدون سقف"
                value={form.second_round_cap ?? ''}
                onChange={(e) => set('second_round_cap', e.target.value === '' ? null : Number(e.target.value))}
              />
            </Field>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/50 p-3">
            <Checkbox
              checked={form.hide_grades_when_closed}
              onChange={(v) => set('hide_grades_when_closed', v)}
              label="حجب الدرجات عن التدريسيين عند غلق إدخال الدرجات"
            />
            <p className="mt-1.5 ps-6 text-xs leading-relaxed text-muted">
              التدريسي لا يرى درجات الامتحان النهائي أصلاً، وتنتهي مهمته برفع السعي؛ وبهذا الخيار لا يرى حتى السعي بعد الغلق (للكلية أو للقسم) حتى
              يُعاد فتح الإدخال. لا يؤثر ذلك على مقرري الأقسام واللجنة والإدارة.
            </p>
          </div>
        </div>
        <div>
          <div className="label">جدول التقديرات</div>
          <div className="overflow-hidden rounded-lg border border-line">
            <table className="table-base">
              <thead>
                <tr>
                  <th>التقدير</th>
                  <th className="w-28 text-center">من درجة</th>
                  <th className="w-24 text-center">إلى</th>
                </tr>
              </thead>
              <tbody>
                {scale.map((b, i) => (
                  <tr key={i}>
                    <td className="p-1.5">
                      <Input value={b.label} onChange={(e) => setBand(i, { label: e.target.value })} />
                    </td>
                    <td className="p-1.5">
                      <Input type="number" min={0} max={100} dir="ltr" className="text-center" value={b.min} onChange={(e) => setBand(i, { min: Number(e.target.value) })} />
                    </td>
                    <td className="text-center tabular-nums text-muted">{i === 0 ? 100 : scale[i - 1].min - 1}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">تُطبق التعديلات فوراً على كل الشاشات والتقارير. القوائم المعتمدة لا تتغير درجاتها، وإنما طريقة عرض التقدير فقط.</p>
        </div>
      </div>
    </Card>
  )
}

function YearsCard() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const [label, setLabel] = useState(() => {
    const last = s.years[s.years.length - 1]?.label
    const y = last ? Number(last.slice(5)) : new Date().getFullYear()
    return `${y}-${y + 1}`
  })
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['years'] }), qc.invalidateQueries({ queryKey: ['settings'] })])

  const add = async () => {
    if (!/^\d{4}-\d{4}$/.test(label) || Number(label.slice(5)) !== Number(label.slice(0, 4)) + 1) return toast.error('الصيغة الصحيحة مثل: 2026-2027')
    try {
      await backend.createYear(label)
      toast.success('تمت إضافة السنة الدراسية')
      await refresh()
    } catch (e) {
      toast.error(e)
    }
  }

  const setCurrent = async (id: string) => {
    try {
      await backend.updateSettings({ current_year_id: id })
      toast.success('تم تعيين السنة الحالية')
      await refresh()
    } catch (e) {
      toast.error(e)
    }
  }

  const remove = async (id: string, l: string) => {
    const ok = await confirm({
      title: 'حذف سنة دراسية',
      message: 'سيتم حذف كل الطلبة والمواد والدرجات المسجلة في هذه السنة نهائياً. يُنصح بأخذ نسخة احتياطية أولاً.',
      danger: true,
      confirmText: 'حذف نهائي',
      typeToConfirm: l,
    })
    if (!ok) return
    try {
      await backend.deleteYear(id)
      toast.success('تم حذف السنة الدراسية')
      await refresh()
      void qc.invalidateQueries()
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <Card>
      <CardHeader title="السنوات الدراسية" icon={<CalendarRange className="size-4" />} subtitle="السنة الحالية هي التي تظهر افتراضياً لكل المستخدمين" />
      <ul className="divide-y divide-line">
        {s.years.map((y) => (
          <li key={y.id} className="px-5 py-2.5">
            <div className="flex items-center gap-3">
              <span className="flex-1 font-semibold tabular-nums">{yearLabel(y.label)}</span>
              {s.settings.current_year_id === y.id ? (
                <StatusMark tone="success" shape="dot">السنة الحالية</StatusMark>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => void setCurrent(y.id)}>
                  تعيين كحالية
                </Button>
              )}
              <IconButton label="حذف" className="hover:bg-danger-soft! hover:text-danger!" onClick={() => void remove(y.id, y.label)}>
                <Trash2 className="size-4" />
              </IconButton>
            </div>
            {y.label >= REGULATION_FROM && <YearRules year={y} onSaved={refresh} />}
          </li>
        ))}
      </ul>
      <div className="flex gap-2 border-t border-line px-5 py-3">
        <Input dir="ltr" className="text-center tabular-nums" value={label} onChange={(e) => setLabel(e.target.value.trim())} placeholder="2027-2028" />
        <Button icon={<Plus className="size-4" />} onClick={() => void add()}>
          إضافة
        </Button>
      </div>
      <p className="px-5 pb-3.5 text-caption text-muted">
        بعد إضافة السنة الجديدة اخترها من أعلى الصفحة، ثم انقل إليها طلبة السنة السابقة من{' '}
        <Link to="/promotion" className="text-primary-text hover:underline">
          ترحيل الطلبة
        </Link>
        .
      </p>
    </Card>
  )
}

/**
 * أحكام الدور الأول لسنة (المادة 8 من تعليمات 11 لسنة 2026): سارية ما لم يُفعَّل استثناء وزاري لتلك السنة.
 */
function YearRules({ year, onSaved }: { year: AcademicYear; onSaved: () => Promise<unknown> }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const now = { allow_r2_over_half: !!year.allow_r2_over_half, allow_r2_absent: !!year.allow_r2_absent }
  const change = async (patch: Partial<typeof now>, on: boolean, whom: string) => {
    const ok = await confirm({
      title: on ? 'تفعيل استثناء وزاري' : 'إلغاء الاستثناء الوزاري',
      message: (
        <>
          {on ? `يُسمح لـ${whom} بأداء الدور الثاني في ` : `يُعدّ ${whom} راسباً في الدور الأول في `}
          <bdi>{year.label}</bdi>. يتغير احتساب نتائج هذه السنة في كل الصفحات فوراً.
        </>
      ),
      confirmText: on ? 'تفعيل' : 'إلغاء الاستثناء',
      cancelText: 'تراجع',
    })
    if (!ok) return
    setBusy(true)
    try {
      await backend.setYearExceptions(year.id, { ...now, ...patch })
      toast.success(on ? 'فُعّل الاستثناء' : 'أُلغي الاستثناء')
      await onSaved()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-1 mb-1.5 space-y-1.5 text-meta text-muted" data-year-rules={year.label}>
      <p>الراسب في الدور الأول (المادة 8 من تعليمات 11 لسنة 2026) لا يدخل الدور الثاني. فعّل الاستثناء إذا صدر به قرار وزاري لهذه السنة:</p>
      <div className="flex flex-col gap-1">
        <Checkbox
          checked={now.allow_r2_over_half}
          disabled={busy}
          onChange={(v) => void change({ allow_r2_over_half: v }, v, 'من لم يجتز أكثر من نصف المواد')}
          label="يدخل الدور الثاني من لم يجتز أكثر من نصف المواد"
        />
        <Checkbox checked={now.allow_r2_absent} disabled={busy} onChange={(v) => void change({ allow_r2_absent: v }, v, 'من غاب بلا عذر')} label="يدخل الدور الثاني من غاب بلا عذر عن الدور الأول" />
      </div>
    </div>
  )
}

function BackupCard() {
  const confirm = useConfirm()
  const { busy, download } = useBackupDownload()
  const [restore, setRestore] = useState(false)
  const lastQ = useLastBackup()
  const last = lastQ.data
  const age = backupAgeDays(last?.at)
  const due = !lastQ.isLoading && backupDue(last?.at)
  return (
    <Card>
      <CardHeader title="النسخ الاحتياطي" icon={<DatabaseBackup className="size-4" />} />
      <div className="space-y-4 p-5">
        <p className="text-sm text-muted">
          تنزيل نسخة كاملة من البيانات (الأقسام، الطلبة، المواد، الدرجات، الحسابات بدون كلمات المرور) بصيغة JSON للأرشفة. احتفظ بها في مكان آمن لأنها تحتوي بيانات الطلبة.
        </p>
        {!lastQ.isLoading && (
          <div className={cx('rounded-xl px-4 py-3 text-sm', due ? 'bg-warning-soft text-warning' : 'bg-surface-2 text-muted')} data-last-backup>
            <b>آخر نسخة احتياطية: </b>
            {last ? `${fmtDateTime(last.at)} (${backupAgeText(age)})${last.user_name ? ` — ${last.user_name}` : ''}` : backupAgeText(null)}
            {due && <div className="mt-1 text-xs">يُنصح بتنزيل نسخة كل أسبوع على الأقل، وقبل أي عملية كبيرة (ترحيل بيانات أو بداية سنة دراسية).</div>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={busy} icon={<DatabaseBackup className="size-4" />} onClick={() => void download()} data-backup-download>
          تنزيل نسخة احتياطية الآن
        </Button>
        <Button icon={<FileJson className="size-4" />} onClick={() => setRestore(true)} data-restore-open>
          الاستعادة من نسخة
        </Button>
        </div>
        <Callout tone="info" icon={<ShieldCheck className="size-4" />}>
          النسخ الليلية المشفرة تُدار من مستودع خاص على GitHub (دليل التشغيل، المرحلة 8)، ويصل صاحبه بريد إن تعذر أخذ نسخة. والنسخة التي تنزّلها من هنا احتياط إضافي مستقل عنها.
        </Callout>
        <RestoreDialog open={restore} onClose={() => setRestore(false)} />
        {isDemo && (
          <Button
            variant="danger-soft"
            icon={<RotateCcw className="size-4" />}
            onClick={async () => {
              if (await confirm({ title: 'إعادة البيانات التجريبية', message: 'ستُحذف كل التعديلات المحلية وتعود البيانات التجريبية الأصلية.', danger: true, confirmText: 'إعادة التعيين' })) {
                ;(backend as DemoBackend).resetDemo()
                window.location.reload()
              }
            }}
          >
            إعادة تعيين البيانات التجريبية
          </Button>
        )}
      </div>
    </Card>
  )
}

function DepartmentsCard() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const [edit, setEdit] = useState<Partial<Department> | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['departments'] })

  const save = async () => {
    if (!edit?.name?.trim() || !edit.code?.trim()) return toast.error('اسم القسم ورمزه مطلوبان')
    setBusy(true)
    try {
      await backend.saveDepartment({ ...edit, name: edit.name, code: edit.code })
      toast.success('تم حفظ القسم')
      setEdit(null)
      await refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (d: Department) => {
    const ok = await confirm({
      title: 'حذف قسم',
      message: 'سيتم حذف كل طلبة ومواد ودرجات هذا القسم في جميع السنوات نهائياً.',
      danger: true,
      confirmText: 'حذف نهائي',
      typeToConfirm: d.name,
    })
    if (!ok) return
    try {
      await backend.deleteDepartment(d.id)
      toast.success('تم حذف القسم')
      await refresh()
      void qc.invalidateQueries()
    } catch (e) {
      toast.error(e)
    }
  }

  return (
    <Card>
      <CardHeader
        title="الأقسام العلمية"
        icon={<Building2 className="size-4" />}
        actions={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ name: '', code: '', has_evening: false, stages: 4, sort: s.departments.length + 1 })}>
            إضافة قسم
          </Button>
        }
      />
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>القسم</th>
              <th>الرمز</th>
              <th>الدراسة</th>
              <th className="text-center">المراحل</th>
              <th>رئيس القسم</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.departments.map((d) => (
              <tr key={d.id}>
                <td className="font-medium">{d.name}</td>
                <td dir="ltr" className="text-end font-mono text-sm">
                  {d.code}
                </td>
                <td>
                  <span className="text-meta text-muted">
                    صباحي
                    {d.has_evening && ' · مسائي'}
                  </span>
                </td>
                <td className="text-center tabular-nums">{d.stages}</td>
                <td className="text-sm">{d.head_name || <span className="text-warning">غير محدد</span>}</td>
                <td>
                  <div className="flex justify-end">
                    <IconButton label="تعديل" onClick={() => setEdit(d)}>
                      <Pencil className="size-4" />
                    </IconButton>
                    <IconButton label="حذف" className="hover:bg-danger-soft! hover:text-danger!" onClick={() => void remove(d)}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        size="sm"
        title={edit?.id ? 'تعديل القسم' : 'إضافة قسم'}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              حفظ
            </Button>
          </>
        }
      >
        {edit && (
          <form
            className="space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <Field label="اسم القسم">
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="تقنيات …" />
            </Field>
            <Field label="اسم رئيس القسم (مع اللقب العلمي)" hint="يُطبع أسفل نتيجة الطالب مكان التوقيع">
              <Input value={edit.head_name ?? ''} onChange={(e) => setEdit({ ...edit, head_name: e.target.value })} placeholder="أ.م.د. …" />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="الرمز (إنجليزي)">
                <Input dir="ltr" className="font-mono uppercase" value={edit.code ?? ''} maxLength={6} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
              </Field>
              <Field label="عدد المراحل">
                <Input type="number" min={1} max={6} dir="ltr" className="text-center" value={edit.stages ?? 4} onChange={(e) => setEdit({ ...edit, stages: Number(e.target.value) })} />
              </Field>
              <Field label="الترتيب">
                <Input type="number" min={0} dir="ltr" className="text-center" value={edit.sort ?? 0} onChange={(e) => setEdit({ ...edit, sort: Number(e.target.value) })} />
              </Field>
            </div>
            <Checkbox checked={!!edit.has_evening} onChange={(v) => setEdit({ ...edit, has_evening: v })} label="يوجد دراسة مسائية في هذا القسم" />
            <button type="submit" hidden />
          </form>
        )}
      </Modal>
    </Card>
  )
}
