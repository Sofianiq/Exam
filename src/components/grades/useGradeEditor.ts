import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { backend, isNetworkError } from '../../data'
import { componentsOf, computeRow, R2_OF, type RowResult } from '../../lib/calc'
import { INPUT_KEYS, TEACHER_KEYS } from '../../lib/coursework'
import { parseGradeInput } from '../../lib/parse'
import type { Grade, GradeComponent, GradeRowInput, GradeValues, R2Component, Settings, SpecialCode, Student, Subject } from '../../lib/types'
import { readDrafts, reconcile, writeDrafts, type StoredDrafts, type StoredRow } from './localDrafts'

export interface DraftRow {
  cw_theory: string
  cw_practical: string
  final_practical: string
  final_theory: string
  special: SpecialCode | ''
  note: string
  r2_final_practical: string
  r2_final_theory: string
  r2_special: SpecialCode | ''
  /** قيم للقراءة فقط (درجات القرار والدرجة المثبتة) تحددها الإدارة أو ترحيل النظام السابق */
  decision: number | null
  r2_decision: number | null
  final_override: number | null
  /** مستوفٍ للمادة من هذه السنة السابقة: لا تُدخل له فيها درجة (CLAUDE.md القسم 3-هـ) */
  kept_year: string | null
}

export interface ParsedRow {
  values: GradeValues
  errors: Partial<Record<GradeComponent | R2Component, string>>
  result: RowResult
}

const EMPTY: DraftRow = {
  cw_theory: '',
  cw_practical: '',
  final_practical: '',
  final_theory: '',
  special: '',
  note: '',
  r2_final_practical: '',
  r2_final_theory: '',
  r2_special: '',
  decision: null,
  r2_decision: null,
  final_override: null,
  kept_year: null,
}
const str = (n: number | null | undefined) => (n == null ? '' : String(n))

export const toDraft = (g?: Grade): DraftRow =>
  g
    ? {
        cw_theory: str(g.cw_theory),
        cw_practical: str(g.cw_practical),
        final_practical: str(g.final_practical),
        final_theory: str(g.final_theory),
        special: g.special ?? '',
        note: g.note ?? '',
        r2_final_practical: str(g.r2_final_practical),
        r2_final_theory: str(g.r2_final_theory),
        r2_special: g.r2_special ?? '',
        decision: g.decision ?? null,
        r2_decision: g.r2_decision ?? null,
        final_override: g.final_override ?? null,
        kept_year: g.kept_year ?? null,
      }
    : { ...EMPTY }

const sameDraft = (a: DraftRow, b: DraftRow) => (Object.keys(b) as (keyof DraftRow)[]).every((k) => a[k] === b[k])

export function parseDraft(subject: Subject, d: DraftRow, settings: Settings): ParsedRow {
  const values: GradeValues = {
    cw_theory: null,
    cw_practical: null,
    final_practical: null,
    final_theory: null,
    special: d.special || null,
    note: d.note.trim() || null,
    r2_final_practical: null,
    r2_final_theory: null,
    r2_special: d.r2_special || null,
    decision: d.decision,
    r2_decision: d.r2_decision,
    final_override: d.final_override,
    kept_year: d.kept_year,
  }
  const errors: ParsedRow['errors'] = {}
  for (const c of componentsOf(subject)) {
    const r = parseGradeInput(d[c.key], c.max)
    if (r.kind === 'number') values[c.key] = r.value
    else if (r.kind === 'special') values.special = values.special ?? r.code
    else if (r.kind === 'error') errors[c.key] = r.message
    // الدور الثاني لمكونات الامتحان النهائي فقط
    const k2 = R2_OF[c.key]
    if (k2) {
      const r2 = parseGradeInput(d[k2] ?? '', c.max)
      if (r2.kind === 'number') values[k2] = r2.value
      else if (r2.kind === 'special') values.r2_special = values.r2_special ?? r2.code
      else if (r2.kind === 'error') errors[k2] = r2.message
    }
  }
  return { values, errors, result: computeRow(subject, values, settings) }
}

