// 离线缓存脚本(site/sw.template.js):更新时内容没变的文件从上一版搬,变了的才下;下来的内容与清单对不上就不装。
// 用到才取的素材(更暗的星、照片……):取过就留、断网看得到、换版本不丢也不重下,在后台一件一件补齐
import fs from 'fs';
import path from 'path';
import { webcrypto } from 'crypto';

const SRC = fs.readFileSync(path.resolve(process.cwd(), '../../../../site/sw.template.js'), 'utf8');
const enc = (s)=>new TextEncoder().encode(s);
const sum = async (s)=>Buffer.from(await webcrypto.subtle.digest('SHA-256', enc(s))).toString('hex').slice(0, 16);
class Res{
	constructor(text, status = 200){ this.text = text; this.status = status; this.ok = status < 400; }
	clone(){ return new Res(this.text, this.status); }
	async arrayBuffer(){ return enc(this.text); }
}
class Req{ constructor(url, o = {}){ this.url = url; this.cache = o.cache; } }
function store(init = {}){
	const all = new Map(Object.entries(init).map(([k, v])=>[k, new Map(Object.entries(v).map(([u, t])=>[u, new Res(t)]))]));
	const at = (r)=>`${r.url || r}`.replace(/^https:\/\/x\.test\/app\//, './');
	const wrap = (m)=>({
		match: async (r, o)=>{ const h = m.get(o && o.ignoreSearch ? at(r).split('?')[0] : at(r)); return h ? h.clone() : undefined; }, put: async (u, r)=>{ m.set(at(u), r); },
		keys: async ()=>[...m.keys()].map((u)=>({ url: `https://x.test/app/${u.slice(2)}` })), delete: async (r)=>m.delete(at(r)),
	});
	return { all, keys: async ()=>[...all.keys()], open: async (k)=>{ if(!all.has(k)){ all.set(k, new Map()); } return wrap(all.get(k)); }, delete: async (k)=>all.delete(k) };
}
const held = [];
const clock = { at: 1e6, now(){ return this.at; } };
const kept = async (o)=>Object.fromEntries(await Promise.all(Object.entries(o).map(async ([u, t])=>[`${u}?${await sum(t)}`, t])));
const inBox = (caches)=>[...(caches.all.get('horosa3d-sky') || new Map())].map(([u, r])=>[u.split('?')[0], r.text]).sort();
async function run({ files = {}, later = {}, caches, server, registration, pages = [] }){
	const sums = (o)=>Promise.all(Object.entries(o).map(async ([u, t])=>[u, await sum(t)]));
	const list = await sums(files);
	const more = await sums(later);
	const on = {};
	const asked = [];
	const self = { addEventListener: (t, f)=>{ on[t] = f; }, location: { origin: 'https://x.test', href: 'https://x.test/app/sw.js' }, clients: { claim: async ()=>{}, matchAll: async (o)=>(o && o.includeUncontrolled ? pages : []) }, registration };
	const fetchFn = async (r)=>{ asked.push([r.url, r.cache]); const t = await server(r); return t instanceof Res ? t : new Res(t); };
	// eslint-disable-next-line no-new-func
	new Function('self', 'caches', 'fetch', 'Request', 'crypto', 'setTimeout', 'Date', SRC.replace('__VERSION__', 'new').replace('__PRECACHE__', JSON.stringify(list)).replace('__LATER__', JSON.stringify(more)))(self, caches, fetchFn, Req, webcrypto, (f, ms)=>{ held.push(ms); f(); }, clock);
	const fire = (t)=>{ let p; on[t]({ waitUntil: (x)=>{ p = x; } }); return p; };
	// 页面来要一个文件;不归离线缓存管的返回 undefined
	const get = (u, o = {})=>{ let p; on.fetch({ request: { url: `https://x.test/app/${u}`, method: 'GET', ...o }, respondWith: (x)=>{ p = x; } }); return p; };
	const tell = async (data)=>{ let said; let p = null; on.message({ data, ports: [{ postMessage: (m)=>{ said = m; } }], waitUntil: (x)=>{ p = x; } }); await p; return said; };
	return { fire, asked, get, tell };
}

test('没变的从上一版搬、变了的才下;换过去之后旧的清掉', async ()=>{
	const caches = store({ 'horosa-3d-old': { './a.js': 'A', './b.js': 'B1' }, 'other-site': { './a.js': 'zzz' } });
	const { fire, asked } = await run({ files: { './a.js': 'A', './b.js': 'B2', './c.js': 'C' }, caches, server: (r)=>({ './b.js': 'B2', './c.js': 'C' }[r.url]) });
	await fire('install');
	expect(asked.map((x)=>x[0]).sort()).toEqual(['./b.js', './c.js']);
	expect([...caches.all.get('horosa-3d-new')].map(([u, r])=>[u, r.text]).sort()).toEqual([['./a.js', 'A'], ['./b.js', 'B2'], ['./c.js', 'C']]);
	await fire('activate');
	expect(await caches.keys()).toEqual(['other-site', 'horosa-3d-new']);
});
test('中间的缓存给了旧内容:绕开缓存再取一次', async ()=>{
	const caches = store();
	const { fire, asked } = await run({ files: { './a.js': 'new' }, caches, server: (r)=>(r.cache === 'reload' ? 'new' : 'stale') });
	await fire('install');
	expect(asked).toEqual([['./a.js', 'no-cache'], ['./a.js', 'reload']]);
	expect(caches.all.get('horosa-3d-new').get('./a.js').text).toBe('new');
});
test('发布到一半、内容对不上,或取不到:这次不装', async ()=>{
	const half = await run({ files: { './a.js': 'new' }, caches: store(), server: ()=>'stale' });
	await expect(half.fire('install')).rejects.toThrow('./a.js');
	const gone = await run({ files: { './a.js': 'new' }, caches: store(), server: ()=>new Res('no', 404) });
	await expect(gone.fire('install')).rejects.toThrow('HTTP 404');
});
// 开着的页面;said 收离线缓存那边发来的话
const openPage = (url = 'https://x.test/app/#/x')=>{ const said = []; return { url, said, postMessage: (m)=>said.push(m) }; };
test('装的时候断一下网、服务器忙一下:歇一会儿再要那一件,这一次照样装成', async ()=>{
	const files = Object.fromEntries(Array.from({ length: 90 }, (_, i)=>[`./${i}.js`, `v${i}`]));
	const caches = store();
	const trips = { './78.js': [()=>{ throw new TypeError('Failed to fetch'); }], './3.js': [()=>new Res('busy', 503), ()=>new Res('busy', 429)],
		'./40.js': [()=>Object.assign(new Res('v40'), { clone: ()=>({ arrayBuffer: async ()=>{ throw new TypeError('network error'); } }) })] };   // 传到一半断的
	const { fire, asked } = await run({ files, caches, server: (r)=>((trips[r.url] || []).shift() || (()=>files[r.url]))() });
	held.length = 0;
	await fire('install');
	expect(caches.all.get('horosa-3d-new').size).toBe(90);
	expect(asked).toHaveLength(94);
	expect([...held].sort((a, b)=>a - b)).toEqual([2000, 2000, 2000, 5000]);     // 隔一会儿再要,越等越久
});
test('一直连不上:等不到二十秒就算这一次没装成,告诉开着的页面;下好的都留着,再装时只补差的', async ()=>{
	const files = Object.fromEntries(Array.from({ length: 20 }, (_, i)=>[`./${i}.js`, `v${i}`]));
	const caches = store();
	let net = true;
	const server = (r)=>{ if(!net && r.url === './8.js'){ throw new TypeError('Failed to fetch'); } return files[r.url]; };
	const mine = openPage();
	const other = openPage('https://x.test/other/');
	net = false;
	const first = await run({ files, caches, server, pages: [mine, other] });
	held.length = 0;
	await expect(first.fire('install')).rejects.toThrow('Failed to fetch');
	expect(held).toEqual([2000, 5000, 10000]);
	expect(first.asked.filter((x)=>x[0] === './8.js')).toHaveLength(4);
	expect([mine.said, other.said]).toEqual([[{ type: 'NOT_INSTALLED', why: 'net' }], []]);
	expect(caches.all.get('horosa-3d-new').size).toBe(11);       // 同一批里别的几件也存下了
	net = true;
	const second = await run({ files, caches, server, pages: [mine] });
	await second.fire('install');
	expect(second.asked.map((x)=>x[0]).sort()).toEqual(['./12.js', './13.js', './14.js', './15.js', './16.js', './17.js', './18.js', './19.js', './8.js']);
	expect(caches.all.get('horosa-3d-new').size).toBe(20);
	expect(mine.said).toHaveLength(1);
});
test('上一回留下的那份坏了:不当它是好的,重新下', async ()=>{
	const caches = store({ 'horosa-3d-new': { './a.js': 'torn', './b.js': 'B' } });
	const { fire, asked } = await run({ files: { './a.js': 'A', './b.js': 'B' }, caches, server: ()=>'A' });
	await fire('install');
	expect(asked.map((x)=>x[0])).toEqual(['./a.js']);
	expect(caches.all.get('horosa-3d-new').get('./a.js').text).toBe('A');
});
test('装的时候存满了、或站点上没有这一件:不在这里反复要,缘由告诉页面', async ()=>{
	const caches = store();
	const open = caches.open;
	caches.open = async (k)=>({ ...await open(k), put: async ()=>{ throw new Error('QuotaExceededError'); } });
	const files = Object.fromEntries(Array.from({ length: 20 }, (_, i)=>[`./${i}.js`, `v${i}`]));
	const mine = openPage();
	const full = await run({ files, caches, server: (r)=>files[r.url], pages: [mine] });
	held.length = 0;
	await expect(full.fire('install')).rejects.toThrow('QuotaExceededError');
	expect(full.asked).toHaveLength(6);                             // 后头的不再下
	const gone = await run({ files, caches: store(), server: (r)=>(r.url === './2.js' ? new Res('no', 404) : files[r.url]), pages: [mine] });
	await expect(gone.fire('install')).rejects.toThrow('HTTP 404');
	const mixed = await run({ files, caches: store(), server: (r)=>(r.url === './2.js' ? 'old' : files[r.url]), pages: [mine] });
	await expect(mixed.fire('install')).rejects.toThrow('对不上');
	expect(held).toEqual([]);
	expect(mine.said.map((m)=>m.why)).toEqual(['full', 'gone', 'gone']);
});
test('更新时断了网:在用的一版一件不动、照常给;装到一半的那份留着,接着装完再换', async ()=>{
	const caches = store({ 'horosa-3d-old': { './index.html': 'P1', './a.js': 'A' } });
	const files = { './index.html': 'P2', './a.js': 'A', './b.js': 'B' };
	let net = false;
	const { fire, asked } = await run({ files, caches, server: (r)=>{ if(!net && r.url === './b.js'){ throw new TypeError('Failed to fetch'); } return files[r.url]; } });
	await expect(fire('install')).rejects.toThrow('Failed to fetch');
	expect([...caches.all.get('horosa-3d-old')].map(([u, r])=>[u, r.text])).toEqual([['./index.html', 'P1'], ['./a.js', 'A']]);
	net = true;
	asked.length = 0;
	await fire('install');
	expect(asked.map((x)=>x[0])).toEqual(['./b.js']);
	await fire('activate');
	expect(await caches.keys()).toEqual(['horosa-3d-new']);
});
test('上岗时正有更新的一版在装:它的缓存和它要搬的旧文件都不动', async ()=>{
	const caches = store({ 'horosa-3d-old': { './a.js': 'A' }, 'horosa-3d-newer': { './a.js': 'A' } });
	const { fire } = await run({ files: { './a.js': 'A' }, caches, server: ()=>'A', registration: { installing: {} } });
	await fire('install');
	await fire('activate');
	expect(await caches.keys()).toEqual(['horosa-3d-old', 'horosa-3d-newer', 'horosa-3d-new']);
});

test('用到才取的不在安装时下;要到了才下,核对过再留;再要就不联网', async ()=>{
	const caches = store();
	const { fire, asked, get } = await run({ files: { './index.html': 'page' }, later: { './sky/stars-4.bin': 'deep', './sky/a.webp': 'A' }, caches, server: (r)=>({ './index.html': 'page', './sky/stars-4.bin': 'deep', './sky/a.webp': 'A' }[r.url]) });
	await fire('install');
	await fire('activate');
	expect(asked.map((x)=>x[0])).toEqual(['./index.html']);
	const [one, two] = await Promise.all([get('sky/stars-4.bin'), get('sky/stars-4.bin')]);   // 同时要两次:只下一次
	expect([one.text, two.text]).toEqual(['deep', 'deep']);
	expect((await get('sky/stars-4.bin')).text).toBe('deep');
	expect(asked.map((x)=>x[0])).toEqual(['./index.html', './sky/stars-4.bin']);
	expect(inBox(caches)).toEqual([['./sky/stars-4.bin', 'deep']]);
	expect((await get('index.html')).text).toBe('page');
	expect((await get('no/such', { mode: 'navigate' })).text).toBe('page');
});
test('断网:看过的照样给;没看过的压几秒再说取不到,回来以后还能取;内容对不上的不给也不留', async ()=>{
	let net = 'off';
	const caches = store({ 'horosa3d-sky': await kept({ './sky/a.webp': 'A' }) });
	const { get } = await run({ later: { './sky/a.webp': 'A', './sky/b.webp': 'B' }, caches, server: (r)=>{ if(net === 'off'){ throw new Error('offline'); } return net === 'old' ? 'other' : { './sky/a.webp': 'A', './sky/b.webp': 'B' }[r.url]; } });
	expect((await get('sky/a.webp')).text).toBe('A');
	held.length = 0;
	await expect(get('sky/b.webp')).rejects.toThrow('offline');
	expect(held).toEqual([5000]);
	net = 'old';
	await expect(get('sky/b.webp')).rejects.toThrow('对不上');
	expect(inBox(caches).map((x)=>x[0])).toEqual(['./sky/a.webp']);
	net = 'on';
	expect((await get('sky/b.webp')).text).toBe('B');
});
test('换版本:看过又没变的原地留用、一件不重下;变了的、不要了的清掉;原先随应用装、改成用到才取的也接过来', async ()=>{
	const caches = store({ 'horosa-3d-old': { './app.js': '1', './sky/moved.bin': 'M', './sky/moved2.bin': 'old' }, 'horosa3d-sky': await kept({ './sky/a.webp': 'A', './sky/b.webp': 'B1', './sky/gone.webp': 'G' }) });
	const { fire, asked, get } = await run({ files: { './app.js': '2' }, later: { './sky/a.webp': 'A', './sky/b.webp': 'B2', './sky/moved.bin': 'M', './sky/moved2.bin': 'new' }, caches, server: (r)=>({ './app.js': '2', './sky/b.webp': 'B2' }[r.url]) });
	await fire('install');
	expect(inBox(caches).map((x)=>x[0])).toEqual(['./sky/a.webp', './sky/b.webp', './sky/gone.webp', './sky/moved.bin']);   // 旧的一版还在用:一件不清
	await fire('activate');
	expect(await caches.keys()).toEqual(['horosa3d-sky', 'horosa-3d-new']);
	expect(inBox(caches)).toEqual([['./sky/a.webp', 'A'], ['./sky/moved.bin', 'M']]);
	expect((await get('sky/b.webp')).text).toBe('B2');
	expect(asked.map((x)=>x[0])).toEqual(['./app.js', './sky/b.webp']);
});
test('原先用到才取、这一版改成随应用装的:留着的那份直接用上', async ()=>{
	const caches = store({ 'horosa3d-sky': await kept({ './sky/a.webp': 'A' }) });
	const { fire, asked } = await run({ files: { './sky/a.webp': 'A' }, caches, server: ()=>'A' });
	await fire('install');
	expect(asked).toEqual([]);
	expect(caches.all.get('horosa-3d-new').get('./sky/a.webp').text).toBe('A');
});
test('有更新的一版在装时上岗:留着的素材也不清', async ()=>{
	const caches = store({ 'horosa3d-sky': await kept({ './sky/next.webp': 'N' }) });
	const { fire } = await run({ files: {}, later: { './sky/a.webp': 'A' }, caches, server: ()=>'A', registration: { installing: {} } });
	await fire('install');
	await fire('activate');
	expect(inBox(caches)).toEqual([['./sky/next.webp', 'N']]);
});
test('后台补齐:一次一件、按清单次序,报还差几件;站点上没有的跳过;这一页早先自己下过的也留下', async ()=>{
	const caches = store();
	const { tell, asked } = await run({ later: { './sky/1.bin': '1', './sky/bad.bin': 'x', './sky/2.bin': '2', './sky/3.bin': '3' }, caches, server: (r)=>(r.url === './sky/bad.bin' ? new Res('no', 404) : r.url.slice(6, 7)) });
	expect(await tell({ type: 'SEEN', urls: ['https://x.test/app/sky/3.bin', 'https://x.test/app/other.js'] })).toBeUndefined();
	expect(await tell({ type: 'FILL' })).toEqual({ left: 2 });
	expect(await tell({ type: 'FILL' })).toEqual({ left: 1, failed: 'gone' });
	expect(await tell({ type: 'FILL' })).toEqual({ left: 0 });
	expect(await tell({ type: 'FILL' })).toEqual({ left: 0 });
	expect(asked.map((x)=>x[0])).toEqual(['./sky/3.bin', './sky/1.bin', './sky/bad.bin', './sky/2.bin']);
	expect(await tell({ type: 'VERSION' })).toEqual({ version: 'new' });
});
test('后台补齐让着页面:它要的东西没给完、刚要过,都先不下;安静下来接着补', async ()=>{
	let give;
	const { tell, asked, get } = await run({ files: { './a.js': 'A' }, later: { './sky/1.bin': '1', './sky/2.bin': '2' }, caches: store({ 'horosa-3d-new': { './a.js': 'A' } }), server: (r)=>(r.url === './sky/2.bin' ? new Promise((ok)=>{ give = ()=>ok(new Res('2')); }) : '1') });
	const photo = get('sky/2.bin');
	await new Promise((r)=>setTimeout(r, 0));
	clock.at += 60000;
	expect(await tell({ type: 'FILL' })).toEqual({ left: 2, busy: true });
	give();
	await photo;
	await new Promise((r)=>setTimeout(r, 0));
	expect((await tell({ type: 'FILL' })).busy).toBe(true);
	clock.at += 1600;
	await get('a.js');                             // 换模块时读的本机文件也算
	expect((await tell({ type: 'FILL' })).busy).toBe(true);
	clock.at += 1600;
	expect(await tell({ type: 'FILL' })).toEqual({ left: 0 });      // 另一件页面已经要过,不再下
	expect(asked.map((x)=>x[0])).toEqual(['./sky/2.bin', './sky/1.bin']);
});
test('后台补齐时断了网:那件不丢,网回来还补得上', async ()=>{
	let net = false;
	const caches = store();
	const { tell } = await run({ later: { './sky/1.bin': '1', './sky/2.bin': '2' }, caches, server: (r)=>{ if(!net){ throw new Error('offline'); } return r.url.slice(6, 7); } });
	for(let i = 0; i < 3; i += 1){ expect(await tell({ type: 'FILL' })).toEqual({ left: 2, failed: 'net' }); }   // eslint-disable-line no-await-in-loop
	net = true;
	expect((await tell({ type: 'FILL' })).left).toBe(1);
	expect((await tell({ type: 'FILL' })).left).toBe(0);
	expect(inBox(caches).map((x)=>x[0])).toEqual(['./sky/1.bin', './sky/2.bin']);
});
test('后台补齐时存满了:当场报满,不再反复下同一件;腾出地方以后照常', async ()=>{
	const caches = store();
	const open = caches.open;
	let room = false;
	caches.open = async (k)=>{ const c = await open(k); return { ...c, put: async (...a)=>{ if(!room){ throw new Error('QuotaExceededError'); } return c.put(...a); } }; };
	const { tell, asked } = await run({ later: { './sky/1.bin': '1', './sky/2.bin': '2', './sky/3.bin': '3' }, caches, server: (r)=>r.url.slice(6, 7) });
	expect(await tell({ type: 'FILL' })).toEqual({ left: 3, full: true });
	expect(asked).toHaveLength(1);
	room = true;
	expect(await tell({ type: 'FILL' })).toEqual({ left: 2 });
});
test('存满了:这一次照样看得到,装应用本身的那一份不受拖累', async ()=>{
	const caches = store({ 'horosa-3d-old': { './sky/m.bin': 'M' } });
	const open = caches.open;
	caches.open = async (k)=>{ const c = await open(k); return k === 'horosa3d-sky' ? { ...c, put: async ()=>{ throw new Error('QuotaExceededError'); } } : c; };
	const { fire, get } = await run({ files: { './a.js': 'A' }, later: { './sky/m.bin': 'M', './sky/n.bin': 'N' }, caches, server: (r)=>({ './a.js': 'A', './sky/n.bin': 'N' }[r.url]) });
	await fire('install');
	expect(caches.all.get('horosa-3d-new').get('./a.js').text).toBe('A');
	expect((await get('sky/n.bin')).text).toBe('N');
});
