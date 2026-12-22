# 头显版引擎工具链

| 在哪 | 内容 | 来历 |
|---|---|---|
| 本机缓存 `~/Library/Caches/horosa-quest/pyodide-314.0.8/`(不进仓库) | `pyodide.mjs` `pyodide.asm.mjs` `pyodide.asm.wasm` `python_stdlib.zip` `pyodide-lock.json` | Pyodide 官方发布包 314.0.8(Python 3.14.2 / Emscripten 5.0.3);丢了从官方发布页重下解开即可 |
| 本目录 `wheels/`(进仓库) | `jsonpickle` `six` `python_dateutil` | Pyodide 314.0.8 官方包仓库对应 wheel |
| 本目录 `wheels/`(进仓库) | `pyswisseph-2.10.3.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl` | 自编:pyodide-build + Emscripten 5.0.3 交叉编译 pyswisseph 2.10.3.2 源码 |

`SHA256SUMS` 登记每个文件的内容;`build_engine.py` 打包前逐个核对,对不上就停。换版本时连同它一起更新。
