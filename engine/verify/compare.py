# -*- coding: utf-8 -*-
"""头显版「数值等价」验收:原生(桌面版运行时)对照 Pyodide(头显版引擎包)。

逐字节相同当然最好;不同的部分按下面的合同判定,任何一条越线即判红(退出码 1)。
  · 结构:键集合、数组长度、类型必须一致;两边要么都成功、要么都报同样的错。
  · 数值:|差| ≤ max(ABS_TOL, REL_TOL·|值|)。
      ABS_TOL = 1e-5(度量单位多为度:1e-5° = 0.036 角秒,肉眼与任何显示精度都分辨不出)。
      第 0 阶段实测最大差 2.7e-6°(拓扑法位置圈,swisseph 自身病态)。
  · 时刻文本(YYYY-MM-DD / YYYY/MM/DD hh:mm:ss):允许相差 ±1 秒(主限应期四舍五入到秒,末位舍入会跨秒);
    日期与钟点分在 date / time 两格的,合起来按同一条判。
  · 并列行:数组里的对象若只是先后不同(值相等的并列项),整体排序后再比。排盘接口的主限表一行是一串
    [弧, 应点, 所向点, 界, 日期],同样算;它按弧排好了,所以两边同一位置上的弧还得相等,只许并列的几行互换。
  · 角度回绕:0 与 360 视同(差值按 360 取模后再判)。
  · 对冲点平手:MC/IC、Asc/Desc、北交/南交 两两正对(相距恰 180°),到二者的容许度数学上完全相等;
    「最近相位」在两者间取哪个由 1e-14 级浮点噪声决定 —— 记为「对冲平手」,不算越线(两边都对)。
  · 零弧边界:主限表里弧度数学上恰为 0 的退化行(如南交→北交,同一轴线)在「弧 > 0」筛选的边界上,
    取舍由浮点噪声决定 —— 两边多出 / 少掉的仅限 |arc| ≤ ABS_TOL 的行,记为「零弧边界」不算越线。
  · 星历块(/planetarium/ephem 的 pos / rot / gst / dt / eps / mag):base64 里装的是一串双精度数,解开逐个比,
    各量各有限度(BLOCKS);位置与速度按「差值 ÷ 该天体此刻的距离」算成角度来比,月亮与冥王星一把尺。个数、缺数的位置必须一致。
  · 极值与留的时刻(月亮远近地、大距、相近、行星留):桌面版的极值搜索收到 1e-4 日宽就停,那一段里函数平得只剩末位噪声,
    取哪一头两边都对 —— 只对这几种天象放到 2e-4 日(17 秒,界面只写到分),其余天象的时刻照 ABS_TOL。
  · 计时字段(timingMs 等)是运行耗时,不比;主限表行的 i 只是行序号,不比。
根因与依据见 docs/QUEST_PLAYBOOK.md「数值等价」。

用法:python3 compare.py <cases.json> <native.ndjson> <pyodide.ndjson>
"""
import base64
import binascii
import datetime
import json
import math
import re
import statistics
import struct
import sys

ABS_TOL = 1e-5
REL_TOL = 1e-12
CLOCK = ('date', 'time')
DT_RE = re.compile(r'^(-?\d{1,4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$')


# 星历块各量的限度。实测最大差(1201–2995 年抽 150 段):位置 1.2e-10 弧度、速度 5e-9 弧度 / 日、
# 旋转矩阵 6e-16、恒星时余项 1.5e-8 度、时差 3e-13 秒、黄赤交角 7e-15 度、星等 2e-9
POS_TOL, VEL_TOL = 1e-9, 3e-8          # 弧度、弧度 / 日:0.0002 角秒、0.006 角秒 / 日
BLOCKS = {'pos': None, 'rot': 1e-12, 'gst': 1e-6, 'dt': 1e-9, 'eps': 1e-9, 'mag': 1e-6}
# 时刻由「找极值 / 找速度过零」定出来的天象(只认桌面版 sky_events 的写法:没有 date / time 两格)
FLAT_KINDS = ('moonDistance', 'elongation', 'approach', 'station')
FLAT_JD_TOL = 2e-4


