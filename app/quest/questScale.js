// 头显版界面大小:整页缩放(documentElement.style.zoom,与桌面版「界面缩放」同一机制,zoomDomain 各处补偿照常生效)。
// 头显浏览器窗口是 2000×1070 布局像素、像素比 1(Quest 3 实测);桌面版版式按约 1440 宽设计,
// 「自动」档 = 窗口宽 / 1440,夹在 1.0–1.8 之间、取到 0.05。用户可在「显示」里改成固定档。
import './questStorageKeys';
import { safeLocalStorageSet } from '../utils/safeStorage';
import { L } from './questI18n';

export const SCALE_KEY = 'horosa.quest.uiScale.v1';
export const SHELL_ZOOM_KEY = 'horosa.shell.zoom';   // global.js 启动时读它(utils/shellZoom)
export const DESIGN_WIDTH = 1440;
export const SCALE_MIN = 1.0;
export const SCALE_MAX = 1.8;
// label 是取值器:按当前界面语言给
export const SCALE_PRESETS = [
	{ key: 'auto', get label(){ return L('界面大小：自动', 'Interface size: auto'); } },
	{ key: '1.2', get label(){ return L('界面小', 'Small interface'); } },
	{ key: '1.4', get label(){ return L('界面中', 'Medium interface'); } },
	{ key: '1.6', get label(){ return L('界面大', 'Large interface'); } },
];

export function autoScale(width){
	const raw = (Number(width) || DESIGN_WIDTH) / DESIGN_WIDTH;
	const snapped = Math.round(raw * 20) / 20;
	return Math.min(SCALE_MAX, Math.max(SCALE_MIN, snapped));
}

export function resolveScale(pref, width){
	if(pref && pref !== 'auto'){
		const v = Number(pref);
		if(Number.isFinite(v)){
			return Math.min(SCALE_MAX, Math.max(SCALE_MIN, v));
		}
	}
	return autoScale(width);
}

export function readScalePref(){
	try{
		return window.localStorage.getItem(SCALE_KEY) || 'auto';
	}catch(e){
		return 'auto';
	}
}

// 改界面大小:写偏好 + 写启动档(下次启动 global.js 直接用)+ 当场套用
export function applyScale(pref){
	const z = resolveScale(pref, window.innerWidth);
	// 存不了就只当场生效
	safeLocalStorageSet(SCALE_KEY, pref);
	safeLocalStorageSet(SHELL_ZOOM_KEY, String(z));
	document.documentElement.style.zoom = String(z);
	window.dispatchEvent(new Event('resize'));
	return z;
}
