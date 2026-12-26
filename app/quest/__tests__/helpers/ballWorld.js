// 不画图的一台浑天仪:引擎、星表、海岸线都是真的(星表读随包的文件),命盘是主仓测试里的那张(2026-12-23 02:48,北纬 26°),星历用主仓测试里那五天。
// 用它的测试文件要先把 three 换成真的(jest.mock('three', …),见 skyHost.test.js)。
import fixture from '../../../components/astro3d/__tests__/__fixtures__/skyballChart.json';
import golden from '../../../components/planetarium/sky/__tests__/fixtures/almanacGolden.json';
import { decodeBlock, sampleBlock, EphemerisStore } from '../../../components/planetarium/sky/ephemeris';
import { SkyBallEngine } from '../../../components/astro3d/skyball/SkyBallEngine';
import { StarField } from '../../../components/astro3d/skyball/stars';
import { LAYER_DEFAULTS, SKYBALL_PAGE_SETTINGS } from '../../../components/astro3d/skyball/settings';
import { DEFAULT_OBJECTS } from '../../../constants/AstroConst';
import { Armillary } from '../../xr/skyball/armillary';
import { Drive } from '../../xr/skyball/clock';

export const CHART = fixture.chartObj;
export const [ORIGIN, LATER] = fixture.samples;
const block = decodeBlock(golden.block);
export const SPAN = [block.jd0, block.end];

// 编一段星历:各星在黄道上匀速转圈(度 / 天),哪年哪月都有。样子与服务给的同一份
const PACE = { Sun: 0.9856, Moon: 13.176, Mercury: 1.3, Venus: 1.2, Mars: 0.52, Jupiter: 0.083, Saturn: 0.033, Uranus: 0.012, Neptune: 0.006, Pluto: 0.004, Ceres: 0.21, Pallas: 0.22, Juno: 0.23, Vesta: 0.27, Node: -0.053 };
const b64 = (a)=>Buffer.from(Float64Array.from(a).buffer).toString('base64');
export function madeBlock(from, to, step){
	const D = Math.PI / 180, EPS = 23.44, order = Object.keys(PACE), n = Math.ceil((to - from) / step - 1e-9) + 1, pos = [], node = (row)=>b64([].concat(row, row)), ce = Math.cos(EPS * D), se = Math.sin(EPS * D);
	for(let i = 0; i < n; i += 1){ order.forEach((id, j)=>{ const w = PACE[id] * D, a = (from + i * step - ORIGIN.jd) * w + j, x = Math.cos(a), y = Math.sin(a); pos.push(x, y * ce, y * se, -y * w, x * w * ce, x * w * se); }); }
	return { jd0: from, step, n, order, pos: b64(pos), nodes: { jd0: from, step: (n - 1) * step, n: 2, rot: node([1, 0, 0, 0, 1, 0, 0, 0, 1]), gst: node([0]), dt: node([69]), eps: node([EPS]), mag: node(order.map(()=>1)) }, sidereal: [280.46061837, 360.98564736629] };
}
/** 换上真的星历仓库,用编的那一套。fetcher(from, to, step) 缺省 = 下一拍就到;asked = 要过哪几段 */
export function realStore(w, fetcher = (from, to, step)=>Promise.resolve(madeBlock(from, to, step))){
	const { e, drive } = w, asked = [];
	drive.end();
	e.store = new EphemerisStore((from, to, step)=>{ asked.push([from, to, step]); return fetcher(from, to, step); });
	e.store.onChange = ()=>e.dataArrived();
	e.origin = null; e.store.ensure(e.jd, 0);
	drive.begin();
	return asked;
}
export const settle = async ()=>{ for(let i = 0; i < 6; i += 1){ await Promise.resolve(); } };   // eslint-disable-line no-await-in-loop

