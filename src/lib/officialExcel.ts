// تصدير القوائم الرسمية إلى Excel. المصدر ما قُرئ من الصفحات المطبوعة بعد نجاح التحقق، فلا يختلف الملف عن الورق.
import type * as ExcelJS from 'exceljs'
import { LIST_KINDS, LIST_NAME, LIST_TITLE, type ListKind, type Printed } from '../app/official'
import { downloadWorkbook, newWorkbook } from './excel'

interface Meta {
  university: string
  college: string
  year: string
  /** تسمية النطاق في اسم الملف: الكلية، أو القسم والمرحلة */
  scope: string
  /** أسماء الصفوف للخلاصة بترتيب الظهور */
  classes: { key: string; department: string; stage: string; shift: string }[]
}

const FONT = 'Times New Roman'
const thin = { style: 'thin' as const, color: { argb: 'FF777777' } }
const box = { top: thin, left: thin, bottom: thin, right: thin }
const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })

function sheet(wb: ExcelJS.Workbook, name: string, title: string, meta: Meta, widths: number[]) {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.2 } },
  })
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w))
  const line = (text: string, size: number, align: 'right' | 'center') => {
    const r = ws.addRow([text])
    ws.mergeCells(r.number, 1, r.number, widths.length)
    r.font = { name: FONT, bold: true, size }
    r.alignment = { horizontal: align }
  }
  for (const t of ['جمهورية العراق', 'وزارة التعليم العالي والبحث العلمي', meta.university, meta.college, 'اللجنة الامتحانية']) line(t, 11, 'right')
  line(title, 15, 'center')
  line(`للعام الدراسي ${meta.year}`, 12, 'center')
  ws.addRow([])
  return ws
}

function headRow(ws: ExcelJS.Worksheet, heads: string[]) {
  const r = ws.addRow(heads)
  r.font = { name: FONT, bold: true, size: 11 }
  r.eachCell((c) => {
    c.border = box
    c.fill = fill('FFF2F2F2')
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
}

function dataRow(ws: ExcelJS.Worksheet, cells: (string | number)[], startCols: number[], bold = false) {
  const r = ws.addRow(cells)
  r.font = { name: FONT, size: 11, bold }
  r.eachCell({ includeEmpty: true }, (c, i) => {
    c.border = box
    c.alignment = { horizontal: startCols.includes(i) ? 'right' : 'center', vertical: 'middle', wrapText: true }
  })
  return r
}

/** الدرجة رقماً إن كانت رقماً، وإلا كما كُتبت (غائب، محروم) */
const numeric = (t: string) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : t)

export async function exportOfficialXlsx(printed: Printed, meta: Meta) {
  const wb = await newWorkbook()
  const sum = sheet(wb, 'الخلاصة', 'خلاصة النتائج النهائية للطلبة', meta, [30, 12, 13, 12, 10, 14, 10, 14])
  headRow(sum, ['القسم', 'المرحلة', 'نوع الدراسة', 'عدد الطلبة', 'ناجح', 'ناجح بالتحميل', 'راسب', 'نسبة النجاح'])
  for (const r of printed.summary) {
    const c = meta.classes.find((x) => x.key === r.key)
    dataRow(sum, [c?.department ?? 'المجموع', c?.stage ?? '', c?.shift ?? '', Number(r.students), Number(r.pass), Number(r.carry), Number(r.fail), r.rate], [1], !c)
  }
  for (const list of LIST_KINDS) writeList(wb, printed, list, meta)
  await downloadWorkbook(wb, `القوائم الرسمية - ${meta.scope} - ${meta.year}.xlsx`)
}

function writeList(wb: ExcelJS.Workbook, printed: Printed, list: ListKind, meta: Meta) {
  const pass = list === 'pass'
  const heads = pass ? ['ت', 'الاسم', 'الجنس', 'التقدير', 'دور النجاح', 'الملاحظات'] : ['ت', 'الاسم', 'الجنس', 'المادة', 'الفصل', 'الدرجة النهائية', 'عدد المواد']
  const ws = sheet(wb, LIST_NAME[list], LIST_TITLE[list], meta, pass ? [6, 36, 9, 13, 13, 26] : [6, 34, 9, 38, 10, 14, 12])
  const groups = printed.groups.filter((g) => g.list === list)
  if (!groups.length) ws.addRow(['لا يوجد طلبة في هذه القائمة.']).font = { name: FONT, size: 12 }
  for (const g of groups) {
    const h = ws.addRow([`${g.dept} | ${g.stage} | ${g.shift} | العدد: ${g.total} (ذكور ${g.male} – إناث ${g.female})`])
    ws.mergeCells(h.number, 1, h.number, heads.length)
    h.font = { name: FONT, bold: true, size: 12 }
    h.getCell(1).fill = fill('FFE6ECEF')
    h.getCell(1).border = box
    headRow(ws, heads)
    for (const x of g.students) {
      if (pass) {
        dataRow(ws, [Number(x.no), x.name, x.gender, x.label, x.round, ''], [2])
        continue
      }
      const first = ws.rowCount + 1
      x.lines.forEach((l, i) =>
        dataRow(ws, [i ? '' : Number(x.no), i ? '' : x.name, i ? '' : x.gender, l.reason ? `${l.subject} (${l.reason})` : l.subject, l.term, numeric(l.grade), i ? '' : Number(x.count)], [2, 4]),
      )
      if (x.lines.length > 1) for (const col of [1, 2, 3, 7]) ws.mergeCells(first, col, first + x.lines.length - 1, col)
    }
    ws.addRow([])
  }
}
