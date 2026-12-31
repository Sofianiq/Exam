// تصدير ملفات Excel بنفس تنسيق سجلات الدرجات المعتمدة في الكلية (يُحمَّل عند الطلب فقط)
import type * as ExcelJS from 'exceljs'
import type { ClassResults } from '../app/results'
import { componentsOf, type RowResult, type SheetStats } from './calc'
import { CARRIED_LEGEND } from './carried'
import { KEPT_LEGEND, keptNote } from './kept'
import { courseworkComponents, courseworkSum, type CourseworkStats } from './coursework'
import { fmtPct } from './format'
import { SHIFT_LONG, SPECIAL_LABEL, TERM_LABEL, stageShort } from './labels'
import type { GradeValues, Settings, Student, Subject } from './types'

const GREEN = 'FF0B5A3A'
const LIGHT = 'FFE7F0EA'
const GOLD = 'FFF6EDD8'
const thin = { style: 'thin' as const, color: { argb: 'FF888888' } }
const box = { top: thin, left: thin, bottom: thin, right: thin }

export async function newWorkbook(): Promise<ExcelJS.Workbook> {
  const mod = await import('exceljs')
  const Excel = (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS)
  const wb = new Excel.Workbook()
  wb.creator = 'نظام اللجنة الامتحانية'
  wb.created = new Date()
  return wb
}

export async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.replace(/[\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '-')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const safeSheetName = (name: string, used: Set<string>) => {
  let base = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'ورقة'
  let n = base
  let i = 2
  while (used.has(n)) n = `${base.slice(0, 25)} ${i++}`
  used.add(n)
  base = n
  return base
}

function newSheet(wb: ExcelJS.Workbook, name: string, landscape = false) {
  return wb.addWorksheet(name, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 7 }],
    pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  })
}

function titleRow(ws: ExcelJS.Worksheet, row: number, cols: number, text: string, size = 13, fill = GREEN, color = 'FFFFFFFF') {
  ws.mergeCells(row, 1, row, cols)
  const c = ws.getCell(row, 1)
  c.value = text
  c.font = { bold: true, size, color: { argb: color } }
  c.alignment = { readingOrder: 'rtl', horizontal: 'center', vertical: 'middle' }
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
  ws.getRow(row).height = size + 9
}

function infoRow(ws: ExcelJS.Worksheet, row: number, cols: number, pairs: [string, string][]) {
  const per = Math.max(2, Math.floor(cols / pairs.length))
  pairs.forEach(([k, v], i) => {
    const start = 1 + i * per
    const end = i === pairs.length - 1 ? cols : start + per - 1
    ws.mergeCells(row, start, row, end)
    const c = ws.getCell(row, start)
    c.value = `${k}: ${v}`
    c.font = { bold: true, size: 11 }
    c.alignment = { readingOrder: 'rtl', horizontal: 'center', vertical: 'middle' }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD } }
  })
  ws.getRow(row).height = 20
}

function headerCell(c: ExcelJS.Cell, text: string) {
  c.value = text
  c.font = { bold: true, size: 10.5, color: { argb: 'FFFFFFFF' } }
  c.alignment = { readingOrder: 'rtl', horizontal: 'center', vertical: 'middle', wrapText: true }
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }
  c.border = box
}

function bodyCell(c: ExcelJS.Cell, v: ExcelJS.CellValue, opts: { bold?: boolean; red?: boolean; left?: boolean; zebra?: boolean } = {}) {
  c.value = v
  c.font = { bold: opts.bold, size: 11, color: opts.red ? { argb: 'FFB42318' } : undefined }
  c.alignment = { readingOrder: 'rtl', horizontal: opts.left ? 'right' : 'center', vertical: 'middle' }
  c.border = box
  if (opts.zebra) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F7F4' } }
}

function signatures(ws: ExcelJS.Worksheet, row: number, cols: number, labels: string[]) {
  const per = Math.floor(cols / labels.length)
  labels.forEach((l, i) => {
    const start = 1 + i * per
    const end = i === labels.length - 1 ? cols : start + per - 1
    ws.mergeCells(row, start, row, end)
    const c = ws.getCell(row, start)
    c.value = l
    c.font = { bold: true, size: 11 }
    c.alignment = { readingOrder: 'rtl', horizontal: 'center' }
    ws.mergeCells(row + 2, start, row + 2, end)
    const s = ws.getCell(row + 2, start)
    s.value = '..............................'
    s.alignment = { readingOrder: 'rtl', horizontal: 'center' }
  })
}

