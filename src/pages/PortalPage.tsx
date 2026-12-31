import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ExternalLink, IdCard, KeyRound, Printer, RefreshCw, Save, Send, Smartphone, Undo2, UserPlus, Users, Eye, EyeOff, Search, History, Link2, ShieldCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PORTAL_ITEMS, buildPortalSnapshots, isStalePublication, portalLoginUrl, publishBlocker } from '../app/portal'
import { printPage, usePrinting } from '../app/print'
import { useSession } from '../app/session'
import { errorText, useConfirm, useToast } from '../components/feedback'
import { QrCode } from '../components/ResultSlip'
import { Button, Callout, Card, CardHeader, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader, Select, StatCard, Switch, Textarea, cx, buttonClass, StatusMark } from '../components/ui'
import { backend } from '../data'
import { counted, fmtDateTime, ofStudents, studentsText, yearLabel } from '../lib/format'
import { SHIFT_LABEL, stageLabel } from '../lib/labels'
import { canPublishAnnouncements } from '../app/announcements'
import { useSchemaOutdated } from '../app/queries'
import { parseExams } from '../lib/examText'
import { canViewAll } from '../lib/perm'
import { collegeNow, examCount, examsText } from '../lib/schedule'
import { NotifyBox, PushCard, usePushNews, usePushNow } from '../components/PushCard'
import { WithholdDialog } from '../components/WithholdDialog'
import type { ClassKey, PortalCard, PortalChange, PortalClassInfo, PortalHistoryReport, PortalKind, PortalOverview, PortalPublication, PortalTerm, PortalWithheld } from '../lib/types'
import type { FromNotice } from './AnnouncementsPage'
import { NotFoundPage } from './NotFoundPage'

export function PortalPage() {
  const s = useSession()
  if (!canViewAll(s.profile) && s.profile.role !== 'head') return <NotFoundPage />
  return <Portal />
}

const classId = (c: { department_id: string; stage: number; shift: string }) => `${c.department_id}|${c.stage}|${c.shift}`
const historyText = (n: number | undefined) => (n ? `، ورُبط ${counted(n, 'سجل واحد', 'سجلان', 'سجلات', 'سجلاً')} من سنوات أخرى بحسابات أصحابها` : '')

