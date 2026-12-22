#!/usr/bin/env python3
"""离线算天色表:晴天里,太阳在某个高度时,天上每个方向是什么颜色。头显里每个像素查一次表就行。

做法:球形大气,瑞利散射 + 气溶胶散射 + 臭氧吸收,单次散射逐段积分,多次散射按「各向同性、逐次衰减」合成一张表补上。
按 400–700 纳米十一个波长算完,再按人眼的响应合成颜色(只取红绿蓝三个波长算,黄昏的天顶会偏紫或天边会偏黄)。
大气参数是公开发表的常用值:瑞利散射海平面 550 纳米处 13.558×10⁻³ 每公里、随波长约四次方反比、标高 8 公里;气溶胶标高 1.2 公里;
臭氧总量 300 多布森单位、集中在 25 公里上下、吸收以 600 纳米附近最强。亮度随太阳高度差六个数量级,最后按「眼睛适应」给每个太阳高度一个曝光,压到 0–1。

表的三个轴(与 app/quest/xr/skyShade.js 的取法一致):
  s(太阳高度):0.5 − 0.5·√(−a/20)(a<0)、0.5 + 0.5·√(a/90)(a≥0),地平线附近最密;
  v(看的方向的仰角):√(仰角/90);  u(离太阳的方位差):√(方位差/180)。
存的是线性颜色开平方后的 8 位值,RGBA 各一字节(A 恒 255)。

用法:python3 bake_sky.py <输出 sky.bin>
"""
import sys

import numpy as np

NS, NV, NU = 48, 48, 32
RG, RT = 6360.0, 6460.0
H0 = 0.5                                   # 人站的高度(公里)
WL = np.linspace(400.0, 700.0, 11)
NW = len(WL)
RAY = 13.558e-3 * (550.0 / WL) ** 4.08
MIE_S = 2.0e-3 * (550.0 / WL)              # 晴天,比常用值清一点
MIE_E = MIE_S / 0.92
G = 0.78
# 臭氧吸收截面(10⁻²¹ 平方厘米,425–700 纳米的查皮尤带)× 层里最密处的分子数
OZ = np.interp(WL, [400, 425, 450, 475, 500, 525, 550, 575, 600, 625, 650, 675, 700],
               [0.01, 0.04, 0.17, 0.50, 1.20, 2.10, 3.30, 4.60, 5.10, 4.00, 2.60, 1.60, 0.90]) * 1e-21 * 5.38e17


def spectrum_to_rgb():
    """各波长的亮度 → 线性 sRGB 的矩阵(乘好了太阳自己的光谱;没穿过大气的阳光 = 白)。"""
    def g(x, m, a, b):
        return np.exp(-0.5 * ((x - m) / np.where(x < m, a, b)) ** 2)
    x = 1.056 * g(WL, 599.8, 37.9, 31.0) + 0.362 * g(WL, 442.0, 16.0, 26.7) - 0.065 * g(WL, 501.1, 20.4, 26.2)
    y = 0.821 * g(WL, 568.8, 46.9, 40.5) + 0.286 * g(WL, 530.9, 16.3, 31.1)
    z = 1.217 * g(WL, 437.0, 11.8, 36.0) + 0.681 * g(WL, 459.0, 26.0, 13.8)
    sun = 1 / (WL ** 5 * (np.exp(1.4388e7 / (WL * 5778)) - 1))
    m = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]]) @ (np.stack([x, y, z]) * sun)
    return m / m.sum(axis=1, keepdims=True)


TO_RGB = spectrum_to_rgb()


def densities(h):
    return np.exp(-h / 8.0), np.exp(-h / 1.2), np.clip(1 - np.abs(h - 25.0) / 15.0, 0, None)


def extinction(h):
    r, m, o = densities(h)
    return r[..., None] * RAY + m[..., None] * MIE_E + o[..., None] * OZ


def far(r, mu, radius):
    d = r * r * (mu * mu - 1) + radius * radius
    return np.where(d >= 0, -r * mu + np.sqrt(np.maximum(d, 0)), np.inf)


def hits_ground(r, mu):
    return (mu < 0) & (r * r * (mu * mu - 1) + RG * RG >= 0)


