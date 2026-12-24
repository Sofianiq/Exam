import { Download, FileJson } from 'lucide-react'
import { useState } from 'react'
import { fmtDateTime } from '../lib/format'
import { buildRestoreSql, describeSnapshot, type Snapshot } from '../lib/restoreSql'
import { errorText } from './feedback'
import { Button, Field, Figures, Modal } from './ui'

interface Ready {
  exportedAt: string | null
  counts: [string, number][]
  files: { name: string; url: string; kb: number }[]
}

/**
 * يحوّل نسخة JSON محفوظة إلى ملفات SQL تُستعاد بها البيانات في مشروع Supabase جديد.
 * كل شيء يجري في المتصفح: لا يُرفع الملف إلى أي مكان ولا تتغير قاعدة البيانات الحالية.
 */
export function RestoreDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [ready, setReady] = useState<Ready | null>(null)
  const [error, setError] = useState<string | null>(null)

  const read = async (file: File | undefined) => {
    ready?.files.forEach((f) => URL.revokeObjectURL(f.url))
    setReady(null)
    setError(null)
    if (!file) return
    try {
      const snap = JSON.parse(await file.text()) as Snapshot
      const d = describeSnapshot(snap)
      if (!d.ok) return setError(d.reason)
      const files = buildRestoreSql(snap).map((sql, i) => {
        const blob = new Blob([sql], { type: 'application/sql' })
        return { name: `restore-${String(i + 1).padStart(2, '0')}.sql`, url: URL.createObjectURL(blob), kb: Math.ceil(blob.size / 1024) }
      })
      setReady({ exportedAt: d.exportedAt, counts: d.counts, files })
    } catch (e) {
      setError(e instanceof SyntaxError ? 'تعذرت قراءة الملف: ليس نسخة JSON سليمة.' : errorText(e))
    }
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" title="استعادة البيانات من نسخة احتياطية" footer={<Button onClick={onClose}>إغلاق</Button>}>
      <div className="space-y-4">
        <p className="text-body text-muted">
          تُستعمل عند فقدان قاعدة البيانات. تتحول النسخة هنا إلى ملفات SQL تُشغَّل في مشروع Supabase جديد، ولا يتغير شيء في قاعدة البيانات الحالية.
        </p>
        <Field label="ملف النسخة الاحتياطية (JSON)" error={error}>
          <input type="file" accept="application/json,.json" className="field file:me-3 file:border-0 file:bg-transparent file:font-medium" onChange={(e) => void read(e.target.files?.[0])} data-restore-file />
        </Field>
        {ready && (
          <div className="space-y-4" data-restore-ready>
            <div>
              <h3 className="mb-2 flex items-center gap-2 text-body font-semibold text-ink">
                <FileJson className="size-4 text-faint" />
                {ready.exportedAt ? `نسخة ${fmtDateTime(ready.exportedAt)}` : 'محتوى النسخة'}
              </h3>
              <Figures cols="grid-cols-2 sm:grid-cols-5" items={ready.counts.map(([label, value]) => ({ label, value }))} />
            </div>
            <ol className="list-decimal space-y-2 ps-5 text-body text-ink">
              <li>
                أنشئ مشروع Supabase جديداً، وشغّل فيه ملف <span dir="ltr">supabase/schema.sql</span> من SQL Editor.
              </li>
              <li>
                شغّل الملفات التالية بالترتيب بالطريقة نفسها:
                <div className="mt-2 flex flex-wrap gap-2">
                  {ready.files.map((f) => (
                    <a key={f.name} href={f.url} download={f.name} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line px-3 text-meta font-medium text-ink hover:bg-surface-2 max-sm:min-h-11">
                      <Download className="size-4 text-faint" />
                      <span dir="ltr">{f.name}</span>
                      <span className="text-caption text-muted tabular-nums">{f.kb} KB</span>
                    </a>
                  ))}
                </div>
              </li>
              <li>في نهاية الملف الأخير سطر تضع فيه كلمة مرور لمدير النظام. كلمات مرور بقية الحسابات ليست في النسخة، فتُعاد من صفحة «المستخدمون».</li>
              <li>غيّر رابط المشروع ومفتاحه في إعدادات GitHub (دليل التشغيل، المرحلة 5) ليعمل التطبيق على المشروع الجديد.</li>
            </ol>
          </div>
        )}
      </div>
    </Modal>
  )
}
