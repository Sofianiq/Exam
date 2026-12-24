import { registerSW } from 'virtual:pwa-register'

// لا يُعاد تحميل الصفحة تلقائياً عند نشر إصدار جديد حتى لا تنقطع عملية إدخال الدرجات؛
// يظهر للمستخدم تنبيه ليحدّث متى شاء.
type Listener = () => void
const listeners = new Set<Listener>()
let available = false

/** المتصفح يفحص الإصدار عند فتح الصفحة فقط، والنظام يبقى مفتوحاً أياماً على بعض الأجهزة: يُفحص كل ساعة وعند العودة إليه */
const CHECK_EVERY = 60 * 60_000
function keepChecking(reg: ServiceWorkerRegistration) {
  let last = Date.now()
  const check = () => {
    if (Date.now() - last < CHECK_EVERY / 2 || !navigator.onLine) return
    last = Date.now()
    void reg.update().catch(() => {})
  }
  setInterval(check, CHECK_EVERY)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
}

const updateSW = registerSW({
  immediate: true,
  onRegisteredSW: (_url, reg) => reg && keepChecking(reg),
  onNeedRefresh() {
    available = true
    listeners.forEach((l) => l())
  },
})

export function onUpdateAvailable(cb: Listener): () => void {
  listeners.add(cb)
  if (available) cb()
  return () => listeners.delete(cb)
}

export const applyUpdate = () => updateSW(true)
