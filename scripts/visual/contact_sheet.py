"""أوراق مصغّرات (contact sheets) من لقطات scripts/visual/snapshot.cjs.

لكل مجموعة (دور) ورقة: صف لكل صفحة، وستة أعمدة (1440/768/390 × فاتح/ليلي)، من اليمين إلى اليسار.
المصغّرة هي الشاشة الأولى من الصفحة؛ وتُوسَم الصفحة التي تتجاوز عرض الشاشة أفقياً.
وورقة «الشاشات الرئيسية» للمقارنة السريعة، وورقة للمطبوعات (الصفحة الأولى من كل PDF).

التشغيل:
  python3 scripts/visual/contact_sheet.py <مجلد اللقطات> <مجلد المخرجات> [عنوان]
يتطلب Pillow مع دعم raqm (لتشكيل النص العربي)، وأداة pdftoppm للمطبوعات.
"""
import glob
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
FONT_DIR = os.path.join(ROOT, 'node_modules', '@fontsource', 'ibm-plex-sans-arabic', 'files')


VARIANTS = [('1440', 'light'), ('1440', 'dark'), ('768', 'light'), ('768', 'dark'), ('390', 'light'), ('390', 'dark')]
VIEW = {'1440': (1440, 900), '768': (768, 1024), '390': (390, 844)}
THUMB_H = 250
COL_LABEL = {'1440': 'حاسوب 1440', '768': 'لوحي 768', '390': 'هاتف 390'}
THEME_LABEL = {'light': 'فاتح', 'dark': 'ليلي'}

GROUPS = [
    ('public', 'دون تسجيل دخول'),
    ('admin', 'مدير النظام (admin)'),
    ('dean', 'العميد (dean)'),
    ('vice', 'معاون العميد (vice)'),
    ('committee', 'اللجنة الامتحانية (committee)'),
    ('head', 'مقرر القسم (cht.head)'),
    ('teacher', 'تدريسي (rad01)'),
]

NAMES = {
    'login': 'الدخول',
    'verify': 'التحقق من النتيجة',
    'verify-invalid': 'التحقق — رمز خاطئ',
    'dashboard': 'لوحة المتابعة',
    'announcements': 'الإعلانات',
    'my-subjects': 'موادي الدراسية',
    'round2': 'الدور الثاني',
    'departments': 'الأقسام العلمية',
    'departments_d-cht': 'صفحة القسم',
    'departments_d-cht_plan': 'الخطة الدراسية',
    'review': 'التدقيق والاعتماد',
    'results': 'النتائج',
    'carried': 'الطلبة المحمّلون',
    'appeals': 'طلبات إعادة النظر',
    'students': 'البحث عن طالب',
    'progress': 'تقرير الإنجاز',
    'statistics': 'إحصائيات اللجنة الامتحانية',
    'health': 'فحص سلامة البيانات',
    'portal': 'بوابة الطلبة',
    'control': 'التحكم بالإدخال',
    'users': 'المستخدمون',
    'audit': 'سجل العمليات',
    'settings': 'الإعدادات',
    'class_subjects': 'الصف — المواد',
    'class_students': 'الصف — الطلبة',
    'class_master_term-1': 'الماستر شيت — الفصل الأول',
    'class_master_annual': 'الماستر شيت — النتيجة السنوية',
    'subject-approved': 'جدول الدرجات — قائمة معتمدة',
    'subject-approved_round-2': 'جدول الدرجات — الدور الثاني',
    'subject-editable': 'جدول الدرجات — قيد الإدخال',
    'teacher-subject-1': 'جدول الدرجات — مادة التدريسي 1',
    'teacher-subject-2': 'جدول الدرجات — مادة التدريسي 2',
    'student-profile': 'صفحة الطالب',
    'results_d-cht_2_term-1': 'النتائج — صف محدد، الفصل الأول',
    'results_d-cht_2_annual': 'النتائج — صف محدد، السنوية',
    'not-found': 'صفحة غير موجودة',
    'overlay_user-menu': 'قائمة الحساب',
    'overlay_change-password': 'نافذة تغيير كلمة المرور',
    'overlay_mobile-drawer': 'القائمة الجانبية (هاتف/لوحي)',
}

KEY_SCREENS = [
    ('public', 'login'),
    ('admin', 'dashboard'),
    ('teacher', 'dashboard'),
    ('admin', 'subject-editable'),
    ('teacher', 'teacher-subject-1'),
    ('admin', 'class_master_term-1'),
    ('admin', 'statistics'),
    ('admin', 'results_d-cht_2_term-1'),
    ('admin', 'student-profile'),
    ('admin', 'departments'),
    ('admin', 'portal'),
    ('admin', 'overlay_mobile-drawer'),
]

