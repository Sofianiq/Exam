// الصفحات التي فيها تعديلات لم تُحفظ تسجّل هنا دالة حفظها، ليُستدعى الحفظ قبل تسجيل الخروج
// (اليدوي أو التلقائي بعد الخمول): الخروج ليس انتقالاً بين الصفحات فلا يمر بتنبيه المغادرة.
type Saver = () => Promise<boolean>
const savers = new Set<Saver>()

export function registerSaver(fn: Saver): () => void {
  savers.add(fn)
  return () => savers.delete(fn)
}

/** يحفظ كل المعلَّق. يُعيد false إن بقي شيء لم يُحفظ (أو طال الانتظار) */
export async function savePending(timeoutMs = 6000): Promise<boolean> {
  if (savers.size === 0) return true
  const all = Promise.all([...savers].map((f) => f().catch(() => false))).then((r) => r.every(Boolean))
  return Promise.race([all, new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs))])
}
