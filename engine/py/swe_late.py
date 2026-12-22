# -*- coding: utf-8 -*-
"""内存快照里的星历库占位模块(只在快照这条路上用;见 engine/boot.mjs、engine/precompile.mjs)。

星历库 swisseph 是原生扩展,它的代码不在解释器内存里,存不进快照。做快照时先用同名占位模块顶着:
常量照抄,函数是转手的小函数;导入期间真的调用了哪个函数就记下来。快照铺回来以后(thaw)装上真的库,
把占位模块里还是占位的名字逐个换成真的,再把记下的调用补做一遍。

计算源码在导入时会把 swisseph.set_ephe_path / close 换成自己的守卫函数:那两个名字已经不是占位的了,不动;
守卫函数手里攥着的旧引用是转手函数,自会转到真的库上。
"""
import importlib
import sys
import types

# 导入期间允许发生的调用。多出别的 = 计算源码变了,补做一遍未必等价:构建时当场报错,别悄悄带病
REPLAYABLE = ('set_ephe_path',)

_REAL = None
_HOLD = None
_STUBS = {}
_CALLS = []


def _stub(name):
    def late(*args, **kwargs):
        if _REAL is None:
            if name not in REPLAYABLE:
                raise RuntimeError('swisseph.%s called while building the snapshot' % name)
            _CALLS.append((name, args, kwargs))
            return None
        return getattr(_REAL, name)(*args, **kwargs)
    late.__name__ = late.__qualname__ = name
    return late


def install(constants, functions, types_):
    """构建快照时:把占位模块放进 sys.modules。constants = {名字: 值};functions / types_ = 名字清单。"""
    global _HOLD
    mod = types.ModuleType('swisseph')
    for k, v in constants.items():
        setattr(mod, k, v)
    for k in functions:
        _STUBS[k] = _stub(k)
        setattr(mod, k, _STUBS[k])
    for k in types_:
        # 异常类:源码只在 except 子句里用到(执行时才取),占位只为让名字存在
        _STUBS[k] = type(k, (Exception,), {})
        setattr(mod, k, _STUBS[k])
    sys.modules['swisseph'] = mod
    _HOLD = mod
    return mod


def held():
    """源码里直接攥着占位类(不是函数)的地方:有就不能这么换(异常类对不上)。返回 [(模块, 名字)]。"""
    classes = [v for v in _STUBS.values() if isinstance(v, type)]
    out = []
    for name, mod in list(sys.modules.items()):
        if mod is None or mod is _HOLD or name == __name__:
            continue
        for k, v in list(getattr(mod, '__dict__', {}).items()):
            if any(v is c for c in classes):
                out.append((name, k))
    return out


def thaw():
    """快照铺回来以后:装真的星历库,换掉占位,补做导入期间的调用。"""
    global _REAL
    if _REAL is not None:
        return
    sys.modules.pop('swisseph', None)
    real = importlib.import_module('swisseph')
    for k, v in list(vars(real).items()):
        cur = _HOLD.__dict__.get(k)
        if k not in _HOLD.__dict__ or cur is _STUBS.get(k, _HOLD) or k in ('__file__', '__loader__', '__spec__', '__doc__'):
            setattr(_HOLD, k, v)
    _REAL = real
    sys.modules['swisseph'] = _HOLD
    for name, args, kwargs in _CALLS:
        getattr(real, name)(*args, **kwargs)
    # 随机数发生器的状态也在快照里:重新取种,免得每次开机都是同一串
    rnd = sys.modules.get('random')
    if rnd is not None:
        rnd.seed()
