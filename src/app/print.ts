// محتوى الطباعة (النتائج الرسمية، الماستر شيت، سجل الدرجات) ثقيل، فلا يُرسم إلا عند الطباعة فعلاً.
// يُرسم بشكل متزامن في حدث beforeprint (زر الطباعة أو Ctrl+P) ويُزال بعد انتهاء الطباعة.
import { useEffect, useState, useSyncExternalStore } from 'react'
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

/** خطوط وأوزان لا تستعملها الشاشة وتحتاجها المطبوعات: إن لم تُحمَّل مسبقاً خرجت أول ورقة بخط بديل */
const PRINT_FONTS = ['700 12pt "IBM Plex Sans Arabic"', '500 12pt "Markazi Text"', '600 12pt "Markazi Text"', '700 12pt "Markazi Text"']
/** بديل Times New Roman في القوائم الرسمية وقائمة القرار، للأجهزة التي لا تملكه: لا يُنزَّل لغيرها */
const OFFICIAL_FONTS = [...PRINT_FONTS, '400 12pt "Amiri"', '700 12pt "Amiri"']
/** النص يحدد الملفات المطلوبة: العربية والأرقام في ملفين */
const SAMPLE = 'نتيجة 123'
const canLoad = () => typeof document !== 'undefined' && !!document.fonts
const loadPrintFonts = (fonts = PRINT_FONTS) => Promise.all(fonts.map((f) => document.fonts.load(f, SAMPLE))).catch(() => undefined)

/** true أثناء الطباعة فقط. وتُحمَّل خطوط المطبوعات عند فتح أي صفحة تُطبع */
export function usePrinting(): boolean {
  useEffect(() => {
    if (canLoad()) void loadPrintFonts()
  }, [])
  return useSyncExternalStore(subscribe, () => printing, () => false)
}

/** وصلت خطوط المطبوعات؟ الصفحات التي تُقاس لتُقسم تنتظرها، فلا تُقاس بخط بديل ثم تُطبع بغيره (ثلاث ثوانٍ على الأكثر) */
export function usePrintFonts(official = false): boolean {
  const fonts = official ? OFFICIAL_FONTS : PRINT_FONTS
  const [ready, setReady] = useState(() => !canLoad() || fonts.every((f) => document.fonts.check(f, SAMPLE)))
  useEffect(() => {
    if (ready) return
    let on = true
    void Promise.race([loadPrintFonts(fonts), new Promise((r) => setTimeout(r, 3000))]).then(() => on && setReady(true))
    return () => {
      on = false
    }
  }, [ready, fonts])
  return ready
}

/** يطبع الصفحة بعد رسم محتوى الطباعة */
export function printPage() {
  install()
  flushSync(() => set(true))
  if (!canLoad() || PRINT_FONTS.every((f) => document.fonts.check(f, SAMPLE))) return window.print()
  // اتصال بطيء ولم يصل خط المطبوعات بعد: يُنتظر ثانيتين على الأكثر
  void Promise.race([loadPrintFonts(), new Promise((r) => setTimeout(r, 2000))]).then(() => window.print())
}
