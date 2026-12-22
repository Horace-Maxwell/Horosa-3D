#!/usr/bin/env python3
"""星表对照:python3 compare_stars.py <原生导出> <随包的 stars.json>。不一致 exit 1。"""
import json
import sys

TOL = 1e-9


def walk(a, b, path='$'):
    """逐项走一遍,给出第一处不同;一致 = None。"""
    if isinstance(a, bool) or isinstance(b, bool) or not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
        if type(a) is not type(b):
            return '{0}: {1} / {2}'.format(path, type(a).__name__, type(b).__name__)
        if isinstance(a, dict):
            if set(a) != set(b):
                return '{0}: 键不同 {1}'.format(path, sorted(set(a) ^ set(b))[:5])
            return next((d for d in (walk(a[k], b[k], path + '.' + k) for k in a) if d), None)
        if isinstance(a, list):
            if len(a) != len(b):
                return '{0}: 个数 {1} / {2}'.format(path, len(a), len(b))
            return next((d for d in (walk(x, y, '{0}[{1}]'.format(path, i)) for i, (x, y) in enumerate(zip(a, b))) if d), None)
        return None if a == b else '{0}: {1!r} / {2!r}'.format(path, a, b)
    return None if abs(a - b) <= TOL * max(1.0, abs(a)) else '{0}: {1} / {2}'.format(path, a, b)


def size(v):
    return sum(map(size, v.values())) if isinstance(v, dict) else sum(map(size, v)) if isinstance(v, list) else 1


if __name__ == '__main__':
    one, two = (json.load(open(p, encoding='utf-8')) for p in sys.argv[1:3])
    diff = walk(one, two)
    if diff:
        print('✗ 星表不一致 ' + diff)
        sys.exit(1)
    if size(one) < 8000:
        print('✗ 星表只有 {0} 项'.format(size(one)))
        sys.exit(1)
    print('✓ 星表一致,{0} 项'.format(size(one)))
