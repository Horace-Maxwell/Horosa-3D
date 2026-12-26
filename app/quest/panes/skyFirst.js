// 天文馆露面之前先备好的几样:页面脚本、星表、地面轮廓、这一盘那几天的星历。取不到页面或星表就整个算没成(应用会重试、再不行换一页);
// 星历没取到不挡路,页面自己会再要一次。
// 星历先看头显里的存货(questStock.js),够得着就不问引擎;进了天空、闲下来以后再把存货补足(refill)。
import { loadPage } from '../../components/planetarium/sky/warm';
import { sharedCatalog } from '../../components/planetarium/sky/catalog';
import { ridges } from '../../components/planetarium/sky/horizon';
import { blockPlan, decodeBlock, fetchEphemeris, keepBlock, warmBlock } from '../../components/planetarium/sky/ephemeris';
import { placeFromFields, timeFromFields } from '../../components/planetarium/sky/observer';
import { covers, engineBuild, jdNow, lastDay, noteNext, readRaw, saveStock, skyStillGood, stockBlocks } from '../questStock';
import { SESSION_KEY } from '../questStore';
import { liveSky, packSky, SETTINGS_KEY } from '../xr/sky/nextSky';
import { loadShapes } from '../xr/sky/premade';
import { retrying } from '../xrLoading';

// 平面画布换成会让出显存的那一种:要赶在页面建引擎之前。与页面同一批取,进不了首包
const loadFlat = ()=>retrying(()=>import(/* webpackChunkName: "planetarium-sky" */ '../xr/sky/flatSky')).then((m)=>m.installFlatSky());

let shelved = false;
function shelve(){
	if(shelved){ return; }
	shelved = true;
	try{ stockBlocks().forEach((b)=>keepBlock(decodeBlock(b))); }catch(e){ /* 存坏了:照老路问引擎 */ }
}

// fields = 命盘字段,或等它定下来的 Promise(首次打开要先认头显在哪座城市)
export function preload(fields = null){
	const block = Promise.resolve(fields).then((f)=>{ shelve(); return f ? warmBlock(timeFromFields(f).jdn) : null; }).catch(()=>null);
	return Promise.all([loadPage(), sharedCatalog().loadCore(), loadFlat(), loadShapes()]).then(()=>{ ridges(); return block; });
}

export const STOCK_DAYS = 40, STOCK_LOW = 20;      // 「此刻」的盘:一次存四十天,剩不到二十天就续
// 补存货:看「此刻」的存往后四十天,看某一刻的只要那几天(天空怎么推时刻由页面自己再要)。「此刻」那一段总留着,另一段换成最近看的
export async function refill({ fields, live }){
	if(!engineBuild() || !fields){ return false; }
	const now = jdNow(), jd = live ? now : timeFromFields(fields).jdn, had = stockBlocks();
	const long = had.find((b)=>covers(b, now) && b.n > 100) || null;
	const enough = live ? long && lastDay(long) - now >= STOCK_LOW : had.some((b)=>covers(b, jd));
	let blocks = had;
	if(!enough){
		const plan = live ? { from: now - 2, to: now - 2 + STOCK_DAYS, step: 0.25 } : blockPlan(jd, 0);
		const fresh = await fetchEphemeris(plan.from, plan.to, plan.step);
		decodeBlock(fresh);      // 读得出来才存
		blocks = live ? [fresh, ...had.filter((b)=>b !== long)].slice(0, 2) : [...(long ? [long] : []), fresh];
		if(!saveStock(blocks)){ return false; }
	}
	const engine = liveSky(), hit = blocks.find((b)=>covers(b, jd)), settings = readRaw(SETTINGS_KEY), place = placeFromFields(fields), at = live ? null : jd;
	const sky = engine && hit ? packSky({ engine, place, block: decodeBlock(hit), jd: at, now, settings }) : skyStillGood({ live, jd: at, lat: place.lat, lon: place.lon, set: settings });
	return noteNext({ live, jd, blocks, sky });
}

export const STOCK_AFTER_MS = 6000, NOTE_EVERY_MS = 10000;
// 进来一阵子以后补存货;之后隔一会儿看一眼,显示设置、上次状态改了,或进出了头显,就重记一笔(下次打开照着它画)。返回停下的办法
export function keepStocked(args){
	let t = null, said = null, over = false;
	const round = async ()=>{
		const now = [...[SETTINGS_KEY, SESSION_KEY].map(readRaw), !!liveSky()].join('\n');
		if(now !== said){
			try{ if(await refill(args)){ said = now; } }catch(e){ console.warn('[quest] 存货没补成', e); }
		}
		if(!over){ t = setTimeout(round, NOTE_EVERY_MS); }
	};
	t = setTimeout(round, STOCK_AFTER_MS);
	return ()=>{ over = true; clearTimeout(t); };
}
