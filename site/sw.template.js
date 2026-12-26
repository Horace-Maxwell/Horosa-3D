// 星阙 3D service worker:安装时按清单预缓存应用本身(含计算引擎、星历与第一片天空要用的星),之后一律先读本机缓存 ——
// 首次载入完成后断网照常可用。装到一半断了网:下好的留着,重来时只补差的。版本号 = 全部文件内容的摘要,任何文件变了就是新版本:
// 新版本在后台装好后等待,由页面提示用户「重新载入」再切换(不在用户使用中途强切)。
//
// 更暗的星、照片、星座图画这些二十来兆的素材不在安装时下(LATER):用到就取,取过就留着,断网也看得到;
// 没用到的由页面一件一件催着在后台补齐(questPwa.js 的 keepFilling),下载、核对、存放都在这个线程里。
// 它们单放一个缓存,键上带着内容摘要,与版本无关:换版本时没变的原地留用,一件也不重下。
const VERSION = '__VERSION__';
const CACHE = `horosa-3d-${VERSION}`;
const PRECACHE = __PRECACHE__;   // [[地址, 内容 SHA-256 的前 16 位]…]
const LATER = __LATER__;         // 同上,按补齐的先后排
const PREFIX = 'horosa-3d-';
const KEPT = 'horosa3d-sky';     // 不以 PREFIX 开头:早先的版本上岗时会把那个开头的旧缓存全清掉
const HOLD_MS = 5000;
const QUIET_MS = 1500;           // 页面这么久没来要东西,才算它自己不在载入

const hex = (buf)=>Array.from(new Uint8Array(buf), (b)=>b.toString(16).padStart(2, '0')).join('');
const sumOf = async (body)=>hex(await crypto.subtle.digest('SHA-256', body)).slice(0, 16);
const same = async (res, sum)=>await sumOf(await res.clone().arrayBuffer()) === sum;
const keyOf = ([url, sum])=>`${url}?${sum}`;
const pathOf = (url)=>new URL(url, self.location.href).pathname;
const hrefOf = (url)=>new URL(url, self.location.href).href;
const laterAt = new Map(LATER.map((f)=>[pathOf(f[0]), f]));
const keptBox = async ()=>((await caches.keys()).indexOf(KEPT) >= 0 ? caches.open(KEPT) : null);

// 'no-cache' = 问一下服务器有没有变,没变就用浏览器刚下载过的那份:首次打开不把几十兆再下一遍。
// 内容对不上(中间的缓存给了旧的)再绕开一切缓存取一次。发布到一半时会拿到新旧混着的文件,对不上就不要。
// gone:站点上没有这一版的这个文件了,再要也是一样;别的(断网、服务器一时忙)过一会儿还能取
async function download([url, sum]){
	for(const mode of ['no-cache', 'reload']){
		const res = await fetch(new Request(url, { cache: mode }));
		if(!res.ok){
			throw Object.assign(new Error(`${url}: HTTP ${res.status}`), { gone: res.status === 404 || res.status === 410 });
		}
		if(await same(res, sum)){
			return res;
		}
	}
	throw Object.assign(new Error(`${url}: 内容与清单对不上`), { gone: true });
}

// 装的时候没取到:歇一会儿再要这一件,不为断一下网把整回作废。只等这么几回(一共不到二十秒)——
// 浏览器给「安装」的时间有限;再不行这一回就算没装成,由页面隔一阵子重来(questPwa.js 的 INSTALL_RETRY_MS)
const AGAIN_MS = [2000, 5000, 10000];
async function fetched(file){
	for(let i = 0; ; i += 1){
		try{
			return await download(file);
		}catch(e){
			if(e.gone || i >= AGAIN_MS.length){ throw e; }
			await new Promise((r)=>setTimeout(r, AGAIN_MS[i]));
		}
	}
}

// 存不下和取不到是两回事:再下也留不住,记在错上
const keep = (cache, url, res)=>cache.put(url, res).catch((e)=>{ throw Object.assign(new Error(`${url}: 存不下(${(e && e.message) || e})`), { full: true }); });

