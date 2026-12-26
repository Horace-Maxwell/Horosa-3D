// 换走的模块在页面上怎么留着(头显里换模块快一点:见 xr/keep.js、docs/QUEST_PLAYBOOK.md「换模块」)。
// 规矩:一页藏着没拆 ⇔ 它在头显里的那一套正停着。平面里、头一回去的模块,都照旧现挂现拆。
import { Component } from 'react';
import './questStorageKeys';
import { chartPrefs } from './chartPrefs';

export const KEEP_KEY = 'horosa.quest.keep.v1';
// 最多停着几个,按机型:Quest 3 上量过(来回换 45 次显存不涨、帧率不掉,见 docs/QUEST_PLAYBOOK.md),3S 内存与显卡同一档。没量过的不留,每回整个重搭
export const keepDefault = (ua = (typeof navigator !== 'undefined' ? navigator.userAgent : ''))=>(/Quest 3/i.test(ua || '') ? 2 : 0);
export const KEEP_TRIM_MS = 2500;        // 超出的等新的一页进来这么久再拆:拆一个要几十毫秒,不挤在换的那一下
// 留着的那一页回来时的两样提速,各自关得掉(关了 = 照从头搭那样进,只是省下搭的工夫)
export const KEEP_WARM = true;           // 暗与亮都短一点、不照加载画面的节拍慢慢备(见 xr/fade.js、threeXR 的 warm)
export const KEEP_RELAY = true;          // 不画加载画面,眼前只是一暗(见 xr/sessionKeeper.js 的 relay)
const HEAP_FULL = 0.7;                   // 网页内存用到上限的这么多:一个也不留

// 本机存着数(0–2)就照它:头显上比着量用
export function keepMax(){
	let own = null;
	try{ own = window.localStorage.getItem(KEEP_KEY); }catch(e){ /* 没有存储 */ }
	return /^[0-2]$/.test(own || '') ? Number(own) : keepDefault();
}

export function heapFull(mem = (typeof performance !== 'undefined' ? performance.memory : null)){
	return !!mem && mem.jsHeapSizeLimit > 0 && mem.usedJSHeapSize > mem.jsHeapSizeLimit * HEAP_FULL;
}

// 停下那一刻它画的是什么。回来时逐样比引用,有一样换过就不用停着的那份:星盘两页跟着命盘与显示设置走;天文馆的时刻、地点它自己会跟,只看语言
export const stampOf = (needsChart, { fields, chartObj, lang })=>(needsChart ? [fields, chartObj, lang, chartPrefs.get()] : [lang]);
export const sameStamp = (a, b)=>!!a && !!b && a.length === b.length && a.every((x, i)=>x === b[i]);

// 藏着的一页不许接键盘。天文馆、3D 星盘的页面都在 document 上听快捷键,靠「自己的根节点有没有版面」认自己看不看得见;
// 藏着的照样有版面(见 quest.less),不替它答「没有」,空格就被它截去、自己播起来,正看着的那一页没反应
export function deafen(slot, parked){
	slot.querySelectorAll('.sky-page, .skyball').forEach((page)=>{ if(parked){ page.getClientRects = ()=>[]; }else{ delete page.getClientRects; } });
}

// 藏着的一页停在藏起来那一刻的样子:应用这边再怎么变都不往里传 —— 传进去它就会重算、重画,占的是正看着的那一页的工夫
export class PaneSlot extends Component{
	shouldComponentUpdate(next){ return !next.parked; }
	render(){ return this.props.children; }
}