export interface SubjectExport {
  settings: Settings
  deptName: string
  yearLabel: string
  subject: Subject
  teachers: string
  students: Student[]
  rows: Record<string, { values: GradeValues; result: RowResult }>
  stats: SheetStats
}

function writeSubjectSheet(ws: ExcelJS.Worksheet, e: SubjectExport) {
  const { subject: s } = e
  const comps = componentsOf(s)
  const cw = comps.filter((c) => c.group === 'coursework')
  const fin = comps.filter((c) => c.group === 'final')
  const cwSum = cw.length > 1
  const finSum = fin.length > 1
  const hasR2 = e.students.some((st) => {
    const r = e.rows[st.id]?.result
    return !!r && r.needsR2 && r.r2Complete
  })
  const cols = 2 + cw.length + (cwSum ? 1 : 0) + fin.length + (finSum ? 1 : 0) + (hasR2 ? 2 : 0) + 3
  ws.columns = [{ width: 5 }, { width: 34 }, ...Array.from({ length: cols - 3 }, () => ({ width: 11 })), { width: 22 }]

  titleRow(ws, 1, cols, `${e.settings.university_name} — ${e.settings.college_name}`)
  titleRow(ws, 2, cols, `قسم ${e.deptName}`, 12, LIGHT, GREEN)
  titleRow(ws, 3, cols, `اسم المادة: ${s.name}`, 12, LIGHT, 'FF000000')
  infoRow(ws, 4, cols, [
    ['التدريسي', e.teachers || '—'],
    ['العام الدراسي', e.yearLabel],
    ['المرحلة', stageShort(s.stage)],
  ])
  infoRow(ws, 5, cols, [
    ['نوع الدراسة', SHIFT_LONG[s.shift]],
    ['الفصل', TERM_LABEL[s.term]],
    ['عدد الطلبة', String(e.students.length)],
  ])

  // ترويسة من صفين
  ws.mergeCells(6, 1, 7, 1)
  headerCell(ws.getCell(6, 1), 'ت')
  ws.mergeCells(6, 2, 7, 2)
  headerCell(ws.getCell(6, 2), 'اسم الطالب')
  let col = 3
  const group = (label: string, list: typeof comps, sum: boolean, sumMax: number) => {
    const span = list.length + (sum ? 1 : 0)
    if (span === 0) return
    if (span > 1) ws.mergeCells(6, col, 6, col + span - 1)
    headerCell(ws.getCell(6, col), label)
    list.forEach((c) => headerCell(ws.getCell(7, col++), `${list.length > 1 ? c.label : 'الدرجة'}\n(${c.max})`))
    if (sum) headerCell(ws.getCell(7, col++), `المجموع\n(${sumMax})`)
  }
  group(`السعي الفصلي (${s.coursework_max}%)`, cw, cwSum, s.coursework_max)
  group(`الامتحان النهائي (${100 - s.coursework_max}%)`, fin, finSum, 100 - s.coursework_max)
  if (hasR2) {
    ws.mergeCells(6, col, 6, col + 1)
    headerCell(ws.getCell(6, col), 'الدور الثاني')
    headerCell(ws.getCell(7, col++), `النهائي\n(${100 - s.coursework_max})`)
    headerCell(ws.getCell(7, col++), 'المجموع\n(100)')
  }
  for (const t of ['الدرجة النهائية (100)', 'التقدير', 'ملاحظات']) {
    ws.mergeCells(6, col, 7, col)
    headerCell(ws.getCell(6, col++), t)
  }
  ws.getRow(6).height = 22
  ws.getRow(7).height = 32

  e.students.forEach((st, i) => {
    const r = 8 + i
    const row = e.rows[st.id]
    const v = row?.values
    const res = row?.result
    const zebra = i % 2 === 1
    const fail = res?.finalTotal != null && res.finalPassed === false
    let c = 1
    bodyCell(ws.getCell(r, c++), i + 1, { zebra })
    bodyCell(ws.getCell(r, c++), st.full_name, { left: true, zebra })
    cw.forEach((k) => bodyCell(ws.getCell(r, c++), v?.[k.key] ?? null, { zebra }))
    if (cwSum) bodyCell(ws.getCell(r, c++), res?.coursework ?? null, { bold: true, zebra })
    fin.forEach((k) => bodyCell(ws.getCell(r, c++), v?.[k.key] ?? null, { zebra }))
    if (finSum) bodyCell(ws.getCell(r, c++), res?.finalSum ?? null, { bold: true, zebra })
    if (hasR2) {
      const show = !!res?.needsR2 && res.r2Complete
      bodyCell(ws.getCell(r, c++), show ? (res!.r2Special ? SPECIAL_LABEL[res!.r2Special] : res!.r2FinalSum) : null, { zebra })
      bodyCell(ws.getCell(r, c++), show ? res!.r2Total : null, { bold: true, zebra })
    }
    bodyCell(ws.getCell(r, c++), res?.finalSpecial ? SPECIAL_LABEL[res.finalSpecial] : res?.finalTotal ?? null, { bold: true, red: fail, zebra })
    bodyCell(ws.getCell(r, c++), res?.finalLabel ?? '', { red: fail, zebra })
    bodyCell(ws.getCell(r, c++), [st.status !== 'active' ? (st.status === 'withdrawn' ? 'منسحب' : 'مؤجل') : '', res ? keptNote(res) : '', v?.note ?? ''].filter(Boolean).join(' — '), { left: true, zebra })
  })

  let r = 8 + e.students.length + 1
  titleRow(ws, r++, cols, 'إحصائيات المادة', 11, LIGHT, GREEN)
  const st = e.stats
  const pairs: [string, string | number][] = [
    ['عدد الطلبة', st.count],
    ['الناجحون', st.pass],
    ['الراسبون', st.fail],
    ['حالات خاصة', st.special],
    ['أعلى درجة', st.max ?? '—'],
    ['أدنى درجة', st.min ?? '—'],
    ['المعدل العام', st.avg ?? '—'],
    ['نسبة النجاح', fmtPct(st.passRate)],
  ]
  for (let i = 0; i < pairs.length; i += 2) {
    infoRow(ws, r++, cols, [pairs[i], pairs[i + 1]].filter(Boolean).map(([k, v]) => [k, String(v)]))
  }
  signatures(ws, r + 1, cols, ['توقيع التدريسي', 'رئيس القسم', 'رئيس اللجنة الامتحانية'])
}

