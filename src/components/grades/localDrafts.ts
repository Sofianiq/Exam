// تعديلات الدرجات التي لم تصل إلى الخادم بعد تُحفظ على جهاز المستخدم (لكل مستخدم ومادة)،
// فلا تضيع عند انقطاع الإنترنت أو الكهرباء أو انتهاء الجلسة، وتُعرض عليه استعادتها عند فتح القائمة من جديد.
// لا أسماء فيها ولا بيانات دخول: معرّف الطالب وقيم الخلايا المعدّلة فقط، وتُحذف فور نجاح الحفظ.
import type { DraftRow } from './useGradeEditor'

export interface StoredRow {
  /** الصف كما كان على الخادم قبل التعديل */
  base: DraftRow
  /** الصف كما كتبه المستخدم */
  draft: DraftRow
}

export interface StoredDrafts {
  v: 1
  /** وقت آخر كتابة */
  at: string
  rows: Record<string, StoredRow>
}

/** تُهمل التعديلات الأقدم من أسبوع: القائمة تكون قد تغيّرت أو اعتُمدت */
export const DRAFT_MAX_AGE_MS = 7 * 86_400_000

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export const draftKey = (userId: string, subjectId: string) => `exam.unsaved.${userId}.${subjectId}`

export function readDrafts(key: string, now = Date.now(), s: Store | null = store()): StoredDrafts | null {
  try {
    const raw = s?.getItem(key)
    if (!raw) return null
    const d = JSON.parse(raw) as StoredDrafts
    const fresh = d?.v === 1 && !!d.rows && now - new Date(d.at).getTime() < DRAFT_MAX_AGE_MS
    if (!fresh || Object.keys(d.rows).length === 0) {
      s?.removeItem(key)
      return null
    }
    return d
  } catch {
    return null
  }
}

/** يكتب الصفوف غير المحفوظة؛ ولا شيء غير محفوظ ← يحذف المفتاح */
export function writeDrafts(key: string, rows: Record<string, StoredRow>, now = Date.now(), s: Store | null = store()) {
  try {
    if (Object.keys(rows).length === 0) s?.removeItem(key)
    else s?.setItem(key, JSON.stringify({ v: 1, at: new Date(now).toISOString(), rows } satisfies StoredDrafts))
  } catch {
    /* التخزين معطل أو ممتلئ: تبقى التعديلات في الصفحة كما كانت */
  }
}

/** الحقول التي يكتبها المستخدم (لا تشمل درجات القرار والدرجة المثبتة) */
const FIELDS = ['cw_theory', 'cw_practical', 'final_practical', 'final_theory', 'special', 'note', 'r2_final_practical', 'r2_final_theory', 'r2_special'] as const

/**
 * ما الذي يُستعاد من صف مخزون إذا كانت قيمته على الخادم الآن `server`؟
 * - patch: حقول غيّرها المستخدم وما زالت على الخادم كما كانت قبل تعديله ← تُستعاد بأمان
 * - conflicts: حقول غيّرها غيره بعد ذلك إلى قيمة مختلفة ← لا تُستعاد، فلا يُمحى الأحدث بالأقدم
 */
export function reconcile(row: StoredRow, server: DraftRow): { patch: Partial<DraftRow>; conflicts: (typeof FIELDS)[number][] } {
  const patch: Partial<DraftRow> = {}
  const conflicts: (typeof FIELDS)[number][] = []
  for (const f of FIELDS) {
    const mine = row.draft[f]
    if (mine === row.base[f] || mine === server[f]) continue
    if (server[f] === row.base[f]) (patch as Record<string, unknown>)[f] = mine
    else conflicts.push(f)
  }
  return { patch, conflicts }
}

/** نص مختصر لعدد الطلبة: «طالب واحد»، «طالبين»، «3 طلبة»، «11 طالباً» (في محل جر أو نصب) */
export const studentsText = (n: number) => (n === 1 ? 'طالب واحد' : n === 2 ? 'طالبين' : n <= 10 ? `${n} طلبة` : `${n} طالباً`)
