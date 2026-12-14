import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useToast } from '../components/feedback'
import { backend } from '../data'
import { fmtDate } from '../lib/format'
import type { AuditEntry } from '../lib/types'

/** آخر نسخة احتياطية مسجلة في سجل العمليات (من أي مستخدم) */
export function useLastBackup(enabled = true) {
  return useQuery({
    queryKey: ['last-backup'],
    queryFn: async (): Promise<AuditEntry | null> => (await backend.listAudit({ action_prefix: 'backup.export', limit: 1 }))[0] ?? null,
    enabled,
    staleTime: 5 * 60_000,
  })
}

/** تنزيل نسخة احتياطية كاملة (JSON) وتحديث تاريخ آخر نسخة */
export function useBackupDownload() {
  const toast = useToast()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const snap = await backend.exportSnapshot()
      const blob = new Blob([JSON.stringify(snap, null, 1)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `نسخة-احتياطية-اللجنة-الامتحانية-${fmtDate(new Date()).replace(/\//g, '-')}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast.success('تم تنزيل النسخة الاحتياطية. احفظها في مكان آمن (مثل Google Drive الخاص بالكلية).')
      void qc.invalidateQueries({ queryKey: ['last-backup'] })
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return { busy, download }
}
