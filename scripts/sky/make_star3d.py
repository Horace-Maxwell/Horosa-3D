#!/usr/bin/env python3
"""给随包的亮星星表(engine/stars.json,八千多颗)配上每颗星的距离与自行,存成 app/assets/sky/star3d.bin。
来源:依巴谷卫星星表与盖亚第三批数据(欧洲空间局),取自本机装着的 Stellarium 自带的星表文件;按位置、星等、颜色逐颗对上。
用法:python3 make_star3d.py <stars.json> <…/Stellarium.app/Contents/Resources/stars/hip_gaia3> <输出>
输出:每颗星 4 个 float32 —— 距离(光年;0 = 没有可靠的视差)、自行向量(J2000 赤道直角坐标,每年多少微角秒)。次序同 stars.json。"""
import glob
import json
import os
import struct
import sys

import numpy as np

LY = 3261.56          # 视差 1 毫角秒 = 多少光年


def load(path):
    b = open(path, 'rb').read()
    lev = struct.unpack('<i', b[16:20])[0]
    epoch = struct.unpack('<f', b[24:28])[0]
    nz = 20 * 4 ** lev + 1
    n = int(np.frombuffer(b, '<u4', nz, 28).sum())
    off = 28 + 4 * nz
    if (len(b) - off) != n * 48:
        return None
    rec = np.frombuffer(b, np.dtype([('gaia', '<i8'), ('x', '<i4', 3), ('dx', '<i4', 3), ('bv', '<i2'), ('v', '<i2'), ('plx', '<u2'), ('err', '<u2'),
                                     ('rv', '<i2'), ('sp', '<u2'), ('tail', 'u1', 4)]), n, off)
    x = rec['x'] / 2e9
    dx = rec['dx'].astype(float)
    years = (epoch - 2451545.0) / 365.25
    at = x - dx * 4.8481368e-12 * years            # 归算到 J2000
    at /= np.linalg.norm(at, axis=1, keepdims=True)
    return at, dx, rec['bv'] / 1000.0, rec['v'] / 1000.0, rec['plx'] * 0.02, rec['err'] * 0.01


stars = json.load(open(sys.argv[1], encoding='utf-8'))
col = dict(zip(stars['fields'], stars['columns']))
parts = [p for p in (load(f) for f in sorted(glob.glob(os.path.join(sys.argv[2], 'stars_[0-2]_*.cat')))) if p]
at, dx, bv, v, plx, err = (np.concatenate([p[k] for p in parts]) for k in range(6))
order = np.argsort(at[:, 2])
z = at[order, 2]
ra = np.radians(np.array(col['ra'], float))
de = np.radians(np.array(col['decl'], float))
mag = np.array(col['mag'], float)
u = np.stack([np.cos(de) * np.cos(ra), np.cos(de) * np.sin(ra), np.sin(de)], axis=1)
out = np.zeros((len(ra), 4), np.float32)
miss, bad = [], 0
for i in range(len(ra)):
    lo, hi = np.searchsorted(z, [u[i, 2] - 7e-4, u[i, 2] + 7e-4])
    c = order[lo:hi]
    d = np.linalg.norm(at[c] - u[i], axis=1) * 206265
    ok = (d < 130) & (np.abs(v[c] - mag[i]) < 1.3)
    if not ok.any():
        miss.append((col['name'][i], mag[i]))
        continue
    c, d = c[ok], d[ok]
    k = c[np.argmin(d / 20 + np.abs(v[c] - mag[i]) * 4)]
    good = plx[k] > 0.3 and err[k] < plx[k] * 0.35
    bad += not good
    out[i] = (LY / plx[k] if good else 0, *dx[k])
out.tofile(sys.argv[3])
print('星', len(ra), '对上', len(ra) - len(miss), '没有可靠视差', bad, '没对上', miss[:12])
for want in ('HR 2491', 'HR 7001', 'HR 5340', 'HR 2061', 'HR 1713', 'HR 5191', 'HR 4301', 'HR 424'):
    i = col['name'].index(want)
    print(want, 'V', mag[i], '距离(光年) %.1f' % out[i, 0], '自行(毫角秒/年) %.0f' % (np.linalg.norm(out[i, 1:]) / 1000))
