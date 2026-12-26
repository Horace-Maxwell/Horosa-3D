// 摘到手上的那一颗:日月行星是照物理打光的小球(着色器见 heldLook.js),恒星是一颗发光的气球,星云星系是一张往外鼓的照片。
// 同一样东西再摘一次用上回的;退出沉浸时一起放掉。
import * as THREE from 'three';
import { SKY_BASE, starTemperature, temperatureRgb } from '../../components/planetarium/sky/catalog';
import { SATURN_RING, BODY_SIZE } from '../../components/planetarium/sky/solar';
import { orbScale } from './three/handFx';
import { HELD_ORDER } from './three/heldFigures';
import * as K from './heldLook';

const D = Math.PI / 180;
export const KEEP = 6;                    // 最多留着几件(月亮的图不小)
export const FILL = 0.05;                 // 白天、看得见房间时暗面留这么亮:底色亮着,全黑的一面像挖了个洞
const FILL_TAU = 0.4;
const STRIP = 1024 * 1024;                // 一帧最多交给显卡多少字节的图(同 slowLoad)
// r 半径(米)、lean 北极朝人倾几度、roll 往旁歪几度、law [月面律占几成, Minnaert k, 1 = 气体, 暮光带宽]、bump [起伏, 1 = 有法线图, 云带细纹, 土粒]、
// tone [曝光, 图的反差, 暗面留多少, 饱和]、mean 图的平均色(线性)、hue 真实色相与拉过去几成、air 边缘薄雾、depth 雾往外多厚(球半径的几成)、spin 弧度 / 秒。
// 倾角照好看摆,不是此刻的:土星的环要张得开才认得出;月亮总是同一面朝着人,不转
export const LOOK = {
	Moon:    { r: 0.042, lean: 0, roll: 1.5, law: [1, 1, 0, 0.03], bump: [1.0, 1, 0, 0.05], tone: [1.55, 1.12, 0.010, 1], mean: [0.36, 0.36, 0.36], air: [0, 0, 0, 0], spin: 0 },
	Mercury: { r: 0.038, lean: 8, roll: 0, law: [1, 1, 0, 0.03], bump: [0.30, 0, 0, 0.16], tone: [2.6, 1.15, 0.010, 0.9], mean: [0.13, 0.12, 0.115], air: [0, 0, 0, 0], spin: 0.06 },
	Venus:   { r: 0.042, lean: 4, roll: 3, law: [0, 0.82, 1, 0.10], bump: [0, 0, 0, 0], tone: [1.50, 0.42, 0.006, 0.62], mean: [0.62, 0.43, 0.20], air: [0.80, 0.70, 0.50, 0.45], depth: 0.008, spin: -0.05 },
	Mars:    { r: 0.040, lean: 10, roll: 25, law: [0.6, 1, 0, 0.06], bump: [0.26, 0, 0, 0.14], hue: [1.75, 0.84, 0.44, 0.72], tone: [2.5, 0.95, 0.008, 0.90], mean: [0.26, 0.09, 0.04], air: [0.46, 0.36, 0.32, 0.35], depth: 0.006, spin: 0.1 },
	Jupiter: { r: 0.046, lean: 6, roll: 3, law: [0, 0.95, 1, 0.07], bump: [0, 0, 0.10, 0], tone: [1.65, 1.18, 0.006, 1.08], mean: [0.36, 0.33, 0.29], air: [0.50, 0.42, 0.34, 0.25], depth: 0.005, spin: 0.14 },
	Saturn:  { r: 0.029, lean: 18, roll: 14, law: [0, 0.95, 1, 0.09], bump: [0, 0, 0.045, 0], tone: [1.35, 1.0, 0.006, 0.95], mean: [0.62, 0.48, 0.30], air: [0.52, 0.42, 0.28, 0.25], depth: 0.006, spin: 0.14 },
	Uranus:  { r: 0.040, lean: 14, roll: 35, law: [0, 0.98, 1, 0.12], bump: [0, 0, 0, 0], tone: [1.9, 0.7, 0.006, 0.75], mean: [0.18, 0.37, 0.42], air: [0.34, 0.60, 0.68, 0.40], depth: 0.008, spin: -0.1 },
	Earth:   { r: 0.042, lean: 10, roll: 23, law: [0.25, 1, 0, 0.07], bump: [0, 0, 0, 0], tone: [2.1, 0.86, 0.008, 0.92], mean: [0.05, 0.10, 0.22], air: [0.30, 0.56, 1.0, 0.60], depth: 0.012, spin: 0.1 },
	Neptune: { r: 0.040, lean: 14, roll: 28, law: [0, 0.98, 1, 0.12], bump: [0, 0, 0, 0], tone: [1.75, 1.1, 0.006, 1.0], mean: [0.18, 0.36, 0.50], air: [0.22, 0.44, 0.85, 0.45], depth: 0.008, spin: 0.1 },
};
// 冥王星、木星四大卫星、小行星
const MOONLIKE = { r: 0.036, lean: 6, roll: 0, law: [0.8, 1, 0, 0.03], bump: [0.22, 0, 0, 0.12], tone: [1.9, 1.05, 0.010, 0.95], mean: [0.25, 0.24, 0.22], air: [0, 0, 0, 0], spin: 0.10 };
const PLAIN = { Ceres: [0.32, 0.30, 0.26], Pallas: [0.37, 0.34, 0.28], Juno: [0.39, 0.29, 0.20], Vesta: [0.45, 0.39, 0.30] };      // 没有全球图的:照光打得出圆,不编坑
const ICE = [0.46, 0.44, 0.41];           // 土星的六颗小卫星没有图:用放大镜里那种素面(SkyStage.plainFace)的色调,亮度与小行星一档
['Mimas', 'Enceladus', 'Tethys', 'Dione', 'Rhea', 'Iapetus'].forEach((id)=>{ PLAIN[id] = ICE; });
const MAPPED = [...Object.keys(LOOK), 'Pluto', 'Io', 'Europa', 'Ganymede', 'Callisto', 'Titan'];
const EARTH = 'sky/earth.webp';           // 主仓没有地球图,用我们自己的(来历见 app/assets/sky/CREDITS.md)
export const lookOf = (id)=>LOOK[id] || MOONLIKE;
const SUN = { r: 0.042, hot: [2.7, 1.62, 0.62], cool: [1.25, 0.38, 0.045], limb: [0.42, 0.52, 0.66], fire: [36, 0.16, 0, 0.20], swell: [0.12, 5], glow: [1.0, 0.44, 0.10], halo: [1.25, 0], size: 2.8, spin: 0.03 };
const RING_LIFT = 0.055;                  // 土星环伸得比球远、又斜着:照球的大小抬,环就切进手指里