interface Options {
  subject: Subject | undefined
  students: Student[] | undefined
  grades: Grade[] | undefined
  settings: Settings
  reason: string | null
  /** ما حُفظ فعلاً (حقول كل طالب المُرسلة) ووقته */
  onSaved: (rows: GradeRowInput[], at: string) => void
  /** قائمة التدريسي: يُحفظ السعي والحالة الخاصة والملاحظة وحدها */
  courseworkOnly?: boolean
  /** مفتاح حفظ التعديلات غير المرسلة على هذا الجهاز (مستخدم + مادة) */
  storageKey?: string
}

/** تعديلات من جلسة سابقة لم تصل إلى الخادم، بعد مقارنتها بما على الخادم الآن */
export interface RecoverableDrafts {
  at: string
  /** عدد الطلبة الذين يمكن استعادة تعديلاتهم بأمان */
  count: number
  /** خلايا عدّلها غيره بعد ذلك فلا تُستعاد: ما كتبه المستخدم وما هو مسجل الآن */
  conflicts: { studentId: string; field: keyof DraftRow; mine: string; current: string }[]
}

/** مواعيد إعادة محاولة الحفظ تلقائياً عند ضعف الاتصال (ثوانٍ) */
const RETRY_SECONDS = [4, 8, 15, 30]

