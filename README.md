# 星阙 3D(头显版)

[星阙 Horosa](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-MacOS) 的三个 3D 模块(天文馆 / 主限法天球 / 3D 星盘)做成的 Meta Quest 应用。
**完全离线**:计算引擎是星阙的计算服务源码,原样跑在头显浏览器的 WebAssembly Python(Pyodide)里;不联网、不上传任何数据。

技术总纲(架构、引擎打包与验收、沉浸模式、站点与离线缓存、上架材料):[docs/QUEST_PLAYBOOK.md](docs/QUEST_PLAYBOOK.md)。

## 与星阙主仓的关系

本仓只放头显版自己的东西(头显前端入口、引擎打包与对拍、站点、上架材料)。前端组件与计算引擎一律取自星阙主仓(上面的公开仓库):

- `HOROSA_REF` 钉住主仓的一个提交;`scripts/horosa_src.sh` 把它展开到 `build/horosa-src/`,再叠上本仓的 `app/quest/` 与 `app/.umirc.quest.js`。
- 主仓位置缺省是同级目录 `../Horosa-Public`(`HOROSA_REPO` 可改);没有就自动克隆到 `build/horosa-repo`。
  前端依赖在主仓检出的 `Horosa-Web/astrostudyui` 下 `npm install`(或用 `HOROSA_NODE_MODULES` 指向一份同版本依赖)。
- 头显版对主仓源码的少量改动(给别的宿主用的拾取 / 详情出口等)不进星阙仓,以补丁 `app/host/horosa-hooks.patch` 形式保存,展开源码后打上。
- 联调主仓未提交的改动:`HOROSA_WORKTREE=<主仓检出目录>`(只供调试,发版只认 `HOROSA_REF`)。

## 构建

需要 Node 18+、Python 3.11+。

```bash
bash scripts/test_quest.sh                                   # 测试
bash scripts/build_quest.sh                                  # 构建 → build/site(引擎工具链首次自动下载并核对 sha256)
python3 scripts/serve_site.py build/site 8813                # 本机预览(只绑 127.0.0.1)
```

## 许可

GNU Affero General Public License v3.0(见 [LICENSE](LICENSE)),与星阙主仓相同。
应用内「关于」页列出全部第三方组件及其许可;站点的 `licenses/` 目录随附全文。
