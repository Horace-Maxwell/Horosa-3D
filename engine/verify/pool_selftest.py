# -*- coding: utf-8 -*-
"""线程池替身(engine/py/serial_pool.py)的自检,原生与引擎包里各跑一遍(run_wasm.mjs 的第五个参数)。全过退出 0。

  · 南纬盘按涵义星座读算得出来,各点黄经恰比天文星座那张多 180°,赤经赤纬不变;北纬盘带着这一项来问,结果与不带时相同;
  · 原生:同一批盘用真的线程池与替身各算一遍,回答逐字节相同;
  · 原生:计算源码里除了已知的那一处,没有别的地方开线程池、开进程 —— 多出来就要再看一眼头显里走不走得到;
  · 引擎包里:换上的确实是替身。
"""
import json
import os
import re
import sys

import cases
import horosa_engine
import serial_pool

KNOWN = {'astrostudy/perchart_parts/houses.py', 'astrostudy/perchart.py'}      # 后一处只导入,没有用
FAILS = []


def ask(body):
    return json.loads(horosa_engine.call('/', json.dumps(body)))


def strip(out):
    out = json.loads(json.dumps(out))
    (out.get('params') or {}).pop('southchart', None)
    return out


def spots(out):
    return {o['id']: o for o in out['chart']['objects'] + out['chart']['houses']}


def turned():
    n = 0
    for c in cases.south_charts():
        body = c['body']
        south, plain = ask(body), ask(dict(body, southchart=False))
        if 'err' in south or 'err' in plain:
            FAILS.append('算不出 %r:%r / %r' % (body, south.get('err'), plain.get('err')))
            continue
        a, b = spots(south), spots(plain)
        turn = 180.0 if 's' in body['lat'] else 0.0
        for k in b:
            if k not in a:
                FAILS.append('少了 %s' % k)
                continue
            # 福点整宫制的宫从福点所在的座起:两张盘里福点差 180°,各宫也差 180°
            gap = abs((a[k]['lon'] - b[k]['lon'] - turn + 180.0) % 360.0 - 180.0)
            if gap > 1e-9:
                FAILS.append('%s %s 差 %r 度 %r' % (body['lat'], k, gap, body))
            for q in ('ra', 'decl'):
                if q in b[k] and abs(a[k].get(q, 999.0) - b[k][q]) > 1e-9:
                    FAILS.append('%s 的 %s 不该变:%r / %r' % (k, q, a[k].get(q), b[k][q]))
        n += 1
    return n


def same_as_threads():
    from astrostudy.perchart_parts import houses
    real = houses.ThreadPool
    if real is serial_pool.SerialPool:
        FAILS.append('原生一侧用的也是替身,比不出什么')
        return 0
    n = 0
    for c in cases.south_charts():
        got = []
        for pool in (real, serial_pool.SerialPool):
            houses.ThreadPool = pool
            try:
                got.append(json.dumps(strip(ask(c['body'])), sort_keys=True))
            finally:
                houses.ThreadPool = real
        n += 1
        if got[0] != got[1]:
            FAILS.append('真的线程池与替身算得不同 %r' % (c['body'],))
    return n


def others():
    """计算源码里还有谁在开线程池、开进程。"""
    root = os.getcwd()
    for base in (root, os.path.join(root, '..', 'flatlib-ctrad2')):
        for cur, dirs, names in os.walk(base):
            dirs[:] = [d for d in dirs if d not in ('tests', 'test', 'tools', '__pycache__')]
            for f in names:
                if not f.endswith('.py'):
                    continue
                path = os.path.join(cur, f)
                with open(path, encoding='utf-8') as fh:
                    text = fh.read()
                if re.search(r'^\s*(from|import)\s+(multiprocessing|concurrent)\b', text, re.M) and os.path.relpath(path, root) not in KNOWN:
                    FAILS.append('多了一处开线程池 / 进程的:%s' % os.path.relpath(path, root))


def pool_itself():
    p = serial_pool.SerialPool(8)
    if p.map(lambda x: x * 2, range(5)) != [0, 2, 4, 6, 8] or p.starmap(lambda a, b: a + b, [(1, 2)]) != [3]:
        FAILS.append('替身的 map 不对')
    p.close()
    p.join()
    try:
        p.map(abs, [1])
        FAILS.append('关了的池子还肯做')
    except ValueError:
        pass


def main():
    pool_itself()
    n = turned()
    if sys.platform == 'emscripten':
        from astrostudy.perchart_parts import houses
        if houses.ThreadPool is not serial_pool.SerialPool:
            FAILS.append('引擎包里没换上替身')
        extra = '换上了替身'
    else:
        extra = '与真的线程池逐字节相同 %d 例' % same_as_threads()
        others()
    for f in FAILS[:10]:
        print(f)
    print('线程池替身自检:%d 例,%s,%s' % (n, extra, '失败 %d 处' % len(FAILS) if FAILS else '全过'))
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
