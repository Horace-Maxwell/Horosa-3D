// 天空的存货:上次开着的时候从引擎要好的一段星历,存在头显里。再打开时天文馆照着它就能画,不等引擎起来
// (引擎起一回要一秒多,又和画面抢着用处理器)。算的还是引擎,这里只是留着它算好的数。
// 存的数只认写它的那一版引擎(站点装配时把引擎包的摘要写在网页里,见 scripts/assemble_site.py);换了版、出了这段日子,就当没有,照老路等引擎。
// 主包里用得着的只有「有没有」;往外拿、往里存在 panes/skyFirst.js。
import './questStorageKeys';
import { timeFromFields } from '../components/planetarium/sky/observer';
import { SESSION_KEY } from './questStore';
import { HOME_KEY } from './questProfile';
import { getLocalStorageSafe, safeStorageSetOn } from '../utils/safeStorage';

export const STOCK_KEY = 'horosa.quest.skyStock.v1';   // { engine, blocks: [引擎给的原样…] }
export const NEXT_KEY = 'horosa.quest.nextOpen.v1';    // 给启动脚本看的:下次打开会是哪一页、哪一刻,存货够不够(见 site/xr-boot.js)

export const jdNow = ()=>Date.now() / 86400000 + 2440587.5;
export const engineBuild = ()=>((typeof window !== 'undefined' && window.__horosaBuild) || {}).engine || '';
export const readRaw = (key)=>{ const s = getLocalStorageSafe(); try{ return s ? s.getItem(key) : null; }catch(e){ return null; } };
const write = (key, value)=>{ const s = getLocalStorageSafe(); try{ return !!s && safeStorageSetOn(s, key, JSON.stringify(value)); }catch(e){ return false; } };
export const lastDay = (b)=>b.jd0 + b.step * (b.n - 1);
export const covers = (b, jd)=>!!b && jd >= b.jd0 && jd <= lastDay(b);

let kept = null;
export function stockBlocks(){
	const engine = engineBuild();
	if(!engine){ return []; }      // 不是装配好的站点(开发服务器、测试):认不出是哪一版引擎,不用
	if(!kept || kept.engine !== engine){
		let got = null;
		try{ got = JSON.parse(readRaw(STOCK_KEY) || 'null'); }catch(e){ /* 坏的当没有 */ }
		const good = got && got.engine === engine && Array.isArray(got.blocks) && got.blocks.every((b)=>b && b.nodes && b.n > 1 && b.step > 0 && typeof b.pos === 'string');
		kept = { engine, blocks: good ? got.blocks : [] };
	}
	return kept.blocks;
}
export function saveStock(blocks){
	const engine = engineBuild();
	if(!engine || !write(STOCK_KEY, { engine, blocks })){ return false; }
	kept = { engine, blocks };
	return true;
}

// 这一盘那一刻的天,存货里有没有
export function stocked(fields){
	try{ const { jdn } = timeFromFields(fields); return stockBlocks().some((b)=>covers(b, jdn)); }catch(e){ return false; }
}

// 上一笔里的那片天还作不作数:同一版引擎、同一页同一盘、没搬家,看的那一刻、地点、显示设置(as)都没变。没进头显时画不出新的(星表在,画面不在),就接着用它
export function skyStillGood({ live, ...as }){
	let was = null;
	try{ was = JSON.parse(readRaw(NEXT_KEY) || 'null'); }catch(e){ /* 坏的当没有 */ }
	return was && was.sky && was.engine === engineBuild() && was.session === readRaw(SESSION_KEY) && was.home === readRaw(HOME_KEY) && was.live === live && Object.keys(as).every((k)=>was.sky[k] === as[k]) ? was.sky : null;
}

// 记下「下次打开会是什么样」:同一页、同一盘(还是「此刻」的话,在哪段日子里)。启动脚本照着判断要不要先让一让引擎
export function noteNext({ live, blocks = stockBlocks(), jd = null, sky = null }){
	const engine = engineBuild(), hit = engine && blocks.find((b)=>covers(b, live || jd === null ? jdNow() : jd));
	return write(NEXT_KEY, hit ? { engine, session: readRaw(SESSION_KEY), home: readRaw(HOME_KEY), live, from: hit.jd0, to: lastDay(hit), sky } : null);
}

// 盘换了、存了、删了:上一笔说的已经不是下次会开的那一盘
export function forgetNext(){ if(readRaw(NEXT_KEY)){ write(NEXT_KEY, null); } }

// 要命盘的模块、看的又是某一刻的盘:算好的盘在请求层的缓存里(utils/requestDedupe),下次照样不等引擎
export function noteChart(){
	const engine = engineBuild();
	return !!engine && write(NEXT_KEY, { engine, session: readRaw(SESSION_KEY), home: readRaw(HOME_KEY), live: false, from: 0, to: 0, sky: null });
}

// 仅测试用
export function __resetStockForTest(){ kept = null; }