# 透过率表:从高度 h、朝天顶距余弦 mu 看出大气
TH, TM = 128, 512
_h = (np.linspace(0, 1, TH) ** 2) * (RT - RG)
_m = np.linspace(-0.25, 1, TM)


def build_transmittance():
    r = (RG + _h)[:, None]
    mu = _m[None, :]
    total = far(r, mu, RT)
    n = 200
    acc = np.zeros((TH, TM, NW))
    for i in range(n):
        t = total * (i + 0.5) / n
        rr = np.sqrt(r * r + t * t + 2 * r * mu * t)
        acc += extinction(np.clip(rr - RG, 0, None)) * (total / n)[..., None]
    out = np.exp(-acc)
    out[hits_ground(np.broadcast_to(r, (TH, TM)), np.broadcast_to(mu, (TH, TM)))] = 0
    return out


TRANS = None


def transmittance(h, mu):
    a = np.clip(np.sqrt(np.clip(h, 0, RT - RG) / (RT - RG)) * (TH - 1), 0, TH - 1.0001)
    b = np.clip((mu + 0.25) / 1.25 * (TM - 1), 0, TM - 1.0001)
    i, j = a.astype(int), b.astype(int)
    fa, fb = (a - i)[..., None], (b - j)[..., None]
    return (TRANS[i, j] * (1 - fa) + TRANS[i + 1, j] * fa) * (1 - fb) + (TRANS[i, j + 1] * (1 - fa) + TRANS[i + 1, j + 1] * fa) * fb


def sun_visible(r, mus):
    """太阳有角直径(半径 0.27°),穿过地影边沿时渐变。"""
    hor = -np.sqrt(np.clip(1 - (RG / r) ** 2, 0, None))
    x = np.clip((mus - hor) / np.sin(np.radians(0.54)) + 0.5, 0, 1)
    return x * x * (3 - 2 * x)


# 多次散射表:(高度, 太阳天顶距余弦) → 各向同性补光
MH, MM = 32, 64
_mh = (np.linspace(0, 1, MH) ** 2) * (RT - RG - 0.01) + 0.005
_mm = np.linspace(-0.5, 1, MM)
MULTI = None


def build_multi():
    nt, np_ = 16, 16
    ct = (np.arange(nt) + 0.5) / nt * 2 - 1
    ph = (np.arange(np_) + 0.5) / np_ * 2 * np.pi
    CT, PH = np.meshgrid(ct, ph, indexing='ij')
    st = np.sqrt(1 - CT ** 2)
    r0 = (RG + _mh)[:, None, None, None]
    mus = _mm[None, :, None, None]
    mu = CT[None, None]
    nu = mu * mus + st[None, None] * np.sqrt(1 - mus ** 2) * np.cos(PH)[None, None]
    ground = hits_ground(r0, mu)
    end = np.where(ground, -r0 * mu - np.sqrt(np.maximum(r0 ** 2 * (mu ** 2 - 1) + RG ** 2, 0)), far(r0, mu, RT))
    n = 24
    shape = np.broadcast_shapes(r0.shape, mus.shape, mu.shape)
    L = np.zeros(shape + (NW,))
    F = np.zeros(shape + (NW,))
    T = np.ones(shape + (NW,))
    for i in range(n):
        t = end * (i + 0.5) / n
        rr = np.sqrt(r0 ** 2 + t * t + 2 * r0 * mu * t)
        h = np.broadcast_to(np.clip(rr - RG, 0, None), shape)
        ms = np.broadcast_to((r0 * mus + t * nu) / rr, shape)
        dr, dm, _ = densities(h)
        scat = dr[..., None] * RAY + dm[..., None] * MIE_S
        ext = extinction(h)
        dt = np.broadcast_to(end / n, shape)[..., None]
        step = np.exp(-ext * dt)
        sun = transmittance(h, ms) * sun_visible(np.broadcast_to(rr, shape), ms)[..., None]
        part = (1 - step) / np.maximum(ext, 1e-12)
        L += T * scat * sun / (4 * np.pi) * part
        F += T * scat * part
        T = T * step
    # 地面反照 0.15
    gm = np.broadcast_to(np.clip((r0 * mus + end * nu) / RG, 0, 1), shape)
    gt = transmittance(np.zeros(shape), np.broadcast_to((r0 * mus + end * nu) / RG, shape))
    L += np.where(np.broadcast_to(ground, shape)[..., None], T * gt * gm[..., None] * 0.15 / np.pi, 0)
    l2 = L.mean(axis=(2, 3))
    f = F.mean(axis=(2, 3))
    return l2 / (1 - np.clip(f, 0, 0.98))


