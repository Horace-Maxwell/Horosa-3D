// 星阙 3D service worker:安装时按清单预缓存全部文件(含计算引擎与星历),之后一律先读本机缓存 ——
// 首次载入完成后断网照常可用。版本号 = 全部文件内容的摘要,任何文件变了就是新版本:
// 新版本在后台装好后等待,由页面提示用户「重新载入」再切换(不在用户使用中途强切)。
const VERSION = 'bff61f729dc9e2fd';
const CACHE = `horosa-3d-${VERSION}`;
const PRECACHE = ["./", "./1.dfa75a7c.async.js", "./11.67e96d43.async.js", "./12.1fb7f582.async.js", "./13.c26db3f2.async.js", "./16.097e65b9.async.js", "./17.b7f6ed53.async.js", "./18.277fd8f6.async.js", "./19.6f468df3.async.js", "./2.c3b4065d.chunk.css", "./2.e2295589.async.js", "./20.60faae19.async.js", "./28.3eaf17a8.async.js", "./29.d05d8eb5.async.js", "./3.58f0484c.chunk.css", "./3.e457854f.async.js", "./30.70533d1e.async.js", "./31.6d6ed411.async.js", "./32.56bc4d4f.async.js", "./33.1009c32d.chunk.css", "./33.5abede36.async.js", "./34.8cb68d3e.async.js", "./35.f56c9039.async.js", "./36.5985ae89.async.js", "./37.89b8a6b4.async.js", "./38.ac3f9e51.async.js", "./39.b5c363d2.async.js", "./4.e44574dd.async.js", "./40.ca455ab8.async.js", "./5.44756e3b.async.js", "./57.49348774.async.js", "./58.9dc2e377.async.js", "./58.a0de0440.chunk.css", "./59.fda7b160.async.js", "./60.44e5db1f.chunk.css", "./60.8cf15ff9.async.js", "./61.29a4d859.async.js", "./61.c4faff49.chunk.css", "./62.530e0990.async.js", "./63.c74d8a02.async.js", "./64.71e9a975.async.js", "./65.2be58373.async.js", "./66.31b5b32e.async.js", "./67.1c66a387.chunk.css", "./67.d0d78612.async.js", "./68.10291dc5.async.js", "./69.2c4104e2.async.js", "./7.c7e56d94.async.js", "./70.3e0035fa.async.js", "./71.7c3e05f9.async.js", "./72.4d339cfe.async.js", "./73.347e9269.async.js", "./74.e7389250.async.js", "./75.9da881ef.async.js", "./76.66a1ab6b.async.js", "./77.7d71f9d6.async.js", "./78.cdeb2f62.async.js", "./79.db914828.async.js", "./80.68f30252.async.js", "./81.2d16a066.async.js", "./82.89bf04d4.async.js", "./astro-chart-3d.50f16ca8.async.js", "./astro-chart-3d.feb0ac62.chunk.css", "./engine/horosa.zip", "./engine/manifest.json", "./engine/pyodide/pyodide-lock.json", "./engine/pyodide/pyodide.asm.mjs", "./engine/pyodide/pyodide.asm.wasm", "./engine/pyodide/pyodide.mjs", "./engine/pyodide/python_stdlib.zip", "./engine/wheels/jsonpickle-4.1.1-py3-none-any.whl", "./engine/wheels/pyswisseph-2.10.3.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "./engine/wheels/python_dateutil-2.9.0.post0-py2.py3-none-any.whl", "./engine/wheels/pyyaml-6.0.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "./engine/wheels/six-1.17.0-py2.py3-none-any.whl", "./engine/worker.mjs", "./feigong-main.4b295b31.async.js", "./gltf/draco/draco_decoder.js", "./gltf/draco/draco_decoder.wasm", "./gltf/draco/draco_wasm_wrapper.js", "./guice-main.09531bc5.chunk.css", "./guice-main.349a57b9.async.js", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./index.html", "./india-transit-export.2bc042c2.async.js", "./india-transit-export~jieqi-headless~quest-chart3d~relative-main.c28a343d.async.js", "./india-transit-export~jieqi-headless~relative-main.0de18ff0.async.js", "./jieqi-headless.1008fb0f.async.js", "./licenses/LICENSE.html", "./licenses/THIRD_PARTY_NOTICES.html", "./manifest.webmanifest", "./planetarium-babylon.80114535.async.js", "./planetarium-babylon~quest-xr-babylon.fd6822a1.async.js", "./planetarium/foreground-ground.jpg", "./planetarium/ground-observatory.png", "./planetarium/horizon-panorama.png", "./privacy.html", "./quest-chart3d.880b3824.async.js", "./quest-chart3d.bd5731cb.chunk.css", "./quest-pdsphere.8509eb86.async.js", "./quest-planetarium.649f708b.async.js", "./quest-planetarium.b408fc27.chunk.css", "./quest-planetarium~quest-xr-babylon.16ac0a0f.async.js", "./quest-planetarium~quest-xr~quest-xr-babylon.5af693bb.async.js", "./quest-xr-babylon.51c44388.async.js", "./quest-xr.ea2fd73f.async.js", "./quest__QuestApp.6bffdaa5.async.js", "./quest__QuestApp.8c706877.chunk.css", "./relative-main.ed142cb3.async.js", "./script-hant.23865df3.async.js", "./shared-technique.1be750b9.async.js", "./shared-technique.ece7a65a.chunk.css", "./static/horosa-rare-cjk.ec84af59.woff2", "./static/morinus-webfont.38db47af.woff2", "./static/morinus-webfont.b92b1063.ttf", "./static/morinus-webfont.ec9feece.woff", "./static/ywastro.4c407c51.woff2", "./static/ywastro.72bdf463.ttf", "./static/ywastro.85cfd8ff.woff", "./static/ywastrochart.4c407c51.woff2", "./static/ywastrochart.72bdf463.ttf", "./static/ywastrochart.85cfd8ff.woff", "./umi.4781e9fb.css", "./umi.9f08c453.js", "./vendor/babylon/babylon.js", "./vendors-d3.5acf4943.async.js", "./vendors-gl.e4e0777c.async.js", "./vendors~quest-xr.7df025b5.async.js", "./vendors~script-hant.745b00ce.async.js", "./xiaochengtu-main.09531bc5.chunk.css", "./xiaochengtu-main.cb92e6df.async.js", "./xiaoliuren-main.967acc80.async.js", "./zhengchuan-engine.dbc1d2f0.async.js", "./zhengchuan-verses-shaozi.04332b98.async.js", "./zhengchuan-verses-tieban.94f82123.async.js"];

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