export async function exportSubjectXlsx(e: SubjectExport) {
  const wb = await newWorkbook()
  const ws = newSheet(wb, safeSheetName(e.subject.name, new Set()))
  writeSubjectSheet(ws, e)
  await downloadWorkbook(wb, `درجات ${e.subject.name} - ${e.deptName} - ${e.yearLabel}.xlsx`)
}

export interface CourseworkExport {
  settings: Settings
  deptName: string
  yearLabel: string
  subject: Subject
  teachers: string
  students: Student[]
  values: Record<string, Partial<GradeValues> | undefined>
  stats: CourseworkStats
}

/** قائمة السعي في Excel (للتدريسي): درجات السعي ومجموعها فقط */
export async function exportCourseworkXlsx(e: CourseworkExport) {
  const wb = await newWorkbook()
  const ws = newSheet(wb, safeSheetName(e.subject.name, new Set()))
  const s = e.subject
  const cw = courseworkComponents(s)
  const split = cw.length > 1
  const cols = 2 + cw.length + (split ? 1 : 0) + 1
  ws.columns = [{ width: 5 }, { width: 34 }, ...Array.from({ length: cols - 3 }, () => ({ width: 13 })), { width: 22 }]

  titleRow(ws, 1, cols, `${e.settings.university_name} — ${e.settings.college_name}`)
  titleRow(ws, 2, cols, `قسم ${e.deptName}`, 12, LIGHT, GREEN)
  titleRow(ws, 3, cols, `قائمة السعي الفصلي لمادة: ${s.name}`, 12, LIGHT, 'FF000000')
  infoRow(ws, 4, cols, [
    ['التدريسي', e.teachers || '—'],
    ['العام الدراسي', e.yearLabel],
  ])
  infoRow(ws, 5, cols, [
    ['المرحلة', `${stageShort(s.stage)} — ${SHIFT_LONG[s.shift]}`],
    ['الفصل', TERM_LABEL[s.term]],
  ])
  ws.mergeCells(6, 1, 7, 1)
  headerCell(ws.getCell(6, 1), 'ت')
  ws.mergeCells(6, 2, 7, 2)
  headerCell(ws.getCell(6, 2), 'اسم الطالب')
  let col = 3
  if (split) {
    ws.mergeCells(6, col, 6, col + cw.length)
    headerCell(ws.getCell(6, col), `السعي الفصلي (${s.coursework_max}%)`)
    cw.forEach((c) => headerCell(ws.getCell(7, col++), `${c.label}\n(${c.max})`))
    headerCell(ws.getCell(7, col++), `المجموع\n(${s.coursework_max})`)
  } else {
    ws.mergeCells(6, col, 7, col)
    headerCell(ws.getCell(6, col++), `السعي الفصلي\n(${s.coursework_max})`)
  }
  ws.mergeCells(6, col, 7, col)
  headerCell(ws.getCell(6, col), 'ملاحظات')
  ws.getRow(6).height = 22
  ws.getRow(7).height = 32

  e.students.forEach((st, i) => {
    const r = 8 + i
    const v = e.values[st.id]
    const zebra = i % 2 === 1
    let c = 1
    bodyCell(ws.getCell(r, c++), i + 1, { zebra })
    bodyCell(ws.getCell(r, c++), st.full_name, { left: true, zebra })
    if (split) cw.forEach((k) => bodyCell(ws.getCell(r, c++), v?.[k.key] ?? null, { zebra }))
    bodyCell(ws.getCell(r, c++), courseworkSum(s, v), { bold: true, zebra })
    const notes = [st.status !== 'active' ? (st.status === 'withdrawn' ? 'منسحب' : 'مؤجل') : '', keptNote({ kept: v?.kept_year ?? undefined }), v?.special ? SPECIAL_LABEL[v.special] : '', v?.note ?? '']
    bodyCell(ws.getCell(r, c++), notes.filter(Boolean).join(' — '), { left: true, zebra })
  })

  let r = 8 + e.students.length + 1
  titleRow(ws, r++, cols, 'إحصائيات السعي', 11, LIGHT, GREEN)
  infoRow(ws, r++, cols, [
    ['عدد الطلبة', String(e.stats.count)],
    ['أُدخل سعيهم', String(e.stats.complete)],
  ])
  infoRow(ws, r++, cols, [
    ['أعلى / أدنى', e.stats.max == null ? '—' : `${e.stats.max} / ${e.stats.min}`],
    ['معدل السعي', e.stats.avg == null ? '—' : String(e.stats.avg)],
  ])
  signatures(ws, r + 1, cols, ['توقيع التدريسي', 'رئيس القسم'])
  await downloadWorkbook(wb, `سعي ${s.name} - ${e.deptName} - ${e.yearLabel}.xlsx`)
}

