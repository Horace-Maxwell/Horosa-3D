// 星阙 3D service worker:安装时按清单预缓存全部文件(含计算引擎与星历),之后一律先读本机缓存 ——
// 首次载入完成后断网照常可用。版本号 = 全部文件内容的摘要,任何文件变了就是新版本:
// 新版本在后台装好后等待,由页面提示用户「重新载入」再切换(不在用户使用中途强切)。
const VERSION = '__VERSION__';
const CACHE = `horosa-3d-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event)=>{
	event.waitUntil((async ()=>{
		const cache = await caches.open(CACHE);
		// 小批取:用户此时多半已经在头显里看着,别和画面抢;'no-cache' = 问一下服务器有没有变,没变就用浏览器刚下载过的那份,
		// 首次打开不把几十兆再下一遍
		for(let i = 0; i < PRECACHE.length; i += 6){
			await cache.addAll(PRECACHE.slice(i, i + 6).map((u)=>new Request(u, { cache: 'no-cache' })));
		}
	})());
});

self.addEventListener('activate', (event)=>{
	event.waitUntil((async ()=>{
		const keys = await caches.keys();
		await Promise.all(keys.filter((k)=>k.startsWith('horosa-3d-') && k !== CACHE).map((k)=>caches.delete(k)));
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
