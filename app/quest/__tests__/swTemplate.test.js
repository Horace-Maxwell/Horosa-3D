// 离线缓存脚本(site/sw.template.js):更新时内容没变的文件从上一版搬,变了的才下;下来的内容与清单对不上就不装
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
	const wrap = (m)=>({ match: async (r)=>{ const h = m.get(r.url || r); return h ? h.clone() : undefined; }, put: async (u, r)=>{ m.set(u, r); } });
	return { all, keys: async ()=>[...all.keys()], open: async (k)=>{ if(!all.has(k)){ all.set(k, new Map()); } return wrap(all.get(k)); }, delete: async (k)=>all.delete(k) };
}
async function run({ files, caches, server, registration }){
	const list = await Promise.all(Object.entries(files).map(async ([u, t])=>[u, await sum(t)]));
	const on = {};
	const asked = [];
	const self = { addEventListener: (t, f)=>{ on[t] = f; }, location: { origin: 'https://x.test' }, clients: { claim: async ()=>{} }, registration };
	const fetchFn = async (r)=>{ asked.push([r.url, r.cache]); const t = server(r); return t instanceof Res ? t : new Res(t); };
	// eslint-disable-next-line no-new-func
	new Function('self', 'caches', 'fetch', 'Request', 'crypto', SRC.replace('__VERSION__', 'new').replace('__PRECACHE__', JSON.stringify(list)))(self, caches, fetchFn, Req, webcrypto);
	const fire = (t)=>{ let p; on[t]({ waitUntil: (x)=>{ p = x; } }); return p; };
	return { fire, asked };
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
test('上岗时正有更新的一版在装:它的缓存和它要搬的旧文件都不动', async ()=>{
	const caches = store({ 'horosa-3d-old': { './a.js': 'A' }, 'horosa-3d-newer': { './a.js': 'A' } });
	const { fire } = await run({ files: { './a.js': 'A' }, caches, server: ()=>'A', registration: { installing: {} } });
	await fire('install');
	await fire('activate');
	expect(await caches.keys()).toEqual(['horosa-3d-old', 'horosa-3d-newer', 'horosa-3d-new']);
});
