// 不画图的一片真天空:星表读随包的文件,星历用主仓测试里那五天(2026-12-20 起,北京),天象、方向、挑星全是主仓与沉浸主控自己的代码。
// 用它的测试文件要先把 three 换成真的(jest.mock('three', …),见 skyHost.test.js)。
import golden from '../../../components/planetarium/sky/__tests__/fixtures/almanacGolden.json';
import { SkyCatalog } from '../../../components/planetarium/sky/catalog';
import { decodeBlock, sampleBlock } from '../../../components/planetarium/sky/ephemeris';
import { computeScene } from '../../../components/planetarium/sky/scene';
import { SkyEngine } from '../../../components/planetarium/sky/SkyEngine';
import { DEFAULT_LAYERS } from '../../../components/planetarium/sky/settings';
import { SkyView } from '../../../components/planetarium/sky/view';
import { timeAt } from '../../../components/planetarium/sky/observer';
import { clockTime } from '../../clockTime';
import { SkyHost } from '../../xr/sky/skyHost';
import { SkyPace } from '../../xr/sky/skyPace';
import { EyeView } from '../../xr/sky/EyeView';
import { skyFiles } from './skyPage';

export const BEIJING = { lat: 39.9, lon: 116.4, height: 0 };
export const ZONE = '+08:00';
export const jdOf = (text, zone = ZONE)=>clockTime(text, zone).jdn;

export async function loadCatalog(){
	global.fetch = skyFiles;
	const c = new SkyCatalog();
	await c.loadCore();
	await c.loadDeep();
	return c;
}

const block = decodeBlock(golden.block);
export const SPAN = [block.jd0, block.end];

//   at = 时刻(儒略日或北京时间文字)
export function skyWorld(THREE, catalog, { at = '2026-12-21 21:00:00', place = BEIJING, layers = {}, home = { ...BEIJING, name: '北京' } } = {}){
	const store = { fetcher: ()=>new Promise(()=>{}), pending: null, failed: null, at: (jd)=>(jd >= block.jd0 && jd <= block.end ? sampleBlock(block, jd) : null), ensure: jest.fn(), find: (jd)=>(jd >= block.jd0 && jd <= block.end ? block : null) };
	const engine = Object.assign(Object.create(SkyEngine.prototype), {
		alive: true, awake: false, catalog, store, scene: null, jd: null, observer: { ...place }, rate: 0, zoneDays: 8 / 24, layers: { ...DEFAULT_LAYERS, ...layers }, selected: null, baseLimit: 6, big: true, measure: null, houses: null, groundAlpha: 1, daylight: 1,
		on: { onSelect: jest.fn(), onTick: jest.fn() }, view: { fov: 60, globe: false }, renderer: {},
	});
	const settle = ()=>{ const s = store.at(engine.jd); if(s){ engine.scene = computeScene(s, engine.observer); } };
	engine.viewChanged = ()=>{};
	engine.setTime = jest.fn((jd)=>{ engine.jd = jd; settle(); });
	engine.setRate = jest.fn((r)=>{ engine.rate = r; });
	engine.setObserver = jest.fn((o)=>{ engine.observer = { ...engine.observer, ...o }; settle(); });
	engine.setTime(typeof at === 'string' ? jdOf(at) : at);

	const sky = Object.assign(Object.create(SkyHost.prototype), {
		engine, catalog, pace: new SkyPace(engine), boarded: true, view: 'ground', ball: null, stage: { limit: 6, room: false, dark: 1, tierBuf: [] }, limitLens: 9,
		q: new THREE.Quaternion(), qi: new THREE.Quaternion(), v: new THREE.Vector3(), head: { x: 0, y: 1.6, z: 0 }, eye: new EyeView().setup({}), lensView: new SkyView(), finger: new SkyView(),
	});
	sky.lensView.resize(460, 460);
	let value = 0;
	const page = {
		engine, base: timeAt(engine.jd, clockTime('2026-12-21 21:00:00', ZONE)), away: null, houses: null, home,
		goTo: jest.fn((jd)=>{ value = 0; engine.rate = 0; engine.setTime(jd); }),
		play: jest.fn((v)=>{ value = v; engine.rate = v / 86400; }), playValue: ()=>value,
		observe: jest.fn((p)=>{ page.away = p; engine.setObserver(p ? { lat: p.lat, lon: p.lon } : { lat: home.lat, lon: home.lon }); }),
		homeObserver: ()=>({ lat: home.lat, lon: home.lon, name: home.name }),
	};
	const bridge = { current: page, allow: jest.fn(()=>false), note: null };
	sky.bridge = bridge;
	return { sky, engine, page, bridge, store };
}
// 指着天上某一处(h = [东, 北, 天顶])、某一样东西的射线
export const rayTo = (sky, h)=>({ origin: { ...sky.head }, direction: sky.worldDir(h) });
export const rayAt = (sky, t)=>rayTo(sky, sky.seen(t.target || t));
