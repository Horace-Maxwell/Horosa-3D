// 照真的画法(drawPanel)把一块面板「画」一遍,画布是假的,只会量字宽:汉字一个字号宽,拉丁字母、数字按 0.54(真字体约 0.5,留一点余地;版面里估宽用的 0.58 更宽)。
import { drawPanel, PANEL_H, PANEL_W } from '../../xr/xrPanel';

const LATIN = 0.54;
const pen = ()=>{
	let size = 38;
	const own = {
		get font(){ return `${size}px x`; }, set font(v){ size = Number((/(\d+(?:\.\d+)?)px/.exec(v) || [])[1]) || size; },
		measureText: (t)=>({ width: Array.from(`${t}`).reduce((w, ch)=>w + (/[\u2E80-\uFFFF]/.test(ch) ? size : size * LATIN), 0) }),
	};
	return new Proxy(own, { get: (t, k)=>(k in t ? t[k] : ()=>null), set: (t, k, v)=>{ t[k] = v; return true; } });
};
/** 写不下、截掉了的字(命盘名是人起的,可长可短,不算) */
export const cuts = (lay, names = [])=>{ const out = []; drawPanel(pen(), {}, lay, null, null, (t)=>{ if(!names.includes(t)){ out.push(`${t}`); } }); return out; };
/** 版面的毛病:叠在一起、出了板、太矮、太窄(宽不到八十四的在头显里点不准)、超出能画的高度 */
export const faults = (lay, least = 84)=>{
	const bad = [], bs = lay.buttons;
	if(lay.overflow || lay.bottom > 920){ bad.push(`太高:画到 ${lay.bottom}`); }
	bs.forEach((b, i)=>{
		if(b.x < 40 || b.x + b.w > 1560 || b.y < 0 || b.y + b.h > PANEL_H - 40){ bad.push(`${b.id} 出界`); }
		if(b.h < least){ bad.push(`${b.id} 只有 ${b.h} 高`); }
		if(b.w < 84){ bad.push(`${b.id} 只有 ${b.w} 宽`); }
		bs.slice(i + 1).forEach((c)=>{ if(b.x < c.x + c.w && c.x < b.x + b.w && b.y < c.y + c.h && c.y < b.y + b.h){ bad.push(`${b.id} × ${c.id}`); } });
	});
	lay.labels.forEach((l)=>{ if(l.w !== undefined && l.x + (l.center ? l.w / 2 : l.w) > PANEL_W - 30){ bad.push(`「${l.text}」出界`); } });
	return bad;
};
