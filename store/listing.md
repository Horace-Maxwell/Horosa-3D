# 星阙 3D · 商店文案(中 / 英)

> 贴进 Meta 开发者后台「商店详情」。各栏字数上限以后台输入框提示为准;超出时先删长描述的末段。
> 措辞纪律:只描述能看到、能操作的东西,不写「预测」「改运」「健康 / 寿命」类断语(商店内容政策红线)。

## 名称

- 中文:星阙 3D
- English: Horosa 3D

## 一句话简介

- 中文:在头显里看见星空、星盘与主限法天球。全部本机计算,断网可用。
- English: See the sky, your chart and primary directions in 3D. Everything is computed on the headset and works offline.

## 详细描述(中文)

星阙 3D 把星阙桌面版的三个立体模块带进头显:

天文馆:任选 1200 至 2999 年间的日期时刻与地点,看那一刻真实的天空。八千多颗恒星、行星、日月与二十八宿,可在地表仰望,也可退到天球之外看整体。

3D 星盘:宫位、行星与相位立体地排在天球上,回归或恒星黄道、多种宫制可切换,转动缩放随手看。

主限法天球:把主限推运画在天球上,0 至 100 岁的时间轴上逐条点开,顺向、逆向一目了然。

沉浸为先:一打开就站在天球正中、脚踩地面环视四周。要调时间、换命盘、开关星座连线与二十八宿,点视线下方的「调整」(或按 B / Y 键),面板浮在视线下方,不挡天空。手柄与手势都能用:扳机或食指拇指一捏就是点选;徒手时捏住拖动转动视角,双手捏住拉开、合拢就是放大、缩小。

全部计算都在头显本机完成:不注册、不联网、不上传。命盘只存在这台头显上,最多可存 200 个。

## Description (English)

Horosa 3D brings the three 3D modules of the Horosa desktop app to your headset:

Planetarium: pick any date, time and place between 1200 and 2999 and see the real sky at that moment, with more than 8,000 stars, the planets, the Sun and Moon, and the 28 lunar mansions. Look up from the ground or step outside the celestial sphere.

3D chart: houses, planets and aspects laid out on the celestial sphere. Switch between tropical and sidereal zodiacs and between house systems, then turn and zoom freely.

Primary-direction sphere: primary directions drawn on the sphere, with a 0 to 100 year timeline you can step through; direct and converse at a glance.

Immersive first: the app opens with you standing on the ground at the centre of the sky. To change the time, switch charts or toggle constellation lines and the lunar mansions, point at the "Menu" tab below your line of sight (or press B / Y); the panel floats low so it never blocks the sky. Works with controllers or hand tracking: pull the trigger or pinch to select; with bare hands, pinch and drag to turn, or pinch with both hands and pull apart or together to zoom in or out.

Everything is computed on the headset: no account, no network, no uploads. Charts stay on this headset; up to 200 can be saved.

## 关键词 / Keywords

天文馆, 星空, 星盘, 占星, 主限法, 二十八宿, 天球 / planetarium, night sky, astrology, birth chart, primary directions, celestial sphere

## 后台勾选建议(以后台当时的选项为准,由用户确认)

- 类别:教育(备选:生活方式)
- 舒适度:舒适(没有移动,没有强制转视角;人始终站在原地,站在球心时摇杆按 30° 分段转,捧在面前时才平滑转)
- 输入:手柄 + 手势追踪(真机把手势点选验过再勾手势)
- 内容分级问卷:无暴力、无用户交流、无应用内购买、无数据收集
- 隐私政策地址:站点下的 `privacy.html`(站点地址定下后填)
- 支持邮箱:同 `config/quest_release.json` 的 `supportEmail`

## 素材(由 `make_store_art.py` / `store_shots.mjs` 生成到 `build/store/`)

| 文件 | 用途 | 尺寸 |
|---|---|---|
| `cover-landscape-2560x1440.png` | 横版封面(中文字) | 2560×1440 |
| `cover-square-1440x1440.png` | 方版封面(中文字) | 1440×1440 |
| `cover-portrait-1008x1440.png` | 竖版封面(中文字) | 1008×1440 |
| `hero-3000x900.png` | 头图(10:3,中文字) | 3000×900 |
| `universal-2560x1440.png` | 通用底图(后台 Universal basic asset,Meta 自动裁四种封面;标题居中、四种裁法的安全区都留得住) | 2560×1440 |
| `en/` 下同名五张 | 英文版封面 / 头图(图标 + Horosa 3D),填 English (US) 时用 | 同上 |
| `icon-512.png` | **应用图标**(24 位、实心、直角、不带字):传后台的 **Icon** 一栏,头显应用库与商店显示的就是它;别拿方版封面或通用底图顶替 | 512 |
| `screenshots/01..05*.png` | 截图(3D 场景,不带文字说明,中英共用) | 2560×1440 |

`icon-1024.png` 会被 `assemble_site.py` 换成站点用的带透明圆角图标,不要拿它传商店。

封面以图标为主体、名称小字在下,不加副标题 / 标语(VRC.Quest.Asset.2);除 Icon 外每张都必须带应用全名(资产指南);文字不进四边出血区(Asset.3),字号不小于 24pt(Asset.8)。

尺寸依据 Meta 资产指南与开发者博客;上传前以后台预览框给的尺寸与安全区为准(封面上下各 20% 不放文字,生成脚本已遵守)。