def multi(h, mus):
    a = np.clip(np.sqrt(np.clip(h, 0, RT - RG) / (RT - RG)) * (MH - 1), 0, MH - 1.0001)
    b = np.clip((mus + 0.5) / 1.5 * (MM - 1), 0, MM - 1.0001)
    i, j = a.astype(int), b.astype(int)
    fa, fb = (a - i)[..., None], (b - j)[..., None]
    return (MULTI[i, j] * (1 - fa) + MULTI[i + 1, j] * fa) * (1 - fb) + (MULTI[i, j + 1] * (1 - fa) + MULTI[i + 1, j + 1] * fa) * fb


def sky(sun_alt, alts, azs):
    """太阳高度 sun_alt(度)时,(仰角 alts, 方位差 azs) 各方向的亮度(太阳照度 = 1)。"""
    A, Z = np.meshgrid(np.radians(alts), np.radians(azs), indexing='ij')
    r0 = RG + H0
    mu = np.sin(A)
    mus = np.sin(np.radians(sun_alt))
    nu = mu * mus + np.cos(A) * np.cos(np.radians(sun_alt)) * np.cos(Z)
    end = far(r0, mu, RT)
    pr = 3 / (16 * np.pi) * (1 + nu ** 2)
    pm = 3 / (8 * np.pi) * (1 - G * G) * (1 + nu ** 2) / ((2 + G * G) * np.power(1 + G * G - 2 * G * nu, 1.5))
    n = 96
    L = np.zeros(A.shape + (NW,))
    T = np.ones(A.shape + (NW,))
    prev = np.zeros(A.shape)
    for i in range(n):
        t1 = end * ((i + 1) / n) ** 2        # 近处密
        t = (prev + t1) / 2
        dt = (t1 - prev)[..., None]
        prev = t1
        rr = np.sqrt(r0 ** 2 + t * t + 2 * r0 * mu * t)
        h = np.clip(rr - RG, 0, None)
        ms = (r0 * mus + t * nu) / rr
        dr, dm, _ = densities(h)
        ext = extinction(h)
        step = np.exp(-ext * dt)
        sun = transmittance(h, ms) * sun_visible(rr, ms)[..., None]
        src = (dr[..., None] * RAY * pr[..., None] + dm[..., None] * MIE_S * pm[..., None]) * sun
        src += (dr[..., None] * RAY + dm[..., None] * MIE_S) * multi(h, ms)
        L += T * src * (1 - step) / np.maximum(ext, 1e-12)
        T = T * step
    return L


LUM = np.array([0.2126, 0.7152, 0.0722])
# 眼睛适应:太阳在这个高度时,整片天看上去的平均明暗(线性 0–1)
ADAPT = [(-20, 0.0), (-18, 0.0012), (-15, 0.0045), (-12, 0.012), (-9, 0.030), (-6, 0.072), (-3, 0.15), (0, 0.23), (5, 0.27), (15, 0.27), (90, 0.25)]


