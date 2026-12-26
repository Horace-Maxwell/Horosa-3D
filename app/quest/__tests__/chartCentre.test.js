// 换中心看:宿主那边真的那几个方法 + 沉浸里的面板。点了火星又点地球,火星那一份晚到了也不许再把画面换过去。
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, paperPens } from './helpers/ballWorld';
import AstroChartMain3D from '../../components/astro3d/AstroChartMain3D';
import { STYLE_ARMILLARY } from '../../components/astro3d/astro3dMain/sceneConst';
import { fetchChart3DState } from '../../services/astro3d';
import { createChartTarget } from '../xr/skyball/chartTarget';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));
jest.mock('../../services/astro3d', ()=>({ fetchChart3DState: jest.fn() }));

let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); });

const PLACES = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn'];
const reply = (center)=>({ Result: { center, bodies: PLACES.map((id, i)=>({ id, lon: i * 40, lat: 0.5, dist: 0.4 + i * 3, speed: 1 })), orbits: {}, aspects: [] } });
const settle = async ()=>{ for(let i = 0; i < 6; i += 1){ await Promise.resolve(); } };
function world(){
	const asked = [];
	fetchChart3DState.mockImplementation((p)=>new Promise((ok, no)=>asked.push({ center: p.center, ok: ()=>ok(reply(p.center)), no })));
	const engine = ballEngine(catalog), time = { value: { format: ()=>'x', zone: '+08:00', ad: 1 } }, main = Object.create(AstroChartMain3D.prototype);
	Object.assign(main, { state: { look: STYLE_ARMILLARY, centerMode: 'geo' }, props: { fields: { date: time, time, lat: { value: 'x' }, lon: { value: 'x' } } }, chart3dRef: { astro3d: engine }, setState(v){ Object.assign(main.state, v); } });
	const session = createChartTarget({ main, renderer: { compile: jest.fn(), initTexture: jest.fn(), copyTextureToTexture: jest.fn() } }), { target } = session, said = [];
	const ctx = { now: 1000, dt: 0, real: 0, head: { x: 0, y: 1.6, z: 0 }, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, lens: 1, frames: 0, mode: 'orb' };
	const step = (n = 1)=>{ for(let i = 0; i < n; i += 1){ Object.assign(ctx, { now: ctx.now + 50, dt: 0.05, real: 0.05 }); target.beforeFrame(ctx); target.scene.updateMatrixWorld(true); target.afterPlace(ctx); } };
	session.mount(STYLE_ARMILLARY); target.suspend(); target.onStart({ state: {}, say: (s)=>{ if(s){ said.push(s); } }, close(){}, refreshPanel(){}, selected: ()=>null }); step();
	const places = ()=>target.panel.pages('view').places.filter((x)=>x.active).map((x)=>x.id);
	return { session, target, engine, main, asked, said, step, places, tap: (k)=>{ target.panel.act(`ball:centre:${k}`); step(); } };
}

test('点火星、还没算好就点地球:晚到的那份作废,画面、面板、宿主都说地心;再点别的照样换得过去', async ()=>{
	const w = world();
	w.tap('mars'); w.tap('geo');
	expect(w.asked.map((x)=>x.center)).toEqual(['mars']);
	w.asked[0].ok(); await settle(); w.step(3);
	expect(w.engine.getCenterMode()).toBe('geo'); expect(w.main.state.centerMode).toBe('geo');
	expect(w.target.probe.chart()).toEqual(expect.objectContaining({ centre: 'geo', away: false })); expect(w.places()).toEqual(['ball:centre:geo']);
	w.tap('mars'); w.asked[1].ok(); await settle(); w.step(3);
	expect(w.engine.getCenterMode()).toBe('mars'); expect(w.places()).toEqual(['ball:centre:mars']);
	w.tap('geo'); expect(w.engine.getCenterMode()).toBe('geo'); expect(w.places()).toEqual(['ball:centre:geo']);
	expect(w.said).toEqual([]);
	w.session.close();
});
test('晚到的失败也作废:不说「没算出来」', async ()=>{
	const w = world();
	w.tap('mars'); w.tap('geo'); w.asked[0].no(new Error('x')); await settle(); w.step(20);
	expect(w.engine.getCenterMode()).toBe('geo'); expect(w.said).toEqual([]);
	w.session.close();
});
test('连着换两个:只认后点的那个', async ()=>{
	const w = world();
	w.tap('mars'); w.tap('venus'); w.asked[1].ok(); await settle(); w.step(2); w.asked[0].ok(); await settle(); w.step(2);
	expect(w.engine.getCenterMode()).toBe('venus'); expect(w.places()).toEqual(['ball:centre:venus']);
	w.session.close();
});