// 装一个文件。先看自己这一版的缓存(上一回装到一半断了,下好的都还在),再看上一版的:内容一样就直接搬过来。
// 更新时只下真正变了的那几个(整包几十兆,多半只动几兆),重来时只下还差的
async function install(cache, olds, file){
	const [url, sum] = file;
	for(const from of [cache, ...olds]){
		const kept = await from.match(url);
		if(kept && await same(kept, sum)){
			if(from !== cache){ await keep(cache, url, kept); }
			return;
		}
	}
	const box = await keptBox();
	const seen = box && await box.match(keyOf(file));
	await keep(cache, url, seen && await same(seen, sum) ? seen : await fetched(file));
}

// 没装成:告诉开着的页面是什么缘由。页面自己只看得到「作废了」,而存满了就不该再重来
async function tellPages(why){
	for(const page of await self.clients.matchAll({ includeUncontrolled: true })){      // 头一次装的时候,页面还不归离线缓存管
		if(page.url.startsWith(hrefOf('./'))){ page.postMessage({ type: 'NOT_INSTALLED', why }); }
	}
}

// 原先随应用装、这一版改成用到才取的:上一版缓存里有、内容没变的留下来,不让已经能断网看的东西丢了
async function carryLater(olds){
	for(const old of olds){
		for(const req of await old.keys()){
			const file = laterAt.get(pathOf(req.url));
			const box = file && await caches.open(KEPT);
			if(box && !await box.match(keyOf(file))){
				const kept = await old.match(req);
				if(kept && await same(kept, file[1])){ await box.put(keyOf(file), kept); }
			}
		}
	}
}

self.addEventListener('install', (event)=>{
	event.waitUntil((async ()=>{
		const olds = await Promise.all((await caches.keys()).filter((k)=>k.startsWith(PREFIX) && k !== CACHE).map((k)=>caches.open(k)));
		const cache = await caches.open(CACHE);
		// 小批取:用户此时多半已经在头显里看着,别和画面抢。一批都有了结果再说成不成:已经在下的也存好,重来时少下几件
		for(let i = 0; i < PRECACHE.length; i += 6){
			const got = await Promise.allSettled(PRECACHE.slice(i, i + 6).map((f)=>install(cache, olds, f)));
			const bad = got.filter((g)=>g.status === 'rejected').map((g)=>g.reason);
			if(bad.length){ throw bad.find((e)=>e.full) || bad.find((e)=>e.gone) || bad[0]; }
		}
		await carryLater(olds).catch(()=>{ /* 存满了一类:用到时再取,不耽误这一版装好 */ });
	})().catch(async (e)=>{
		await tellPages(e.full ? 'full' : e.gone ? 'gone' : 'net').catch(()=>{});
		throw e;
	}));
});

self.addEventListener('activate', (event)=>{
	event.waitUntil((async ()=>{
		// 这一刻正好有更新的一版在装:它的缓存只装了一半、还要从旧缓存搬文件,都别动(等它自己上岗时再清)
		if(!(self.registration && self.registration.installing)){
			const keys = await caches.keys();
			await Promise.all(keys.filter((k)=>k.startsWith(PREFIX) && k !== CACHE).map((k)=>caches.delete(k)));
			const box = await keptBox();
			const mine = new Set(LATER.map((f)=>hrefOf(keyOf(f))));
			for(const req of box ? await box.keys() : []){
				if(!mine.has(hrefOf(req.url))){ await box.delete(req); }
			}
		}
		await self.clients.claim();
	})());
});

