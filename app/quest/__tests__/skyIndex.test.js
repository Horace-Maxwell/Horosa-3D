// 打字找天体的目录:分段建、分段扫,结果与桌面版 SkySearch 逐条相同;另认拼音
import * as THREE from 'three';
import { SkyCatalog } from '../../components/planetarium/sky/catalog';
import { SkySearch } from '../../components/planetarium/sky/search';
import { pinyinSpan } from '../../utils/pinyinMatch';
import { MOST, createFinder, spell } from '../xr/skyIndex';
import { inSlices } from '../xr/slices';
import { loadCatalog } from './helpers/skyWorld';
import { skyFiles } from './helpers/skyPage';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});

const quiet = async (f)=>{ for(let i = 0; i < 4000 && f.busy; i += 1){ await new Promise((r)=>setTimeout(r, 1)); } expect(f.busy).toBe(false); };      // eslint-disable-line no-await-in-loop
const names = (f)=>f.hits.map((x)=>`${x.kind}:${x.id}`);
let cat;
let desk;
beforeAll(async ()=>{
	expect(THREE.REVISION).toBeTruthy();
	cat = await loadCatalog();
	await cat.loadFeatures();
	await cat.loadTier(1);
	desk = new SkySearch(cat);
	desk.build();
});

test('字母与编号:头九条与桌面版一条不差(并列的先后也一样)', async ()=>{
	const f = createFinder(cat, { latinFirst: ()=>true });
	f.open();
	for(const q of ['sirius', 'vega', 'alpha', 'alphacen', 'alpha centauri', 'M42', 'm 4', 'ngc', 'ngc 7293', 'NGC104', 'ic', 'ic 2602', 'ori', 'orion', 'crab', 'andromeda', 'tycho', 'copernicus', 'mare', 'olympus', 'ceres', 'juno', 'europa', 'node', 'mercury', 'jupiter', 'hip 32349', 'hip32349', 'hd48915', 'hr2491', '7000', '42', 'castor', 'zeta', 'fang xiu', 'tianlang', 'x', 'q', '参宿四', '天狼', 'zz9', '仙女']){      // eslint-disable-line no-restricted-syntax
		f.find(q);
		await quiet(f);      // eslint-disable-line no-await-in-loop
		const want = desk.find(q, 9), got = f.hits.filter((x)=>x.score < 260 || !/^[a-z ]+$/i.test(q));
		expect([q, got.slice(0, 9).map((x)=>`${x.kind}:${x.id}`)]).toEqual([q, want.map((x)=>x.key)]);
	}
	f.close();
	expect(f.hits).toEqual([]);
});
test('没有名字的星:敲 HIP 编号也找得到', async ()=>{
	const f = createFinder(cat), d = cat.tiers[1];
	let hip = 0;
	for(let i = 0; i < d.count; i += 1){ const h = cat.star(1, i).hip; if(h && !cat.names.has(h)){ hip = h; break; } }
	expect(hip).toBeGreaterThan(0);
	f.open(); f.find(`HIP ${hip}`); await quiet(f);
	expect(names(f)[0]).toBe(`star:${hip}`);
	expect(desk.find(`HIP ${hip}`)[0].key).toBe(`star:${hip}`);
	f.close();
});
test('拼音:一条条与 utils/pinyinMatch 对过', async ()=>{
	const f = createFinder(cat);
	f.open(); f.find('a'); await quiet(f);
	const all = new Set();
	desk.build().forEach((r)=>r.keys.forEach((k)=>{ if(/[㐀-鿿]/.test(k)){ all.add(k); } }));
	expect(all.size).toBeGreaterThan(8000);
	['t', 'zh', 'zhi', 'tianlang', 'tl', 'shensu', 'canxiu', 'xinxiu', 'yueliang', 'changjiang', 'nvxiu', 'lv', 'xx'].forEach((q)=>{
		all.forEach((k)=>{ const a = spell(Array.from(k), q), b = pinyinSpan(k, q); if(String(a && a.slice(0, 2)) !== String(b)){ throw new Error(`${k} ${q}: ${a} / ${b}`); } });
	});
	expect(spell(Array.from('天狼'), 'tianlang')).toEqual([0, 2, true]);
	expect(spell(Array.from('天狼'), 'tianl')).toEqual([0, 2, false]);
	expect(spell(Array.from('天狼增一'), 'tianlang')).toEqual([0, 2, true]);
	f.close();
});
test('中文界面里打拼音:要找的排在头几个;英文界面里拼音排在字母配上的后面', async ()=>{
	const f = createFinder(cat), first = async (q)=>{ f.find(q); await quiet(f); return names(f); };
	f.open();
	const want = { tianlang: 'star:32349', zhinv: 'star:91262', huoxing: 'body:Mars', yueliang: 'body:Moon', muweier: 'body:Europa', beijiaodian: 'body:Node', gushenxing: 'body:Ceres', liehuzuo: 'constellation:Ori', xiannvzuoxingxi: `dso:${cat.dso.findIndex((o)=>o.ids[0] === 'M 31')}`, digu: `feature:moon.${cat.features.moon.findIndex((x)=>x[0] === 'Tycho')}`, aolinbosi: `feature:mars.${cat.features.mars.findIndex((x)=>x[0] === 'Olympus Mons')}` };
	for(const q of Object.keys(want)){ const got = await first(q); expect([q, got.slice(0, 3).includes(want[q]) ? want[q] : got.slice(0, 5)]).toEqual([q, want[q]]); }      // eslint-disable-line no-restricted-syntax, no-await-in-loop
	const short = await first('tl');
	expect(short.length).toBe(MOST);
	const en = createFinder(cat, { latinFirst: ()=>true });
	en.open(); en.find('sun'); await quiet(en);
	expect(names(en)[0]).toBe('body:Sun');
	const cut = en.hits.findIndex((x)=>x.score >= 260);
	expect(cut === -1 || en.hits.slice(cut).every((x)=>x.score >= 260)).toBe(true);
	en.close(); f.close();
});
test('改得快:旧的那一回不再出结果;合上就停,再打开接着用建好的', async ()=>{
	const f = createFinder(cat);
	f.open();
	f.find('mars'); f.find('venus');
	await quiet(f);
	expect(names(f)[0]).toBe('body:Venus');
	f.find(''); expect([f.hits, f.busy]).toEqual([[], false]);
	f.close();
	const n = f.rows, g = createFinder(cat);
	expect(g.rows).toBe(n);
	f.open(); f.find('zzzz'); await quiet(f);
	expect(f.hits).toEqual([]);
	f.close();
});
test('目录还没收齐就先给收到的;地名没取来不碍着别的,下回打开再取;暗星没取来照样收名字', async ()=>{
	global.fetch = skyFiles;
	const c = new SkyCatalog();
	await c.loadCore();
	let bad = true;
	c.loadFeatures = jest.fn(()=>(bad ? Promise.reject(new Error('x')) : SkyCatalog.prototype.loadFeatures.call(c)));
	const f = createFinder(c, { faint: ()=>Promise.reject(new Error('x')) });
	f.open(); f.find('sirius');
	let early = null;
	for(let i = 0; i < 4000 && f.busy; i += 1){ await new Promise((r)=>setTimeout(r, 0)); if(!early && f.hits.length){ early = { busy: f.busy, top: names(f)[0] }; } }      // eslint-disable-line no-await-in-loop
	expect(early).toEqual({ busy: true, top: 'star:32349' });
	f.find('tycho'); await quiet(f);
	expect(names(f).some((x)=>x.startsWith('feature:'))).toBe(false);
	f.find('citadelle'); await quiet(f);
	expect(names(f)[0]).toBe('star:1547');        // 七等多,在没取来的那一档里
	f.close();
	bad = false;
	f.open(); f.find('tycho'); await quiet(f);
	expect(names(f)[0]).toBe(`feature:moon.${c.features.moon.findIndex((x)=>x[0] === 'Tycho')}`);
	f.close();
});
test('一小份一小份地做:建目录、查一回,一段一两毫秒就让出来', async ()=>{
	const c = new SkyCatalog();
	global.fetch = skyFiles;
	await c.loadCore(); await c.loadDeep(); await c.loadFeatures();
	const real = window.setTimeout, spent = [];
	let from = performance.now();
	jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...a)=>{ spent.push(performance.now() - from); return real(()=>{ from = performance.now(); fn(...a); }, ms); });
	const f = createFinder(c, { faint: ()=>Promise.resolve() });
	f.open(); from = performance.now(); f.find('hip 1');
	for(let i = 0; i < 4000 && f.busy; i += 1){ await new Promise((r)=>real(r, 1)); }      // eslint-disable-line no-await-in-loop
	global.setTimeout.mockRestore();
	f.close();
	spent.sort((a, b)=>a - b);
	expect(spent.length).toBeGreaterThan(20);
	expect(spent[Math.floor(spent.length / 2)]).toBeLessThan(3);      // 一段定的是一毫秒;测试机忙时个别几段会被别的程序抢走,看居中的那一段
});
test('分段做活:做完给 true,半路不要了给 false', async ()=>{
	let n = 0;
	expect(await inSlices(()=>{ n += 1; return n === 5; }, { slice: 0 })).toBe(true);
	expect(await inSlices(()=>{ n += 1; return false; }, { slice: 0, gone: ()=>n > 9 })).toBe(false);
	expect(n).toBe(10);
});
