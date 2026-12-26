# -*- coding: utf-8 -*-
"""numpy 替身:桌面版的星历取样(astrostudy/sky_ephemeris.py)只用到下面这几样,头显的引擎包不带真 numpy ——
它有好几兆,又是原生扩展,进不了内存快照(见 engine/precompile.mjs)。

只有双精度浮点。逐元素的运算(除、叉乘、角度换算、unwrap)与 numpy 逐位相同;连乘带加的(dot / norm / @)numpy 交给
线性代数库,融不融合乘加看机器,最多差末一两位。engine/verify/numpy_selftest.py 拿真 numpy 逐项对照。
没列出的名字一律当场报错,不悄悄给近似的东西。
"""
import math
from array import array as _buf

nan = float('nan')
pi = math.pi
_D2R, _R2D, _TAU = pi / 180.0, 180.0 / pi, 2 * pi


def __getattr__(name):
    raise AttributeError('numpy 替身里没有 %s:桌面版源码新用到了它,在 engine/py/numpy 里补上' % name)


def _count(shape):
    n = 1
    for k in shape:
        n *= k
    return n


class ndarray(object):
    __slots__ = ('_d', 'shape')

    def __init__(self, data, shape):
        self._d = data if isinstance(data, _buf) else _buf('d', data)
        self.shape = shape
        if len(self._d) != _count(shape):
            raise ValueError('cannot reshape array of size %d into shape %r' % (len(self._d), shape))

    ndim = property(lambda self: len(self.shape))
    size = property(lambda self: len(self._d))

    def __len__(self):
        return self.shape[0]

    def __iter__(self):
        return (self[i] for i in range(self.shape[0]))

    def _span(self, key):
        """下标(一个数,或从前往后的几个)→ (起点, 个数, 剩下的形状)。负数从尾上数;切片不支持。"""
        at, left = 0, self.shape
        for k in (key if type(key) is tuple else (key,)):
            if not left:
                raise IndexError('too many indices for array')
            n = left[0]
            if type(k) is not int:
                raise TypeError('numpy 替身的下标只认整数')
            if not -n <= k < n:
                raise IndexError('index %d is out of bounds for axis with size %d' % (k, n))
            left = left[1:]
            at += (k % n) * _count(left)
        return at, _count(left), left

    def __getitem__(self, key):
        at, n, left = self._span(key)
        return ndarray(self._d[at:at + n], left) if left else self._d[at]

    def __setitem__(self, key, value):
        at, n, left = self._span(key)
        if not left:
            self._d[at] = value
            return
        row = value._d if isinstance(value, ndarray) else _buf('d', value)
        if len(row) != n or (isinstance(value, ndarray) and value.shape != left):
            raise ValueError('could not broadcast input array into shape %r' % (left,))
        self._d[at:at + n] = row

    def __truediv__(self, k):
        if isinstance(k, ndarray):
            return NotImplemented
        return ndarray([x / k for x in self._d], self.shape)

    def __matmul__(self, other):
        (n, m), (m2, p) = self.shape, other.shape
        if m != m2:
            raise ValueError('matmul: shapes %r and %r do not match' % (self.shape, other.shape))
        a, b, out = self._d, other._d, _buf('d')
        for i in range(n):
            for j in range(p):
                s = a[i * m] * b[j]
                for k in range(1, m):
                    s += a[i * m + k] * b[k * p + j]
                out.append(s)
        return ndarray(out, (n, p))

    @property
    def T(self):
        n, m = self.shape
        return ndarray([self._d[i * m + j] for j in range(m) for i in range(n)], (m, n))

    def reshape(self, *shape):
        return ndarray(self._d[:], shape[0] if type(shape[0]) is tuple else shape)

    def tolist(self):
        return self._d.tolist() if len(self.shape) == 1 else [row.tolist() for row in self]

    def tobytes(self):
        return self._d.tobytes()      # 小端:头显(WebAssembly)与本机都是


def _is_f8(dtype):
    if dtype not in (None, float, '<f8', 'f8', 'float64'):
        raise TypeError('numpy 替身只有双精度浮点:%r' % (dtype,))


def _shape(shape):
    return shape if type(shape) is tuple else (shape,)


def array(values, dtype=None):
    _is_f8(dtype)
    if isinstance(values, ndarray):
        return ndarray(values._d[:], values.shape)
    d = _buf('d', values)             # 一维;里头还套着一层的会当场报错
    return ndarray(d, (len(d),))


def asarray(a, dtype=None):
    _is_f8(dtype)
    return a if isinstance(a, ndarray) else array(a)


def full(shape, value):
    shape = _shape(shape)
    return ndarray(_buf('d', (value,)) * _count(shape), shape)


def empty(shape):
    return full(shape, 0.0)


def stack(rows, axis=0):
    if axis not in (0, 1) or any(r.shape != rows[0].shape or len(r.shape) != 1 for r in rows):
        raise ValueError('numpy 替身的 stack 只叠一样长的一维数组')
    out = ndarray([x for r in rows for x in r._d], (len(rows), len(rows[0]._d)))
    return out.T if axis else out


def cross(a, b):
    a0, a1, a2 = a._d
    b0, b1, b2 = b._d
    return ndarray((a1 * b2 - a2 * b1, a2 * b0 - a0 * b2, a0 * b1 - a1 * b0), (3,))


def dot(a, b):
    if len(a.shape) != 1 or a.shape != b.shape:
        raise ValueError('numpy 替身的 dot 只认一样长的一维数组')
    s = 0.0
    for x, y in zip(a._d, b._d):
        s += x * y
    return s


class linalg(object):
    @staticmethod
    def norm(v):
        s = 0.0
        for x in v._d:
            s += x * x
        return math.sqrt(s)


def isfinite(x):
    return math.isfinite(x)


def radians(a):
    return ndarray([x * _D2R for x in a._d], a.shape)


def degrees(a):
    return ndarray([x * _R2D for x in a._d], a.shape)


def unwrap(p):
    """相邻两点跳过半圈的,补整圈(逐步照 numpy.unwrap 的算法)。"""
    d = p._d
    out, up = _buf('d', d[:1]), 0.0
    for i in range(1, len(d)):
        dd = d[i] - d[i - 1]
        m = (dd + pi) % _TAU - pi
        if m == -pi and dd > 0:
            m = pi
        up += 0.0 if abs(dd) < pi else m - dd
        out.append(d[i] + up)
    return ndarray(out, p.shape)
