// 星阙 3D service worker:安装时按清单预缓存全部文件(含计算引擎与星历),之后一律先读本机缓存 ——
// 首次载入完成后断网照常可用。版本号 = 全部文件内容的摘要,任何文件变了就是新版本:
// 新版本在后台装好后等待,由页面提示用户「重新载入」再切换(不在用户使用中途强切)。
const VERSION = '__VERSION__';
const CACHE = `horosa-3d-${VERSION}`;
const PRECACHE = __PRECACHE__;   // [[地址, 内容 SHA-256 的前 16 位]…]
const PREFIX = 'horosa-3d-';

const hex = (buf)=>Array.from(new Uint8Array(buf), (b)=>b.toString(16).padStart(2, '0')).join('');
const sumOf = async (body)=>hex(await crypto.subtle.digest('SHA-256', body)).slice(0, 16);

// 装一个文件。内容和上一版一样的直接从上一版的缓存搬过来:更新时只下真正变了的那几个(整包几十兆,多半只动几兆)。
// 下载的也核对内容:发布到一半时会拿到新旧混着的文件,对不上就这次不装,下次打开再来,绝不装成拼凑的一版
async function install(cache, olds, [url, sum]){
	for(const old of olds){
		const kept = await old.match(url);
		if(kept && await sumOf(await kept.clone().arrayBuffer()) === sum){
			await cache.put(url, kept);
			return;
		}
	}
	// 'no-cache' = 问一下服务器有没有变,没变就用浏览器刚下载过的那份:首次打开不把几十兆再下一遍。
	// 内容对不上(中间的缓存给了旧的)再绕开一切缓存取一次
	for(const mode of ['no-cache', 'reload']){
		const res = await fetch(new Request(url, { cache: mode }));
		if(!res.ok){
			throw new Error(`${url}: HTTP ${res.status}`);
		}
		if(await sumOf(await res.clone().arrayBuffer()) === sum){
			await cache.put(url, res);
			return;
		}
	}
	throw new Error(`${url}: 内容与清单对不上`);
}

self.addEventListener('install', (event)=>{
	event.waitUntil((async ()=>{
		const olds = await Promise.all((await caches.keys()).filter((k)=>k.startsWith(PREFIX) && k !== CACHE).map((k)=>caches.open(k)));
		const cache = await caches.open(CACHE);
		// 小批取:用户此时多半已经在头显里看着,别和画面抢
		for(let i = 0; i < PRECACHE.length; i += 6){
			await Promise.all(PRECACHE.slice(i, i + 6).map((f)=>install(cache, olds, f)));
		}
	})());
});

self.addEventListener('activate', (event)=>{
	event.waitUntil((async ()=>{
		// 这一刻正好有更新的一版在装:它的缓存只装了一半、还要从旧缓存搬文件,都别动(等它自己上岗时再清)
		const keys = self.registration && self.registration.installing ? [] : await caches.keys();
		await Promise.all(keys.filter((k)=>k.startsWith(PREFIX) && k !== CACHE).map((k)=>caches.delete(k)));
		await self.clients.claim();
	})());
});

self.addEventListener('message', (event)=>{
	if(event.data && event.data.type === 'SKIP_WAITING'){
		self.skipWaiting();
	}else if(event.data && event.data.type === 'VERSION' && event.ports && event.ports[0]){
		event.ports[0].postMessage({ version: VERSION });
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
	event.respondWith((async ()=>{
		const cache = await caches.open(CACHE);
		// 先找请求的那个文件本身(许可全文、隐私政策页等独立页面也是导航请求);
		// 找不到的导航才回应用首页(应用路由在 # 之后,地址栏路径永远是站点根)
		const hit = await cache.match(req, { ignoreSearch: true });
		if(hit){
			return hit;
		}
		if(req.mode === 'navigate'){
			const page = await cache.match('./index.html');
			if(page){
				return page;
			}
		}
		return fetch(req);
	})());
});