// 取一件用到才下的:留着的直接给,没有就下载、核对、留下。同一件同时来要的共用一次下载
const flying = new Map();
let full = false;                // 上一次存放时存满了
function later(file){
	const key = keyOf(file);
	if(!flying.has(key)){
		const p = (async ()=>{
			const box = await caches.open(KEPT);
			const hit = await box.match(key);
			if(hit){
				return hit;
			}
			const res = await download(file);
			await box.put(key, res.clone()).then(()=>{ full = false; }, ()=>{ full = true; });   // 存满了:这次照样看得到
			return res;
		})();
		const done = ()=>flying.delete(key);
		flying.set(key, p);
		p.then(done, done);
	}
	return flying.get(key).then((res)=>res.clone());
}

// 补下一件还没有的,报还差几件(left),以及没补成的缘由:
//   busy 页面自己正在载入(刚打开、换模块、在取没看过的照片):让它先 · full 存满了,再下也留不住
//   failed 'net' 没连上,这件排到最后再要 · 'gone' 站点上已经没有这一版的这件,不要了
let todo = null;                 // 还差的;这个线程歇下再醒来就重数一遍
let asking = 0;                  // 页面要的东西还有几件没给完
let askedAt = 0;
async function fillOne(){
	if(asking || Date.now() - askedAt < QUIET_MS){
		return { left: LATER.length, busy: true };
	}
	if(!todo){
		const box = await keptBox();
		const have = new Set((box ? await box.keys() : []).map((req)=>hrefOf(req.url)));
		todo = LATER.filter((f)=>!have.has(hrefOf(keyOf(f))));
	}
	const file = todo[0];
	if(!file){
		return { left: 0 };
	}
	const done = (again)=>{ todo = todo.filter((f)=>f !== file).concat(again || []); };
	try{
		full = false;
		await later(file);
	}catch(e){
		done(e.gone ? [] : [file]);
		return { left: todo.length, failed: e.gone ? 'gone' : 'net' };
	}
	if(full){
		return { left: todo.length, full: true };
	}
	done();
	return { left: todo.length };
}

self.addEventListener('message', (event)=>{
	const data = event.data || {};
	const reply = (msg)=>{ if(event.ports && event.ports[0]){ event.ports[0].postMessage(msg); } };
	if(data.type === 'SKIP_WAITING'){
		self.skipWaiting();
	}else if(data.type === 'VERSION'){
		reply({ version: VERSION });
	}else if(data.type === 'FILL'){
		event.waitUntil(fillOne().then(reply, ()=>reply({ left: 1, failed: 'net' })));
	}else if(data.type === 'SEEN'){
		// 这一页在离线缓存接手之前已经下过的素材:也留下来(浏览器手里还有,不会真的再下一遍)
		event.waitUntil((async ()=>{
			for(const url of data.urls || []){
				const file = laterAt.get(pathOf(url));
				if(file){ await later(file).catch(()=>{ /* 下次用到再取 */ }); }
			}
		})());
	}
});

self.addEventListener('fetch', (event)=>{
	const req = event.request;
	if(req.method !== 'GET'){
		return;
	}
	const url = new URL(req.url);
	if(url.origin !== self.location.origin){
		return;
	}
	const give = (async ()=>{
		const cache = await caches.open(CACHE);
		// 先找请求的那个文件本身(许可全文、隐私政策页等独立页面也是导航请求);
		// 找不到的导航才回应用首页(应用路由在 # 之后,地址栏路径永远是站点根)
		const hit = await cache.match(req, { ignoreSearch: true });
		if(hit){
			return hit;
		}
		const file = laterAt.get(url.pathname);
		if(file){
			try{
				return await later(file);
			}catch(e){
				// 断着网、又没看过的:压几秒再说取不到。画面每一帧都会来要最暗的那几档星,马上回绝它就马上再要
				await new Promise((r)=>setTimeout(r, HOLD_MS));
				throw e;
			}
		}
		if(req.mode === 'navigate'){
			const page = await cache.match('./index.html');
			if(page){
				return page;
			}
		}
		return fetch(req);
	})();
	// 记着页面在要东西:后台补齐让着它
	const given = ()=>{ asking -= 1; askedAt = Date.now(); };
	asking += 1;
	give.then(given, given);
	event.respondWith(give);
});
