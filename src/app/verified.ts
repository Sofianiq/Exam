// ما تعرضه صفحة التحقق العامة: نص الورقة المطبوعة نفسه (slipModel)، فتصح مقارنتها بها كلمةً بكلمة
import { SEALED_STATUSES, resultTitle, slipModel, slipNotes, type ResultScope, type SlipModel, type SlipRow } from '../components/ResultSlip'
import { TERM_LABEL } from '../lib/labels'
import type { Term, VerifiedResult } from '../lib/types'
import { buildVerifiedReport } from './results'

export interface VerifiedRow extends SlipRow {
  /** بلا نتيجة معتمدة بعد: لم تُعتمد قائمتها، أو لم تُدخل درجة الطالب فيها */
  open: boolean
}

export interface VerifiedTerm {
  term: Term
  rows: VerifiedRow[]
  /** نتيجة الفصل كما في ورقته؛ null للمنسحب والمؤجل، فلهما حالة قيد لا نتيجة */
  result: SlipModel | null
}

export interface VerifiedView {
  /** نطاق النتيجة التي في أعلى الصفحة: السنة (0) أو فصل */
  scope: ResultScope
  /** ما تُسمى به: «النتيجة النهائية»، «نتيجة الفصل الأول»، «حالة الطالب»… */
  title: string
  head: SlipModel
  /** ملاحظات الورقة لنتيجة محسومة */
  notes: string[]
  terms: VerifiedTerm[]
  /** عدد المواد التي بلا نتيجة معتمدة بعد */
  open: number
  total: number
  /** الختم لنتيجة محسومة اعتُمدت كل موادها، ولا يُختم المنسحب والمؤجل كما في الورقة */
  sealed: boolean
}

const settled = (m: SlipModel) => SEALED_STATUSES.has(m.status)

export function verifiedView(v: VerifiedResult): VerifiedView {
  const report = buildVerifiedReport(v)
  const annual = slipModel(v.student, report, 0)
  const inactive = annual.status === 'withdrawn' || annual.status === 'postponed'
  const models = report.sections.map((s) => slipModel(v.student, report, s.term))
  // السنوية متى حُسمت لأنها المعتمدة (CLAUDE.md القسم 4)؛ وإلا فالفصل الذي حُسمت نتيجته، وورقته هي التي في يد الطالب
  const decided = settled(annual) ? undefined : models.find(settled)
  const head = decided ?? annual
  const scope: ResultScope = decided ? decided.sections[0].term : 0
  const terms = report.sections.map<VerifiedTerm>((s, i) => ({
    term: s.term,
    // المادة بحكم النتيجة التي في الأعلى: لا تُوصف «محملة» لمن رسب في السنة
    rows: (scope === 0 ? annual.sections[i] : models[i].sections[0]).rows.map((r, j) => ({ ...r, open: s.items[j].result.finalPassed == null })),
    result: inactive ? null : models[i],
  }))
  const rows = terms.flatMap((t) => t.rows)
  const open = rows.filter((r) => r.open).length
  return {
    scope,
    title: scope === 0 ? resultTitle(head.status, 0) : `نتيجة ${TERM_LABEL[scope]}`,
    head,
    notes: settled(head) ? slipNotes(head, scope) : [],
    terms,
    open,
    total: rows.length,
    sealed: open === 0 && settled(head),
  }
}