PRINT_NAMES = {
    '01-grade-sheet': 'قائمة درجات مادة',
    '02-attendance-single': 'قائمة حضور الدور الثاني (مادة)',
    '03-attendance-bulk': 'قوائم حضور الدور الثاني (كل المواد)',
    '04-master-a3-term1': 'الماستر شيت A3 — الفصل الأول',
    '05-master-a4-term1': 'الماستر شيت A4 — الفصل الأول',
    '06-master-a3-annual': 'الماستر شيت A3 — السنوية',
    '07-student-result': 'النتيجة الرسمية لطالب',
    '08-results-batch': 'نتائج صف (نتيجتان في الصفحة)',
    '09-statistics': 'إحصائيات اللجنة الامتحانية',
    '10-progress': 'تقرير الإنجاز',
    '11-students-list': 'قائمة طلبة صف',
    '12-carried': 'الطلبة المحمّلون',
    '13-portal-cards': 'بطاقات دخول بوابة الطالب',
    '14-user-credentials': 'بيانات دخول حساب جديد',
}



FONT_FACES = ''.join(
    f"@font-face{{font-family:Plex;font-weight:{w};src:url('file://{os.path.abspath(FONT_DIR)}/ibm-plex-sans-arabic-{sub}-{w}-normal.woff2') format('woff2');unicode-range:{rng}}}"
    for w in (400, 600)
    for sub, rng in (('arabic', 'U+0600-06FF,U+0750-077F,U+0870-08FF,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F'), ('latin', 'U+0000-00FF,U+2000-206F,U+2190-21FF'))
)
CSS = FONT_FACES + """
*{box-sizing:border-box}
body{margin:0;background:#f6f5f0;color:#17201b;font-family:Plex,sans-serif;direction:rtl}
.wrap{padding:28px 30px 34px}
h1{margin:0;font-size:28px;font-weight:600;line-height:1.3}
.sub{margin:6px 0 0;color:#5d685f;font-size:16px}
table{border-collapse:collapse;margin-top:18px}
th{font-weight:400;color:#5d685f;font-size:13px;text-align:right;padding:0 0 8px 14px;white-space:nowrap}
td{vertical-align:top;padding:12px 0 12px 14px;border-top:1px solid #d6d1c2}
td.label{width:300px;padding-left:22px}
.name{font-size:18px;font-weight:600;line-height:1.35}
.meta{color:#5d685f;font-size:12px;margin-top:4px;direction:ltr;text-align:right;word-break:break-all}
.cell{position:relative;outline:1px solid #d6d1c2;background:#e6e4dc}
.cell img{display:block}
.empty{display:flex;align-items:center;justify-content:center;color:#8a938c;font-size:13px;outline:1px dashed #d6d1c2;background:transparent}
.tag{position:absolute;inset-inline-start:0;bottom:0;background:#b42318;color:#fff;font-size:12px;font-weight:600;padding:2px 7px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:26px 22px;margin-top:22px}
.tile img{display:block;max-width:100%;outline:1px solid #d6d1c2;background:#fff}
.tile .name{margin-top:8px;font-size:17px}
"""


def thumb(path, width_key, out_path):
    vw, vh = VIEW[width_key]
    im = Image.open(path).convert('RGB')
    scale = 2
    full_w = vw * scale
    over = im.size[0] > full_w + 4
    # الصفحات العربية تبدأ من اليمين: الشاشة الأولى هي الجزء الأيمن عند التجاوز الأفقي
    x0 = im.size[0] - full_w if over else 0
    crop = im.crop((x0, 0, x0 + full_w, min(im.size[1], vh * scale)))
    tw = round(THUMB_H * vw / vh) * 2
    crop = crop.resize((tw, round(crop.size[1] * tw / crop.size[0])), Image.LANCZOS)
    canvas = Image.new('RGB', (tw, THUMB_H * 2), (230, 228, 220))
    canvas.paste(crop, (0, 0))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    canvas.save(out_path, quality=82)
    return out_path, (round(im.size[0] / scale) if over else None)


def render(html_path, jpg_path, width):
    script = os.path.join(os.path.dirname(__file__), 'render_html.cjs')
    subprocess.run(['node', script, html_path, jpg_path, str(width)], check=True)
    return jpg_path


def esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def sheet_html(rows, title, subtitle):
    widths = [round(THUMB_H * VIEW[w][0] / VIEW[w][1]) for w, _ in VARIANTS]
    head = ''.join(f'<th>{COL_LABEL[wk]} · {THEME_LABEL[th]}</th>' for wk, th in VARIANTS)
    body = []
    for label, sub, cells in rows:
        tds = []
        for tw, cell in zip(widths, cells):
            if cell is None:
                tds.append(f'<td><div class="cell empty" style="width:{tw}px;height:{THUMB_H}px">—</div></td>')
                continue
            path, over = cell
            tag = f'<span class="tag">تجاوز أفقي: {over}px</span>' if over else ''
            tds.append(f'<td><div class="cell" style="width:{tw}px;height:{THUMB_H}px"><img src="file://{path}" width="{tw}" height="{THUMB_H}">{tag}</div></td>')
        body.append(f'<tr><td class="label"><div class="name">{esc(label)}</div><div class="meta">{esc(sub)}</div></td>{"".join(tds)}</tr>')
    return f'<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>{CSS}</style><div class="wrap"><h1>{esc(title)}</h1><p class="sub">{esc(subtitle)}</p><table><tr><th></th>{head}</tr>{"".join(body)}</table></div></html>'


def cells_for(src, out, group, slug):
    cells = []
    for wk, th in VARIANTS:
        p = os.path.join(src, 'screens', group, th, wk, f'{slug}.jpg')
        t = os.path.join(out, '_thumbs', group, th, wk, f'{slug}.jpg')
        cells.append(thumb(p, wk, t) if os.path.exists(p) else None)
    return cells


def main():
    src, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    title = sys.argv[3] if len(sys.argv) > 3 else 'مرجع «قبل»'
    os.makedirs(out, exist_ok=True)
    manifest = json.load(open(os.path.join(src, 'manifest-screens.json')))
    sheet_w = 330 + sum(round(THUMB_H * VIEW[w][0] / VIEW[w][1]) + 14 for w, _ in VARIANTS) + 70
    made = []

    def write(name, html):
        hp = os.path.join(out, f'_{name}.html')
        open(hp, 'w').write(html)
        made.append(render(hp, os.path.join(out, f'{name}.jpg'), sheet_w))

    rows = [(NAMES.get(slug, slug), dict(GROUPS)[group], cells_for(src, out, group, slug)) for group, slug in KEY_SCREENS]
    write('00-key-screens', sheet_html(rows, f'{title}: الشاشات الرئيسية', 'الشاشة الأولى من كل صفحة · ستة أعمدة: الحاسوب واللوحي والهاتف، في الوضعين الفاتح والليلي'))
    for i, (group, label) in enumerate(GROUPS, start=1):
        routes = manifest['roles'].get(group, {}).get('routes', [])
        if not routes:
            continue
        slugs = [r['slug'] for r in routes]
        extra = sorted({os.path.basename(p)[:-4] for p in glob.glob(os.path.join(src, 'screens', group, '*', '*', 'overlay_*.jpg'))})
        rows = []
        for slug in slugs + [e for e in extra if e not in slugs]:
            path = next((r['path'] for r in routes if r['slug'] == slug), '')
            rows.append((NAMES.get(slug, slug), f'{slug}  {path}', cells_for(src, out, group, slug)))
        write(f'{i:02d}-{group}', sheet_html(rows, f'{title}: {label}', f'{len(rows)} صفحة · ستة أعمدة لكل صفحة · الشاشة الأولى من كل صفحة'))
    pdfs = sorted(glob.glob(os.path.join(src, 'prints', '*.pdf')))
    if pdfs:
        tiles = []
        for pdf in pdfs:
            name = os.path.basename(pdf)[:-4]
            prefix = os.path.join(out, '_thumbs', 'prints', name)
            os.makedirs(os.path.dirname(prefix), exist_ok=True)
            subprocess.run(['pdftoppm', '-r', '70', '-png', '-f', '1', '-l', '1', pdf, prefix], check=True)
            info = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
            n = next((ln.split()[-1] for ln in info.splitlines() if ln.startswith('Pages:')), '?')
            png = sorted(glob.glob(prefix + '*.png'))[0]
            tiles.append(f'<div class="tile"><img src="file://{png}"><div class="name">{esc(PRINT_NAMES.get(name, name))}</div><div class="meta">{name}.pdf · {n} pages</div></div>')
        html = f'<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>{CSS}</style><div class="wrap"><h1>{esc(title)}: المطبوعات الرسمية</h1><p class="sub">الصفحة الأولى من كل ملف · مراجع PDF حتمية: تشغيلان مستقلان أعطيا صفحات متطابقة بكسلاً ونصاً</p><div class="grid">{"".join(tiles)}</div></div></html>'
        write('08-prints', html)
    for p in made:
        print(p, Image.open(p).size, f'{os.path.getsize(p) // 1024} KB')


if __name__ == '__main__':
    main()
