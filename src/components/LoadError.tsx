import { CloudOff, RefreshCw } from 'lucide-react'
import type { QueryLike } from '../app/queries'
import { errorText } from './feedback'
import { Button, Card } from './ui'

export { failedQueries } from '../app/queries'

/** تعذّر تحميل بيانات الصفحة أو جزء منها، مع إعادة المحاولة */
export function LoadError({ queries, title = 'تعذر تحميل البيانات' }: { queries: QueryLike[]; title?: string }) {
  if (queries.length === 0) return null
  return (
    <Card className="mx-auto max-w-xl px-6 py-10 text-center" role="alert" data-load-error>
      <CloudOff className="mx-auto mb-3 size-5 text-danger" />
      <h2 className="text-title font-semibold text-ink">{title}</h2>
      <p className="mt-2 text-body text-muted">{errorText(queries[0].error)}</p>
      <p className="mt-1 text-meta text-muted">البيانات محفوظة على الخادم ولم تتأثر؛ لم تصل إلى هذا الجهاز فقط.</p>
      <Button variant="primary" className="mt-5" icon={<RefreshCw />} onClick={() => queries.forEach((q) => void q.refetch())}>
        إعادة المحاولة
      </Button>
    </Card>
  )
}
