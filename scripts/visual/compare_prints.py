#!/usr/bin/env python3
"""مقارنة المطبوعات: كل PDF في مجلد «قبل» مع نظيره في مجلد «بعد» نصاً وبكسلاً.

الاستعمال:
    python3 -I scripts/visual/compare_prints.py <قبل> <بعد> [--dpi 100] [--diff <مجلد صور الفروق>]

يطبع سطراً لكل ملف: عدد الصفحات، تطابق النص (pdftotext -layout)، وعدد البكسلات المختلفة
في كل صفحة. يخرج بالرمز 1 إذا اختلف أي شيء، فيصلح بوابةً قبل الإصدار.
يحتاج poppler-utils (pdftotext وpdftoppm وpdfinfo) وPillow.
"""

import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops


def pages(pdf):
    out = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        if line.startswith('Pages:'):
            return int(line.split()[1])
    return 0


def text(pdf):
    return subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, check=True).stdout


def rasters(pdf, dpi, tmp, tag):
    prefix = os.path.join(tmp, tag)
    subprocess.run(['pdftoppm', '-r', str(dpi), '-png', pdf, prefix], check=True)
    files = sorted(f for f in os.listdir(tmp) if f.startswith(tag + '-') and f.endswith('.png'))
    return [os.path.join(tmp, f) for f in files]


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        sys.exit(2)
    a_dir, b_dir = args[0], args[1]
    dpi = int(args[args.index('--dpi') + 1]) if '--dpi' in args else 100
    diff_dir = args[args.index('--diff') + 1] if '--diff' in args else None
    if diff_dir:
        os.makedirs(diff_dir, exist_ok=True)
    names = sorted(f for f in os.listdir(a_dir) if f.endswith('.pdf'))
    bad = 0
    for name in names:
        a, b = os.path.join(a_dir, name), os.path.join(b_dir, name)
        if not os.path.exists(b):
            print(f'✗ {name}: غير موجود في «بعد»')
            bad += 1
            continue
        pa, pb = pages(a), pages(b)
        same_text = text(a) == text(b)
        with tempfile.TemporaryDirectory() as tmp:
            ra, rb = rasters(a, dpi, tmp, 'a'), rasters(b, dpi, tmp, 'b')
            diffs = []
            for i, (x, y) in enumerate(zip(ra, rb), start=1):
                ia, ib = Image.open(x).convert('RGB'), Image.open(y).convert('RGB')
                if ia.size != ib.size:
                    diffs.append(-1)
                    continue
                d = ImageChops.difference(ia, ib)
                n = sum(1 for p in d.convert('L').getdata() if p)
                diffs.append(n)
                if n and diff_dir:
                    box = d.getbbox()
                    canvas = Image.new('RGB', (ia.size[0] * 2 + 10, ia.size[1]), 'white')
                    canvas.paste(ia, (0, 0))
                    canvas.paste(ib, (ia.size[0] + 10, 0))
                    canvas.save(os.path.join(diff_dir, f'{name[:-4]}-p{i}.png'))
                    print(f'    صفحة {i}: منطقة الاختلاف {box}')
        ok = pa == pb and same_text and all(n == 0 for n in diffs)
        bad += 0 if ok else 1
        mark = '✓' if ok else '✗'
        print(f'{mark} {name}: صفحات {pa}/{pb} · النص {"مطابق" if same_text else "مختلف"} · بكسلات مختلفة {diffs}')
    print(f'\nالملفات: {len(names)} · المختلفة: {bad}')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