// 恒星在手上多大:越亮越大
export const starSize = (mag)=>0.0175 * orbScale(mag);
const toLinear = (x)=>(x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
// 恒星的颜色:测得的色指数 → 温度 → 黑体色。表面的斑驳是示意(绝大多数恒星望远镜也看不见圆面)
export function starTint(bv){
	const T = starTemperature(bv), c = temperatureRgb(T).map(toLinear), m = Math.max(...c), n = c.map((x)=>x / m), cool = Math.max(0, Math.min(1, (9500 - T) / 6000));
	return {
		hot: n.map((x)=>3.1 * x ** (0.95 + 0.25 * cool)), cool: n.map((x)=>x ** 2.3), limb: [0.34, 0.40, 0.48].map((x)=>x * (0.75 + 0.75 * cool)),
		fire: [22, 0.05 + 0.08 * cool, 0, 0.22], swell: [0.05 + 0.32 * Math.max(0, (4000 - T) / 700), 2.6], glow: n.map((x)=>x ** 1.25),
	};
}

// 图在后台解码,不占画面那条线。取图的都写成 async:没有 fetch 的地方(单元测试)也只是「图没到」,不当场抛错
const bitmap = async (url, opt)=>{
	const r = await fetch(url);
	if(!r.ok){ throw new Error(url); }
	return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...opt });
};
const dress = (t, color, repeat)=>Object.assign(t, { flipY: false, colorSpace: color ? THREE.SRGBColorSpace : THREE.NoColorSpace, wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, anisotropy: 8, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true });
export const fetchMap = async (url, { color = true, repeat = true, ...opt } = {})=>dress(new THREE.Texture(await bitmap(url, opt)), color, repeat);
const drop = (t)=>{ const i = t.image; t.dispose(); if(i && i.close){ i.close(); } };

const V = (x)=>({ value: x }), v3 = (a)=>new THREE.Vector3(...a), v4 = (a)=>new THREE.Vector4(...a);
const dot = (c, space = THREE.NoColorSpace)=>{ const t = new THREE.DataTexture(new Uint8Array([...c.map((x)=>Math.round(x * 255)), 255]), 1, 1); t.colorSpace = space; t.needsUpdate = true; return t; };

