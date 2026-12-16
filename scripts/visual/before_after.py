#!/usr/bin/env python3
"""ورقة «قبل / بعد»: لقطة كل شاشة من مجلدين (بالمقاس نفسه) جنباً إلى جنب.

الاستعمال:
    python3 -I scripts/visual/before_after.py <قبل> <بعد> <ملف الإخراج.jpg> \
        --shots dean/light/1440/dashboard,teacher/dark/390/subject-editable \
        [--col 700] [--max-h 1100]

المجلدان بالبنية التي يكتبها snapshot.cjs: <الدور>/<الوضع>/<العرض>/<المسار>.jpg.
كل لقطة تُصغَّر إلى عرض العمود نفسه في الجانبين وتُقصّ من الأعلى عند --max-h،
فيبقى المقاس متطابقاً للمقارنة. «قبل» على اليمين و«بعد» على اليسار (اتجاه القراءة).
"""

import glob
import os
import sys

from PIL import Image, ImageDraw, ImageFont

FONT_AR = 'node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2'
FONT_LATIN = 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'


def font(size, pattern=FONT_AR):
    for f in glob.glob(pattern):
        try:
            return ImageFont.truetype(f, size, layout_engine=ImageFont.Layout.RAQM)
        except Exception:
            pass
    return ImageFont.load_default()


def fit(path, col, max_h):
    im = Image.open(path).convert('RGB')
    h = round(im.size[1] * col / im.size[0])
    im = im.resize((col, h), Image.LANCZOS)
    return im.crop((0, 0, col, min(h, max_h)))


def main():
    args = sys.argv[1:]
    if len(args) < 4:
        print(__doc__)
        sys.exit(2)
    before, after, out = args[0], args[1], args[2]
    opt = lambda n, d: args[args.index(n) + 1] if n in args else d
    shots = [s for s in opt('--shots', '').split(',') if s]
    col, max_h = int(opt('--col', '700')), int(opt('--max-h', '1100'))
    gap, head = 24, 40
    f_head, f_cap = font(22), font(16, FONT_LATIN)
    rows = []
    for s in shots:
        a, b = os.path.join(before, s + '.jpg'), os.path.join(after, s + '.jpg')
        if not (os.path.exists(a) and os.path.exists(b)):
            print(f'✗ غير موجودة: {s}')
            continue
        rows.append((s, fit(a, col, max_h), fit(b, col, max_h)))
    width = col * 2 + gap * 3
    height = head + sum(max(x.size[1], y.size[1]) + 40 + gap for _, x, y in rows) + gap
    sheet = Image.new('RGB', (width, height), (243, 243, 240))
    d = ImageDraw.Draw(sheet)
    # «قبل» يميناً و«بعد» يساراً
    d.text((width - gap, 10), 'قبل', font=f_head, fill=(60, 60, 60), anchor='ra')
    d.text((gap + col, 10), 'بعد', font=f_head, fill=(13, 91, 61), anchor='ra')
    y = head
    for s, x_before, x_after in rows:
        d.text((width - gap, y + 8), s, font=f_cap, fill=(80, 80, 80), anchor='ra')
        y += 40
        sheet.paste(x_before, (width - gap - col, y))
        sheet.paste(x_after, (gap, y))
        y += max(x_before.size[1], x_after.size[1]) + gap
    sheet.save(out, quality=82)
    print(f'✓ {out}: {sheet.size[0]}×{sheet.size[1]} · {len(rows)} شاشة')


if __name__ == '__main__':
    main()
