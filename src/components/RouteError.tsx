import { AlertTriangle, RotateCcw } from 'lucide-react'
import { useEffect } from 'react'
import { useRouteError } from 'react-router-dom'
import { buttonClass } from './ui'

const RELOAD_KEY = 'exam.chunk-reload'
const isChunkError = (e: unknown) => /dynamically imported module|Importing a module script failed|Failed to fetch|ChunkLoadError|Loading chunk/i.test(String((e as Error)?.message ?? e))

/** صفحة خطأ ودية بدل شاشة الخطأ الافتراضية. عند فشل تحميل جزء من التطبيق (بعد نشر إصدار جديد) يُعاد التحميل تلقائياً مرة واحدة */
export function RouteError() {
  const error = useRouteError()
  const chunk = isChunkError(error)
  useEffect(() => {
    if (!chunk) return
    try {
      if (sessionStorage.getItem(RELOAD_KEY)) return
      sessionStorage.setItem(RELOAD_KEY, '1')
    } catch {
      return
    }
    window.location.reload()
  }, [chunk])
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="card max-w-md p-6 text-center">
        <AlertTriangle className="mx-auto mb-3 size-5 text-warning" />
        <h2 className="text-lead font-semibold text-ink">{chunk ? 'يتوفر إصدار أحدث من النظام' : 'حدث خطأ غير متوقع في هذه الصفحة'}</h2>
        <p className="mt-1 text-body text-muted">
          {chunk ? 'يُعاد تحميل الصفحة لتحديث النظام…' : 'لم تتأثر بياناتك. أعد تحميل الصفحة، وإذا تكرر الخطأ أبلغ مدير النظام.'}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={buttonClass('primary', 'md', 'mt-4')}
        >
          <RotateCcw className="size-4" />
          إعادة التحميل
        </button>
      </div>
    </div>
  )
}

/** يُستدعى بعد نجاح تحميل التطبيق ليسمح بإعادة تحميل تلقائية لاحقاً عند الحاجة */
export function clearChunkReloadFlag() {
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    /* ignore */
  }
}