def finish(L, weight, sun_alt):
    want = np.interp(sun_alt, [a for a, _ in ADAPT], [b for _, b in ADAPT])
    if want <= 0:
        return np.zeros(L.shape[:-1] + (3,))
    # 天色越暗,明暗差压得越狠:暮色里天边比天顶亮上千倍,人眼看着没有那么悬殊
    dusk = np.clip((0.23 - want) / 0.2, 0, 1)
    pw = 1 - 0.42 * dusk
    L = np.maximum(L @ TO_RGB.T, 0)
    raw = np.maximum(L @ LUM, 1e-30)
    top = 0.95 - 0.33 * dusk
    lo, hi = -40.0, 60.0
    for _ in range(80):
        k = 2.0 ** ((lo + hi) / 2)
        y = (top * (1 - np.exp(-(raw * k) ** pw / top)) * weight).sum() / weight.sum()
        if y < want:
            lo = (lo + hi) / 2
        else:
            hi = (lo + hi) / 2
    k = 2.0 ** ((lo + hi) / 2)
    ty = top * (1 - np.exp(-(raw * k) ** pw / top))
    c = L / raw[..., None] * np.array([1.07, 0.965, 1.03])   # 色相(亮度归一);单一晴天大气算出来略偏绿,拉回一点
    # 暗处眼睛偏蓝(天边那道光不变)
    dim = dusk * np.clip(1 - ty / (0.55 * ty.max() + 1e-9), 0, 1) ** 0.6
    blue = np.array([0.52, 0.93, 2.10])
    blue = blue / (blue @ LUM)
    c = c * (1 - 0.72 * dim[..., None]) + blue * (0.72 * dim[..., None])
    c = c * ty[..., None]
    # 某一色到顶了就往白里让,保住亮度
    peak = c.max(axis=-1, keepdims=True)
    c = np.where(peak > 1, 1 - (1 - c / np.maximum(peak, 1e-9)) * (1 / np.maximum(peak, 1e-9)), c)
    return np.clip(c, 0, 1)


def axes():
    s = np.linspace(0, 1, NS)
    a = np.where(s < 0.5, -20 * (1 - 2 * s) ** 2, 90 * (2 * s - 1) ** 2)
    v = np.linspace(0, 1, NV) ** 2 * 90
    u = np.linspace(0, 1, NU) ** 2 * 180
    return a, v, u


def main():
    global TRANS, MULTI
    TRANS = build_transmittance()
    MULTI = build_multi()
    a, v, u = axes()
    # 各格代表多大一片天(算平均明暗用):cos(仰角) × 两轴的步长
    wv = np.cos(np.radians(v)) * np.gradient(v)
    weight = wv[:, None] * np.gradient(u)[None, :]
    out = np.zeros((NS, NV, NU, 3))
    for i, alt in enumerate(a):
        out[i] = finish(sky(alt, np.maximum(v, 0.05), u), weight, alt)
    b = np.full((NS, NV, NU, 4), 255, np.uint8)
    b[..., :3] = np.round(np.sqrt(np.clip(out, 0, 1)) * 255)
    b.tofile(sys.argv[1])
    print('天色表', b.shape, b.nbytes)
    if len(sys.argv) > 2:      # 顺手画一张对照图:各太阳高度的半球(上 = 朝太阳)
        from PIL import Image
        want = [40, 15, 5, 1, -1, -3, -5, -7, -9, -11, -13, -16]
        N = 220
        yy, xx = np.mgrid[0:N, 0:2 * N]
        az = (xx / (2 * N) - 0.5) * 2 * 100
        al = (1 - yy / N) * 60
        sheet = np.zeros((N * 4, 2 * N * 3, 3))
        for k, w in enumerate(want):
            s = 0.5 - 0.5 * np.sqrt(-w / 20) if w < 0 else 0.5 + 0.5 * np.sqrt(w / 90)
            f = s * (NS - 1); i0 = int(f); fr = f - i0
            img = out[i0] * (1 - fr) + out[min(i0 + 1, NS - 1)] * fr
            vi = np.sqrt(al / 90) * (NV - 1); ui = np.sqrt(np.abs(az) / 180) * (NU - 1)
            i, j = vi.astype(int).clip(0, NV - 2), ui.astype(int).clip(0, NU - 2)
            a1, b1 = (vi - i)[..., None], (ui - j)[..., None]
            c = (img[i, j] * (1 - a1) + img[i + 1, j] * a1) * (1 - b1) + (img[i, j + 1] * (1 - a1) + img[i + 1, j + 1] * a1) * b1
            sheet[(k // 3) * N:(k // 3 + 1) * N, (k % 3) * 2 * N:(k % 3 + 1) * 2 * N] = np.clip(c, 0, 1) ** (1 / 2.2)
        Image.fromarray((sheet * 255).astype(np.uint8)).save(sys.argv[2])


if __name__ == '__main__':
    main()
