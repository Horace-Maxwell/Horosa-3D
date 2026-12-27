// 头显版自己的本机存储键,在头显版代码里自行登记进存储键表(桌面版的写入闸只认登记过的键)。
// 重复登记无害:已登记的键原样跳过。所有写这些键的模块都先 import 本文件。
import { STORAGE_KEY_REGISTRY } from '../utils/storageKeyRegistry';

export const QUEST_STORAGE_KEYS = [
	{ key: 'horosa.quest.profiles.v1', kind: 'user-data', backup: true, format: 'json', restoreReplace: '头显版的命盘列表,整份随头显本机走', label: '头显版命盘列表' },
	{ key: 'horosa.quest.session.v1', kind: 'settings', backup: true, format: 'json', label: '头显版上次状态(当前命盘 / 模块)' },
	{ key: 'horosa.quest.draft.v1', kind: 'device-local', backup: false, label: '头显版改到一半、还没起盘的命盘(起了盘、存了或撤掉就没了)' },
	{ key: 'horosa.quest.home.v1', kind: 'device-local', backup: false, label: '头显版按系统时区认出的所在城市' },
	{ key: 'horosa.quest.uiScale.v1', kind: 'device-local', backup: false, label: '头显版界面大小' },
	{ key: 'horosa.quest.xrLens.v1', kind: 'device-local', backup: false, label: '头显版沉浸放大镜大小' },
	{ key: 'horosa.quest.xrLabel.v1', kind: 'device-local', backup: false, label: '头显版沉浸天文馆名牌大小' },
	{ key: 'horosa.quest.xrSound.v1', kind: 'device-local', backup: false, label: '头显版沉浸手势音效开关' },
	{ key: 'horosa.quest.skyDefaults.v1', kind: 'device-local', backup: false, label: '头显版天文馆的新出厂图层补开过没有' },
	{ key: 'horosa.quest.trueSize.v1', kind: 'device-local', backup: false, label: '头显版天文馆的日月行星按真实大小画' },
	{ key: 'horosa.quest.room.v1', kind: 'device-local', backup: false, label: '头显版下次打开时看见房间(混合现实)' },
	{ key: 'horosa.quest.roomLook.v1', kind: 'device-local', backup: false, label: '头显版看见房间时压暗还是全亮' },
	{ key: 'horosa.quest.roomTry.v1', kind: 'device-local', backup: false, label: '头显版正在试开混合现实会话(没成就关掉)' },
	{ key: 'horosa.quest.ambience.v1', kind: 'device-local', backup: false, label: '头显版天文馆环境声开关' },
	{ key: 'horosa.quest.chartPrefs.v1', kind: 'settings', backup: true, format: 'json', label: '头显版 3D 星盘显示哪些星体、希腊点、盘面选项与容许度' },
	{ key: 'horosa.quest.skyStock.v1', kind: 'cache', label: '头显版天文馆的星历存货(引擎算好的一段,没了会再要)' },
	{ key: 'horosa.quest.nextOpen.v1', kind: 'cache', label: '头显版下次打开会是哪一页、哪一刻(启动脚本看的,没了会再记)' },
	{ key: 'horosa.quest.keep.v1', kind: 'device-local', backup: false, label: '头显版换模块时最多留着几个不拆(测速用;没有就照缺省)' },
	{ key: 'horosa.quest.lang.v1', kind: 'settings', backup: true, format: 'text', label: '头显版界面语言(英文 / 中文)' },
];

QUEST_STORAGE_KEYS.forEach((e)=>{
	if(!STORAGE_KEY_REGISTRY.some((x)=>x.key === e.key)){
		STORAGE_KEY_REGISTRY.push(e);
	}
});
