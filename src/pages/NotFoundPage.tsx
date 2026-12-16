import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, EmptyState, buttonClass } from '../components/ui'

export function NotFoundPage({ title = 'الصفحة غير موجودة', message }: { title?: string; message?: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState
        icon={<Compass className="size-5" />}
        title={title}
        action={
          <Link to="/" className={buttonClass('primary', 'md')}>
            العودة إلى الرئيسية
          </Link>
        }
      >
        {message ?? 'قد يكون الرابط غير صحيح أو ليست لديك صلاحية الوصول إليه.'}
      </EmptyState>
    </Card>
  )
}
