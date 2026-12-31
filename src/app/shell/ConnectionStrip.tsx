import { notifyManager, useQueryClient, type Query } from '@tanstack/react-query'
import { CloudOff, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { errorText } from '../../components/feedback'
import { cx } from '../../components/ui'
import { isNetworkError, isSlowServer } from '../../data'

const failing = (q: Query) => q.getObserversCount() > 0 && q.state.status === 'error'

/**
 * مشكلة في تحديث بيانات معروضة: 'network' إذا كان السبب الاتصال، و'slow' إذا وصل الطلب وتأخر الخادم، أو نص الخطأ إذا رفضه الخادم لسبب آخر، و'' إن كان كل شيء سليماً.
 * تشمل كل استعلامات الصفحة المفتوحة، فلا تحتاج كل صفحة إلى رسالة خطأ خاصة بها.
 */
export function useConnectionProblem(): string {
  const cache = useQueryClient().getQueryCache()
  return useSyncExternalStore(
    useCallback((cb) => cache.subscribe(notifyManager.batchCalls(cb)), [cache]),
    () => {
      const bad = cache.getAll().filter(failing)
      if (bad.length === 0) return ''
      const lost = bad.map((q) => q.state.error).filter(isNetworkError)
      return lost.length === 0 ? errorText(bad[0].state.error) : lost.every(isSlowServer) ? 'slow' : 'network'
    },
  )
}

/** شريط أعلى الصفحة عند تعذر تحديث البيانات: يبقى كل شيء على الشاشة وتُعاد المحاولة تلقائياً حتى يعود الاتصال */
export function ConnectionStrip({ problem }: { problem: string }) {
  const slow = problem === 'slow'
  const network = slow || problem === 'network'
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const retry = useCallback(async () => {
    setBusy(true)
    try {
      await qc.refetchQueries({ predicate: failing })
    } finally {
      setBusy(false)
    }
  }, [qc])
  useEffect(() => {
    if (!network) return
    const t = setInterval(() => void retry(), 15_000)
    window.addEventListener('online', retry)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', retry)
    }
  }, [network, retry])
  return (
    <div role="status" data-connection-strip className="no-print border-b border-warning/40 bg-warning-soft px-4 py-2 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1500px] items-center gap-3 text-meta">
        <CloudOff className="size-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 text-ink">
          <b className="font-semibold">{slow ? 'الخادم يتأخر في الرد.' : network ? 'الاتصال بالخادم منقطع أو ضعيف.' : 'تعذر تحديث بعض بيانات هذه الصفحة.'}</b>{' '}
          <span className="text-muted">
            {network ? `ما تراه هو آخر ما وصل، وما تكتبه من درجات محفوظ على هذا الجهاز ويُرسل ${slow ? 'حين يستجيب' : 'عند عودة الاتصال'}.` : problem}
          </span>
        </div>
        <button type="button" disabled={busy} onClick={() => void retry()} className="inline-flex shrink-0 items-center gap-1.5 font-medium text-primary-text hover:underline disabled:opacity-60 max-sm:min-h-11">
          <RefreshCw className={cx('size-4', busy && 'animate-spin')} /> إعادة المحاولة
        </button>
      </div>
    </div>
  )
}
