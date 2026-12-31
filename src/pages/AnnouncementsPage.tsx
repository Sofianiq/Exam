import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { canEditAnnouncement, canPublishAnnouncements, isActive, isForStaff, useAnnouncements, useSeenAnnouncements } from '../app/announcements'
import { useSchemaOutdated } from '../app/queries'
import { useSession } from '../app/session'
import { AnnouncementCard } from '../components/AnnouncementCard'
import { AnnouncementEditor } from '../components/announcements/AnnouncementEditor'
import { StudentAnnouncementCard } from '../components/announcements/StudentAnnouncementCard'
import { useConfirm, useToast } from '../components/feedback'
import { LoadError, failedQueries } from '../components/LoadError'
import { Button, Card, Checkbox, EmptyState, IconButton, LoadingBlock, PageHeader, Segmented } from '../components/ui'
import { backend } from '../data'
import { announcementText, blankForm, formOf, type AnnouncementForm } from '../lib/announcementForm'
import { ownExams, parseExams, type ParseIssue } from '../lib/examText'
import { canViewAll, isSuper } from '../lib/perm'
import { collegeNow } from '../lib/schedule'
import type { Announcement, PortalOverview, PortalSettings } from '../lib/types'

/** ما تُرسله صفحة «بوابة الطالب» حين يُحوَّل نص «رسالة للطلبة» إلى إعلان */
export interface FromNotice {
  notice: PortalSettings
}

/** رابط بوابة الطالب: المحفوظ في إعداداتها إن حُمّلت، وإلا موضعها المعتاد على GitHub Pages */
const portalUrl = (ov: PortalOverview | undefined) => ov?.settings.portal_url ?? (/\.github\.io$/.test(window.location.hostname) ? `${window.location.origin}/student-results/` : null)

