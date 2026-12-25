// محتوى الطباعة (النتائج الرسمية، الماستر شيت، سجل الدرجات) ثقيل، فلا يُرسم إلا عند الطباعة فعلاً.
// يُرسم بشكل متزامن في حدث beforeprint (زر الطباعة أو Ctrl+P) ويُزال بعد انتهاء الطباعة.
import { useEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

let printing = false
const listeners = new Set<() => void>()
const set = (v: boolean) => {
  if (printing === v) return
  printing = v
  listeners.forEach((l) => l())
}

let installed = false
function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('beforeprint', () => flushSync(() => set(true)))
  window.addEventListener('afterprint', () => set(false))
  // احتياط للمتصفحات التي لا تطلق beforeprint/afterprint
  window.matchMedia?.('print').addEventListener?.('change', (e) => (e.matches ? flushSync(() => set(true)) : set(false)))
}

const subscribe = (l: () => void) => {
  install()
  listeners.add(l)
  return () => listeners.delete(l)
}

/** أوزان لا تستعملها الشاشة وتحتاجها المطبوعات: إن لم تُحمَّل مسبقاً خرجت أول ورقة بخط بديل */
const PRINT_FONTS = ['700 12pt "IBM Plex Sans Arabic"', '500 12pt "Markazi Text"', '600 12pt "Markazi Text"']
let fontsReady = false
let fonts: Promise<void> | null = null
function loadPrintFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve()
  // النص يحدد الملفات المطلوبة: العربية والأرقام في ملفين
  fonts ??= Promise.all(PRINT_FONTS.map((f) => document.fonts.load(f, 'نتيجة 123'))).then(
    () => void (fontsReady = true),
    () => void (fonts = null),
  )
  return fonts
}

/** true أثناء الطباعة فقط. وتُحمَّل خطوط المطبوعات عند فتح أي صفحة تُطبع */
export function usePrinting(): boolean {
  useEffect(() => void loadPrintFonts(), [])
  return useSyncExternalStore(subscribe, () => printing, () => false)
}

/** يطبع الصفحة بعد رسم محتوى الطباعة */
export function printPage() {
  install()
  flushSync(() => set(true))
  if (fontsReady || typeof document === 'undefined' || !document.fonts) return window.print()
  // اتصال بطيء ولم يصل خط المطبوعات بعد: يُنتظر ثانيتين على الأكثر
  void Promise.race([loadPrintFonts(), new Promise((r) => setTimeout(r, 2000))]).then(() => window.print())
}