export function useGradeEditor({ subject, students, grades, settings, reason, onSaved, courseworkOnly = false, storageKey }: Options) {
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({})
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  // تعديلات جلسة سابقة على هذا الجهاز: تبقى مخزونة حتى يستعيدها المستخدم أو يتجاهلها
  const [previous, setPrevious] = useState<StoredDrafts | null>(() => (storageKey ? readDrafts(storageKey) : null))
  const previousRef = useRef(previous)
  previousRef.current = previous
  const dirty = useRef(new Map<string, number>())
  // الصف كما كان قبل أول تعديل لم يُحفظ: يُرسل عند الحفظ ما تغيّر عنه فقط، فلا يمحو ما أدخله غيره في الحقول الأخرى
  const base = useRef(new Map<string, DraftRow>())
  const version = useRef(0)
  const [dirtyCount, setDirtyCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inflight = useRef<Promise<boolean> | null>(null)
  /** عدد مرات فشل الحفظ المتتالية بسبب الاتصال (لإعادة المحاولة تلقائياً) */
  const failures = useRef(0)

  // نسخة على الجهاز من كل صف لم يُحفظ، تُكتب مرة واحدة بعد كل دفعة تعديلات (اللصق يعدّل عشرات الصفوف معاً)
  const persistQueued = useRef(false)
  const persist = useCallback(() => {
    if (!storageKey || persistQueued.current) return
    persistQueued.current = true
    queueMicrotask(() => {
      persistQueued.current = false
      const rows: Record<string, StoredRow> = { ...(previousRef.current?.rows ?? {}) }
      for (const id of dirty.current.keys()) {
        const draft = draftsRef.current[id]
        const before = base.current.get(id)
        if (draft && before) rows[id] = { base: before, draft }
      }
      writeDrafts(storageKey, rows)
    })
  }, [storageKey])

  // دمج بيانات الخادم مع الصفوف غير المعدّلة محلياً فقط
  useEffect(() => {
    if (!grades || !students) return
    const gmap = new Map(grades.map((g) => [g.student_id, g]))
    setDrafts((prev) => {
      const next: Record<string, DraftRow> = {}
      for (const st of students) {
        const cur = prev[st.id]
        if (dirty.current.has(st.id) && cur) {
          next[st.id] = cur
          continue
        }
        const fresh = toDraft(gmap.get(st.id))
        // نفس المرجع إذا لم تتغير القيم حتى لا يُعاد رسم الصف بعد كل حفظ تلقائي
        next[st.id] = cur && sameDraft(cur, fresh) ? cur : fresh
      }
      return next
    })
    const latest = grades.reduce<string | null>((m, g) => (!m || g.updated_at > m ? g.updated_at : m), null)
    setLastSaved((cur) => (cur && latest && cur > latest ? cur : latest))
  }, [grades, students])

  // يُعاد تحليل الصف المعدَّل فقط (ذاكرة لكل مسودة)، فتبقى نتائج بقية الصفوف بنفس المرجع ولا تُعاد رسمها
  const parseCache = useRef<{ subject?: Subject; settings?: Settings; map: WeakMap<DraftRow, ParsedRow> }>({ map: new WeakMap() })
  const parseRow = useCallback(
    (d: DraftRow): ParsedRow => {
      const cache = parseCache.current
      if (cache.subject !== subject || cache.settings !== settings) {
        cache.subject = subject
        cache.settings = settings
        cache.map = new WeakMap()
      }
      let p = cache.map.get(d)
      if (!p) {
        p = parseDraft(subject!, d, settings)
        cache.map.set(d, p)
      }
      return p
    },
    [subject, settings],
  )
  const parsed = useMemo(() => {
    const out: Record<string, ParsedRow> = {}
    if (!subject) return out
    for (const [id, d] of Object.entries(drafts)) out[id] = parseRow(d)
    return out
  }, [drafts, subject, parseRow])
  const parsedRef = useRef(parsed)
  parsedRef.current = parsed

  const schedule = useCallback((ms = 1200) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void saveRef.current()
    }, ms)
  }, [])

  const save = useCallback(async (): Promise<boolean> => {
    if (!subject) return true
    if (inflight.current) await inflight.current
    const snapshot = new Map(dirty.current)
    const keys = courseworkOnly ? TEACHER_KEYS : INPUT_KEYS
    const rows: GradeRowInput[] = []
    const sent = new Map<string, DraftRow>()
    let unchanged = 0
    for (const id of snapshot.keys()) {
      const p = parsedRef.current[id]
      if (!p || Object.keys(p.errors).length) continue
      // الحقول التي غيّرها المستخدم فقط (مقارنة بالصف قبل تعديله)
      const before = base.current.get(id)
      const bv = before ? parseRow(before).values : null
      const row: GradeRowInput = { student_id: id }
      for (const k of keys) if (!bv || (bv[k] ?? null) !== (p.values[k] ?? null)) (row as Record<string, unknown>)[k] = p.values[k] ?? null
      sent.set(id, draftsRef.current[id])
      if (Object.keys(row).length === 1) {
        // أُعيدت القيم كما كانت: لا شيء يُحفظ
        dirty.current.delete(id)
        base.current.delete(id)
        unchanged++
        continue
      }
      rows.push(row)
    }
    if (unchanged) {
      setDirtyCount(dirty.current.size)
      persist()
    }
    if (rows.length === 0) return dirty.current.size === 0
    setSaving(true)
    const run = (async () => {
      try {
        const at = await backend.saveGrades(subject.id, rows, reason)
        for (const r of rows) {
          if (dirty.current.get(r.student_id) === snapshot.get(r.student_id)) {
            dirty.current.delete(r.student_id)
            base.current.delete(r.student_id)
          } else {
            // عُدّل الصف أثناء الحفظ: ما حُفظ الآن هو الأساس للتعديل التالي
            base.current.set(r.student_id, sent.get(r.student_id)!)
          }
        }
        failures.current = 0
        setDirtyCount(dirty.current.size)
        setLastSaved(at)
        setSaveError(null)
        persist()
        onSaved(rows, at)
        return true
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : 'تعذر الحفظ')
        // انقطاع مؤقت: يُعاد الحفظ تلقائياً دون انتظار المستخدم (أما رفض الخادم فيحتاج تصحيحاً)
        if (isNetworkError(e)) schedule(RETRY_SECONDS[Math.min(failures.current++, RETRY_SECONDS.length - 1)] * 1000)
        return false
      } finally {
        setSaving(false)
        inflight.current = null
      }
    })()
    inflight.current = run
    return run
  }, [subject, reason, onSaved, courseworkOnly, parseRow, persist, schedule])

  const saveRef = useRef(save)
  saveRef.current = save

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const update = useCallback(
    (studentId: string, patch: Partial<DraftRow>) => {
      const cur = draftsRef.current[studentId] ?? EMPTY
      if (!dirty.current.has(studentId)) base.current.set(studentId, cur)
      // المرجع يُحدَّث فوراً: الحفظ على الجهاز يحتاج آخر قيمة قبل إعادة الرسم
      draftsRef.current = { ...draftsRef.current, [studentId]: { ...cur, ...patch } }
      setDrafts((prev) => ({ ...prev, [studentId]: { ...(prev[studentId] ?? EMPTY), ...patch } }))
      dirty.current.set(studentId, ++version.current)
      setDirtyCount(dirty.current.size)
      setSaveError(null)
      persist()
      schedule()
    },
    [schedule, persist],
  )

  // ما يمكن استعادته من جلسة سابقة: يُقارن بما على الخادم الآن فلا يُمحى تعديل أحدث أدخله غيره
  const recovery = useMemo(() => {
    if (!previous || !grades || !students) return null
    const gmap = new Map(grades.map((g) => [g.student_id, g]))
    const known = new Set(students.map((st) => st.id))
    const patches: [string, Partial<DraftRow>][] = []
    const conflicts: RecoverableDrafts['conflicts'] = []
    for (const [id, row] of Object.entries(previous.rows)) {
      // ومن صار مستوفياً للمادة بعدها لا تُستعاد له درجة فيها
      if (!known.has(id) || gmap.get(id)?.kept_year) continue
      const server = toDraft(gmap.get(id))
      const r = reconcile(row, server)
      for (const field of r.conflicts) conflicts.push({ studentId: id, field, mine: row.draft[field], current: server[field] })
      if (Object.keys(r.patch).length) patches.push([id, r.patch])
    }
    return { patches, info: { at: previous.at, count: patches.length, conflicts } satisfies RecoverableDrafts }
  }, [previous, grades, students])

  const forgetPrevious = useCallback(() => {
    previousRef.current = null
    setPrevious(null)
    persist()
  }, [persist])

  // لا شيء يستحق الاستعادة (حُفظ كله من قبل): يُحذف بصمت
  useEffect(() => {
    if (recovery && recovery.info.count === 0 && recovery.info.conflicts.length === 0) forgetPrevious()
  }, [recovery, forgetPrevious])

  /** يعيد تعديلات الجلسة السابقة إلى الجدول ثم تُحفظ كأي تعديل */
  const restorePrevious = useCallback(() => {
    if (!recovery) return
    for (const [id, patch] of recovery.patches) update(id, patch)
    forgetPrevious()
  }, [recovery, update, forgetPrevious])

  /** يهمل كل ما لم يُحفظ (مغادرة الصفحة دون حفظ) */
  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    dirty.current.clear()
    base.current.clear()
    setDirtyCount(0)
    persist()
  }, [persist])

  /** يحفظ كل التعديلات المعلقة فوراً (قبل الإرسال أو مغادرة الصفحة) */
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (dirty.current.size === 0) return true
    return saveRef.current()
  }, [])

  const invalidCount = useMemo(
    () => [...dirty.current.keys()].filter((id) => parsed[id] && Object.keys(parsed[id].errors).length > 0).length,
    [parsed, dirtyCount],
  )

  // للعرض فقط: الطلبة الذين عُدّلت درجاتهم ولم تُحفظ بعد (يُعاد حسابها مع كل تعديل أو حفظ)
  const dirtyIds = useMemo<ReadonlySet<string>>(
    () => new Set(dirty.current.keys()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drafts, dirtyCount],
  )

  return {
    drafts,
    parsed,
    update,
    save,
    flush,
    discard,
    dirtyCount,
    invalidCount,
    saving,
    lastSaved,
    saveError,
    dirtyIds,
    recoverable: recovery && (recovery.info.count > 0 || recovery.info.conflicts.length > 0) ? recovery.info : null,
    restorePrevious,
    forgetPrevious,
  }
}
