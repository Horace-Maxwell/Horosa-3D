// 真的夜空:把天文馆的天幕、星点、地面换成写实的(平面与沉浸同用),天文馆代码不动。
//   天幕 —— 天色按太阳、月亮此刻的方位与高度逐像素取(skyShade),夜里有银河;
//   星星 —— 八千多颗一次画完,亮暗分大小、有颜色、近地平变暗闪烁(skyStars);
//   地面 —— 照片全景按此刻的天光上色,远山染上那个方向天边的颜色。
// 天文馆自己的天幕 / 星点 / 地平光带只藏不删(layerMask 0,点选、搜索、重投影照旧用它们),卸下时逐样放回。
// 日月的位置取天文馆画着的那两颗球(每帧已投影好);时刻与观测点取它的读数上下文(见 planetariumSky.frame)。
import { buildSkyFrame, createSkyFrame } from '../../components/planetarium/planetariumProjection';
import { STAR_RADIUS } from '../../components/planetarium/babylon/constants';
import { groundLight, groundMaterial, limitMag, loadSkyAssets, moonlightOf, nightOf, skyColorAt, skyMaterial, sunGlow, tableS } from './skyShade';
import { createStars } from './skyStars';
import { createBodies } from './skyBodies';
import { R_FULL, createGroundNear } from './groundNear';
import { createDeepStars, decode3d, M_PER_LY } from './deepStars';
import { DAY_STEP_SPEED } from './dayStep';
import '../questStorageKeys';
import { eraseLayer } from './skyLayer';
import { shadowMethods } from './xrSupport';

const DEG = Math.PI / 180;
const DOME = 2400;          // 天幕半径(场景单位):比天文馆的天球大,跟着相机走
const HOST_SKY = ['sky', 'horizonGlow', 'horizonMist'];
const HOST_STARS = /^(star-point-cloud|bright-star-)/;

const unit = (p)=>{ const n = Math.hypot(p.x, p.y, p.z) || 1; return [p.x / n, p.y / n, p.z / n]; };
const ease = (t)=>t * t * (3 - 2 * t);
const altOf = (v)=>Math.asin(Math.max(-1, Math.min(1, v[1]))) / DEG;

// 这一刻各样东西有多亮(纯数据,测试逐条看着):sun / moon = 场景单位方向;cover = 日食遮了多少
export function skyState({ sun, moon, cover = 0, air = true, night = false, orbit = false }){
	const sunAlt = night || !sun ? -90 : altOf(sun);
	const lit = sun && moon ? (1 - (sun[0] * moon[0] + sun[1] * moon[1] + sun[2] * moon[2])) / 2 : 0;
	const moonAlt = moon ? altOf(moon) : -90;
	const dark = nightOf(sunAlt);
	const moonlight = air ? moonlightOf(moonAlt, lit) : 0;
	const left = 1 - Math.max(0, Math.min(1, (cover - 0.55) / 0.45)) ** 3 * 0.93;     // 日食:遮过一大半才觉得暗
	const total = cover > 0.985 ? (cover - 0.985) / 0.015 : 0;
	return {
		sunAlt, moonAlt, lit, dark, moonlight,
		sunS: !air || sunAlt < -19.9 ? 0 : tableS(sunAlt),
		moonS: tableS(Math.max(-19, moonAlt)),
		eclipse: [left, total > 0 ? tableS(-5.5) : 0],
		moonGain: moonlight * dark * 0.062,
		milky: orbit ? 0.32 : (air ? Math.pow(dark, 3) * (1 - 0.8 * moonlight) * 0.95 : 0.95),
		glow: air ? sunGlow(sunAlt, left) : [0, 0, 0],
		moonGlow: air ? [0.20, 0.27, 0.40].map((v)=>v * dark * Math.max(0, Math.min(1, (moonAlt + 1) / 3)) * lit ** 1.5) : [0, 0, 0],
		light: groundLight(sunAlt, moonlight, left),
		limit: air ? Math.max(limitMag(sunAlt, moonlight), total > 0 ? 2.2 : -9) : 6.9,
		faint: air && !night ? 0.32 * (1 - dark) : 0,
	};
}

