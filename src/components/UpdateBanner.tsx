import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { applyUpdate, onUpdateAvailable } from '../app/pwa'
import { Button } from './ui'

export function UpdateBanner() {
  const [show, setShow] = useState(false)
  useEffect(() => onUpdateAvailable(() => setShow(true)), [])
  if (!show) return null
  return (
    <div className="animate-pop no-print fixed inset-x-4 bottom-4 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line border-s-[3px] border-s-primary bg-surface px-4 py-3 shadow-pop sm:start-6 sm:end-auto">
      <RefreshCw className="size-5 shrink-0 text-primary-text" />
      <div className="flex-1 text-body">
        <b className="font-semibold text-ink">يتوفر إصدار جديد من النظام</b>
        <div className="text-caption text-muted">احفظ عملك ثم اضغط تحديث.</div>
      </div>
      <Button size="sm" variant="primary" onClick={() => void applyUpdate()}>
        تحديث
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setShow(false)}>
        لاحقاً
      </Button>
    </div>
  )
}
