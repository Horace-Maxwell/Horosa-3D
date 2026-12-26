// 沉浸里天文馆名牌(星名、行星名、黄道 / 赤道、宿区间、刻度字……)的最小视角(面板「视角」页里选):四档,存在头显本机。
// 头显里不能像平面画面那样拉近看字:比这个视角小的名牌放大到这么大(天文馆见 sky/SkyLabels.js,球的模块见 legible3.js)。
// 1 度 ≈ 头显屏幕中央 25 个像素;中文字 1.5 度(约 37 像素)隔着整个天穹也认得清。
import '../questStorageKeys';
import { safeLocalStorageSet } from '../../utils/safeStorage';
import { L } from '../questI18n';

export const LABEL_SIZE_KEY = 'horosa.quest.xrLabel.v1';
export const LABEL_SIZES = [
	{ key: 'm', deg: 1, label: ()=>L('标准', 'Normal') },
	{ key: 'l', deg: 1.5, label: ()=>L('大', 'Large') },
	{ key: 'xl', deg: 2.2, label: ()=>L('特大', 'X-large') },
	{ key: 'xxl', deg: 3, label: ()=>L('超大', 'Huge') },
];
export const LABEL_SIZE_DEFAULT = 'l';

export function readLabelSize(){
	try{
		const v = window.localStorage.getItem(LABEL_SIZE_KEY);
		return LABEL_SIZES.some((x)=>x.key === v) ? v : LABEL_SIZE_DEFAULT;
	}catch(e){
		return LABEL_SIZE_DEFAULT;
	}
}

export function writeLabelSize(key){
	if(LABEL_SIZES.some((x)=>x.key === key)){
		safeLocalStorageSet(LABEL_SIZE_KEY, key);   // 存不了就只这一次生效
	}
}

export function labelDeg(key){
	const hit = LABEL_SIZES.find((x)=>x.key === key) || LABEL_SIZES.find((x)=>x.key === LABEL_SIZE_DEFAULT);
	return hit.deg;
}

// 面板一行的按钮
export function labelItems(cur){
	return LABEL_SIZES.map((x)=>({ id: `label:${x.key}`, label: x.label(), active: x.key === cur }));
}
