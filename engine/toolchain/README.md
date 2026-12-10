# 头显版引擎工具链

`build_engine.py` 从本机缓存 `~/Library/Caches/horosa-quest/` 取运行时与依赖(不进仓库,体积大且可再生):

| 目录 | 内容 | 来历 |
|---|---|---|
| `pyodide-314.0.8/` | `pyodide.mjs` `pyodide.asm.mjs` `pyodide.asm.wasm` `python_stdlib.zip` `pyodide-lock.json` | Pyodide 官方发布包 314.0.8(Python 3.14.2 / Emscripten 5.0.3) |
| `wheels/` | `jsonpickle` `pyyaml` `six` `python_dateutil` | Pyodide 314.0.8 官方包仓库对应 wheel |
| `wheels/` | `pyswisseph-2.10.3.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl` | 本仓自编:pyodide-build + Emscripten 5.0.3 交叉编译 pyswisseph 2.10.3.2 源码 |

sha256(以此核对缓存未被替换):

```
e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329  pyodide-314.0.8/pyodide.asm.wasm
6e52effb8cdc51136ecb4cfd377eac3174324cc0c4ba136ebb5183393d41a6be  wheels/pyswisseph-2.10.3.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl
bb141da6057898aa2438ff268362b126826c812a1721e31cf08a6e142910dc91  wheels/jsonpickle-4.1.1-py3-none-any.whl
a05d2a48c13ed72a8c60c73b30b753a25c3a591bb66c15428b7e95e69a9e806f  wheels/pyyaml-6.0.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl
228c50f73aa7addf2c2ccf2979c256802a59ab69cad8152b31b9443cc8140f42  wheels/six-1.17.0-py2.py3-none-any.whl
9b13365edf9c188f570baf9c540bbb3029ada2a2dacb9694b3659941693ee9e5  wheels/python_dateutil-2.9.0.post0-py2.py3-none-any.whl
```

重建 pyswisseph wasm wheel 的步骤见 `docs/QUEST_PLAYBOOK.md`「工具链」。
