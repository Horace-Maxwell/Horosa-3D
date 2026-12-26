# -*- coding: utf-8 -*-
"""引擎包里的 numpy 替身(engine/py/numpy)对照真 numpy:逐个函数、再连同桌面版的星历取样与天象整段跑。
用原生解释器跑(它带着真 numpy),sys.path 须含 engine/py、astropy、flatlib-ctrad2。全过退出 0。

逐元素的运算逐位相同;连乘带加的(dot / norm / @)numpy 交给线性代数库,乘加融合与否看机器,放到四个末位。
"""
import importlib.util
import math
import os
import random
import struct
import sys

from run_cases import real_numpy

HERE = os.path.dirname(os.path.abspath(__file__))
FAILS = []


def stand_in():
    path = os.path.join(HERE, '..', 'py', 'numpy', '__init__.py')
    spec = importlib.util.spec_from_file_location('horosa_numpy', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def nums(v):
    raw = v.tobytes() if hasattr(v, 'tobytes') else struct.pack('<d', v)
    return struct.unpack('<%dd' % (len(raw) // 8), raw)


def check(name, a, b, ulps=0, scale=0.0):
    x, y = nums(a), nums(b)
    ok = len(x) == len(y) and all((u != u and v != v) or u == v or abs(u - v) <= ulps * math.ulp(max(abs(u), abs(v), scale)) for u, v in zip(x, y))
    if ok and hasattr(a, 'shape'):
        ok = tuple(a.shape) == tuple(b.shape)
    if not ok:
        FAILS.append('%s:%r / %r' % (name, x[:6], y[:6]))


def refuses(name, f):
    try:
        f()
    except (ValueError, TypeError, IndexError, AttributeError):
        return
    FAILS.append('%s:该报错却没报' % name)


def functions(real, mine):
    rng = random.Random(20261222)
    for _ in range(400):
        u, v, w = ([rng.uniform(-40, 40) for _ in range(3)] for _ in range(3))
        n = max(sum(x * x for x in u), sum(x * x for x in v))
        ru, rv, rw = (real.array(x) for x in (u, v, w))
        mu, mv, mw = (mine.array(x) for x in (u, v, w))
        check('array', ru, mu)
        check('/', ru / u[0], mu / u[0])
        check('cross', real.cross(ru, rv), mine.cross(mu, mv))
        check('dot', float(real.dot(ru, rv)), mine.dot(mu, mv), 4, n)
        check('norm', float(real.linalg.norm(ru)), mine.linalg.norm(mu), 4)
        ra, ma = real.stack([ru, rv, rw], 1), mine.stack([mu, mv, mw], 1)
        check('stack', ra, ma)
        check('stack 0', real.stack([ru, rv]), mine.stack([mu, mv]))
        check('T', ra.T, ma.T)
        check('@', ra @ real.stack([rv, rw, ru], 1).T, ma @ mine.stack([mv, mw, mu], 1).T, 4, 3 * n)
        check('reshape', ra.reshape(9), ma.reshape(9))
        angles = [rng.uniform(-400, 400) for _ in range(rng.randint(1, 30))] + [0.0, 180.0, 0.0, -180.0, 360.0]
        for f in ('radians', 'degrees'):
            check(f, getattr(real, f)(real.array(angles)), getattr(mine, f)(mine.array(angles)))
        rad = [math.radians(x) for x in angles] + [0.0, math.pi, 0.0, -math.pi, math.pi, 3 * math.pi]
        check('unwrap', real.unwrap(real.array(rad)), mine.unwrap(mine.array(rad)))
    both = []
    for np in (real, mine):
        p = np.full((3, 2, 6), np.nan)
        p[1, 0] = (1, 2.5, 3, 4, 5, 6)
        p[-1, 1] = np.array([6.0, 5, 4, 3, 2, 1])
        e, g = np.empty((2, 9)), np.empty(2)
        for i in range(2):
            e[i], g[i] = np.array([float(k * i) for k in range(9)]), i / 3
        both.append((p, e, g, np.asarray(p, dtype='<f8')))
        if not (np.isfinite(p[1, 0, 1]) and not np.isfinite(p[0, 0, 0]) and not np.isfinite(float('inf')) and p[2, 1, 0] == 6 and g[1] == 1 / 3):
            FAILS.append('下标或 isfinite 不对')
    for k, name in enumerate(('full', 'empty 逐行写', 'empty 逐个写', 'asarray')):
        check(name, both[0][k], both[1][k])
    p = mine.full((3, 2, 6), 0.0)
    refuses('行长不符', lambda: p.__setitem__((0, 0), (1, 2, 3)))
    refuses('下标越界', lambda: p[3, 0, 0])
    refuses('下标太多', lambda: p[0, 0, 0, 0])
    refuses('套着一层的列表', lambda: mine.array([[1, 2], [3, 4]]))
    refuses('别的数型', lambda: mine.asarray([1.0], dtype='<f4'))
    refuses('没有的函数', lambda: mine.argsort)


def whole(real, mine):
    """桌面版的两个函数,底下换成替身再跑一遍。"""
    import base64
    from astrostudy import sky_ephemeris as sky
    raw = lambda t: base64.b64decode(t)
    unpacked = lambda t: struct.unpack('<%dd' % (len(raw(t)) // 8), raw(t))
    for args in ((2461396.4, 2461404.4, 0.25), (2299150.0, 2299350.0, 1.0), (2159400.3, 2162200.3, 2.0)):
        out = []
        for np in (real, mine):
            sky.np = np
            out.append(sky.ephem_block(*args))
        a, b = out
        if a['pos'] != b['pos'] or any(a['nodes'][k] != b['nodes'][k] for k in ('jd0', 'step', 'n', 'gst', 'dt', 'eps', 'mag')):
            FAILS.append('星历块 %r:除旋转矩阵外应当逐字节相同' % (args,))
        worst = max(abs(x - y) for x, y in zip(unpacked(a['nodes']['rot']), unpacked(b['nodes']['rot'])))
        if worst > 1e-15:
            FAILS.append('星历块 %r:旋转矩阵差 %.2g' % (args, worst))
    out = []
    for np in (real, mine):
        sky.np = np
        out.append(sky.sky_events(2461396.4, 39.9, 116.4, 0.0, 400))
    sky.np = real
    if [(e['kind'], e.get('body')) for e in out[0]] != [(e['kind'], e.get('body')) for e in out[1]]:
        FAILS.append('天象单子不同')
    for x, y in zip(*out):
        if abs(x['jd'] - y['jd']) > 2e-4 or abs((x.get('angle') or 0) - (y.get('angle') or 0)) > 1e-8:
            FAILS.append('天象 %r / %r' % (x, y))


def main():
    real, mine = real_numpy(), stand_in()
    if real.__file__ == mine.__file__:
        raise SystemExit('两边都是替身')
    functions(real, mine)
    whole(real, mine)
    for f in FAILS[:20]:
        print(f)
    print('numpy 替身自检(对照 numpy %s):%s' % (real.__version__, '失败 %d 处' % len(FAILS) if FAILS else '全过'))
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
