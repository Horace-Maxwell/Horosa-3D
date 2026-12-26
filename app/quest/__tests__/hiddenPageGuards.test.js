// 补丁里的两处「先别做」(见 app/host/horosa-hooks.patch):人在头显里时平面浑天仪的银河照片不收;缓存库不整库读回来量大小:头一次写完沿着键走一遍记下账,多了从最旧的删。
import { StarField } from '../../components/astro3d/skyball/stars';

let live;
beforeEach(()=>{ live = false; window.__horosaGlPool = { live: ()=>live }; });
afterEach(()=>{ delete window.__horosaGlPool; });

describe('银河的照片', ()=>{
	const RealImage = window.Image;
	let asked;
	beforeEach(()=>{ asked = []; window.Image = global.Image = function(){ asked.push(this); }; });
	afterEach(()=>{ window.Image = global.Image = RealImage; });
	const field = ()=>new StarField({ asterisms: [], walls: [], lines: [], bounds: [], tiers: [null], figureByKey: {} });
	test('在头显里不去取;回到平面画的时候再取', ()=>{
		const f = field(), done = jest.fn();
		live = true; f.wantMilky(done); expect(asked).toHaveLength(0);
		live = false; f.wantMilky(done); f.wantMilky(done); expect(asked).toHaveLength(1);
	});
	test('照片到的时候人已经进了头显:不收(那一收要几十毫秒),回到平面再要一次', ()=>{
		const f = field(), done = jest.fn(), make = jest.spyOn(document, 'createElement');
		f.wantMilky(done); live = true; asked[0].onload();
		expect(make).not.toHaveBeenCalled(); expect(f.milky).toBe(null); expect(done).not.toHaveBeenCalled();
		f.wantMilky(done); expect(asked).toHaveLength(1);
		live = false; f.wantMilky(done); expect(asked).toHaveLength(2);
		make.mockRestore();
	});
	test('在平面上取不到:照旧不画银河,也不反复去取', ()=>{
		const f = field(); f.wantMilky(()=>{}); const got = asked[0]; (got.onerror || got.onload).call(got);
		f.wantMilky(()=>{}); expect(asked).toHaveLength(1);
	});
});

describe('缓存库的总量', ()=>{
	// 够用的假库:记下沿着键走过几遍、有没有读过内容、删了哪几条
	function base(rows){
		const seen = { walks: 0, sweeps: 0, deleted: [] }, soon = (f)=>setTimeout(f, 0);
		const keys = rows.slice().sort((a, b)=>a.ts - b.ts);
		const store = {
			put(r){ keys.push(r); }, delete(k){ seen.deleted.push(k); },
			openCursor(){ seen.sweeps += 1; return {}; },
			getAll(){ seen.sweeps += 1; return {}; },
			index: (name)=>({ openCursor: store.openCursor, openKeyCursor(){ seen.walks += 1; const q = {}; let i = -1; const next = ()=>Promise.resolve().then(()=>{ i += 1; q.result = name === 'ts' && i < keys.length ? { key: keys[i].ts, primaryKey: keys[i].key, continue: next } : null; q.onsuccess(); }); next(); return q; } }),
		};
		const db = { transaction: (_, mode)=>{ const t = { objectStore: ()=>store }; if(mode === 'readwrite'){ soon(()=>{ if(t.oncomplete){ t.oncomplete(); } }); } return t; } };
		window.indexedDB = { open: ()=>{ const q = { result: db }; soon(()=>q.onsuccess()); return q; } };
		return seen;
	}
	const row = (i)=>({ key: `k${i}`, ts: 5000 - i });      // 编号大的更旧
	const rest = (ms)=>new Promise((r)=>{ setTimeout(r, ms); });
	const fresh = ()=>{ let m = null; jest.isolateModules(()=>{ m = require('../../utils/idbCacheStore'); }); return m; };      // eslint-disable-line global-require
	const write = async (m, n)=>{ for(let i = 0; i < n; i += 1){ m.idbScheduleWrite(`x${i}`, ()=>'值'); await rest(260); } };      // eslint-disable-line no-await-in-loop
	const was = window.indexedDB;
	beforeEach(()=>{ window.requestIdleCallback = (f)=>setTimeout(f, 0); });
	afterEach(()=>{ window.indexedDB = was; delete window.requestIdleCallback; });

	test('在头显里、在平面上都一样:头一次写完沿着键走一遍,以后只看手上的账;内容一条也不读', async ()=>{
		for(const on of [true, false]){ live = on; const seen = base([row(1), row(2)]); await write(fresh(), 3); expect(seen).toEqual({ walks: 1, sweeps: 0, deleted: [] }); }      // eslint-disable-line no-await-in-loop
	});
	test('攒多了:只碰键,从最旧的删到剩 320 条;之后多一条删一条,不会越攒越多', async ()=>{
		const seen = base(Array.from({ length: 330 }, (_, i)=>row(i))), m = fresh();
		await write(m, 1); expect(seen.deleted).toHaveLength(11); expect(seen.deleted[0]).toBe('k329'); expect(seen.deleted[10]).toBe('k319');
		m.idbScheduleWrite('y', ()=>'值'); await rest(260); expect(seen.deleted.slice(11)).toEqual(['k318']);
		expect([seen.walks, seen.sweeps]).toEqual([1, 0]);
	});
	test('刚到三百二十条:还不删', async ()=>{
		const seen = base(Array.from({ length: 319 }, (_, i)=>row(i)));
		await write(fresh(), 1);
		expect(seen).toEqual({ walks: 1, sweeps: 0, deleted: [] });
	});
});
