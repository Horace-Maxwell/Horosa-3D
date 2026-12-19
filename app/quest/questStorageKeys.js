// 头显版自己的本机存储键,在头显版代码里自行登记进存储键表(桌面版的写入闸只认登记过的键)。
// 重复登记无害:已登记的键原样跳过。所有写这些键的模块都先 import 本文件。
import { STORAGE_KEY_REGISTRY } from '../utils/storageKeyRegistry';

export const QUEST_STORAGE_KEYS = [
	{ key: 'horosa.quest.profiles.v1', kind: 'user-data', backup: true, format: 'json', restoreReplace: '头显版的命盘列表,整份随头显本机走', label: '头显版命盘列表' },
	{ key: 'horosa.quest.session.v1', kind: 'settings', backup: true, format: 'json', label: '头显版上次状态(当前命盘 / 模块)' },
	{ key: 'horosa.quest.uiScale.v1', kind: 'device-local', backup: false, label: '头显版界面大小' },
	{ key: 'horosa.quest.xrLens.v1', kind: 'device-local', backup: false, label: '头显版沉浸放大镜大小' },
	{ key: 'horosa.quest.xrLabel.v1', kind: 'device-local', backup: false, label: '头显版沉浸天文馆名牌大小' },
	{ key: 'horosa.quest.xrSound.v1', kind: 'device-local', backup: false, label: '头显版沉浸手势音效开关' },
	{ key: 'horosa.quest.lang.v1', kind: 'settings', backup: true, format: 'text', label: '头显版界面语言(英文 / 中文)' },
];

QUEST_STORAGE_KEYS.forEach((e)=>{
	if(!STORAGE_KEY_REGISTRY.some((x)=>x.key === e.key)){
		STORAGE_KEY_REGISTRY.push(e);
	}
});