def load(path):
    rows = [json.loads(line) for line in open(path, encoding='utf-8')]
    return rows[0], {r['id']: r for r in rows[1:]}


def dt_close(a, b):
    ma, mb = DT_RE.match(a), DT_RE.match(b)
    if not (ma and mb):
        return False
    try:
        # 年只用来对齐(公元前取绝对值、0 年记 1);时分秒照原值
        ga = [int(x) for x in ma.groups()]
        gb = [int(x) for x in mb.groups()]
        if ga[0] != gb[0]:
            return False
        ta = datetime.datetime(abs(ga[0]) or 1, *ga[1:])
        tb = datetime.datetime(abs(gb[0]) or 1, *gb[1:])
    except ValueError:
        return False
    return abs((ta - tb).total_seconds()) <= 1


def canon(x):
    return json.dumps(x, sort_keys=True, default=str)


def round_floats(x):
    if isinstance(x, float):
        return round(x, 4)
    if isinstance(x, dict):
        return {k: round_floats(v) for k, v in x.items()}
    if isinstance(x, list):
        return [round_floats(v) for v in x]
    return x


OPPOSITE = {frozenset(p) for p in (('MC', 'IC'), ('Asc', 'Desc'), ('North Node', 'South Node'),
                                    ('Dark Moon', 'Purple Clouds'))}
SKIP_KEYS = {'timingMs', 'elapsedMs', 'computeMs'}


def opposite_tie(a, b):
    ia, ib = a.get('id'), b.get('id')
    if ia == ib or frozenset((ia, ib)) not in OPPOSITE:
        return False
    xa, xb = a.get('asp'), b.get('asp')
    return isinstance(xa, (int, float)) and isinstance(xb, (int, float)) and abs(xa + xb - 180) < 1e-9


