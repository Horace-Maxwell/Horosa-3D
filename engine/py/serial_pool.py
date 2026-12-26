# -*- coding: utf-8 -*-
"""线程池的替身:浏览器里的 Python 起不了线程,也没有 _multiprocessing 这个原生模块。

计算源码只在一处用线程池(astrostudy/perchart_parts/houses.py:南半球按涵义星座排盘时,把各点逐个转 180°),各点互不相干,
挨个做与分给八条线程做得数一样。源码写的是 from multiprocessing.dummy import Pool,名字在导入时就取走 —— 所以要赶在它前面换上
(horosa_engine.py 一开头)。只在头显里换;原生一侧照用真的线程池,对拍比的就是真的与替身。
"""
import sys


class SerialPool(object):
    """只做源码用得到的那几样:map / starmap / imap / apply,按次序一个个做完。出错当场抛给调用方,与真的 map 相同。"""

    def __init__(self, processes=None, initializer=None, initargs=()):
        if processes is not None and processes < 1:
            raise ValueError('Number of processes must be at least 1')
        self._open = True
        if initializer is not None:
            initializer(*initargs)

    def _check(self):
        if not self._open:
            raise ValueError('Pool not running')

    def map(self, func, iterable, chunksize=None):
        self._check()
        return [func(x) for x in iterable]

    def starmap(self, func, iterable, chunksize=None):
        self._check()
        return [func(*x) for x in iterable]

    def imap(self, func, iterable, chunksize=1):
        return iter(self.map(func, iterable))

    imap_unordered = imap

    def apply(self, func, args=(), kwds=None):
        self._check()
        return func(*args, **(kwds or {}))

    def close(self):
        self._open = False

    terminate = close

    def join(self):
        if self._open:
            raise ValueError('Pool is still running')

    def __enter__(self):
        self._check()
        return self

    def __exit__(self, *exc):
        self.close()


def install(platform=sys.platform):
    """头显里换上替身,返回换了没有。"""
    if platform != 'emscripten':
        return False
    import multiprocessing.dummy as dummy
    dummy.Pool = SerialPool
    return True
