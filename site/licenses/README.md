# 随第三方声明页走的许可文本

`scripts/notices.py` 组装声明页时用。前端各包、Python 依赖的许可文件都在它们自己的安装包里,构建时直接从那里抄,不放这里;
这里只收「装好的东西里没有带许可文件」的几样,逐字抄自本机装着的同一项目的正式发行包(年份、版本号随那一份):

| 文件 | 哪一样 | 抄自 |
|---|---|---|
| `mpl-2.0.txt` | Pyodide 所用的 Mozilla Public License 2.0 全文 | Python 包 pathspec 1.1.1 |
| `python.txt` | Python 解释器与标准库 | Homebrew python@3.14 |
| `stackframe.txt` | Pyodide 载入程序里的错误堆栈解析 | npm 包 stackframe |
| `emscripten.txt` | Emscripten 运行时 | npm 包 playwright-core 的 webp_codec.LICENSE |
| `musl.txt` | Emscripten 所用的 C 标准库 | Python 包 pandas 2.3.3 的 LICENSE |
| `llvm.txt` | Emscripten 所用的 LLVM 运行库 | conda libcxx 18.1.8 |
| `zlib.txt` | zlib | Homebrew node 的 LICENSE |
| `bzip2.txt` `expat.txt` | bzip2、Expat | conda bzip2 1.0.8、libexpat 2.6.2 |
| `libffi.txt` `mpdecimal.txt` `xz.txt` `zstd.txt` | libffi、libmpdec、liblzma、Zstandard | Homebrew 同名包 |
| `gpl-2.0.txt` | Moira 的规则表(七政四余盘的神煞) | Homebrew gnupg 2.5.20 的 COPYING.GPL2 |
| `sqlite.txt` | SQLite(公有领域) | conda sqlite 3.45.3 |
| `d3-celestial.txt` | 星座连线、星座界线、三垣的底稿数据 | d3-celestial 仓库的 LICENSE |