//   fill() = 暗面此刻至少留多亮(白天、看得见房间时给 FILL;0 = 照各自的)
export function createHeld({ renderer = null, load = fetchMap, fill = null } = {}){
	const ball = new THREE.SphereGeometry(1, 96, 64), square = new THREE.PlaneGeometry(1, 1), sheet = new THREE.PlaneGeometry(1, 1, 48, 48), level = dot([0.5, 0.5, 1]);
	const made = new Map(), shared = [ball, square, sheet, level];
	[ball, square, sheet].forEach((g)=>{ g.deleteAttribute('normal'); g.deleteAttribute('uv'); });      // 着色器只用位置
	const line = [];                          // 等着交给显卡的一条条图,哪一件的都排在这一队:{ x 哪一件, job }
	let gone = false, sample = null, turn = -1;

	// 一样东西 = 贴图与参数一份,手上的「件」一到两件(两只手各拿一颗同样的:图共用,朝向与光各算各的)
	const shelf = (make)=>({ junk: new Set(), outs: [], dead: false, lost: false, make });
	const busy = (x)=>x.outs.some((o)=>!!o.object.parent);
	const kill = (x)=>{ x.dead = true; for(let i = line.length - 1; i >= 0; i -= 1){ if(line[i].x === x){ line.splice(i, 1); } } x.junk.forEach((j)=>(j.isTexture ? drop(j) : j.dispose())); x.junk.clear(); };
	// 换画法、退出时手上还拿着的:等它放下再收,不然手里那颗当场变黑
	const sweep = ()=>{ if(gone && !Array.from(made.values()).some(busy)){ made.forEach(kill); made.clear(); shared.forEach((j)=>j.dispose()); shared.length = 0; } };

	// layer:球 0、薄雾 1、环 2、光晕 3。光晕排在两只手上所有的球之后:先画的话,另一只手上的球在它后头也会把它挖掉一块;在它前头的有深度挡着
	// 直接挂 Object3D、不用 Group:three 遇到 Group 会从头排先后,面板就盖住了手上的球,进出沉浸的黑也罩不住它
	const add = (x, to, geo, mat, layer = 0)=>{ const m = new THREE.Mesh(geo, mat); m.renderOrder = HELD_ORDER + layer * 0.1; m.frustumCulled = false; x.junk.add(mat); to.add(m); return m; };
	// 一帧只交一条。两只手都拿着,这一帧里会问两回:认显卡画到第几回了,只应头一回
	const beat = ()=>{
		const now = renderer && renderer.info ? renderer.info.render.frame : NaN;
		if(now === turn){ return; }
		turn = now;
		const it = line.shift();
		if(it){ it.job(); }
	};
	// 一张 W × H 的图,n 块拼成,横着切成条交上去;齐了才换上。rank:清楚的那张先到了,小图后到也不盖回去。返回 lay(块, 摆在哪)
	const board = (x, slot, { W, H, n = 1, color = true, repeat = true, rank = 1, then = null })=>{
		const whole = dress(new THREE.DataTexture(null, W, H), color, repeat);
		let left = n, sized = false;
		whole.generateMipmaps = true; whole.source.dataReady = false;      // 只要地方,不传空图
		x.junk.add(whole);
		const hang = ()=>{
			if(slot.rank > rank){ x.junk.delete(whole); drop(whole); return; }
			const old = slot.value;
			slot.value = whole; slot.rank = rank;
			if(x.junk.delete(old)){ drop(old); }      // 顶替下来的小图不留
			if(then){ then(); }
		};
		return (t, ox = 0, oy = 0)=>{
			const w = t.image.width, h = t.image.height, rows = Math.min(h, Math.max(1, Math.floor(STRIP / 4 / w)));
			for(let y = 0; y < h; y += rows){
				const end = Math.min(h, y + rows);
				line.push({ x, job(){
					// 占地方时要开着 generateMipmaps(three 按它决定留几层),占好就关掉,最后一条交完再生成
					if(!sized){ renderer.initTexture(whole); sized = true; }
					whole.generateMipmaps = end === h && left === 1;
					renderer.copyTextureToTexture(t, whole, new THREE.Box2(new THREE.Vector2(0, y), new THREE.Vector2(w, end)), new THREE.Vector2(ox, oy + y));
					if(end < h){ return; }
					x.junk.delete(t); drop(t);
					left -= 1;
					if(!left){ hang(); }
				} });
			}
		};
	};
	const strips = !!(renderer && renderer.copyTextureToTexture);
	// 图到了先归这一件管(还在排队就被收走的,也跟着放掉);没到:记下来,下回再摘重新取
	const fetched = (x, job, then, miss)=>job.then((t)=>{ if(x.dead){ drop(t); return; } x.junk.add(t); then(t); }, ()=>{ x.lost = true; if(miss){ miss(); } });
	const put = (x, slot, url, { then = null, miss = null, ...opt } = {})=>fetched(x, load(url, opt), (t)=>{
		if(strips){ board(x, slot, { W: t.image.width, H: t.image.height, then, ...opt })(t); return; }
		slot.value = t; if(then){ then(); }
	}, miss);
	// 高清图是 1024 见方的几块:拼成 2048 × 1024(手上这么大,眼睛只用得上这么多)。缺一块就一直用小图
	const quilt = (x, url, nx, ny, slot, color)=>{
		if(!strips){ return; }
		const W = 2048, w = W / nx, h = W / 2 / ny, lay = board(x, slot, { W, H: W / 2, n: nx * ny, color, rank: 2 });
		for(let i = 0; i < nx; i += 1){
			for(let k = 0; k < ny; k += 1){ fetched(x, load(`${url}-${i}-${k}.webp`, { color, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }), (t)=>lay(t, i * w, k * h)); }
		}
	};

	const globe = (id)=>{
		const k = lookOf(id), url = `${SKY_BASE}bodies/`, squash = 1 - (BODY_SIZE[id] ? BODY_SIZE[id][1] : 0), ringed = id === 'Saturn', mean = PLAIN[id] || k.mean, first = dot(mean.map((c)=>c ** (1 / 2.2)), THREE.SRGBColorSpace);
		const u = { u_map: V(first), u_normal: V(level), u_ringMap: V(level), u_law: V(v4(k.law)), u_bump: V(v4(PLAIN[id] ? [0, 2, 0, k.bump[3]] : k.bump)), u_mean: V(v3(mean)), u_hue: V(v4(k.hue || [1, 1, 1, 0])), u_air: V(v4(k.air)), u_ring: V(new THREE.Vector4(SATURN_RING[0], SATURN_RING[1], 0, 1 / squash)), u_size: V(1.12), u_depth: V(k.depth || 0) };
		const band = ringed ? new THREE.RingGeometry(SATURN_RING[0] * 0.995, SATURN_RING[1] * 1.005, 160, 1) : null;
		const x = shelf(()=>{
			const root = new THREE.Object3D(), pole = new THREE.Object3D(), own = { ...u, u_sun: V(new THREE.Vector3(0, 0, 1)), u_tone: V(v4(k.tone)) }, tone = own.u_tone.value;
			let lit = false;
			pole.rotation.set(k.lean * D, 0, -k.roll * D);
			root.add(pole);
			const skin = add(x, pole, ball, K.raw(K.GLOBE_VS, K.GLOBE_FS, own, K.SOLID));
			skin.scale.y = squash;                                 // 木星、土星转得快,两极扁一截
			skin.rotation.y = -Math.PI / 2;                        // 经度 0 朝着人(月亮:正面)
			if(k.air[3] > 0){ add(x, pole, square, K.raw(K.GLOW_VS, K.AIR_FS, own, K.PRE), 1); }
			const ring = ringed ? add(x, pole, band, K.raw(K.RING_VS, K.RING_FS, own, { ...K.PRE, side: THREE.DoubleSide, forceSinglePass: true }), 2) : null;
			if(ring){ ring.rotation.x = -Math.PI / 2; ring.visible = u.u_ring.value.z > 0.5; }      // 环的图没到就先不画:不然是一张白纸板
			root.userData = {
				radius: 1, aim: true, sun: own.u_sun.value,
				tick(dt){
					beat();
					if(ring){ ring.visible = u.u_ring.value.z > 0.5; }
					skin.rotation.y += k.spin * dt;
					const want = Math.max(k.tone[2], fill ? fill() : 0);
					tone.z += (want - tone.z) * (lit ? 1 - Math.exp(-dt / FILL_TAU) : 1);
					lit = true;
				},
			};
			return { object: root, radius: k.r, extent: ringed ? k.r * SATURN_RING[1] : k.r, spin: 0, lift: ringed ? RING_LIFT : k.r + 0.015 };
		});
		x.junk.add(first);
		if(band){ x.junk.add(band); }
		if(MAPPED.includes(id)){ put(x, u.u_map, id === 'Earth' ? EARTH : `${url}${id.toLowerCase()}.webp`); }
		if(id === 'Moon'){ quilt(x, `${url}fine/moon`, 4, 2, u.u_map, true); quilt(x, `${url}fine/moon-normal`, 2, 1, u.u_normal, false); }
		if(ringed){ put(x, u.u_ringMap, `${url}saturn-ring.png`, { repeat: false, then(){ u.u_ring.value.z = 1; } }); }
		return x;
	};

	// 太阳与恒星;map = 太阳黑子图;tint = 着色器还没编好时那粒光的颜色与亮度
	const fire = (s, map = null, tint = null)=>{
		const u = { u_map: V(level), u_hot: V(v3(s.hot)), u_cool: V(v3(s.cool)), u_limb: V(v3(s.limb)), u_fire: V(v4(s.fire)), u_swell: V(new THREE.Vector2(...s.swell)) };
		const x = shelf(()=>{
			const root = new THREE.Object3D(), time = V(0);
			const skin = add(x, root, ball, K.raw(K.GLOBE_VS, K.FIRE_FS, { ...u, u_time: time }, K.SOLID));
			add(x, root, square, K.raw(K.GLOW_VS, K.GLOW_FS, { u_glow: V(new THREE.Vector2(...s.halo)), u_size: V(s.size), u_cool: V(v3(s.glow)) }, K.PRE), 3);
			root.userData = { radius: 1, aim: true, tick(dt){ beat(); time.value = (time.value + dt) % 600; skin.rotation.y += s.spin * dt; } };
			return { object: root, radius: s.r, spin: 0, lift: s.r + 0.015, tint };
		});
		if(map){ put(x, u.u_map, map, { color: false, then(){ u.u_fire.value.z = 1; } }); }
		return x;
	};
	const star = (s)=>fire({ r: starSize(s.mag), ...starTint(s.bv), halo: [1.45, 0.18], size: 4, spin: 0.05 }, null, { color: temperatureRgb(starTemperature(s.bv)), mag: s.mag });

	const photo = (p)=>{
		const u = { u_map: V(level), u_relief: V(0.16) };
		let here = false;      // null = 取不到
		const x = shelf(()=>{
			const root = new THREE.Object3D();
			add(x, root, sheet, K.raw(K.PLATE_VS, K.PLATE_FS, u, K.PRE));
			root.userData = { radius: 0.5, aim: true, facing: true, here(){ beat(); return here; } };      // facing:慢慢转过来朝着人
			return { object: root, radius: 0.07, spin: 0, lift: 0.075 };
		});
		put(x, u.u_map, `${SKY_BASE}photos/${p.file}`, { repeat: false, then(){ here = true; }, miss(){ here = null; } });
		return x;
	};

	const build = (h)=>{
		if(h.kind === 'star'){ return [`s${h.star.bv}|${h.star.mag}`, ()=>star(h.star)]; }
		if(h.kind === 'dso'){ return h.o.photo ? [h.o.photo.file, ()=>photo(h.o.photo)] : null; }
		if(h.kind !== 'body' || !(h.id === 'Sun' || MAPPED.includes(h.id) || PLAIN[h.id])){ return null; }      // 交点、福点、暗月……不是星球;凯龙这些没有图:都由那粒光顶着,不编一块石头出来
		return [h.id, ()=>(h.id === 'Sun' ? fire(SUN, `${SKY_BASE}bodies/sun.webp`) : globe(h.id))];
	};
	return {
		// 六样着色器各一件,不画:挂在叠画层里交给进场时的预备去编(见 holding.js),头一回摘才不卡。材质留到退出才放,放早了程序也跟着没了
		samples(){
			if(!sample){
				sample = new THREE.Object3D();
				sample.visible = false;
				[[ball, K.GLOBE_VS, K.GLOBE_FS, K.SOLID], [ball, K.GLOBE_VS, K.FIRE_FS, K.SOLID], [square, K.GLOW_VS, K.GLOW_FS, K.PRE], [square, K.GLOW_VS, K.AIR_FS, K.PRE], [square, K.RING_VS, K.RING_FS, K.PRE], [sheet, K.PLATE_VS, K.PLATE_FS, K.PRE]].forEach(([geo, vs, fs, how])=>{
					const m = new THREE.Mesh(geo, K.raw(vs, fs, {}, how));
					shared.push(m.material); sample.add(m);
				});
			}
			return sample;
		},
		// h = 引擎的写法;没有样子可给(指着的一处、星座)= null,引擎画一粒光
		of(h){
			const it = h ? build(h) : null;
			if(!it || gone){ return null; }
			const [key, make] = it;
			let x = made.get(key);
			if(x && x.lost && !busy(x)){ kill(x); x = null; }      // 上回图没取全:再取一回
			if(!x){ x = make(); }
			made.delete(key); made.set(key, x);      // 刚用过的排到最后
			for(const [old, o] of made){ if(made.size <= KEEP){ break; } if(o !== x && !busy(o)){ kill(o); made.delete(old); } }      // 正拿在手上的不收
			let out = x.outs.find((o)=>!o.object.parent);
			if(!out){ out = x.make(); out.done = sweep; x.outs.push(out); }
			return out;
		},
		dispose(){ gone = true; sweep(); },
	};
}
