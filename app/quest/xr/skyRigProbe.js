// 天文馆给模拟头显(scripts/xr_sim.mjs)看的读数:时刻、拖动、描星宿、天上此刻画了些什么、日月画多大、日月食。只读,不改画面(easeSky、setTrace 除外)。
import { R2D, angleBetween, clamp } from '../../components/planetarium/sky/vec';

const altOf = (b)=>(b && b.seen ? Math.asin(clamp(b.seen[2], -1, 1)) * R2D : null);

// 此刻的食:cover 遮了多少(0–1),mag 食分,total 食既。没有食 = null
export function eclipseNow(scn){
	if(!scn || !scn.bodies || !scn.bodies.Sun || !scn.bodies.Moon){ return null; }
	const { Sun: s, Moon: m } = scn.bodies;
	if(scn.solarEclipse > 0){
		return { kind: 'solar', cover: scn.solarEclipse, mag: (s.radius + m.radius - angleBetween(s.seen, m.seen)) / (2 * s.radius), total: !!scn.totality };
	}
	const sh = scn.shadow;
	if(scn.lunarEclipse > 0 && sh && sh.offset){
		const mag = (sh.umbra + 1 - Math.hypot(...sh.offset)) / 2;      // 影子与偏离都以月亮半径为单位
		return { kind: 'lunar', cover: scn.lunarEclipse, mag, total: mag >= 1 };
	}
	return null;
}

//   rig = 见 skyRig.js;p = { clock, trace, measure, space, guiding, guide, setTrace(on), ease() }
export function createProbe(rig, p){
	const { sky } = rig;
	const seen = ()=>(typeof sky.check === 'function' ? sky.check() : {});
	const parts = ()=>{
		const c = seen();
		const f = sky.fade || {};
		const on = (k)=>f[k] === undefined || f[k] > 0.02;
		return { stars: !!c.starsOn, milky: !!c.milky, lines: on('lines') ? c.lines || 0 : 0, names: on('labels') ? c.names || 0 : 0, ground: !!c.ground, dome: !!c.dome, photos: c.photos || 0, room: !!c.room };
	};
	return {
		read(){
			const f = rig.frame();
			return { clock: p.clock.read(), jd: f ? f.jd : null, banner: rig.banner(), trace: p.trace.read(), measure: p.measure.read() };
		},
		setTrace: (on)=>p.setTrace(on),                 // 同面板「描二十八宿」
		traceInfo: ()=>p.trace.info(),
		orrery: ()=>p.space.readOrrery(),
		face: ()=>(p.guiding ? p.guiding.facing : null),   // 正替人转过去的那一个
		meteors: ()=>(p.guide && p.guide.meteorState ? p.guide.meteorState() : null),
		skyPath: ()=>(p.guide && p.guide.pathState ? p.guide.pathState() : null),
		targetOf: (key)=>{
			const cur = rig.selected();
			if(cur && cur.key === key){ return cur; }
			return p.guide && /^b:/.test(key) ? p.guide.target(`body:${key.slice(2)}`) : null;
		},
		// 天此刻是什么样(换成简洁画法以后 = null)
		realSky(){
			const scn = sky.scn;
			if(sky.plain || !scn){ return null; }
			const c = seen();
			const moon = scn.bodies.Moon;
			const tiers = (sky.catalog && sky.catalog.tiers) || [];
			return {
				sunAlt: scn.sunAlt, moonAlt: altOf(moon), moonlight: moon ? moon.lit : null, limit: sky.limit, milky: !!c.milky, night: sky.night(),
				stars: Object.values(tiers).reduce((n, t)=>n + ((t && t.count) || 0), 0), starsOn: !!c.starsOn, eye: rig.head().y,
				near: !!c.ground, deep: p.space.readDeep(),
			};
		},
		easeSky: ()=>p.ease(),
		// paints = 天光那张表重画过几回(快放时该很少变);gap = 画着的那一颗离它该在的地方几度
		eclipse(){
			const e = eclipseNow(sky.scn);
			if(!e){ return null; }
			const id = e.kind === 'solar' ? 'Sun' : 'Moon';
			const at = sky.seen({ kind: 'body', id });
			return { ...e, paints: (sky.stage && sky.stage.paints) || 0, gap: at ? angleBetween(at, sky.scn.bodies[id].seen) * R2D : null };
		},
		// 圆面的直径(度):drawn 眼睛里画多大,real 真实多大
		bodySize(id){
			const c = seen();
			return c.angle ? { drawn: c.angle(id), real: c.real(id) } : null;
		},
		skyParts: parts,
		// 天空里此刻画着几样(走进星空 = 只剩星与它自己的连线)
		layersOn: ()=>{ const s = parts(); return s.lines + (s.names > 0 ? 1 : 0) + (s.milky ? 1 : 0) + (s.ground ? 1 : 0); },
		starsDrawn: ()=>seen().stars || 0,
		milkyOn: ()=>!!seen().milky,
	};
}
