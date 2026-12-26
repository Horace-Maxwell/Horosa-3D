// 换到 3D 星盘的途中,平面那台浑天仪先歇着:不画、不排当天的升落、不往界面上报,命盘与星历照常进来;
// 没进成、会话没了:自己放回原样,补报、补画;进成了:头显里的钟接手,退出时由它一起补。
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, paperPens, CHART } from './helpers/ballWorld';
import { Drive } from '../xr/skyball/clock';
import { hush, wake } from '../xr/skyball/hush';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const MUTED = ['paint', 'frame', 'fade', 'warmWords', 'wantDay', 'emit', 'invalidate', 'drain', 'pass', 'tick'];
let catalog, pens, live;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); live = true; window.__horosaGlPool = { live: ()=>live }; jest.useFakeTimers(); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); delete window.__horosaGlPool; jest.useRealTimers(); });

const EVENTS = ['set', 'data', 'pick', 'view', 'tick'];
function engine(){
	const e = ballEngine(catalog), told = [];
	EVENTS.forEach((t)=>e.on(t, ()=>told.push(t)));
	return { e, told, own: MUTED.map((k)=>[k, Object.prototype.hasOwnProperty.call(e, k), e[k]]) };
}
const asWas = (e, own)=>own.forEach(([k, had, f])=>{ expect([k, Object.prototype.hasOwnProperty.call(e, k)]).toEqual([k, had]); expect(e[k]).toBe(f); });
const flush = (ms)=>{ jest.advanceTimersByTime(ms); };

test('歇着:一笔不画、一帧不排、升落不算、什么都不报;换了命盘照样跟上', ()=>{
	const { e, told } = engine(), draw = jest.spyOn(Object.getPrototypeOf(e), 'paint'), day = jest.spyOn(e, 'sampler'), raf = jest.spyOn(window, 'requestAnimationFrame');
	e.warmWords(); e.wantDay(e.jd); e.invalidate(); raf.mockClear();
	expect(hush(e)).toBe(true); expect(hush(e)).toBe(true);
	expect(e.raf).toBe(0);
	e.invalidate(); e.resize(); e.setSettings({ ...e.set, step: 'day' }); e.dataArrived(); e.fade(420); e.tick();
	expect(e.wantDay(e.jd)).toBe(null);
	flush(3000);
	expect(draw).not.toHaveBeenCalled(); expect(raf).not.toHaveBeenCalled(); expect(day).not.toHaveBeenCalled(); expect(told).toEqual([]);
	const next = { ...CHART }; e.setChart({ chartObj: next, planetDisp: e.disp, chartDisp: [], fields: {} });
	expect(e.sky.chartObj).toBe(next); expect(e.now).toBeTruthy(); expect(told).toEqual([]);
	// 算好了的那一天照样给
	e.day = { sky: e.sky, from: 5, table: { t: 1 } }; expect(e.wantDay(5)).toEqual({ t: 1 });
	live = false; flush(500); e.dispose(); draw.mockRestore(); raf.mockRestore();
});
test('没进成、会话没了:自己发现,方法逐样放回;歇着时有过的动静各补一次,画布补画', ()=>{
	const { e, told, own } = engine(), raf = jest.spyOn(window, 'requestAnimationFrame');
	hush(e); e.emit('data'); e.emit('data'); e.emit('pick'); raf.mockClear();
	flush(2000); expect(told).toEqual([]);      // 会话还在:接着歇
	live = false; flush(450);
	asWas(e, own);
	expect(told).toEqual(['data', 'pick', 'tick']);
	expect(raf).toHaveBeenCalled(); expect(e.raf).not.toBe(0);
	e.emit('set'); expect(told).toEqual(['data', 'pick', 'tick', 'set']);
	e.dispose(); raf.mockRestore();
});
test('头显里的钟接手:先放回原样再换上自己的;退出时放回的是真的那几样,歇着时的动静一起补', ()=>{
	const { e, told, own } = engine();
	hush(e); e.emit('pick');
	const drive = new Drive(e).begin();
	expect(hush(e)).toBe(false);      // 正由头显推着:再来问也不插手
	flush(1000); expect(told).toEqual([]);
	e.emit('set');
	drive.end();
	asWas(e, own); expect(told).toEqual(['set', 'pick', 'tick']);
	expect(typeof e.setOffset).toBe('function'); e.setOffset(3); expect(e.offset).toBe(3);
	expect(hush(e)).toBe(true); wake(e); asWas(e, own);      // 交还以后又能歇
	e.dispose();
});
test('不在头显里、引擎没了、不是这种引擎:什么都不做', ()=>{
	const { e, own } = engine();
	live = false; expect(hush(e)).toBe(false); asWas(e, own);
	live = true; expect([hush(null), hush({}), hush({ alive: true, sky: {}, now: {} })]).toEqual([false, false, false]);
	hush(e); e.dispose(); expect(()=>flush(1000)).not.toThrow(); expect(hush(e)).toBe(false); asWas(e, own);
	delete window.__horosaGlPool; const b = engine(); expect(hush(b.e)).toBe(false); b.e.dispose();
});