export interface MasterExport {
  settings: Settings
  deptName: string
  yearLabel: string
  stage: number
  shift: Student['shift']
  termLabel: string
  /** عرض مختصر (الدرجة النهائية فقط لكل مادة) — للنتيجة السنوية */
  compact: boolean
  data: ClassResults
  subjectSheets?: SubjectExport[]
}

// ألوان الورقة المطبوعة نفسها (src/components/master-print.css)
const MS_FILL = {
  green: 'FF0C4A34',
  subjA: 'FFE2EDE6',
  subjB: 'FFF1EADB',
  head: 'FFEEF1EE',
  r1: 'FFF4F6F4',
  r2Head: 'FFDCE9F5',
  r2: 'FFEAF2FA',
  finalHead: 'FFF8EDC9',
  final: 'FFFDF8E6',
  carried: 'FFF9D8BD',
  updated: 'FFD9EBCF',
  kept: 'FFECECEA',
  fail: 'FFFBE3E0',
  zebra: 'FFF7F9F7',
  sum: 'FFEFF2EF',
  avg: 'FFF5EBCD',
}
const MS_RED = 'FFB3201C'
const MS_STRIKE = 'FFD0102B'
const MS_UNDERLINE = 'FFEE9A9F'
const solid = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })

function msHead(c: ExcelJS.Cell, text: string, fill: string, opts: { rotate?: boolean; size?: number } = {}) {
  c.value = text
  c.font = { bold: true, size: opts.size ?? 10, color: { argb: 'FF000000' } }
  c.alignment = { readingOrder: 'rtl', horizontal: 'center', vertical: 'middle', wrapText: true, textRotation: opts.rotate ? 90 : undefined }
  c.fill = solid(fill)
  c.border = box
}

