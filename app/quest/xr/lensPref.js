// 沉浸放大镜的大小(面板「视角」页里选):四档,存在头显本机,下次进沉浸照旧。
// 档位只改镜面的半径(视场跟着放大,同一倍率下看到的天区更大);倍率仍由摇杆推拉。
import '../questStorageKeys';
import { safeLocalStorageSet } from '../../utils/safeStorage';
import { L } from '../questI18n';

export const LENS_SIZE_KEY = 'horosa.quest.xrLens.v1';
export const LENS_SIZES = [
	{ key: 's', factor: 0.75, label: ()=>L('小', 'Small') },
	{ key: 'm', factor: 1, label: ()=>L('中', 'Medium') },
	{ key: 'l', factor: 1.35, label: ()=>L('大', 'Large') },
	{ key: 'xl', factor: 1.75, label: ()=>L('特大', 'X-large') },
];
export const LENS_SIZE_DEFAULT = 'm';

export function readLensSize(){
	try{
		const v = window.localStorage.getItem(LENS_SIZE_KEY);
		return LENS_SIZES.some((x)=>x.key === v) ? v : LENS_SIZE_DEFAULT;
	}catch(e){
		return LENS_SIZE_DEFAULT;
	}
}

export function writeLensSize(key){
	if(LENS_SIZES.some((x)=>x.key === key)){
		safeLocalStorageSet(LENS_SIZE_KEY, key);   // 存不了就只这一次生效
	}
}

export function lensFactor(key){
	const hit = LENS_SIZES.find((x)=>x.key === key);
	return hit ? hit.factor : 1;
}

// 面板一行的按钮
export function lensItems(cur){
	return LENS_SIZES.map((x)=>({ id: `lens:${x.key}`, label: x.label(), active: x.key === cur }));
}

// 镜面的离屏贴图边长(像素):镜面变大,贴图跟着放大,特大档不发软;按 256 取整,封顶 2048
export const LENS_RT_BASE = 1024;
export function lensRtSize(factor){
	const f = Number.isFinite(factor) && factor > 1 ? factor : 1;
	return Math.min(2048, Math.ceil(LENS_RT_BASE * f / 256) * 256);
}
