// 天文馆交给头显的「天空几何与时钟」(拖太阳 / 月亮改时间、描二十八宿、找星时说几点升起用)。
//   方向一律是主仓的地平坐标数组 [东, 北, 天顶](画出来的样子,带折射);换算全用主仓的函数,不另写一份。
//   拖动中的预览 = 引擎照平常挪时刻(星历在手上,只算不取);松手按页面自己的「去某一刻」落定,没松手就作废的回到原处接着播。
import { computeScene, starDirection } from '../../components/planetarium/sky/scene';
import { HORIZON_REFRACTION } from '../../components/planetarium/sky/almanac';
import { timeAt } from '../../components/planetarium/sky/observer';
import { apply, applyT, clamp, fromSpherical, horizonAngles, norm360, refractVector, toSpherical, unrefractVector, D2R, R2D } from '../../components/planetarium/sky/vec';
import { momentInRange } from '../questProfile';

const TURN_H = 24 / 1.00273791;       // 恒星转一圈多少小时
const LEAST_H = 1 / 120;              // 挪得比半分钟还少 = 没挪

// 页面那边的桥:sky.bridge 可能是那个引用,也可能就是里面的东西
export const pageOf = (sky, bridge = sky.bridge)=>(bridge && 'current' in bridge ? bridge.current : bridge) || {};
// 某一刻的天象(不动引擎的时刻);星历不在手上 = null
export function sceneAt(sky, jd){
	const { engine, scn } = sky;
	if(scn && Math.abs(scn.jd - jd) < 1e-9){ return scn; }
	const s = engine.store ? engine.store.at(jd) : null;
	return s ? computeScene(s, engine.observer) : null;
}

export function planetariumClock(sky){
	const page = ()=>pageOf(sky);
	const e = sky.engine;
	let back = null;          // 开始拖那一刻:{ jd, play }
	const base = ()=>page().base || null;
	const inRange = (jd)=>Number.isFinite(jd) && momentInRange(timeAt(jd, base()));
	const text = (jd, form = 'YYYY-MM-DD HH:mm')=>timeAt(jd, base()).format(form);
	// 去某一刻,停在那里。出了头显版的年代 = 不去
	const go = (jd)=>{
		const b = sky.bridge;
		if(!inRange(jd)){ if(b && b.allow){ b.allow(jd, base()); } return false; }
		if(page().goTo){ page().goTo(jd); }else{ e.setRate(0); e.setTime(jd); }
		return true;
	};
	const replay = (speed)=>{ if(!speed){ return; } if(page().play){ page().play(speed); }else{ e.setRate(speed / 86400); } };
	const dirIn = (star, scn)=>{
		const s = star.hip && !star.ofDate && sky.catalog && sky.catalog.starByHip ? sky.catalog.starByHip(star.hip) : null;
		return s ? starDirection(s.pos, s.move, scn) : fromSpherical(Number(star.ra), Number(star.decl));
	};

	return {
		// 此刻画面上的时刻与观测点;还没算出天来 = null
		frame(){
			const { scn } = sky;
			return scn ? { jd: scn.jd, obs: scn.observer, refr: scn.observer.refraction !== false && sky.view !== 'outside', scn } : null;
		},
		// 一颗星(J2000 赤经赤纬;ofDate = 当日的;给了 hip 就用星表里那一颗,连自行带光行差)在 f 那一刻在哪:{ h, alt, az }
		project(star, f){
			const scn = f ? (f.scn && f.scn.jd === f.jd ? f.scn : sceneAt(sky, f.jd)) : null;
			if(!scn || !star){ return null; }
			const hor = apply(star.ofDate ? scn.eqToHor : scn.toHor, dirIn(star, scn)), h = f.refr === false ? hor : refractVector(hor), [az, alt] = horizonAngles(h);
			return { h, alt, az };
		},
		// 赤经赤纬(当日)在 f 之后:几小时后升起、几小时后最高、最高多少度;never = 在这个纬度升不起来,rise 为 null 又不是 never = 不落
		risings(ra, decl, f){
			const lat = Number(f.obs.lat), top = norm360(ra - f.scn.lst) / 360 * TURN_H;
			const cos = (Math.sin(HORIZON_REFRACTION * D2R) - Math.sin(lat * D2R) * Math.sin(decl * D2R)) / Math.max(1e-9, Math.cos(lat * D2R) * Math.cos(decl * D2R));
			const half = Math.acos(clamp(cos, -1, 1)) * R2D / 360 * TURN_H;
			return { never: cos > 1, rise: Math.abs(cos) > 1 ? null : (top - half + TURN_H) % TURN_H, top, topAlt: 90 - Math.abs(lat - decl) };
		},
		// 天上的一个方向(看上去的),按 f 那一刻换成赤经、赤纬与黄经(度,当日)
		angles(h, f){
			if(!h || !f || !f.scn){ return null; }
			const eq = applyT(f.scn.eqToHor, f.refr === false ? h : unrefractVector(h)), [ra, decl] = toSpherical(eq), [lon, lat] = toSpherical(applyT(f.scn.eclToEq, eq));
			return { ra, decl, lon, lat };
		},
		clock: {
			// 开始拖:在播就先停下;返回起点
			begin(){
				if(e.jd === null || e.jd === undefined){ return null; }
				const p = page(), play = p.playValue ? p.playValue() : e.rate * 86400;
				if(play){ if(p.play){ p.play(0); }else{ e.setRate(0); } }
				back = { jd: e.jd, play };
				return { jd: back.jd };
			},
			// 预览挪了 hours 小时的天空;返回那一刻的钟面文字
			preview(from, hours){
				if(!from || !Number.isFinite(from.jd) || !Number.isFinite(hours)){ return ''; }
				const jd = from.jd + hours / 24;
				if(!inRange(jd)){ return ''; }
				e.setTime(jd);
				return text(jd);
			},
			commit(hours){
				if(!back || !Number.isFinite(hours)){ return false; }
				if(Math.abs(hours) >= LEAST_H && go(back.jd + hours / 24)){ back = null; return true; }
				this.cancel();        // 没挪、或挪出了可看的年代:回到原来的时刻、接着播
				return false;
			},
			cancel(){
				if(!back){ return; }
				const was = back;
				back = null;
				e.setTime(was.jd);
				replay(was.play);
			},
			go, text, inRange,
		},
	};
}