// 日月行星画多大:放大了好认(缺省),还是真实大小(日月半度、行星一点光)
const SIZE_KEY = 'horosa.quest.trueSize.v1';
let trueNow = null;
export const trueSize = ()=>{
	if(trueNow === null){ try{ trueNow = localStorage.getItem(SIZE_KEY) === '1'; }catch(e){ trueNow = false; } }
	return trueNow;
};
export const setTrueSize = (v)=>{
	trueNow = !!v;
	try{ localStorage.setItem(SIZE_KEY, trueNow ? '1' : '0'); }catch(e){ /* 存不了就只管这一次 */ }
};

// 走进星空(见 deepStars):大气、日月、地面化掉,只剩星星与银河;veil 0–1
export function veiled(s, veil, open){
	if(!(veil > 0)){ return s; }
	const k = 1 - veil;
	const to = (a, b)=>a + (b - a) * veil;
	return {
		...s, dark: to(s.dark, 1), moonlight: s.moonlight * k, eclipse: [s.eclipse[0] * k, k > 0.02 ? s.eclipse[1] : 0], moonGain: s.moonGain * k,
		milky: to(s.milky, 0.95 - 0.35 * open), glow: s.glow.map((v)=>v * k), moonGlow: s.moonGlow.map((v)=>v * k),
		light: s.light.map((v, i)=>to(v, [0.02, 0.024, 0.03][i])), limit: to(Math.max(-1.5, s.limit), 6.9), faint: s.faint * k, night: 1 - open,
	};
}
const fetch3d = (u)=>fetch(u).then((r)=>(r.ok ? r.arrayBuffer() : null));

// 这台机器画不动(见 quality.js 的 onStruggle):这次开着应用期间都用天文馆原来的画法,换模块回来也不再试
let plain = false;
export function resetPlainSky(){ plain = false; }

