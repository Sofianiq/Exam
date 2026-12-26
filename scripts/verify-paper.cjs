// الورقة المطبوعة وصفحة التحقق للطالب نفسه: يقرأ ما تقوله كلٌّ منهما ويقارنهما كلمةً بكلمة.
// من يمسح رمز الورقة يُطلب منه أن يقارنها بالصفحة، فأي اختلاف في النص يُظهر ورقة سليمة كأنها غير صادرة من النظام.
'use strict'

/** الورقة (نتيجة فصل أو النتيجة السنوية) */
const paperOf = (slip) =>
  slip.evaluate((el) => {
    const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : '')
    const grade = [...el.querySelectorAll('.slip-status .x span')].map(t).find((x) => x.startsWith('التقدير العام'))
    return {
      title: t(el.querySelector('.slip-status .k')),
      status: t(el.querySelector('.slip-status .v')),
      grade: (grade ?? '').replace('التقدير العام ', ''),
      notes: [...el.querySelectorAll('.slip-notes p')].map(t),
      subjects: [...el.querySelectorAll('.slip-row:not(.head)')].map((r) => [t(r.querySelector('.name b')), t(r.querySelector('.mark, .grade b')), t(r.querySelector('.mark-note, .grade span'))]),
      code: t([...el.querySelectorAll('.slip-meta dd[dir="ltr"]')][0]),
      annual: !!el.querySelector('.slip-courses.is-two'),
    }
  })

/** صفحة التحقق: ما في أعلاها، وصفوف جداولها، وأين تنتهي الحالة */
const pageOf = (page) =>
  page.evaluate(() => {
    const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : '')
    const v = document.querySelector('[data-verdict]')
    const first = document.querySelector('table')
    return {
      title: t(v.querySelectorAll('dt')[0]),
      status: t(v.querySelectorAll('dd')[0]),
      grade: t(v.querySelectorAll('dd')[1]),
      notes: [...v.querySelectorAll('p')].map(t),
      tables: [...document.querySelectorAll('table')].map((x) => [...x.querySelectorAll('tbody tr')].map((r) => [...r.cells].map(t))),
      bottom: Math.round(v.getBoundingClientRect().bottom + window.scrollY),
      aboveTables: !!(v.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING),
      verdicts: document.querySelectorAll('[data-verdict]').length,
    }
  })

/** الاختلافات بين الورقة والصفحة (فارغة = متطابقتان) */
function differences(paper, page) {
  const out = []
  const same = (what, a, b) => JSON.stringify(a) !== JSON.stringify(b) && out.push(`${what}: الورقة «${JSON.stringify(a)}» والصفحة «${JSON.stringify(b)}»`)
  // «نتيجة الفصل» في الورقة اسمها في الصفحة «نتيجة الفصل الأول»: اسم الفصل في الورقة في عنوانها
  if (paper.annual ? page.title !== paper.title : !page.title.startsWith(paper.title)) same('العنوان', paper.title, page.title)
  same('الحالة', paper.status, page.status)
  same('التقدير العام', paper.grade, page.grade)
  same('الملاحظات', paper.notes, page.notes)
  const rows = paper.annual ? page.tables.flat() : (page.tables.find((x) => x[0]?.[0] === paper.subjects[0]?.[0]) ?? [])
  same('المواد', paper.subjects.map((x) => x[0]), rows.map((x) => x[0]))
  same('التقديرات', paper.subjects.map((x) => x[1]), rows.map((x) => x[2]))
  paper.subjects.forEach(([name, label, note], i) => {
    // في عمودي السنوية تُكتب النتيجة بعد الوحدات، ولا تُكرر إذا كانت التقدير نفسه («مؤجل»)
    const shown = rows[i]?.[3]
    if (paper.annual ? !note.endsWith(shown) && shown !== label : note !== shown) same(`نتيجة ${name}`, note, shown)
  })
  return out
}

module.exports = { paperOf, pageOf, differences }
