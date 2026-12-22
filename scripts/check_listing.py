# -*- coding: utf-8 -*-
"""商店文案的长度与截图规格,超了 exit 1(Meta 文档 publish-app-metadata / asset-guidelines,2026-12)。
用法:python3 scripts/check_listing.py [截图目录,缺省 build/store/upload]"""
import pathlib
import re
import struct
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIMITS = {'name': 40, 'short': 500, 'long': 1500}
SHOTS, SIZE = 5, (2560, 1440)


def sections(text):
    parts = re.split(r'^## (.+)$', text, flags=re.M)
    return dict(zip(parts[1::2], (p.strip() for p in parts[2::2])))


def two(text):
    return [re.sub(r'^- (中文|English)[::]\s*', '', x).strip() for x in text.splitlines() if x.startswith('- ')]


def main():
    sec = sections((ROOT / 'store/listing.md').read_text(encoding='utf-8'))
    rows = [('name', v) for v in two(sec['名称'])] + [('short', v) for v in two(sec['一句话简介'])]
    rows += [('long', sec['详细描述(中文)']), ('long', sec['Description (English)'])]
    bad = 0
    for kind, v in rows:
        ok = 0 < len(v) <= LIMITS[kind]
        bad += not ok
        print('✓' if ok else '✗', kind, len(v), '/', LIMITS[kind], v[:24].replace('\n', ' '))
    folder = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'build/store/upload'
    if folder.is_dir():
        shots = sorted(folder.glob('*.png'))
        if len(shots) != SHOTS:
            bad += 1
            print('✗ 截图要正好', SHOTS, '张,现在', len(shots))
        for f in shots:
            head = f.read_bytes()[:26]
            size, depth, kind = struct.unpack('>II', head[16:24]), head[24], head[25]
            ok = size == SIZE and depth == 8 and kind == 2      # 2 = 不带透明的 24 位
            bad += not ok
            print('✓' if ok else '✗', f.name, size, depth * 3 if kind == 2 else f'颜色类型 {kind}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