def doubles(text):
    """base64 → 一串小端双精度数;不是这种东西 = None。"""
    try:
        raw = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return None
    return struct.unpack('<%dd' % (len(raw) // 8), raw) if raw and len(raw) % 8 == 0 else None


def walk_block(key, a, b, p, acc):
    """一个星历块逐数比。返回 False = 这两份不是星历块,照文字比。"""
    x, y = doubles(a), doubles(b)
    if x is None or y is None:
        return False
    if len(x) != len(y):
        acc.violations.append((p, 'block len', (len(x), len(y))))
        return True
    limits = [BLOCKS[key]] * len(x)
    if key == 'pos':                       # 每六个一组:位置三个、速度三个
        if len(x) % 6:
            return False
        for i in range(0, len(x), 6):
            r = math.sqrt(sum(v * v for v in x[i:i + 3]))
            limits[i:i + 6] = [r * POS_TOL] * 3 + [r * VEL_TOL] * 3
    acc.blocks += 1
    for i, (u, v, lim) in enumerate(zip(x, y, limits)):
        if u != u or v != v:
            if (u != u) != (v != v):
                acc.violations.append(('%s[%d]' % (p, i), 'block nan', (u, v)))
                return True
        elif u != v:
            if not abs(u - v) <= lim:
                acc.violations.append(('%s[%d]' % (p, i), 'block num', (u, v)))
                return True
            acc.block_use = max(acc.block_use, abs(u - v) / lim)
    return True


class Acc(object):
    def __init__(self):
        self.violations = []
        self.num_diff = 0
        self.max_num = (0.0, None)
        self.dt_1s = 0
        self.reordered = 0
        self.ties = 0
        self.zero_arc = 0
        self.flat = 0
        self.blocks = 0
        self.block_use = 0.0       # 星历块里离限度最近的那个数,用掉了限度的几成


WINDOW = 4


def merge(acc, sub):
    acc.violations += sub.violations
    acc.num_diff += sub.num_diff
    acc.dt_1s += sub.dt_1s
    acc.reordered += sub.reordered
    acc.ties += sub.ties
    acc.zero_arc += sub.zero_arc
    acc.flat += sub.flat
    acc.blocks += sub.blocks
    acc.block_use = max(acc.block_use, sub.block_use)
    if sub.max_num[0] > acc.max_num[0]:
        acc.max_num = sub.max_num


def arcs_of(rows):
    """排盘接口的主限表(每行 [弧, 应点, 所向点, …])→ 各行的弧;不是这种表 = None。"""
    if rows and all(isinstance(v, list) and len(v) >= 3 and isinstance(v[0], (int, float)) and isinstance(v[1], str) and isinstance(v[2], str) for v in rows):
        return [float(v[0]) for v in rows]
    return None


def may_swap(a, b):
    """这两个数组里的行可不可以只是先后不同。"""
    if not a:
        return False
    if all(isinstance(v, dict) for v in a + b):
        return True
    x, y = arcs_of(a), arcs_of(b)
    return x is not None and y is not None and all(abs(u - v) <= ABS_TOL for u, v in zip(x, y))


def walk(a, b, p, acc):
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            acc.violations.append((p, 'keys', sorted(set(a) ^ set(b))[:5]))
        skip = set(SKIP_KEYS)
        if opposite_tie(a, b):
            acc.ties += 1
            skip |= {'id', 'asp'}
        if all(isinstance(d.get(k), str) for d in (a, b) for k in CLOCK) \
                and (a['date'], a['time']) != (b['date'], b['time']) \
                and dt_close('%(date)s %(time)s' % a, '%(date)s %(time)s' % b):
            acc.dt_1s += 1   # 日期与钟点分两格写的同一个时刻(天象单子)
            skip |= set(CLOCK)
        if a.get('kind') in FLAT_KINDS and a['kind'] == b.get('kind') and 'date' not in a \
                and all(isinstance(d.get('jd'), (int, float)) for d in (a, b)) and ABS_TOL < abs(a['jd'] - b['jd']) <= FLAT_JD_TOL:
            acc.flat += 1
            skip.add('jd')
        for k in a:
            if k in b and k not in skip:
                if k in BLOCKS and isinstance(a[k], str) and isinstance(b[k], str) and a[k] != b[k] \
                        and walk_block(k, a[k], b[k], '%s.%s' % (p, k), acc):
                    continue
                walk(a[k], b[k], '%s.%s' % (p, k), acc)
        return
    if isinstance(a, list) and isinstance(b, list):
        if a and b and all(isinstance(v, dict) and 'arc' in v for v in a + b):
            # 主限表行:i 只是行序号,换序 / 零弧边界行增减都会让它整体错位,不比
            a = [{k: v for k, v in r.items() if k != 'i'} for r in a]
            b = [{k: v for k, v in r.items() if k != 'i'} for r in b]
            za = [v for v in a if isinstance(v['arc'], (int, float)) and abs(v['arc']) <= ABS_TOL]
            zb = [v for v in b if isinstance(v['arc'], (int, float)) and abs(v['arc']) <= ABS_TOL]
            if len(za) != len(zb):
                acc.zero_arc += abs(len(za) - len(zb))
                a = [v for v in a if v not in za]
                b = [v for v in b if v not in zb]
        if len(a) != len(b):
            acc.violations.append((p, 'len', (len(a), len(b))))
            return
        sub = Acc()
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, '%s[%d]' % (p, i), sub)
        if sub.violations and may_swap(a, b):
            # 并列项只是先后不同:逐行在前后 WINDOW 行内找一个逐项等价的对应行
            sub2 = Acc()
            used = set()
            for i, x in enumerate(a):
                hit = None
                for j in sorted(range(max(0, i - WINDOW), min(len(b), i + WINDOW + 1)), key=lambda j: abs(j - i)):
                    if j in used:
                        continue
                    probe = Acc()
                    walk(x, b[j], '%s[%d~%d]' % (p, i, j), probe)
                    if not probe.violations:
                        hit = (j, probe)
                        break
                if hit is None:
                    sub2.violations.append(('%s[%d]' % (p, i), 'unmatched', None))
                    break
                used.add(hit[0])
                merge(sub2, hit[1])
            if not sub2.violations:
                sub2.reordered += 1
                sub = sub2
        merge(acc, sub)
        return
    if isinstance(a, bool) or isinstance(b, bool):
        if a != b:
            acc.violations.append((p, 'bool', (a, b)))
        return
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        d = abs(float(a) - float(b))
        if d == 0:
            return
        if abs(d - 360.0) <= ABS_TOL:
            d = abs(d - 360.0)
        acc.num_diff += 1
        if d > acc.max_num[0]:
            acc.max_num = (d, p)
        if d > max(ABS_TOL, REL_TOL * abs(float(a))):
            acc.violations.append((p, 'num', (a, b)))
        return
    if isinstance(a, str) and isinstance(b, str):
        if a == b:
            return
        if dt_close(a, b):
            acc.dt_1s += 1
            return
        acc.violations.append((p, 'text', (a[:60], b[:60])))
        return
    if a != b:
        acc.violations.append((p, 'type', (type(a).__name__, type(b).__name__)))


def main(cases_path, native_path, pyo_path):
    cases = {c['id']: c for c in json.load(open(cases_path, encoding='utf-8'))}
    nmeta, nat = load(native_path)
    pmeta, pyo = load(pyo_path)
    stats = {}
    bad = []
    max_num = (0.0, None, None)
    for cid in sorted(cases):
        path = cases[cid]['path']
        s = stats.setdefault(path, {'n': 0, 'byte': 0, 'equiv': 0, 'bad': 0, 'dt': 0, 'reorder': 0, 'ties': 0, 'zero': 0,
                                    'flat': 0, 'blocks': 0, 'use': 0.0,
                                    'nat': [], 'pyo': []})
        s['n'] += 1
        a, b = nat.get(cid), pyo.get(cid)
        if a is None or b is None:
            s['bad'] += 1
            bad.append((cid, path, 'missing row'))
            continue
        s['nat'].append(a['ms'])
        s['pyo'].append(b['ms'])
        if a['err'] or b['err']:
            if (a['err'] or '').split(':')[0] == (b['err'] or '').split(':')[0] and a['err'] and b['err']:
                s['equiv'] += 1
            else:
                s['bad'] += 1
                bad.append((cid, path, 'error', a['err'], b['err']))
            continue
        if a['out'] == b['out']:
            s['byte'] += 1
            continue
        acc = Acc()
        walk(json.loads(a['out']), json.loads(b['out']), '', acc)
        if acc.violations:
            s['bad'] += 1
            bad.append((cid, path, acc.violations[:4]))
        else:
            s['equiv'] += 1
            s['dt'] += acc.dt_1s
            s['reorder'] += acc.reordered
            s['ties'] += acc.ties
            s['zero'] += acc.zero_arc
            s['flat'] += acc.flat
            s['blocks'] += acc.blocks
            s['use'] = max(s['use'], acc.block_use)
        if acc.max_num[0] > max_num[0]:
            max_num = (acc.max_num[0], cid, acc.max_num[1])
    print('import:原生 %.0f ms / Pyodide %.0f ms' % (nmeta['import_ms'], pmeta['import_ms']))
    for path, s in stats.items():
        print('%-20s %3d 例 | 逐字节 %3d | 数值等价 %3d | 越线 %d | 时刻差1秒 %d 处 | 并列换序 %d 组 | 对冲平手 %d 处 | 零弧边界 %d 行 | 中位 原生 %.0f ms / Pyodide %.0f ms' % (
            path, s['n'], s['byte'], s['equiv'], s['bad'], s['dt'], s['reorder'], s['ties'], s['zero'],
            statistics.median(s['nat'] or [0]), statistics.median(s['pyo'] or [0])) + (
            ' | 星历块 %d 个,最多用到限度的 %.1f%%' % (s['blocks'], s['use'] * 100) if s['blocks'] else '') + (
            ' | 极值与留的时刻 %d 处' % s['flat'] if s['flat'] else ''))
    print('最大数值差 %.3g(例 %s %s)' % max_num)
    for b in bad[:40]:
        print('  越线', b)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:4]))