export function installRealSky(B, inst, sky, { load = loadSkyAssets, load3d = fetch3d, now = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const r = R();
	const scene = r && r.scene;
	if(!B || !scene || !B.ShaderMaterial || !B.Effect || !B.RawTexture3D || !scene.onBeforeRenderObservable){
		return null;
	}
	let gone = false;
	let roomOf = null;         // () → 房间盖上多浓的黑;null = 不看房间
	let immersed = false;      // 在沉浸里(脚下那片真的地只在这时候画)
	let eye = 0;               // 进去时眼睛离地多高
	let settle = 0;
	let on = null;             // { assets, dome, mat, stars, grounds, restore, hid }
	const frame = createSkyFrame();
	const toSky = new Float32Array(9);
	const fromSky = new Float32Array(9);
	const v4 = (a, w)=>new B.Vector4(a[0], a[1], a[2], w);
	let frameKey = '';

	const hide = (hid, m)=>{ if(m && m.layerMask !== 0 && !hid.has(m)){ hid.set(m, m.layerMask); m.layerMask = 0; } };
	const start = (assets)=>{
		const dome = B.MeshBuilder.CreateSphere('quest-sky-dome', { diameter: DOME * 2, segments: 24, sideOrientation: B.Mesh.BACKSIDE }, scene);
		dome.isPickable = false;
		dome.alwaysSelectAsActiveMesh = true;
		dome.infiniteDistance = true;
		dome.metadata = { questSky: true };
		dome.renderingGroupId = 0;
		dome.alphaIndex = -1000;
		const mat = skyMaterial(B, scene, assets);
		dome.material = mat;
		const grounds = [r.horizonPanorama, r.nadirCap].filter((m)=>m && m.material).map((m, i)=>{
			const was = m.material;
			const mine = groundMaterial(B, scene, assets, was.diffuseTexture, i === 1);
			m.material = mine;
			return { m, was, mine };
		});
		const stars = createStars(B, scene, STAR_RADIUS);
		const hid = new Map();
		// 天文馆按昼夜五档重画天幕画布:现在没人看它的画布,只记下是哪一档
		const restore = shadowMethods(r, {
			updateSky(data){
				const s = data && data.sky ? data.sky : {};
				r._lastSyncedSkyMode = r.viewMode === 'orbit' ? 'night' : (s.mode || 'night');
			},
			createMilkyWay(){ return r.makeGroup('milkyway-layer'); },      // 天文馆画的那几条银河带:有真的了
		});
		(r.groups || []).filter((g)=>g.name.indexOf('milkyway-layer') === 0).forEach((g)=>eraseLayer({ r, group: g, mats: [] }));
		const bodies = createBodies(B, scene, r);
		const deep = createDeepStars(B, scene);
		load3d('sky/star3d.bin').then((buf)=>{ if(on && on.deep === deep){ on.buf3d = buf; } }).catch(()=>{ /* 没取到:没有「走进星空」 */ });
		[mat, stars.mat, ...grounds.map((g)=>g.mine)].forEach((m)=>{ m.onError = ()=>{ broken = true; }; });
		on = { assets, deep, buf3d: null, more: null, muted: null, veil: 0, last: 0, dome, bodies, mat, grounds, stars, restore, hid, cloud: null, send: null };
	};
	// 天文馆的连线、名牌、日月行星都是贴在天球上的:走进星空时整组收起,出来放回
	const mute = ()=>{
		if(!on.muted){ on.muted = new Set(); }
		(r.groups || []).forEach((g)=>{ if(g.isEnabled(false)){ on.muted.add(g); g.setEnabled(false); } });
		on.bodies.glow.setEnabled(false);
	};
	const unmute = (it)=>{
		if(!it || !it.muted){ return; }
		it.muted.forEach((g)=>{ if(!(g.isDisposed && g.isDisposed())){ g.setEnabled(true); } });
		it.muted = null;
		if(!it.bodies.glow.isDisposed()){ it.bodies.glow.setEnabled(true); }
		if(typeof r.applyLayerVisibility === 'function' && !r.disposed){ r.applyLayerVisibility(); }
	};
	const stop = ()=>{
		if(!on){ return; }
		const was = on;
		on = null;
		if(was.clear){ scene.clearColor = was.clear; }
		was.hid.forEach((v, m)=>{ if(!(m.isDisposed && m.isDisposed())){ m.layerMask = v; } });
		was.grounds.forEach(({ m, was: old, mine })=>{ if(!(m.isDisposed && m.isDisposed())){ m.material = old; } mine.dispose(false, false); });
		was.restore();
		if(was.send){ was.send(); if(was.cloud === r.starPcs && r.starMesh){ try{ was.cloud.setParticles(); }catch(e){ /* 正在释放 */ } } }
		delete r._questStarLimit;
		was.stars.dispose();
		was.bodies.dispose();
		unmute(was);
		was.deep.dispose();
		delete r._questDeep;
		delete r._questLight;
		if(was.near){ was.near.dispose(); }
		was.dome.dispose();
		was.mat.dispose();
		was.assets.dispose();
		r._skyPaintSig = null;
		if(!r.disposed && r.lastData && typeof r.updateSky === 'function'){ try{ r.updateSky(r.lastData); }catch(e){ /* 正在释放 */ } }
	};
	let state = null;
	let ticks = 0;
	let broken = false;        // 天幕 / 地面 / 星的着色器这台机器编不过:退回天文馆原来的画法,不留一片黑
	const tick = ()=>{
		if(R() !== r || r.disposed){ return; }
		// 天文馆的星点云建好后包围盒停在一个点上(正南),朝别处看会被整团剔掉:退回它的画法时要四面都有星
		if(r.starMesh && !r.starMesh.alwaysSelectAsActiveMesh){ r.starMesh.alwaysSelectAsActiveMesh = true; }
		if(!on){ return; }
		if(broken){ stop(); return; }
		HOST_SKY.forEach((k)=>hide(on.hid, r[k]));
		if((ticks += 1) % 600 === 0){ on.hid.forEach((_, m)=>{ if(m.isDisposed && m.isDisposed()){ on.hid.delete(m); } }); }
		hide(on.hid, r.starMesh);
		// 天文馆的星点云只留着给点选算角距:画的不是它,每次重投影就不必把八千颗的位置再传一遍显卡
		if(r.starPcs && r.starPcs !== on.cloud){
			on.cloud = r.starPcs;
			on.send = shadowMethods(on.cloud, { setParticles(){ return this; } });
		}
		(r.pickMeshes || []).forEach((m)=>{ if(HOST_STARS.test(m.name)){ hide(on.hid, m); } });
		(r.followMeshes || []).forEach((it)=>{ if(it && it.mesh && HOST_STARS.test(it.mesh.name)){ hide(on.hid, it.mesh); } });
		const f = sky.frame();
		const layers = r.layers || {};
		const orbit = r.viewMode === 'orbit';
		const air = !orbit && layers.atmosphere !== false && !(immersed && roomOf && roomOf() !== null);
		const at = (id)=>{ const m = r.bodyMeshes && r.bodyMeshes[id]; return m ? unit(m.getAbsolutePosition()) : null; };
		const clock = now() / 1000;
		const dt = Math.min(0.1, Math.max(0, clock - (on.last || clock)));
		on.last = clock;
		const { deep } = on;
		if(on.buf3d && !on.more && r.starFullCatalog && r.starFullCatalog.length){ on.more = decode3d(on.buf3d, r.starFullCatalog.length) || false; }
		const away = deep.active;
		on.veil = Math.max(0, Math.min(1, on.veil + (away ? dt : -dt) / 1.6));
		const s = state = veiled(skyState({
			sun: at('Sun'), moon: at('Moon'), cover: Number(r._questEclipseCover) || 0,
			air, orbit, night: orbit || Number(inst.state && inst.state.speed) === DAY_STEP_SPEED,
		}), ease(on.veil), deep.amount);
		if(away){ mute(); }else if(on.muted){ unmute(on); }
		// 看见房间(见 roomView):没有大气与地面,底色透明
		const veil = immersed && roomOf ? roomOf() : null;
		const inRoom = veil !== null && !orbit;
		if(inRoom !== !!on.clear){
			if(inRoom){ on.clear = scene.clearColor.clone(); scene.clearColor = new B.Color4(0, 0, 0, 0); }else{ scene.clearColor = on.clear; on.clear = null; }
		}
		const stay = inRoom ? 0 : 1 - deep.amount;
		if(f){
			const key = `${f.jd}|${f.obs.lat}|${f.obs.lon}`;
			if(key !== frameKey){
				frameKey = key;
				buildSkyFrame(frame, f.jd, f.obs, false, null);
				for(let i = 0; i < 3; i += 1){ for(let k = 0; k < 3; k += 1){
					fromSky[k * 3 + i] = frame.mp[i * 3 + k];      // GLSL 按列存
					toSky[i * 3 + k] = frame.mp[i * 3 + k];        // 转置 = 逆
				} }
			}
		}
		const { mat, dome, stars, grounds } = on;
		const shown = !!(f && frame.ok);
		const sun = v4(at('Sun') || [0, -1, 0], s.sunS);
		const moon = v4(at('Moon') || [0, -1, 0], s.moonS);
		const ecl = new B.Vector2(s.eclipse[0], s.eclipse[1]);
		const gains = new B.Vector4(s.moonGain, s.night === undefined ? 1 : s.night, shown && layers.milkyWay !== false ? s.milky : 0, air ? 1 : 0);
		[mat, ...grounds.map((g)=>g.mine)].forEach((m)=>{
			m.setVector4('sun', sun);
			m.setVector4('moon', moon);
			m.setVector2('eclipse', ecl);
			m.setVector4('gains', gains);
		});
		mat.setMatrix3x3('toSky', toSky);
		// 被挡着的不必算:地平下几度起全景盖住天幕,再往下脚下那片真的地盖住全景(人走动时留点余地)
		const groundOn = !orbit && !inRoom && stay > 0.995 && layers.ground !== false && !!(r.horizonPanorama && r.horizonPanorama.isEnabled());
		mat.setFloat('floorFrom', groundOn ? -0.06 : -2);
		const nearFrom = groundOn && on.near && on.near.floor.isEnabled() ? -Math.sin(Math.atan2(eye, R_FULL * 0.6)) : -2;
		mat.setFloat('solid', inRoom ? Math.min(0.99, veil) : 1);
		mat.setColor3('glow', new B.Color3(s.glow[0], s.glow[1], s.glow[2]));
		mat.setColor3('moonGlow', new B.Color3(s.moonGlow[0], s.moonGlow[1], s.moonGlow[2]));
		const light = new B.Color3(s.light[0], s.light[1], s.light[2]);
		grounds.forEach((g)=>{ g.mine.setColor3('light', light); g.mine.setFloat('stay', stay); g.mine.setFloat('nearFrom', nearFrom); });
		r._questStarLimit = Math.max(s.limit + 0.3, s.faint > 0 ? 2.2 : -9);
		// 眼睛离地的高度取进去半秒后的那一刻,之后不变:人走动、蹲下时地是真的在脚下错开
		if(immersed && !eye){
			settle += 1;
			const c = scene.activeCamera && scene.activeCamera.globalPosition;
			if(settle > 30 && c && c.y > 0.6 && c.y < 2.4){ eye = c.y; }
		}
		const near = immersed && eye > 0 && !orbit && layers.ground !== false && !!(r.horizonPanorama && r.horizonPanorama.isEnabled());
		if(near && !on.near && grounds.length){ on.near = createGroundNear(B, scene, grounds[0].was.diffuseTexture); }
		if(on.near){ on.near.tick({ on: near && stay > 0.003, light, eye, stay, t: clock % 3600 }); }
		if(stars.load(r.starFullCatalog, on.more || null) && on.more){ deep.load(stars.arrays, on.more); }
		deep.tick(dt, fromSky, away);
		r._questDeep = away ? { pick: (ray, w)=>deep.pick(ray, w, fromSky, 4.6), position: (i)=>deep.position(i, fromSky) } : null;
		r._questLight = deep.light;
		if(shown && !away){
			const sunAt = at('Sun') || [0, -1, 0];
			const moonAt = at('Moon') || [0, -1, 0];
			on.bodies.tick({
				jd: f.jd, sky: fromSky, state: s, orbit, truth: trueSize(), ground: !orbit && layers.ground !== false,
				skyAt: (dir)=>skyColorAt(on.assets.bytes, dir, { sun: sunAt, moon: moonAt, air, ...s }),
			});
		}
		if(stars.mesh){
			const want = shown && layers.stars !== false;
			if(stars.mesh.isEnabled() !== want){ stars.mesh.setEnabled(want); }
			if(want){
				stars.look(fromSky, {
					limit: s.limit, cap: Number(r.magLimit) >= 6.5 ? 99 : Number(r.magLimit), air, t: clock % 3600,
					ground: !orbit && layers.ground !== false, faint: s.faint,
					deep: deep.amount, metre: M_PER_LY, years: deep.now, centre: deep.centre(),
				});
			}
		}
	};
	const obs = scene.onBeforeRenderObservable.add(tick);
	load(B, scene).then((assets)=>{
		if(!assets){ return; }
		if(gone || plain || R() !== r || r.disposed){ assets.dispose(); return; }
		start(assets);
	}).catch(()=>{ /* 画不出来就照天文馆原来的样子 */ });
	return {
		get on(){ return !!on; },
		immerse(v, room = null){
			immersed = !!v;
			roomOf = room;
			eye = 0;
			settle = 0;
			if(!v && on){ on.deep.reset(); }
		},
		// 走进星空:open 散开了没有、away 离太阳几光年、era 年代;各动作见 deepStars
		get deep(){ return on && on.deep.ready ? on.deep : null; },
		// 帧率撑不住:换回天文馆原来的画法(下一帧生效)。正走在星空里、正看着房间时不换(那两样靠这一层画)。返回换没换
		ease(){
			if(!on || broken || on.deep.active || (immersed && roomOf && roomOf() !== null)){ return false; }
			plain = true;
			broken = true;
			return true;
		},
		night: ()=>(on && state ? state.dark : 0),
		away: ()=>{ const c = scene.activeCamera && scene.activeCamera.globalPosition; return on && c ? on.deep.away(c) : 0; },
		check: ()=>(on && state ? {
			sunAlt: state.sunAlt, moonAlt: state.moonAlt, moonlight: state.moonlight, limit: state.limit, milky: state.milky, light: state.light,
			stars: on.stars.count, starsOn: !!(on.stars.mesh && on.stars.mesh.isEnabled()), hidden: on.hid.size, eye, deep: on.deep.ready ? on.deep.check() : null, near: !!(on.near && on.near.floor.isEnabled()),
		} : null),
		dispose(){
			gone = true;
			scene.onBeforeRenderObservable.remove(obs);
			stop();
		},
	};
}
