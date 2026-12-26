// 「清除我的资料」:这台头显上存的东西(命盘、上回看到哪儿、设置、按时区记下的城市、为快开存的几片天空、算过的盘)一次清掉。
// 资料只存在这台头显上,卸载了也未必跟着走(网页应用的存储归头显浏览器管),所以清除要在应用里就做得到(VRC.Quest.Privacy.4)。
// 只留下界面语言。星空图片等应用文件里没有个人的东西,不动。
// 清完到页面关掉以前不再往里写:收尾时各处还会顺手存一次「上回看到哪儿」,刚算完的盘也会落盘,那样就等于没清。
import { LANG_KEY } from './questI18n';

const WAIT_MS = 1500;                         // 删库最多等这么久:另一个标签页占着时会一直等
const KNOWN = ['horosa-cache-v1'];            // 桌面版 utils/idbCacheStore.js 的库(算过的盘);浏览器列不出有哪些库时照这个删
const SIGNAL = 'horosa.quest.erase.v1';      // 写一下就删:开着的别的页面靠它知道
let done = null;
export const isErased = ()=>done !== null;
/** 库也删完了(没清过 = 立刻) */
export const whenErased = ()=>done || Promise.resolve();

// 从此不往里写。各处都当「存不了」处理,不影响用
function lock(win){
	Object.getPrototypeOf(win.localStorage).setItem = ()=>{};
	if(win.indexedDB){ Object.getPrototypeOf(win.indexedDB).open = ()=>{ throw new Error('资料已清除'); }; }
}
async function dropBases(idb){
	if(!idb){ return; }
	const listed = await Promise.resolve(typeof idb.databases === 'function' ? idb.databases() : []).then((l)=>l.map((d)=>d.name), ()=>[]);
	const drop = (name)=>new Promise((res)=>{ const q = idb.deleteDatabase(name); q.onsuccess = res; q.onerror = res; });
	await Promise.all([...new Set([...KNOWN, ...listed.filter(Boolean)])].map(drop));
}

// win:测试换用。返回 false = 存储不可用(本来就没存下什么)
export function eraseAll(win = typeof window === 'undefined' ? null : window){
	try{
		const store = win.localStorage;
		try{ store.setItem(SIGNAL, `${Date.now()}`); }catch(e){ /* 存满了:别的页面就不知道了,照清 */ }
		Object.keys(store).forEach((k)=>{ if(k !== LANG_KEY){ store.removeItem(k); } });
		lock(win);
		win.sessionStorage.clear();
	}catch(e){ return false; }
	done = Promise.race([dropBases(win.indexedDB).catch(()=>{}), new Promise((res)=>{ setTimeout(res, WAIT_MS); })]).then(()=>{});
	return true;
}

/** 别的页面清了资料:这一页手里还留着,不许再写回去;不在头显里就重新载入 */
export function watchErase(win = typeof window === 'undefined' ? null : window){
	if(!win || !win.addEventListener){ return; }
	win.addEventListener('storage', (e)=>{
		if(e.key !== SIGNAL || !e.newValue){ return; }
		done = done || Promise.resolve();
		try{ lock(win); }catch(x){ /* 存储不可用 */ }
		if(!(win.HorosaXrBoot && win.HorosaXrBoot.state === 'live')){ win.location.reload(); }
	});
}
// 删掉一个命盘以后:它算过的结果(按生日、地点、名字记的)也不留。别的盘的留着,下次照样快开。
// 还排着没写的、还在算的、它还摆在眼前时又去算的,也都不许再写进去 —— 到页面关掉为止。
const gone = [];
export function forgetResults(p, win = window){
	const part = (k)=>`${JSON.stringify(k)}:${JSON.stringify(p[k])}`, birth = ['date', 'time', 'lat', 'lon'].map(part);
	const hit = (key)=>typeof key === 'string' && (birth.every((x)=>key.includes(x)) || (!!p.name && key.includes(part('name'))));
	try{ Object.keys(win.localStorage).forEach((k)=>{ if(k.startsWith('horosa.ai.snapshot.')){ win.localStorage.removeItem(k); } }); }catch(e){ /* 存储不可用 */ }
	if(!win.indexedDB || !win.IDBObjectStore){ return Promise.resolve(false); }
	if(!gone.length){
		const at = win.IDBObjectStore.prototype, put = at.put;
		at.put = function(row, ...rest){ return row && gone.some((f)=>f(row.key)) ? undefined : put.call(this, row, ...rest); };
	}
	gone.push(hit);
	return new Promise((res)=>{
		const q = win.indexedDB.open(KNOWN[0], 1);
		q.onupgradeneeded = ()=>{ q.result.createObjectStore('kv', { keyPath: 'key' }).createIndex('ts', 'ts'); };      // 还没有这个库:照 idbCacheStore.js 的样子建
		q.onerror = ()=>res(false);
		q.onsuccess = ()=>{
			const db = q.result, end = (ok)=>{ db.close(); res(ok); };
			try{
				const tx = db.transaction('kv', 'readwrite'), box = tx.objectStore('kv'), walk = box.openKeyCursor();
				walk.onsuccess = ()=>{ const c = walk.result; if(!c){ return; } if(hit(c.primaryKey)){ box.delete(c.primaryKey); } c.continue(); };
				tx.oncomplete = ()=>end(true); tx.onerror = ()=>end(false); tx.onabort = ()=>end(false);
			}catch(e){ end(false); }
		};
	}).catch(()=>false);
}