/**
 * الماستر شيت في Excel بترتيب سجل درجات برنامج اللجنة، وبقياسات الورقة المطبوعة نفسها (masterPages.ts):
 * A3 أفقي، وفاصل صفحة بعد كل عشرة طلبة، وتتكرر العناوين في كل صفحة. كل الدرجات أرقام تُجمع:
 * الدرجة قبل القرار في عمود ملاصق بمربع يقطعه خط أحمر مائل، والعلامات (د2، ت) بتنسيق الرقم لا نصاً، والتفسير ملاحظة على الخلية.
 */
export async function exportMasterXlsx(e: MasterExport) {
  const wb = await buildMasterWorkbook(e)
  await downloadWorkbook(wb, `الماستر شيت - ${e.deptName} - المرحلة ${stageShort(e.stage)} - ${SHIFT_LONG[e.shift]} - ${e.termLabel} - ${e.yearLabel}.xlsx`)
}

const MM_PT = 72 / 25.4
/** عرض العمود في Excel من المليمتر: وحدته عرض رقم من الخط الافتراضي (7 بكسل)، والحشو داخل فيه */
const colWidth = (mm: number) => Math.round(((mm * 96) / 25.4 / 7) * 100) / 100
/** السنة داخل نص عربي: علامتا اتجاه تبقيانها «2026-2027» في كل إصدارات Excel */
const ltrYear = (label: string) => `\u200e${label.replace(/[\u2066-\u2069\s]/g, '')}\u200e`

