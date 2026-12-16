import { Fragment } from 'react'
import { Kbd, Modal } from '../../components/ui'
import { PALETTE_KEY } from './CommandPalette'

/** دليل الاختصارات (مفتاح ؟): كل ما فيه موجود فعلاً في النظام، ولا اختصارات جديدة غير لوحة الأوامر وهذا الدليل */
const GROUPS: { title: string; rows: [string[], string][] }[] = [
  {
    title: 'في كل الصفحات',
    rows: [
      [[PALETTE_KEY], 'لوحة الأوامر: الانتقال إلى صفحة أو قسم أو مادة أو طالب'],
      [['?'], 'هذا الدليل'],
      [['Esc'], 'إغلاق النافذة أو القائمة المفتوحة'],
    ],
  },
  {
    title: 'في جدول إدخال الدرجات',
    rows: [
      [['Enter'], 'الخلية التالية في العمود'],
      [['Shift', 'Enter'], 'الخلية السابقة في العمود'],
      [['↑', '↓', '←', '→'], 'التنقل بين الخلايا كما في Excel'],
      [['Ctrl', 'S'], 'حفظ الدرجات الآن'],
      [['Ctrl', 'V'], 'لصق عمود أو أكثر منسوخ من Excel'],
      [['غ'], 'غائب'],
      [['ح'], 'محروم'],
      [['م'], 'مؤجل'],
    ],
  },
]

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="اختصارات لوحة المفاتيح" size="md">
      <div className="space-y-5">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-meta font-semibold text-muted">{g.title}</h3>
            <dl className="divide-y divide-line border-y border-line">
              {g.rows.map(([keys, text]) => (
                <div key={text} className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-body text-ink">{text}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {keys.map((k, i) => (
                      <Fragment key={k}>
                        {i > 0 && keys.length === 2 && <span className="text-caption text-faint">+</span>}
                        <Kbd>{k}</Kbd>
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="text-caption text-muted">على أجهزة Mac يقوم ⌘ مقام Ctrl.</p>
      </div>
    </Modal>
  )
}