/** 够排字、够写字图的假画布:字宽照字数估 */
export function pen(){
	const grad = { addColorStop(){} };
	return new Proxy({}, {
		get(t, k){
			if(k in t){ return t[k]; }
			if(k === 'measureText'){ return (s)=>{ const px = Number((/(\d+(?:\.\d+)?)px/.exec(t.font || '') || [0, 12])[1]); let w = 0; Array.from(`${s}`).forEach((c)=>{ w += (/[⺀-鿿]/.test(c) ? 1 : 0.58) * px; }); return { width: w }; }; }
			if(k === 'getImageData'){ return (x, y, w, h)=>({ data: new Uint8ClampedArray(w * h * 4) }); }
			if(k === 'createRadialGradient' || k === 'createLinearGradient'){ return ()=>grad; }
			return ()=>{};
		},
		set(t, k, v){ t[k] = v; return true; },
	});
}
export function paperPens(){
	const real = document.createElement.bind(document);
	return jest.spyOn(document, 'createElement').mockImplementation((tag, ...a)=>{ const el = real(tag, ...a); if(tag === 'canvas'){ const g = pen(); el.getContext = ()=>g; } return el; });
}

export function ballEngine(catalog, { layers = {}, set = {} } = {}){
	const el = document.createElement('canvas');
	Object.defineProperty(el, 'clientWidth', { value: 900 }); Object.defineProperty(el, 'clientHeight', { value: 700 });
	const e = new SkyBallEngine({ canvas: el, settings: { ...SKYBALL_PAGE_SETTINGS.defaults(), ...set, layers: { ...LAYER_DEFAULTS, ...layers } }, catalog });
	const inside = (jd)=>jd >= SPAN[0] && jd <= SPAN[1];
	e.store.ensure = jest.fn(); e.store.find = (jd)=>(inside(jd) ? block : null);
	e.store.at = (jd)=>(Math.abs(jd - ORIGIN.jd) < 1e-6 ? ORIGIN : (inside(jd) ? sampleBlock(block, jd) : null));
	e.wantYear = jest.fn();
	e.resize();
	e.setChart({ chartObj: CHART, planetDisp: new Set(DEFAULT_OBJECTS), chartDisp: [], fields: {} });
	e.field = new StarField(catalog);
	e.moment(true);
	return e;
}

/** 摆好的一台:inside = 站在球心(球心在头上),否则捧在面前。prepare(arm) = 头一回排字之前先动它;slow = 静止的线照真的那样一帧拼几层(平时当帧拼完);step(秒) = 走一帧 */
export function ballWorld(THREE, catalog, { inside = true, prepare = null, slow = false, ...o } = {}){
	const e = ballEngine(catalog, o), drive = new Drive(e).begin(), arm = new Armillary(e, null), scene = new THREE.Scene();
	if(prepare){ prepare(arm); }
	scene.add(arm.root);
	const ctx = { now: 1000, dt: 0, real: 0, head: { x: 0, y: 1.6, z: 0 }, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, lens: 1, frames: 0, mode: inside ? 'inside' : 'orb' };
	const seat = (on)=>{ ctx.mode = on ? 'inside' : 'orb'; drive.inside = on; if(on){ scene.position.set(0, 1.6, 0); scene.scale.setScalar(4); } else { scene.position.set(0, 1.4, -1.25); scene.scale.setScalar(0.55); } arm.setInside(on); };
	const step = (dt = 0.0139, all = false)=>{
		ctx.now += dt * 1000; ctx.dt = dt; ctx.frames += 1;
		scene.updateMatrixWorld(true);
		const changed = drive.advance(dt, ctx.now);
		arm.update(changed, ctx.now, dt); if(!slow){ arm.weave(); } arm.pose(ctx); arm.layout(ctx.now, all); arm.tick(ctx.now);
		return changed;
	};
	seat(inside); step(0, true); step(0, true);
	const from = ()=>[ctx.head.x, ctx.head.y, ctx.head.z];
	/** 从头(或 at)指向世界里的一点 */
	const ray = (p, at = from())=>{ const d = [p[0] - at[0], p[1] - at[1], p[2] - at[2]], l = Math.hypot(d[0], d[1], d[2]); return { origin: { x: at[0], y: at[1], z: at[2] }, direction: { x: d[0] / l, y: d[1] / l, z: d[2] / l } }; };
	return { e, drive, arm, scene, ctx, seat, step, ray, close(){ drive.end(); arm.dispose(); e.dispose(); } };
}