export function AnnouncementsPage() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const nav = useNavigate()
  const loc = useLocation()
  const q = useAnnouncements()
  const { markSeen } = useSeenAnnouncements(s.profile.id)
  const canPublish = canPublishAnnouncements(s.profile)
  const seesStudents = canPublish || canViewAll(s.profile)
  const outdated = useSchemaOutdated(seesStudents, 21)
  // إشعارات النظام لمستخدميه: روابطها تفتح قائمتهم
  const [params, setParams] = useSearchParams()
  const tab = params.get('for') === 'staff' ? 'staff' : 'students'
  const setTab = (v: 'students' | 'staff') => setParams(v === 'staff' ? { for: 'staff' } : {}, { replace: true })
  const [edit, setEdit] = useState<{ start: AnnouncementForm; prev: Announcement | null; issues?: ParseIssue[]; notice?: PortalSettings } | null>(null)
  const [clearNotice, setClearNotice] = useState(true)
  const list = useMemo(() => q.data ?? [], [q.data])
  const students = list.filter((a) => !isForStaff(a))
  const staff = list.filter(isForStaff)
  const reachQ = useQuery({ queryKey: ['announcement-reach'], queryFn: () => backend.announcementReach(), enabled: seesStudents && !outdated && students.length > 0 })

  // فتح الصفحة يعني قراءة الإعلانات النافذة
  useEffect(() => {
    if (q.data?.length) markSeen(q.data.map((a) => a.id))
  }, [q.data, markSeen])

  const dept = isSuper(s.profile) ? null : s.profile.department_id
  // نص «رسالة للطلبة» يُقرأ جدولاً إن كان جدولاً، وإلا بقي نصاً
  const from = (loc.state as FromNotice | null)?.notice
  useEffect(() => {
    if (!from?.notice || !canPublish) return
    const r = ownExams(parseExams(from.notice, s.departments, collegeNow().d), dept)
    setClearNotice(true)
    setEdit({
      prev: null,
      notice: from,
      issues: r.issues,
      start: blankForm({ audience: 'students', department_id: dept, ...(r.sessions.length ? { kind: 'exams', sessions: r.sessions, title: r.title ?? '', body: r.rest.join('\n') } : { body: from.notice }) }),
    })
    nav('.', { replace: true, state: null })
  }, [from, canPublish, dept, nav, s.departments])

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['announcements'] }), qc.invalidateQueries({ queryKey: ['announcement-reach'] })])
  const remove = async (a: Announcement) => {
    if (!(await confirm({ title: 'حذف الإعلان', message: <>حذف الإعلان «{a.title}»؟{!isForStaff(a) && ' يختفي من بوابة الطالب.'}</>, danger: true, confirmText: 'حذف' }))) return
    try {
      await backend.deleteAnnouncement(a.id)
      toast.success('تم حذف الإعلان')
      void refresh()
    } catch (e) {
      toast.error(e)
    }
  }
  const copy = async (a: Announcement) => {
    try {
      await navigator.clipboard.writeText(announcementText(a, s.departments, portalUrl(qc.getQueriesData<PortalOverview>({ queryKey: ['portal'] })[0]?.[1])))
      toast.success('نُسخ نص الإعلان: الصقه في مجموعات الطلبة')
    } catch {
      toast.error('تعذر النسخ من هذا المتصفح')
    }
  }
  const repeat = (a: Announcement) => {
    const { id: _, ...form } = formOf(a)
    setEdit({ prev: null, start: { ...form, title: '', publish: 'now', publish_at: '', expires: form.expires === 'date' ? 'auto' : form.expires, sessions: form.sessions.map((x) => ({ ...x, off: undefined, rows: x.rows?.map(({ was: __, ...r }) => r) })) } })
  }
  const saved = async () => {
    void refresh()
    // النص القديم يُمسح بعد نشر بديله، فلا يرى الطالب الموعد مرتين
    if (!edit?.notice || !clearNotice) return
    try {
      const { enabled, portal_url, exam_url } = edit.notice
      await backend.portalSaveSettings({ enabled, portal_url, exam_url, notice: null })
      void qc.invalidateQueries({ queryKey: ['portal'] })
    } catch (e) {
      toast.error(e)
    }
  }

  const shown = tab === 'students' && seesStudents ? students : staff
  const later = shown.filter((a) => a.publish_at && new Date(a.publish_at) > new Date())
  const live = shown.filter((a) => !later.includes(a) && isActive(a))
  const ended = shown.filter((a) => !later.includes(a) && !isActive(a))
  const card = (a: Announcement) => {
    const mine = canEditAnnouncement(s.profile, a)
    if (!isForStaff(a))
      return (
        <StudentAnnouncementCard
          key={a.id}
          a={a}
          reach={reachQ.data?.find((r) => r.id === a.id)}
          onCopy={() => void copy(a)}
          onRepeat={canPublish ? () => repeat(a) : undefined}
          onEdit={mine ? () => setEdit({ prev: a, start: formOf(a) }) : undefined}
          onRemove={mine ? () => void remove(a) : undefined}
        />
      )
    return (
      <AnnouncementCard
        key={a.id}
        a={a}
        actions={
          mine && (
            <div className="flex gap-1">
              <IconButton label="تعديل" onClick={() => setEdit({ prev: a, start: formOf(a) })}>
                <Pencil className="size-4" />
              </IconButton>
              <IconButton label="حذف" className="hover:bg-danger-soft! hover:text-danger!" onClick={() => void remove(a)}>
                <Trash2 className="size-4" />
              </IconButton>
            </div>
          )
        }
      />
    )
  }
  const group = (title: string, items: Announcement[]) =>
    items.length > 0 && (
      <section key={title} className="space-y-3">
        <h2 className="text-meta font-semibold text-muted">{title}</h2>
        {items.map(card)}
      </section>
    )

  return (
    <div>
      <PageHeader
        title="الإعلانات"
        subtitle={seesStudents ? 'ما يُنشر للطلبة في البوابة، ولمستخدمي النظام' : 'تعليمات وتنبيهات الإدارة والأقسام لمستخدمي النظام'}
        actions={
          canPublish && (
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ prev: null, start: blankForm({ audience: tab === 'students' && seesStudents ? 'students' : 'all', department_id: dept }) })}>
              إعلان جديد
            </Button>
          )
        }
      />
      {seesStudents && (
        <Segmented<'students' | 'staff'>
          className="mb-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'students', label: `للطلبة${students.length ? ` (${students.length})` : ''}` },
            { value: 'staff', label: `لمستخدمي النظام${staff.length ? ` (${staff.length})` : ''}` },
          ]}
        />
      )}
      {q.isLoading ? (
        <LoadingBlock />
      ) : failedQueries(q).length ? (
        <LoadError queries={failedQueries(q)} title="تعذر تحميل الإعلانات" />
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState icon={<Megaphone className="size-5" />} title={tab === 'students' && seesStudents ? 'لا إعلانات للطلبة' : 'لا توجد إعلانات حالياً'}>
            {!canPublish ? '' : tab === 'students' && seesStudents ? 'انشر خبراً أو موعداً أو جدول امتحانات، ويصل كل طالب ما يخص مرحلته وقسمه.' : 'اكتب إعلاناً ليظهر للمستخدمين بشكل بارز في أعلى الصفحات وفي لوحة المتابعة.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {group('مجدولة للنشر', later)}
          {later.length || ended.length ? group('منشورة الآن', live) : <div className="space-y-4">{live.map(card)}</div>}
          {group('انتهى عرضها', ended)}
        </div>
      )}
      {edit && (
        <AnnouncementEditor
          key={edit.start.id ?? 'new'}
          start={edit.start}
          prev={edit.prev}
          startIssues={edit.issues}
          others={students.filter((a) => a.id !== edit.prev?.id && isActive(a))}
          outdated={outdated}
          extra={edit.notice && <Checkbox checked={clearNotice} onChange={setClearNotice} label="مسح النص من «رسالة للطلبة» بعد النشر، حتى لا يظهر مرتين" />}
          onClose={() => setEdit(null)}
          onSaved={() => void saved()}
        />
      )}
    </div>
  )
}