function Portal() {
  const s = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const manage = s.profile.role === 'admin' || s.profile.role === 'dean'
  const isHead = s.profile.role === 'head'
  const [dept, setDept] = useState(isHead ? (s.profile.department_id ?? '') : '')
  const [busy, setBusy] = useState<string | null>(null)
  const [cardsOf, setCardsOf] = useState<PortalClassInfo | null>(null)
  const [lifting, setLifting] = useState<PortalWithheld | null>(null)

  const q = useQuery({ queryKey: ['portal', s.yearId], queryFn: () => backend.portalOverview(s.yearId), enabled: !!s.yearId })
  const ov = q.data
  const refresh = () => qc.invalidateQueries({ queryKey: ['portal'] })

  // إشعار الطلبة بما يُنشر، متى رُبطت الإشعارات. وإن لم تُفتح لهم فلرقم التجربة وحده
  const push = usePushNews(manage)
  const canNotify = manage && !!push?.ready && (push.opened || !!push.test_login)
  const pushNow = usePushNow()
  /** نتائج سنة سابقة لا يُنتظر أن ترنّ لها الهواتف: الخيار غير مؤشَّر، ولمن ينشر أن يؤشّره */
  const notifyStart = () => ({ current: s.yearId === s.settings.current_year_id })
  const notifyBox = (value: { current: boolean }, what: string) =>
    canNotify && <NotifyBox value={value} label={push!.opened ? `إشعار على هواتف الطلبة ${what}` : 'إشعار على هاتف التجربة وحده (لم تُفتح لكل الطلبة)'} />
  const phonesText = (n: number | undefined) => (n ? `، ويصل إشعار إلى ${counted(n, 'هاتف واحد', 'هاتفين', 'هواتف', 'هاتفاً')}` : '')
  /** نشر عدة عناصر: هواتف كل صف مرة واحدة، وإن نُشر له أكثر من عنصر */
  const phoneCount = () => {
    const of = new Map<string, number>()
    return {
      add: (c: PortalClassInfo, n = 0) => of.set(classId(c), Math.max(of.get(classId(c)) ?? 0, n)),
      total: () => [...of.values()].reduce((a, n) => a + n, 0),
    }
  }

  const classes = useMemo(() => {
    const order = new Map(s.departments.map((d, i) => [d.id, d.sort * 1000 + i]))
    return (ov?.classes ?? [])
      .filter((c) => c.students > 0 && (!dept || c.department_id === dept))
      .sort((a, b) => (order.get(a.department_id) ?? 0) - (order.get(b.department_id) ?? 0) || a.stage - b.stage || a.shift.localeCompare(b.shift))
  }, [ov, dept, s.departments])

  const totals = useMemo(() => {
    const list = ov?.classes ?? []
    return {
      students: list.reduce((a, c) => a + c.students, 0),
      accounts: list.reduce((a, c) => a + c.accounts, 0),
      loggedIn: list.reduce((a, c) => a + c.logged_in, 0),
      published: ov?.publications.length ?? 0,
    }
  }, [ov])

  const canCards = (c: PortalClassInfo) => manage || (isHead && s.profile.department_id === c.department_id)
  const keyOf = (c: PortalClassInfo): ClassKey => ({ year_id: s.yearId, department_id: c.department_id, stage: c.stage, shift: c.shift })
  const title = (c: PortalClassInfo) => `${s.deptById(c.department_id)?.name ?? ''} — ${stageLabel(c.stage)} — ${SHIFT_LABEL[c.shift]}`

  const generate = async (c: PortalClassInfo) => {
    setBusy(`gen|${classId(c)}`)
    try {
      const r = await backend.portalGenerateAccounts(keyOf(c))
      toast.success(`الحسابات المنشأة: ${r.created}${r.linked ? `، واحتفظ ${studentsText(r.linked)} بالحساب السابق` : ''}${historyText(r.history)}`)
      await refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(null)
    }
  }

  const generateAll = async () => {
    const missing = classes.filter((c) => c.accounts < c.students && canCards(c))
    setBusy('gen-all')
    let created = 0
    let history = 0
    try {
      for (const c of missing) {
        const r = await backend.portalGenerateAccounts(keyOf(c))
        created += r.created
        history += r.history ?? 0
      }
      // حتى لو كانت الحسابات مكتملة: سجلات الطلبة في السنوات الأخرى تُربط بحساباتهم ليروا كل مراحلهم
      const scope = isHead ? s.profile.department_id : dept || null
      let linkError: unknown = null
      try {
        if (manage || isHead) history += (await backend.portalLinkHistory(scope)).linked
      } catch (e) {
        linkError = e // قاعدة بيانات لم تُحدَّث بعد: تُعرض الرسالة بعد نتيجة إنشاء الحسابات
      }
      if (created) toast.success(`أُنشئ ${counted(created, 'حساب جديد واحد', 'حسابان جديدان', 'حسابات جديدة', 'حساباً جديداً')}${historyText(history)}`)
      else if (history) toast.success(`كل الطلبة لديهم حسابات${historyText(history)}`)
      else if (!linkError) toast.info('كل الطلبة لديهم حسابات، وسجلات السنوات الأخرى مربوطة')
      if (linkError) toast.error(linkError)
    } catch (e) {
      toast.error(e)
    } finally {
      await refresh()
      setBusy(null)
    }
  }

  /** يحسب النسخة التي سيراها كل طالب بالمحرك نفسه المستخدم في النتائج الرسمية */
  const snapshotsFor = async (c: PortalClassInfo, term: PortalTerm, kind: PortalKind) => {
    const k = keyOf(c)
    const [subjects, students] = await Promise.all([backend.listSubjects(k), backend.listStudents(k)])
    const grades = await backend.getGrades(subjects.map((x) => x.id))
    return buildPortalSnapshots(kind, term, subjects, students, grades, s.settings)
  }

  // المنشورات التي عُدّلت درجاتها بعد النشر (ويمكن تحديثها الآن)
  const staleList = useMemo(() => {
    if (!ov) return []
    return ov.publications.flatMap((p) => {
      const c = ov.classes.find((x) => classId(x) === classId(p))
      if (!c || (dept && c.department_id !== dept)) return []
      const changes = ov.changes.filter((x) => classId(x) === classId(c))
      const item = PORTAL_ITEMS.find((it) => it.term === p.term && it.kind === p.kind)
      return item && isStalePublication(p, changes) && !publishBlocker(p.kind, p.term, changes) ? [{ c, item }] : []
    })
  }, [ov, dept])

  // نتائج جاهزة للنشر (كل قوائمها معتمدة) ولم تُنشر بعد — تُنشر دفعة واحدة، وهو الأسهل للسنوات السابقة
  const readyResults = useMemo(() => {
    if (!ov) return []
    return classes.flatMap((c) => {
      const changes = ov.changes.filter((x) => classId(x) === classId(c))
      return PORTAL_ITEMS.filter(
        (it) => it.kind === 'results' && !publishBlocker(it.kind, it.term, changes) && !ov.publications.some((p) => classId(p) === classId(c) && p.term === it.term && p.kind === it.kind),
      ).map((item) => ({ c, item }))
    })
  }, [ov, classes])

  const publishReady = async () => {
    const notify = notifyStart()
    const ok = await confirm({
      title: 'نشر النتائج الجاهزة',
      message: (
        <div className="space-y-2">
          <p>
            ستُنشر للطلبة <b>{counted(readyResults.length, 'نتيجة واحدة', 'نتيجتان', 'نتائج', 'نتيجة')}</b> اعتُمدت كل قوائمها ولم تُنشر بعد في السنة الدراسية المختارة ({yearLabel(s.year?.label)}):
          </p>
          <ul className="list-disc space-y-0.5 ps-5 text-muted">
            {readyResults.slice(0, 8).map(({ c, item }) => (
              <li key={`${classId(c)}|${item.term}`}>
                {item.label} — {title(c)}
              </li>
            ))}
            {readyResults.length > 8 && <li>و{readyResults.length - 8} أخرى…</li>}
          </ul>
          <p className="text-muted">يرى كل طالب تقديراته وحالته النهائية فقط (دون درجات). السعي لا يُنشر بهذا الزر.</p>
          {notifyBox(notify, 'بأن النتيجة جاهزة للعرض، بلا ذكر الحالة')}
        </div>
      ),
      confirmText: 'نشر الكل',
    })
    if (!ok) return
    setBusy('ready-all')
    const base = `${window.location.origin}${window.location.pathname}`
    let done = 0
    const phones = phoneCount()
    try {
      for (const { c, item } of readyResults) {
        const snapshots = await snapshotsFor(c, item.term, item.kind)
        phones.add(c, (await backend.portalPublish({ ...keyOf(c), term: item.term, kind: item.kind, exam_url: base, snapshots, ...(canNotify && { notify: notify.current }) })).notified)
        done++
      }
      toast.success(`نُشرت ${counted(done, 'نتيجة واحدة', 'نتيجتان', 'نتائج', 'نتيجة')} للطلبة${phonesText(phones.total())}`)
    } catch (e) {
      toast.error(e)
    } finally {
      if (phones.total()) void pushNow('نُشرت النتائج')
      await refresh()
      setBusy(null)
    }
  }

  // كل النتائج المنشورة القابلة لإعادة النشر: تُعاد حسابها بالقواعد والإعدادات الحالية (مثل حد مواد الرسوب)
  const publishedResults = useMemo(() => {
    if (!ov) return []
    return ov.publications.flatMap((p) => {
      if (p.kind !== 'results') return []
      const c = ov.classes.find((x) => classId(x) === classId(p))
      if (!c || (dept && c.department_id !== dept)) return []
      const changes = ov.changes.filter((x) => classId(x) === classId(c))
      const item = PORTAL_ITEMS.find((it) => it.term === p.term && it.kind === p.kind)
      return item && !publishBlocker(p.kind, p.term, changes) ? [{ c, item }] : []
    })
  }, [ov, dept])

  const republishList = async (list: { c: PortalClassInfo; item: (typeof PORTAL_ITEMS)[number] }[], mode: 'stale' | 'all') => {
    // إعادة احتساب الكل تقنية في الغالب: لا ترنّ لها الهواتف ما لم يُؤشَّر الخيار
    const notify = mode === 'all' ? { current: false } : notifyStart()
    const ok = await confirm({
      title: mode === 'stale' ? 'تحديث كل ما تغيّر بعد النشر' : 'إعادة احتساب كل النتائج المنشورة',
      message: (
        <div className="space-y-2">
          <p>
            {mode === 'stale' ? (
              <>
                سيُعاد نشر <b>{counted(list.length, 'عنصر واحد', 'عنصرين', 'عناصر', 'عنصراً')}</b> تغيّر بعد النشر، ليرى الطلبة أحدث نسخة:
              </>
            ) : (
              <>
                سيُعاد احتساب <b>{counted(list.length, 'نتيجة منشورة واحدة', 'نتيجتين منشورتين', 'نتائج منشورة', 'نتيجة منشورة')}</b> بقواعد الاحتساب والإعدادات الحالية ثم تُنشر من جديد. استخدمه بعد تغيير
                الإعدادات (مثل درجة النجاح أو حد مواد الرسوب) أو بعد تحديث النظام:
              </>
            )}
          </p>
          <ul className="list-disc space-y-0.5 ps-5 text-muted">
            {list.slice(0, 8).map(({ c, item }) => (
              <li key={`${classId(c)}|${item.term}|${item.kind}`}>
                {item.label} — {title(c)}
              </li>
            ))}
            {list.length > 8 && <li>و{list.length - 8} أخرى…</li>}
          </ul>
          {notifyBox(notify, 'الذين تغيّر لهم شيء وحدهم، بلا ذكر الدرجة أو الحالة')}
        </div>
      ),
      confirmText: mode === 'stale' ? 'تحديث الكل' : 'إعادة النشر',
    })
    if (!ok) return
    setBusy(mode === 'stale' ? 'stale-all' : 'republish-all')
    const base = `${window.location.origin}${window.location.pathname}`
    let done = 0
    const phones = phoneCount()
    try {
      for (const { c, item } of list) {
        const snapshots = await snapshotsFor(c, item.term, item.kind)
        phones.add(c, (await backend.portalPublish({ ...keyOf(c), term: item.term, kind: item.kind, exam_url: base, snapshots, ...(canNotify && { notify: notify.current }) })).notified)
        done++
      }
      toast.success(`حُدّث نشر ${counted(done, 'عنصر واحد', 'عنصرين', 'عناصر', 'عنصراً')}${phonesText(phones.total())}`)
    } catch (e) {
      toast.error(e)
    } finally {
      if (phones.total()) void pushNow('حُدّث النشر')
      await refresh()
      setBusy(null)
    }
  }

  const publish = async (c: PortalClassInfo, term: PortalTerm, kind: PortalKind, label: string, republish: boolean) => {
    const id = `pub|${classId(c)}|${term}|${kind}`
    setBusy(id)
    try {
      const k = keyOf(c)
      const snapshots = await snapshotsFor(c, term, kind)
      const notify = notifyStart()
      const ok = await confirm({
        title: `${republish ? 'تحديث نشر' : 'نشر'} ${label}`,
        message: (
          <div className="space-y-2">
            <p>
              {title(c)} — <b>{studentsText(snapshots.length)}</b>.
            </p>
            <p className="text-muted">
              {kind === 'coursework'
                ? 'سيرى كل طالب مجموع سعيه في كل مادة فقط (دون تفصيل النظري والعملي)، في المواد التي اعتمدت اللجنة سعيها. تظهر بقية المواد «لم يُرصد بعد» حتى يُعتمد سعيها، ثم تظهر علامة «تغيّرت بعد النشر» فيُحدَّث النشر.'
                : 'سيرى كل طالب تقديراته وحالته النهائية فقط (دون درجات)، من القوائم المعتمدة.'}
            </p>
            {notifyBox(notify, kind === 'coursework' ? 'باسم المادة التي نُشر سعيها، بلا الدرجة' : republish ? 'الذين تغيّرت نتيجتهم وحدهم، بلا ذكر الحالة' : `«${label} جاهزة للعرض»، بلا ذكر الحالة`)}
          </div>
        ),
        confirmText: republish ? 'تحديث النشر' : 'نشر للطلبة',
      })
      if (!ok) return
      const base = `${window.location.origin}${window.location.pathname}`
      const r = await backend.portalPublish({ ...k, term, kind, exam_url: base, snapshots, ...(canNotify && { notify: notify.current }) })
      toast.success(`نُشر ${label} لـ ${ofStudents(r.students)}${phonesText(r.notified)}`)
      if (r.notified) void pushNow(`نُشر ${label}`)
      await refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(null)
    }
  }

  const unpublish = async (c: PortalClassInfo, term: PortalTerm, kind: PortalKind, label: string) => {
    const ok = await confirm({ title: `سحب ${label}`, message: `لن يرى طلبة «${title(c)}» ${label} في البوابة حتى يُنشر مجدداً.`, confirmText: 'سحب النشر', danger: true })
    if (!ok) return
    setBusy(`pub|${classId(c)}|${term}|${kind}`)
    try {
      await backend.portalUnpublish(keyOf(c), term, kind)
      toast.success('سُحب النشر')
      await refresh()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(null)
    }
  }

  const withheld = (ov?.withheld ?? []).filter((w) => !dept || w.department_id === dept)

  if (q.isLoading) return <LoadingBlock />
  if (q.isError || !ov) return <Callout tone="danger">{errorText(q.error)}</Callout>

  return (
    <div>
      <div className="no-print space-y-6">
      <PageHeader
        title="بوابة الطلبة"
        subtitle="تطبيق مستقل للطلبة: يرى كل طالب سعيه ونتيجته بعد أن تنشرها اللجنة من هنا فقط"
        actions={
          <>
            <Link to="/health" title="يكشف الدرجات الناقصة والأسماء المكررة قبل أن يراها الطلبة" className={buttonClass('secondary', 'md')}>
              <ShieldCheck /> فحص البيانات قبل النشر
            </Link>
            {ov.settings.portal_url && (
              <a href={ov.settings.portal_url} target="_blank" rel="noreferrer">
                <Button icon={<ExternalLink className="size-4" />}>فتح بوابة الطالب</Button>
              </a>
            )}
          </>
        }
      />

      {!ov.settings.enabled && (
        <Callout tone="warning" icon={<AlertTriangle className="size-5" />} title="البوابة مغلقة مؤقتاً">
          لا يستطيع الطلبة الدخول حالياً. فعّلها من الإعدادات أدناه.
        </Callout>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="الطلبة" value={totals.students} hint="المستمرون في السنة المختارة" icon={<Users className="size-5" />} />
        <StatCard label="لديهم حساب دخول" value={totals.accounts} hint={totals.students ? `${Math.round((totals.accounts / totals.students) * 100)}% من الطلبة` : undefined} icon={<IdCard className="size-5" />} tone="info" />
        <StatCard label="دخلوا إلى البوابة" value={totals.loggedIn} hint="مرة واحدة على الأقل" icon={<Smartphone className="size-5" />} tone="success" />
        <StatCard label="المنشور للطلبة" value={totals.published} hint="سعي أو نتيجة لصف" icon={<Send className="size-5" />} tone="gold" />
      </div>

      {manage && <SettingsCard ov={ov} onSaved={refresh} />}
      {manage && <PushCard />}

      <Card>
        <CardHeader
          title="الصفوف الدراسية"
          subtitle="أنشئ حسابات الطلبة واطبع بطاقاتهم، ثم انشر السعي والنتائج متى شئت"
          icon={<Smartphone className="size-5" />}
          actions={
            <>
              {!isHead && (
                <Select aria-label="القسم" className="w-auto min-w-48" value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="">كل الأقسام</option>
                  {s.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
              {manage && readyResults.length > 0 && (
                <Button icon={<Send className="size-4" />} loading={busy === 'ready-all'} disabled={!!busy} onClick={publishReady}>
                  نشر النتائج الجاهزة ({readyResults.length})
                </Button>
              )}
              {manage && staleList.length > 0 && (
                <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={busy === 'stale-all'} disabled={!!busy} onClick={() => republishList(staleList, 'stale')}>
                  تحديث ما تغيّر ({staleList.length})
                </Button>
              )}
              {manage && publishedResults.length > 0 && (
                <Button
                  icon={<RefreshCw className="size-4" />}
                  loading={busy === 'republish-all'}
                  disabled={!!busy}
                  title="إعادة حساب النتائج المنشورة بالقواعد والإعدادات الحالية"
                  onClick={() => republishList(publishedResults, 'all')}
                >
                  إعادة احتساب المنشور ({publishedResults.length})
                </Button>
              )}
              <Button icon={<UserPlus className="size-4" />} loading={busy === 'gen-all'} disabled={!!busy} onClick={generateAll}>
                إنشاء الحسابات الناقصة
              </Button>
            </>
          }
        />
        {classes.length === 0 ? (
          <EmptyState icon={<Users className="size-5" />} title="لا يوجد طلبة في السنة الدراسية المختارة" />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>الصف الدراسي</th>
                  <th className="text-center">حسابات الطلبة</th>
                  {PORTAL_ITEMS.map((it) => (
                    <th key={`${it.kind}${it.term}`} className="text-center">
                      {it.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => {
                  const changes = ov.changes.filter((x) => classId(x) === classId(c))
                  return (
                    <tr key={classId(c)} className="align-top">
                      <td>
                        <div className="font-medium whitespace-nowrap">{s.deptById(c.department_id)?.name}</div>
                        <div className="text-xs text-muted">
                          {stageLabel(c.stage)} — {SHIFT_LABEL[c.shift]} · {studentsText(c.students)}
                        </div>
                      </td>
                      <td className="text-center">
                        <div className={cx('text-sm font-semibold tabular-nums', c.accounts < c.students ? 'text-warning' : 'text-success')}>
                          {c.accounts} / {c.students}
                        </div>
                        <div className="mt-1 flex flex-wrap justify-center gap-1">
                          {c.accounts < c.students && canCards(c) && (
                            <Button size="sm" icon={<UserPlus className="size-4" />} loading={busy === `gen|${classId(c)}`} disabled={!!busy} onClick={() => generate(c)}>
                              إنشاء
                            </Button>
                          )}
                          {c.accounts > 0 && canCards(c) && (
                            <Button size="sm" variant="ghost" icon={<IdCard className="size-4" />} onClick={() => setCardsOf(c)}>
                              البطاقات
                            </Button>
                          )}
                        </div>
                        {c.logged_in > 0 && <div className="mt-1 text-caption text-muted">دخل {c.logged_in}</div>}
                      </td>
                      {PORTAL_ITEMS.map((it) => (
                        <td key={`${it.kind}${it.term}`} className="text-center">
                          <PublishCell
                            pub={ov.publications.find((p) => classId(p) === classId(c) && p.term === it.term && p.kind === it.kind)}
                            changes={changes}
                            term={it.term}
                            kind={it.kind}
                            manage={manage}
                            busy={busy === `pub|${classId(c)}|${it.term}|${it.kind}`}
                            disabled={!!busy}
                            onPublish={(re) => publish(c, it.term, it.kind, it.label, re)}
                            onUnpublish={() => unpublish(c, it.term, it.kind, it.label)}
                          />
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <HistoryCheck yearId={s.yearId} dept={isHead ? (s.profile.department_id ?? '') : dept} onChanged={refresh} />

      {/* النتائج المحجوبة مؤقتاً */}
      <Card>
        <CardHeader
          icon={<EyeOff className="size-5" />}
          title={`النتائج المحجوبة${withheld.length ? ` (${withheld.length})` : ''}`}
          subtitle="طالب تُحجب نتيجته لا يراها في البوابة ولا في صفحة التحقق حتى يُرفع الحجب؛ سعيه يبقى ظاهراً"
          actions={
            canViewAll(s.profile) && (
              <Link to="/students" className={buttonClass('secondary', 'md')}>
                <Search /> حجب نتيجة طالب
              </Link>
            )
          }
        />
        {withheld.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted">
            لا توجد نتائج محجوبة. لحجب نتيجة طالب: ابحث عنه وافتح صفحته ثم اضغط «حجب النتيجة».
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>الطالب</th>
                  <th>الصف الدراسي</th>
                  <th>الملاحظة الظاهرة للطالب</th>
                  <th>تاريخ الحجب</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {withheld.map((w) => (
                  <tr key={w.student_id}>
                    <td className="font-medium">
                      <Link to={`/student/${w.student_id}`} className="hover:text-primary-text hover:underline">
                        {w.full_name}
                      </Link>
                    </td>
                    <td className="text-sm text-muted">
                      {s.deptById(w.department_id)?.name} — {stageLabel(w.stage)} — {SHIFT_LABEL[w.shift]}
                    </td>
                    <td className="max-w-72 text-sm">{w.reason || <span className="text-faint">—</span>}</td>
                    <td className="text-sm whitespace-nowrap text-muted" title={w.by_name ?? undefined}>
                      {w.at ? fmtDateTime(w.at) : '—'}
                    </td>
                    <td className="text-end">
                      {canViewAll(s.profile) && (
                        <Button size="sm" icon={<Eye className="size-4" />} onClick={() => setLifting(w)}>
                          رفع الحجب
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Callout tone="info" title="كيف تعمل البوابة؟">
        <ul className="mt-1 list-disc space-y-1 ps-5">
          <li>البوابة تطبيق منفصل: الطالب لا يدخل إلى نظام اللجنة ولا يقرأ جداول الدرجات، بل نسخة جاهزة تُحفظ عند الضغط على «نشر».</li>
          <li>السعي يظهر للطالب كمجموع لكل مادة فقط، والنتيجة تظهر بالتقديرات والحالة النهائية دون درجات.</li>
          <li>يُنشر للطالب سعي المواد التي رفعها التدريسيون واعتمدتها اللجنة الامتحانية (من «التدقيق والاعتماد» ← السعي)؛ وتظهر بقية المواد «لم يُرصد بعد» حتى يُعتمد سعيها ثم يُحدَّث النشر.</li>
          <li>إذا عُدّلت الدرجات بعد النشر تظهر علامة «تغيّرت بعد النشر»؛ اضغط «تحديث» لنشر النسخة الجديدة.</li>
          <li>لإعلان يظهر للطلبة: الإعلانات ← إعلان جديد ← يظهر لـ «الطلبة».</li>
          <li>
            يرى الطالب كل مراحله بحساب واحد: سجلاته في السنوات الأخرى تُربط بحسابه تلقائياً (بالرقم الجامعي أو بالاسم في القسم نفسه). لنشر نتائج سنة سابقة اختر السنة الدراسية من أعلى الصفحة
            ثم اضغط «نشر النتائج الجاهزة».
          </li>
        </ul>
      </Callout>
      </div>

      {lifting && (
        <WithholdDialog student={{ id: lifting.student_id, full_name: lifting.full_name, result_withheld: true, withheld_reason: lifting.reason }} onClose={() => setLifting(null)} onDone={refresh} />
      )}
      {cardsOf && <CardsModal cls={cardsOf} classKey={keyOf(cardsOf)} title={title(cardsOf)} portalUrl={ov.settings.portal_url} onClose={() => setCardsOf(null)} onChanged={refresh} />}
    </div>
  )
}

/** فحص سجلات الطلبة في السنوات السابقة: من ينقصه سجل (مع مرشحين للربط) وما لم يُنشر من نتائج تلك السنوات */
function HistoryCheck({ yearId, dept, onChanged }: { yearId: string; dept: string; onChanged: () => unknown }) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [linking, setLinking] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['portal', 'history', yearId, dept], queryFn: () => backend.portalHistoryReport(yearId, dept || null), enabled: open && !!yearId })
  const rep: PortalHistoryReport | undefined = q.data
  const cls = (x: { department_id: string; stage: number; shift: ClassKey['shift'] }) => `${s.deptById(x.department_id)?.name ?? ''} — ${stageLabel(x.stage)} — ${SHIFT_LABEL[x.shift]}`

  const link = async (m: PortalHistoryReport['missing'][number], c: PortalHistoryReport['missing'][number]['candidates'][number]) => {
    const ok = await confirm({
      title: 'ربط سجل سنة سابقة',
      message: (
        <div className="space-y-2">
          <p>تأكد أن السجلين للطالب نفسه؛ بعد الربط يرى الطالب نتيجة تلك السنة في البوابة.</p>
          <ul className="space-y-1 rounded-lg bg-surface-2 px-3 py-2">
            <li>
              <b>{m.full_name}</b> — {stageLabel(m.stage)} ({yearLabel(s.year?.label)})
            </li>
            <li>
              <b>{c.full_name}</b> — {stageLabel(c.stage)} ({c.year})
            </li>
          </ul>
          {c.other_account && <p className="text-warning">للسجل الأسبق حساب دخول آخر؛ سيُدمج الحسابان ويبقى حساب الطالب الحالي.</p>}
        </div>
      ),
      confirmText: 'ربط السجلين',
    })
    if (!ok) return
    setLinking(`${m.student_id}|${c.student_id}`)
    try {
      await backend.portalLinkPair(m.student_id, c.student_id)
      toast.success('رُبط السجل بحساب الطالب')
      await q.refetch()
      await onChanged()
    } catch (e) {
      toast.error(e)
    } finally {
      setLinking(null)
    }
  }

  return (
    <Card>
      <CardHeader
        icon={<History className="size-5" />}
        title="فحص سجلات السنوات السابقة"
        subtitle="يبيّن من لا تظهر له مراحله السابقة في البوابة ولماذا: سجل غير مربوط بحسابه، أو نتيجة سنة سابقة لم تُنشر"
        actions={
          <Button icon={<History className="size-4" />} loading={open && q.isFetching} onClick={() => (open ? void q.refetch() : setOpen(true))}>
            {open ? 'إعادة الفحص' : 'فحص'}
          </Button>
        }
      />
      {open && q.isError && (
        <div className="px-5 pb-5">
          <Callout tone="danger">{errorText(q.error)}</Callout>
        </div>
      )}
      {open && rep && (
        <div className="space-y-4 px-5 pb-5 text-sm">
          <p className="text-muted">
            طلبة المرحلة الثانية فما فوق في {yearLabel(s.year?.label)}: <b className="text-ink">{rep.students}</b> — تنقصهم سجلات سنوات سابقة:{' '}
            <b className={rep.missing_total ? 'text-warning' : 'text-success'}>{rep.missing_total}</b> — صفوف سابقة غير منشورة النتائج:{' '}
            <b className={rep.unpublished.length ? 'text-warning' : 'text-success'}>{rep.unpublished.length}</b>
          </p>

          {rep.unpublished.length > 0 && (
            <Callout tone="warning" title="نتائج سنوات سابقة لم تُنشر لطلبة حاليين">
              <ul className="mt-1 list-disc space-y-0.5 ps-5">
                {rep.unpublished.map((u) => (
                  <li key={`${u.year_id}|${classId(u)}`}>
                    {u.year} — {cls(u)} — {studentsText(u.students)}
                  </li>
                ))}
              </ul>
              <p className="mt-2">اختر السنة الدراسية من أعلى الصفحة ثم اضغط «نشر النتائج الجاهزة». الصف الذي لا يظهر له زر نشر فيه قوائم غير معتمدة (السبب مكتوب في خانته).</p>
            </Callout>
          )}

          {rep.missing.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>الطالب</th>
                    <th>الصف الحالي</th>
                    <th className="text-center">سنوات سابقة مربوطة</th>
                    <th>سجلات مشابهة في سنوات سابقة</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.missing.map((m) => (
                    <tr key={m.student_id} className="align-top">
                      <td className="font-medium">
                        <Link to={`/student/${m.student_id}`} className="hover:text-primary-text hover:underline">
                          {m.full_name}
                        </Link>
                      </td>
                      <td className="text-sm text-muted">{cls(m)}</td>
                      <td className="text-center tabular-nums">
                        {m.have} من {m.expected ?? m.stage - 1}
                      </td>
                      <td>
                        {m.candidates.length === 0 ? (
                          <span className="text-xs text-faint">لا يوجد سجل مشابه في القسم (قد يكون الطالب منقولاً أو لم تُرحَّل سنته)</span>
                        ) : (
                          <ul className="space-y-1.5">
                            {m.candidates.map((c) => (
                              <li key={c.student_id} className="flex flex-wrap items-center gap-2">
                                <Button size="sm" icon={<Link2 className="size-4" />} loading={linking === `${m.student_id}|${c.student_id}`} disabled={!!linking} onClick={() => link(m, c)}>
                                  ربط
                                </Button>
                                <Link to={`/student/${c.student_id}`} className="font-medium hover:text-primary-text hover:underline">
                                  {c.full_name}
                                </Link>
                                <span className="text-xs text-muted">
                                  {c.year} — {stageLabel(c.stage)} — {SHIFT_LABEL[c.shift]}
                                </span>
                                {c.other_account && <StatusMark tone="warning" shape="triangle">له حساب آخر</StatusMark>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rep.missing_total > rep.missing.length && <p className="px-4 py-2 text-xs text-muted">تُعرض أول {rep.missing.length} حالة من {rep.missing_total}؛ اختر قسماً لتضييق القائمة.</p>}
            </div>
          ) : (
            <Callout tone="success">كل طلبة المرحلة الثانية فما فوق مربوطون بسجلات سنواتهم السابقة.</Callout>
          )}
          {rep.missing.length > 0 && (
            <p className="text-xs text-muted">
              الربط التلقائي يطابق الرقم الجامعي أو الاسم الكامل فقط؛ الأسماء المكتوبة بشكل مختلف (ثلاثي ورباعي مثلاً) تظهر هنا لتربطها بعد التأكد. عمود «سنوات سابقة مربوطة» يبيّن عدد السنوات
              الظاهرة للطالب من المتوقع حسب مرحلته.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

function PublishCell({
  pub,
  changes,
  term,
  kind,
  manage,
  busy,
  disabled,
  onPublish,
  onUnpublish,
}: {
  pub: PortalPublication | undefined
  changes: PortalChange[]
  term: PortalTerm
  kind: PortalKind
  manage: boolean
  busy: boolean
  disabled: boolean
  onPublish: (republish: boolean) => void
  onUnpublish: () => void
}) {
  const blocker = publishBlocker(kind, term, changes)
  const stale = isStalePublication(pub, changes)
  if (pub) {
    return (
      <div className="flex flex-col items-center gap-1">
        <StatusMark tone={stale ? 'warning' : 'success'} shape={stale ? 'triangle' : 'dot'}>
          {stale ? 'تغيّرت بعد النشر' : 'منشور'}
        </StatusMark>
        <div className="text-caption leading-tight text-muted" title={pub.published_by_name ?? undefined}>
          {fmtDateTime(pub.published_at)} · {studentsText(pub.students)}
        </div>
        {manage && (
          <div className="flex gap-1">
            <Button size="sm" variant={stale ? 'primary' : 'ghost'} icon={<RefreshCw className="size-4" />} loading={busy} disabled={disabled || !!blocker} title={blocker ?? undefined} onClick={() => onPublish(true)}>
              تحديث
            </Button>
            <Button size="sm" variant="danger-soft" icon={<Undo2 className="size-4" />} disabled={disabled} onClick={onUnpublish}>
              سحب
            </Button>
          </div>
        )}
      </div>
    )
  }
  if (blocker) return <span className="text-xs text-faint">{blocker}</span>
  if (!manage) return <span className="text-xs text-muted">لم يُنشر</span>
  return (
    <Button size="sm" icon={<Send className="size-4" />} loading={busy} disabled={disabled} onClick={() => onPublish(false)}>
      نشر
    </Button>
  )
}

function SettingsCard({ ov, onSaved }: { ov: PortalOverview; onSaved: () => unknown }) {
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const outdated = useSchemaOutdated(true, 21)
  const suggested = useMemo(() => (/\.github\.io$/.test(window.location.hostname) ? `${window.location.origin}/student-results/` : ''), [])
  const [enabled, setEnabled] = useState(ov.settings.enabled)
  const [url, setUrl] = useState(ov.settings.portal_url ?? '')
  const [notice, setNotice] = useState(ov.settings.notice ?? '')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setEnabled(ov.settings.enabled)
    setUrl(ov.settings.portal_url ?? '')
    setNotice(ov.settings.notice ?? '')
  }, [ov.settings])
  const exams = useMemo(() => examCount(parseExams(notice, s.departments, collegeNow().d).sessions), [notice, s.departments])
  const dirty = enabled !== ov.settings.enabled || url.trim() !== (ov.settings.portal_url ?? '') || notice.trim() !== (ov.settings.notice ?? '')
  const save = async () => {
    const u = url.trim()
    if (u && !/^https?:\/\//i.test(u)) return toast.error('رابط البوابة يجب أن يبدأ بـ https://')
    setSaving(true)
    try {
      await backend.portalSaveSettings({ enabled, portal_url: u || null, notice: notice.trim() || null, exam_url: `${window.location.origin}${window.location.pathname}` })
      toast.success('حُفظت إعدادات البوابة')
      await onSaved()
    } catch (e) {
      toast.error(e)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card>
      <CardHeader
        title="إعدادات البوابة"
        icon={<Smartphone className="size-5" />}
        actions={
          <Button variant="primary" size="sm" icon={<Save className="size-4" />} loading={saving} disabled={!dirty} onClick={save}>
            حفظ
          </Button>
        }
      />
      <div className="grid gap-4 p-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line px-4 py-3">
            <div>
              <div className="font-medium">البوابة مفتوحة للطلبة</div>
              <div className="text-xs text-muted">عند الإيقاف لا يستطيع أي طالب الدخول، ولا يُحذف شيء مما نُشر.</div>
            </div>
            <Switch checked={enabled} onChange={setEnabled} label="البوابة مفتوحة للطلبة" />
          </div>
          <Field label="رابط بوابة الطالب" hint="يُطبع في بطاقات الدخول ويُشفَّر في رمز QR للدخول المباشر">
            <Input dir="ltr" placeholder={suggested || 'https://…/student-results/'} value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          {!url && suggested && (
            <button type="button" className="text-xs text-primary-text hover:underline" onClick={() => setUrl(suggested)}>
              استخدام الرابط المقترح: <span dir="ltr">{suggested}</span>
            </button>
          )}
        </div>
        <div className="space-y-3">
          <Field label="رسالة للطلبة (اختياري)" hint="سطر ثابت في الصفحة الرئيسية للبوابة. للأخبار والمواعيد وجداول الامتحانات: صفحة الإعلانات">
            <Textarea rows={5} value={notice} onChange={(e) => setNotice(e.target.value)} placeholder="مثال: تُعلن نتائج الفصل الأول يوم الخميس القادم بإذن الله." />
          </Field>
          {/* نص طويل أو جدول امتحانات مكانه الإعلانات: عنوان وتاريخ و«جديد»، وكل طالب يرى امتحانه */}
          {canPublishAnnouncements(s.profile) && !outdated && (exams > 0 || notice.trim().length > 160) && (
            <Callout tone="info" title={exams ? `في النص ${examsText(exams)}` : 'هذا النص أنسب إعلاناً'}>
              <p>{exams ? 'يمكن نشره جدولاً يرى فيه كل طالب امتحان مرحلته وقسمه وحده.' : 'الإعلان يظهر للطالب بعنوان وتاريخ وعلامة «جديد»، ويُعرف كم طالباً اطّلع عليه.'}</p>
              <Button size="sm" variant="primary" className="mt-2" onClick={() => nav('/announcements', { state: { notice: { ...ov.settings, notice } } satisfies FromNotice })}>
                {exams ? 'تحويله إلى جدول امتحانات' : 'تحويله إلى إعلان'}
              </Button>
            </Callout>
          )}
        </div>
      </div>
    </Card>
  )
}

function CardsModal({ cls, classKey, title, portalUrl, onClose, onChanged }: { cls: PortalClassInfo; classKey: ClassKey; title: string; portalUrl: string | null; onClose: () => void; onChanged: () => unknown }) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const printing = usePrinting()
  const [resetting, setResetting] = useState<string | null>(null)
  const [only, setOnly] = useState<Set<string> | null>(null)
  const q = useQuery({ queryKey: ['portal-cards', classKey], queryFn: () => backend.portalCards(classKey) })
  const cards = q.data ?? []
  const toPrint = only ? cards.filter((c) => only.has(c.student_id)) : cards.filter((c) => c.code)
  const meta = `${s.deptById(cls.department_id)?.name ?? ''} — ${stageLabel(cls.stage)} — ${SHIFT_LABEL[cls.shift]}`

  const reset = async (c: PortalCard) => {
    const ok = await confirm({ title: 'إعادة تعيين الرمز السري', message: `سيُلغى الرمز الحالي للطالب «${c.full_name}» ويُولَّد رمز جديد يُطبع في بطاقة جديدة.`, confirmText: 'إعادة التعيين' })
    if (!ok) return
    setResetting(c.student_id)
    try {
      await backend.portalResetCode(c.student_id)
      toast.success('وُلِّد رمز جديد — اطبع بطاقة الطالب')
      await q.refetch()
      await onChanged()
    } catch (e) {
      toast.error(e)
    } finally {
      setResetting(null)
    }
  }
  const print = (ids: Set<string> | null) => {
    setOnly(ids)
    void backend.logEvent('report.print', `طباعة بطاقات بوابة الطالب — ${title}`)
    // ينتظر تحديث قائمة الطباعة قبل فتح نافذة الطباعة
    setTimeout(printPage, 50)
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`بطاقات الدخول — ${title}`}
        size="xl"
        footer={
          <>
            <Button onClick={onClose}>إغلاق</Button>
            <Button variant="primary" icon={<Printer className="size-4" />} disabled={!cards.some((c) => c.code)} onClick={() => print(null)}>
              طباعة البطاقات ({cards.filter((c) => c.code).length})
            </Button>
          </>
        }
      >
        {!portalUrl && (
          <Callout tone="warning" className="mb-3">
            لم يُحدَّد رابط البوابة بعد، فلن يظهر رمز QR في البطاقات. حدّده من «إعدادات البوابة».
          </Callout>
        )}
        {q.isLoading ? (
          <LoadingBlock />
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-10 text-center">ت</th>
                  <th>اسم الطالب</th>
                  <th className="text-center">رقم الدخول</th>
                  <th className="text-center">الرمز السري</th>
                  <th className="text-center">آخر دخول</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.student_id}>
                    <td className="text-center text-xs tabular-nums text-muted">{c.seq}</td>
                    <td className="font-medium">{c.full_name}</td>
                    <td className="text-center font-mono tabular-nums" dir="ltr">
                      {c.login_id}
                    </td>
                    <td className="text-center font-mono tabular-nums" dir="ltr">
                      {c.code ? `${c.code.slice(0, 4)} ${c.code.slice(4)}` : <span className="font-sans text-xs text-muted">غيّره الطالب</span>}
                    </td>
                    <td className="text-center text-xs text-muted">{c.last_login_at ? fmtDateTime(c.last_login_at) : 'لم يدخل بعد'}</td>
                    <td className="text-end whitespace-nowrap">
                      {c.code && (
                        <Button size="sm" variant="ghost" icon={<Printer className="size-4" />} onClick={() => print(new Set([c.student_id]))}>
                          بطاقة
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" icon={<KeyRound className="size-4" />} loading={resetting === c.student_id} onClick={() => reset(c)}>
                        رمز جديد
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
      {printing && (
        <div className="print-only">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7mm 6mm' }}>
            {toPrint.map((c) => (
              <AccessCard key={c.student_id} card={c} meta={meta} college={s.settings.college_name} university={s.settings.university_name} portalUrl={portalUrl} />
            ))}
          </div>
        </div>
      )}
    </>
  )
}

const NAVY = '#14284b'
const GOLD = '#b8913a'

/** بطاقة دخول الطالب (8 بطاقات في صفحة A4): كحلي وذهبي مع رمز QR للدخول المباشر */
function AccessCard({ card, meta, college, university, portalUrl }: { card: PortalCard; meta: string; college: string; university: string; portalUrl: string | null }) {
  const link = portalLoginUrl(portalUrl, card.login_id, card.code)
  const box = { border: `1px solid ${GOLD}`, borderRadius: '6px', padding: '3px 4px', background: '#fbf8f1', textAlign: 'center' as const, flex: 1 }
  const digits = { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: '11.5pt', fontWeight: 700, letterSpacing: '0.4px', color: NAVY, direction: 'ltr' as const, whiteSpace: 'nowrap' as const }
  return (
    <div style={{ border: `1.2px solid ${NAVY}`, borderRadius: '10px', overflow: 'hidden', breakInside: 'avoid', height: '62mm', display: 'flex', flexDirection: 'column', background: '#fff' }}>
      <div style={{ background: NAVY, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 10px', borderBottom: `2.5px solid ${GOLD}` }}>
        <img src="./logo.png" alt="" style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#fff', padding: '1px' }} />
        <div style={{ lineHeight: 1.35, flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: '11pt' }}>بوابة الطالب</div>
          <div style={{ fontSize: '7.5pt', opacity: 0.85 }}>
            {college} — {university}
          </div>
        </div>
        <div style={{ fontSize: '7pt', color: GOLD, fontWeight: 700 }}>بطاقة دخول</div>
      </div>
      <div style={{ display: 'flex', gap: '8px', padding: '6px 10px', flex: 1, alignItems: 'stretch' }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '11pt', color: NAVY, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{card.full_name}</div>
            <div style={{ fontSize: '8pt', color: '#555' }}>{meta}</div>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <div style={box}>
              <div style={{ fontSize: '7pt', color: '#6b5a2a' }}>رقم الدخول</div>
              <div style={digits}>{card.login_id}</div>
            </div>
            <div style={box}>
              <div style={{ fontSize: '7pt', color: '#6b5a2a' }}>الرمز السري</div>
              <div style={digits}>{card.code ? `${card.code.slice(0, 4)} ${card.code.slice(4)}` : '••••'}</div>
            </div>
          </div>
        </div>
        {link && (
          <div style={{ width: '24mm', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <QrCode value={link} className="" />
            <div style={{ fontSize: '6.5pt', color: '#555', marginTop: '1px' }}>امسح للدخول مباشرة</div>
          </div>
        )}
      </div>
      <div style={{ borderTop: '1px solid #e3e3e3', padding: '3px 10px', fontSize: '7pt', color: '#555', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ whiteSpace: 'nowrap' }}>بطاقة شخصية · غيّر رمزك من «حسابي»</span>
        {portalUrl && (
          <span dir="ltr" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {portalUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </span>
        )}
      </div>
    </div>
  )
}