export async function buildMasterWorkbook(e: MasterExport): Promise<ExcelJS.Workbook> {
  const { masterCell, masterGroups, masterTotals, groupUnits, TOTALS_CAPTION } = await import('../app/masterLayout')
  const { MS_HEIGHT, MS_PAGE_ROWS, msLayout } = await import('../app/masterPages')
  const wb = await newWorkbook()
  const used = new Set<string>()
  const HEAD = 5
  const FIRST_ROW = HEAD + 4
  const ws = wb.addWorksheet(safeSheetName('الماستر شيت', used), {
    views: [{ rightToLeft: true, state: 'frozen', xSplit: 2, ySplit: FIRST_ROW - 1 }],
    pageSetup: {
      paperSize: 8 as unknown as ExcelJS.PaperSize, // A3 (غير معرّف في أنواع المكتبة)
      orientation: 'landscape',
      // نسبة ثابتة لا «ملاءمة»: مع الملاءمة يتجاهل Excel فواصل الصفحات اليدوية. ودون 100 لاختلاف قياس الأعمدة بين البرامج والطابعات
      scale: 90,
      horizontalCentered: true,
      printTitlesRow: `1:${FIRST_ROW - 1}`,
      margins: { left: 0.2, right: 0.2, top: 0.3, bottom: 0.4, header: 0.1, footer: 0.15 },
    },
    headerFooter: { oddFooter: '&C&P / &N' },
  })
  const { subjects, rows, subjectStats } = e.data
  const groups = masterGroups(subjects, rows, e.compact)
  const layout = msLayout(groups, e.compact, e.compact && new Set(subjects.map((x) => x.term)).size > 1)
  const digits = Math.floor(layout.digits * 2) / 2
  const first = 3
  // خانة تأشير المدقق في الورقة المطبوعة تصبح هنا عمود الملاحظات
  const NOTES_MM = 20
  // مواضع أعمدة كل مادة: يُزاد عمود «قبل القرار» قبل الدرجة النهائية حيث وُجد قرار
  const starts: number[] = []
  const spans = groups.map((g) => g.cols.length + (g.decided ? 1 : 0))
  let after = first
  for (const n of spans) {
    starts.push(after)
    after += n
  }
  const lastCol = after + 4 // مجموع الدرجات، المعدل، الترتيب، النتيجة، الملاحظات
  ws.columns = [
    layout.seq,
    layout.name,
    ...groups.flatMap((g, i) => layout.cols[i].flatMap((w, k) => (g.decided && k === g.cols.length - 1 ? [w * 0.48, w * 0.52] : [w]))),
    layout.sum,
    layout.average,
    layout.rank,
    layout.result - (NOTES_MM - layout.check),
    NOTES_MM,
  ].map((w) => ({ width: colWidth(w) }))

  const active = rows.filter((r) => r.student.status === 'active').length
  titleRow(ws, 1, lastCol, 'سجل درجات الطلبة — الماستر شيت', 17, MS_FILL.green)
  titleRow(ws, 2, lastCol, `قسم ${e.deptName}  |  المرحلة ${stageShort(e.stage)}  |  ${SHIFT_LONG[e.shift]}  |  ${e.termLabel}  |  العام الدراسي ${ltrYear(e.yearLabel)}`, 13, LIGHT, 'FF000000')
  titleRow(ws, 3, lastCol, `${e.settings.university_name} — ${e.settings.college_name} — اللجنة الامتحانية`, 11, 'FFFFFFFF', MS_FILL.green)
  titleRow(
    ws,
    4,
    lastCol,
    `عدد الطلبة: ${rows.length}${active < rows.length ? ` (المستمرون ${active})` : ''}   |   عدد المواد: ${subjects.length}   |   مجموع الوحدات: ${subjects.reduce((a, x) => a + (x.units ?? 0), 0)}   |   درجة النجاح: ${e.settings.pass_mark}   |   المواد المعتمدة: ${subjects.filter((x) => x.status === 'approved').length} من ${subjects.length}`,
    10,
    'FFFFFFFF',
    'FF333333',
  )

  // العناوين: المادة ← الدور الأول / الثاني / الدرجة النهائية ← السعي / الامتحان النهائي ← نسبة كل عمود من مئة
  const [h1, h2, h3, h4] = [HEAD, HEAD + 1, HEAD + 2, HEAD + 3]
  const tall = (col: number, text: string, fill: string, opts: { rotate?: boolean; size?: number } = {}) => {
    ws.mergeCells(h1, col, h4, col)
    msHead(ws.getCell(h1, col), text, fill, opts)
  }
  const percent = (col: number, max: number, fill: string) => {
    const c = ws.getCell(h4, col)
    msHead(c, '', fill, { size: 9 })
    c.value = max / 100
    c.numFmt = '0%'
    c.alignment = { ...c.alignment, wrapText: false, shrinkToFit: true }
  }
  tall(1, 'ت', MS_FILL.head, { size: 11 })
  tall(2, 'اسم الطالب', MS_FILL.head, { size: 12 })
  groups.forEach((g, i) => {
    const c = starts[i]
    const fill = i % 2 ? MS_FILL.subjB : MS_FILL.subjA
    const title = `${g.subject.name}\n(${groupUnits(g.subject)})${g.subject.status === 'approved' ? '' : '\nغير معتمدة'}`
    if (e.compact) {
      ws.mergeCells(h1, c, h4, c + spans[i] - 1)
      msHead(ws.getCell(h1, c), title, fill, { size: 9 })
      return
    }
    if (spans[i] > 1) ws.mergeCells(h1, c, h1, c + spans[i] - 1)
    msHead(ws.getCell(h1, c), title, fill)
    let k = c
    const round = (cols: typeof g.r1, name: string, headFill: string) => {
      if (!cols.length) return
      if (cols.length > 1) ws.mergeCells(h2, k, h2, k + cols.length - 1)
      msHead(ws.getCell(h2, k), name, headFill, { size: cols.length > 1 ? 10 : 8 })
      cols.forEach((col, x) => {
        msHead(ws.getCell(h3, k + x), col.label, headFill, { rotate: true })
        percent(k + x, col.max ?? 0, headFill)
      })
      k += cols.length
    }
    round(g.r1, 'الدور الأول', MS_FILL.r1)
    round(g.r2, 'الدور الثاني', MS_FILL.r2Head)
    if (g.decided) {
      ws.mergeCells(h2, k, h4, k)
      msHead(ws.getCell(h2, k), 'قبل القرار', MS_FILL.finalHead, { rotate: true })
      k++
    }
    ws.mergeCells(h2, k, h3, k)
    msHead(ws.getCell(h2, k), g.final.label, MS_FILL.finalHead, { rotate: true })
    percent(k, g.final.max ?? 100, MS_FILL.finalHead)
  })
  tall(after, `مجموع الدرجات\n(${TOTALS_CAPTION.total})`, MS_FILL.sum, { rotate: true })
  tall(after + 1, `المعدل\n(${TOTALS_CAPTION.average})`, MS_FILL.avg, { rotate: true })
  tall(after + 2, 'الترتيب', MS_FILL.head, { rotate: true })
  tall(after + 3, 'النتيجة', MS_FILL.head, { size: 11 })
  tall(after + 4, 'الملاحظات', MS_FILL.head, { size: 11 })
  const headHeights = e.compact ? [10, 8, 8, 8] : [MS_HEIGHT.subject, MS_HEIGHT.round, MS_HEIGHT.label, 6]
  headHeights.forEach((h, i) => {
    ws.getRow(h1 + i).height = h * MM_PT
  })

  const TONE_FILL: Record<string, string> = { r2: MS_FILL.r2, carried: MS_FILL.carried, updated: MS_FILL.updated, kept: MS_FILL.kept, fail: MS_FILL.fail }
  let r = FIRST_ROW
  rows.forEach((row, i) => {
    const base = i % 2 === 1 ? MS_FILL.zebra : undefined
    const put = (col: number, v: ExcelJS.CellValue, o: { bold?: boolean; fill?: string; color?: string; left?: boolean; size?: number } = {}) => {
      const cell = ws.getCell(r, col)
      cell.value = v
      cell.font = { bold: o.bold, size: o.size ?? digits, color: o.color ? { argb: o.color } : undefined }
      cell.alignment = { readingOrder: 'rtl', horizontal: o.left ? 'right' : 'center', vertical: 'middle', wrapText: o.left }
      cell.border = box
      const f = o.fill ?? base
      if (f) cell.fill = solid(f)
      return cell
    }
    put(1, i + 1, { size: 11 })
    put(2, row.student.student_no ? `${row.student.full_name}\n${row.student.student_no}` : row.student.full_name, { bold: true, left: true, size: 12 })
    groups.forEach((g, gi) => {
      g.cols.forEach((col, x) => {
        const cell = masterCell(g, col, row, e.compact)
        const isFinal = col.kind === 'final'
        const fill = cell.tone && TONE_FILL[cell.tone] ? TONE_FILL[cell.tone] : isFinal ? MS_FILL.final : undefined
        const color = cell.tone === 'fail' || cell.tone === 'carried' ? MS_RED : cell.tone === 'special' ? 'FF8A5200' : undefined
        let at = starts[gi] + x
        const line = { style: 'medium' as const, color: { argb: MS_UNDERLINE } }
        if (isFinal && g.decided) {
          // الدرجة السابقة: مربع يقطعه خط أحمر مائل، وتحت الدرجتين خط أحمر خفيف
          const old = put(at++, cell.before ?? null, { fill: MS_FILL.final, size: Math.max(9, digits - 1) })
          if (cell.before != null) {
            const frame = { style: 'thin' as const, color: { argb: 'FF333333' } }
            old.border = { top: frame, left: frame, right: frame, bottom: line, diagonal: { up: true, down: false, style: 'medium', color: { argb: MS_STRIKE } } }
          }
        }
        const c = put(at, cell.value, { bold: isFinal, fill, color })
        if (cell.before != null) c.border = { ...box, bottom: line }
        if (cell.mark && typeof cell.value === 'number') c.numFmt = `0.##" ${cell.mark}"`
        // تفسير الدرجة النهائية وحدها؛ تفصيل العملي والنظري في ورقة المادة
        if (cell.hint && isFinal) c.note = cell.hint
      })
    })
    const st = row.student
    const totals = masterTotals(row.summary)
    const resultText = st.status !== 'active' ? (st.status === 'withdrawn' ? 'منسحب' : 'مؤجل') : row.summary.statusText
    const status = st.status === 'active' ? row.summary.status : 'none'
    const statusColor = status === 'fail' ? MS_RED : status === 'carry' ? 'FF8A5200' : status === 'incomplete' || status === 'none' ? 'FF555555' : 'FF0B6B3A'
    put(after, totals.total, { bold: true, fill: MS_FILL.sum, size: 11 })
    put(after + 1, totals.average, { bold: true, fill: MS_FILL.avg, size: 12 }).numFmt = '0.00'
    put(after + 2, row.rank ?? '', { size: 11 })
    put(after + 3, resultText, { left: true, bold: true, color: statusColor, size: 9 })
    put(after + 4, st.notes ?? '', { left: true, size: 9 })
    // أعلى قليلاً من الورقة المطبوعة: لا مفتاح قراءة ولا تواقيع في كل ورقة هنا
    ws.getRow(r).height = layout.row * 1.15 * MM_PT
    // عشرة طلبة في كل ورقة A3
    if ((i + 1) % MS_PAGE_ROWS === 0 || i === rows.length - 1) ws.getRow(r).addPageBreak()
    r++
  })

  // إحصائيات المواد (تُدمج خلايا كل مادة)
  r += 1
  const statRow = (label: string, f: (s: SheetStats) => ExcelJS.CellValue) => {
    ws.mergeCells(r, 1, r, 2)
    bodyCell(ws.getCell(r, 1), label, { bold: true })
    groups.forEach((g, gi) => {
      const c = starts[gi]
      if (spans[gi] > 1) ws.mergeCells(r, c, r, c + spans[gi] - 1)
      bodyCell(ws.getCell(r, c), f(subjectStats[g.index]))
    })
    ws.getRow(r).height = 22
    r++
  }
  statRow('المعدل العام', (x) => x.avg)
  statRow('أعلى درجة', (x) => x.max)
  statRow('أدنى درجة', (x) => x.min)
  statRow('عدد الناجحين', (x) => x.pass)
  statRow('عدد الراسبين', (x) => x.fail)
  if (subjectStats.some((x) => x.special)) statRow('غائب أو محروم أو مؤجل', (x) => x.special)
  statRow('نسبة النجاح', (x) => fmtPct(x.passRate))

  // مفتاح القراءة
  r += 1
  const legend: [string, string][] = [
    ...(groups.some((g) => g.decided) ? [['decision', 'درجة القرار: السابقة مشطوبة بخط أحمر مائل في عمود «قبل القرار»، وبجانبها الدرجة بعد القرار'] as [string, string]] : []),
    [MS_FILL.carried, 'مادة محمل بها الطالب'],
    ...(rows.some((x) => x.before) ? [[MS_FILL.updated, CARRIED_LEGEND] as [string, string]] : []),
    ...(rows.some((x) => x.results.some((y) => y.kept)) ? [[MS_FILL.kept, KEPT_LEGEND] as [string, string]] : []),
    [MS_FILL.r2, 'درجات الدور الثاني'],
    [MS_FILL.fail, 'درجة راسبة'],
    ['', 'غ = غائب · ح = محروم · م = مؤجل' + (e.compact ? ' · د2 = حُسمت في الدور الثاني' : '')],
    ['', 'مجموع الدرجات = Σ (الدرجة النهائية × وحدات المادة) — المعدل = مجموع الدرجات ÷ مجموع الوحدات'],
  ]
  for (const [fill, text] of legend) {
    const chip = ws.getCell(r, 2)
    if (fill === 'decision') {
      chip.value = 48
      chip.alignment = { readingOrder: 'rtl', horizontal: 'center', vertical: 'middle' }
      chip.border = { ...box, diagonal: { up: true, down: false, style: 'medium', color: { argb: MS_STRIKE } } }
    } else if (fill) {
      chip.fill = solid(fill)
      chip.border = box
    }
    ws.mergeCells(r, 3, r, Math.min(lastCol, 3 + 18))
    const t = ws.getCell(r, 3)
    t.value = text
    t.font = { size: 10, bold: !fill }
    t.alignment = { readingOrder: 'rtl', horizontal: 'right', vertical: 'middle' }
    ws.getRow(r).height = 18
    r++
  }
  signatures(ws, r + 1, lastCol, ['مقرر القسم', 'المدقق', 'رئيس القسم', 'رئيس اللجنة الامتحانية', 'عميد الكلية'])

  for (const sub of e.subjectSheets ?? []) {
    writeSubjectSheet(newSheet(wb, safeSheetName(sub.subject.name, used)), sub)
  }
  return wb
}

export async function exportTableXlsx(opts: { title: string; subtitle?: string; sheet: string; headers: string[]; rows: ExcelJS.CellValue[][]; widths?: number[]; filename: string; settings: Settings }) {
  const wb = await newWorkbook()
  const ws = newSheet(wb, safeSheetName(opts.sheet, new Set()), opts.headers.length > 7)
  const cols = opts.headers.length
  ws.columns = opts.headers.map((_, i) => ({ width: opts.widths?.[i] ?? 18 }))
  titleRow(ws, 1, cols, `${opts.settings.university_name} — ${opts.settings.college_name}`)
  titleRow(ws, 2, cols, opts.title, 12, LIGHT, GREEN)
  titleRow(ws, 3, cols, opts.subtitle ?? '', 10, 'FFFFFFFF', 'FF555555')
  ws.views = [{ rightToLeft: true, state: 'frozen', ySplit: 5 }]
  opts.headers.forEach((h, i) => headerCell(ws.getCell(5, i + 1), h))
  opts.rows.forEach((row, ri) => row.forEach((v, ci) => bodyCell(ws.getCell(6 + ri, ci + 1), v, { zebra: ri % 2 === 1, left: typeof v === 'string' && v.length > 12 })))
  await downloadWorkbook(wb, opts.filename)
}
