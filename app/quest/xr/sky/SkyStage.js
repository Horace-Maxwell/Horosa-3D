// 沉浸里的天空舞台:把主仓天文馆某一刻的天象(computeScene 的结果)画成 three 的一组网格,两眼、放大镜各看各的。
// 对主仓的引擎与标注层来说,它顶替的是 SkyRenderer:draw(scene, view, opts) 收同样的东西,limit / photoShown / bodyPx 照样给。
// 分工:draw = 这一刻的天(一帧一次);aim(view) = 从哪扇窗看(眼睛、放大镜各来一次,定星等、线宽、哪些照片与圆面)。
import * as THREE from 'three';
import { SKY_BASE, starTemperature, temperatureRgb, magnitudeLimitForFov } from '../../../components/planetarium/sky/catalog';
import { buildFixedLines } from '../../../components/planetarium/sky/lines';
import { mul, transpose, apply, applyT, dot, unit, sub, cross, clamp, IDENTITY, R2D } from '../../../components/planetarium/sky/vec';
import { SATURN_RING, BODY_SIZE } from '../../../components/planetarium/sky/solar';
import { frameOf } from '../../../components/planetarium/sky/scene';
import { ridges, RIDGE_WIDTH, RIDGE_ROWS } from '../../../components/planetarium/sky/horizon';
import { daylightLimit, veiledLimit, airTint, figureMesh, FINE } from '../../../components/planetarium/sky/SkyRenderer';
import * as G from './glsl';
import { TEXTURED } from './lensReach';
import { LineWeb } from './LineWeb';
import { SlowTextures, SlowTier } from './slowLoad';
import { domeGrid, milkyGrid, ridgeStrips, lakeDisc, shoreDisc, reeds, noiseTile, RIDGE_TOP } from './shapes';

const NIGHT = [0.036, 0.033, 0.032];                         // 夜空底色,与主仓 SkyRenderer 同值(skyStage.test.js 对着源码核)
const POINT_COLOR = { Sun: [1, 0.96, 0.86], Moon: [0.96, 0.95, 0.92], Mercury: [0.9, 0.86, 0.8], Venus: [1, 0.97, 0.88], Mars: [1, 0.66, 0.44], Jupiter: [1, 0.93, 0.82], Saturn: [1, 0.9, 0.7], Uranus: [0.74, 0.93, 0.97], Neptune: [0.62, 0.76, 1], Pluto: [0.9, 0.85, 0.8], Titan: [1, 0.81, 0.45] };
const MINOR = ['Ceres', 'Pallas', 'Juno', 'Vesta'];
const LIMB = { Venus: 0.45, Jupiter: 0.4, Saturn: 0.35, Uranus: 0.5, Neptune: 0.5, Titan: 0.6 };      // 有厚大气的:边缘比中间暗,与主仓同值
const DOTS = 32;                                             // 画成光点的天体最多几颗:行星、小行星、两颗行星的卫星、彗星全算上二十八颗
const LINE_SETS = [['constellationBounds', 0.3, 1], ['constellationLines', 0.62, 1.1], ['threeEnclosures', 0.8, 1.3], ['xingguan', 0.7, 1.1], ['su28', 0.85, 1.4], ['beidou', 0.9, 1.5]];
const PHOTO_FAINT = 0.04;                                    // 深空照片淡到这个份上看不出来:不画,也不去取
export const WATER_DROP = 0.34;                              // 湖面比脚下低多少米
const DISC_FLOOR = 0.0085;                                   // 「放大日月」时圆面的角半径下限(弧度,约半度)
// 画的先后(three 的 renderOrder):不透明的由近到远,叠加的在后。整片天都在面板、手、信息卡之前
const UNDER = -0.052;
export const ORDER = { ground: -960, dome: -940, milky: -930, picture: -920, line: -900, star: -890, body: -880, veil: -870, top: -860, label: -850 };

// 自己往显卡传贴图之后要让 three 重新认状态(resetState),它顺手把「正往哪块画布画」也忘了 —— 头显的画布只在每帧开头绑一次,忘了这一帧就画到网页上去
export function keepTarget(renderer, fn){
	const was = renderer.getRenderTarget();
	fn();
	if(renderer.getRenderTarget() !== was){ renderer.setRenderTarget(was); }
}
const mat3 = (m)=>new THREE.Matrix3().set(...m);
const setMat3 = (u, m)=>u.value.set(...m);
function geometry({ position, uv, color, index }){
	const g = new THREE.BufferGeometry();
	if(position){ g.setAttribute('position', new THREE.BufferAttribute(position, 3)); }
	if(uv){ g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
	if(color){ g.setAttribute('color', new THREE.BufferAttribute(color, 4)); }
	if(index){ g.setIndex(new THREE.BufferAttribute(index, 1)); }
	return g;
}

export class SkyStage{
	constructor(renderer, catalog, onReady){
		this.renderer = renderer;
		this.catalog = catalog;
		this.onReady = onReady;
		this.root = new THREE.Group();
		this.root.name = 'quest-sky';
		this.limit = 6;
		this.gain = 1;
		this.drawnStars = 0;
		this.photoShown = new Set();
		this.bodyPx = {};
		this.tierBuf = [null, null, null, null];
		this.slow = [null, null, null, null];                    // 正在分帧上传的几档暗星
		this.close = { value: 0 };                              // 1 = 正画放大镜里的天体
		this.axes = null;
		this.ball = null;                                       // 从外面看:{ center: Vector3, radius }
		this.eye = new THREE.Vector3(0, 1.6, 0);                 // 头在哪(root 的坐标里),湖面的倒影按它算
		this.time = 0;
		this.lineGain = 1;                                       // 走进星空时,贴在天上的线与星淡出去
		this.starGain = 1;
		this.milkyGain = 1;
		this.room = false;                                       // 看见房间:天幕与地面不画
		this.plain = false;                                      // 画得省一点:草、银河、照片不画
		const gl = renderer.getContext();
		this.tex = new SlowTextures(gl, ()=>{ renderer.resetState(); if(this.onReady){ this.onReady(); } });
		this.wrapped = new Map();
		this.build();
	}

	// ---------- 搭 ----------
	uniforms(extra){ return { ...this.common, ...extra }; }

	material(vs, fs, uniforms, opt = {}){
		return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: this.uniforms(uniforms), depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...opt });
	}

	// 叠加类:颜色已乘好透明度(与主仓 blendFunc(ONE, ONE_MINUS_SRC_ALPHA) 一致)
	glaze(vs, fs, uniforms, opt = {}){
		return this.material(vs, fs, uniforms, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, ...opt });
	}

	mesh(geo, material, order, Kind = THREE.Mesh){
		const m = new Kind(geo, material);
		m.renderOrder = order;
		m.frustumCulled = false;
		m.matrixAutoUpdate = false;
		this.root.add(m);
		return m;
	}

	build(){
		const v = (x)=>({ value: x });
		// 天光表与倒影表:小贴图,太阳、月亮挪了才重画
		const table = (w, h, wrap)=>{ const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap || THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, type: THREE.UnsignedByteType, format: THREE.RGBAFormat }); t.texture.colorSpace = THREE.NoColorSpace; return t; };
		this.air = table(192, 96);
		this.mirror = table(1024, 128, THREE.RepeatWrapping);
		this.ridge = new THREE.DataTexture(ridges(), RIDGE_WIDTH, RIDGE_ROWS, THREE.RGBAFormat, THREE.FloatType);
		this.ridge.needsUpdate = true;
		this.wave = new THREE.DataTexture(noiseTile(), 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType);
		Object.assign(this.wave, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, needsUpdate: true });
		this.blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 0]), 1, 1);
		this.blank.needsUpdate = true;
		this.plains = {};
		this.common = { u_air: v(this.air.texture), u_sunDir: v(new THREE.Vector4(0, 0, -1, 0)), u_moonDir: v(new THREE.Vector4(0, 0, -1, 0)), u_night: v(new THREE.Vector4(...NIGHT, 1)), u_ball: v(new THREE.Vector4(0, 0, 0, 0)), u_stay: v(1) };
		this.view = { u_res: v(new THREE.Vector2(1024, 1024)), u_dpr: v(1.6), u_limit: v(6), u_gain: v(1) };
		this.low = v(0);                                          // 地面挡着:落到地平线下的名字不画
		this.sky = { u_enu: v(new THREE.Matrix3()), u_proj: v(new THREE.Vector4(1, 1, 0, 1)) };                       // J2000 → 地平,加折射

		this.dome = this.mesh(geometry(domeGrid()), this.material(G.DOME_VS, G.DOME_FS, { u_proj: this.sky.u_proj, u_enu: this.sky.u_enu }), ORDER.dome);
		this.milky = this.mesh(geometry(milkyGrid()), this.glaze(G.MILKY_VS, G.MILKY_FS, { u_enu: this.sky.u_enu, u_milky: v(this.blank), u_gain: v(0) }), ORDER.milky);
		// 地面一套:平时不透明;要看地平线下的东西时换成「颗粒稀疏」的一套(半透明叠四层会互相透出来)
		const pair = (vs, fs, u)=>[this.material(vs, fs, u, { depthWrite: true }), this.material(vs, fs, u, { depthWrite: true, defines: { THIN: 1 } })];
		this.land = [];
		const hills = pair(G.RIDGE_VS, G.RIDGE_FS, {});
		this.ridges = ridgeStrips().map((p)=>{ const m = this.mesh(geometry(p), hills[0], ORDER.ground); m.userData = { mats: hills, az: p.az, half: p.half, near: p.near, all: p.index.length }; this.land.push(m); return m; });
		this.clock = v(0);
		const water = { u_mirror: v(this.mirror.texture), u_wave: v(this.wave), u_eye: v(this.eye), u_time: this.clock, u_plain: v(0) };
		const near = (g, mats, order)=>{ const m = this.mesh(g, mats[0], order); m.userData = { mats }; this.land.push(m); return m; };
		this.lake = near(geometry(lakeDisc(WATER_DROP + 1.6)), pair(G.LAKE_VS, G.LAKE_FS, water), ORDER.ground - 1);
		this.lake.position.y = -WATER_DROP; this.lake.updateMatrix();
		this.shore = near(geometry(shoreDisc(WATER_DROP)), pair(G.SHORE_VS, G.SHORE_FS, { u_wave: v(this.wave), u_water: v(-WATER_DROP) }), ORDER.ground - 2);
		this.grass = near(geometry(reeds(WATER_DROP)), pair(G.GRASS_VS, G.RIDGE_FS, { u_time: this.clock }), ORDER.ground - 3);

		// 行星与小天体的亮点、线、天体
		this.starUniforms = (u)=>({ u_proj: this.sky.u_proj, ...this.view, u_enu: this.sky.u_enu, u_beta: v(new THREE.Vector3()), u_years: v(0), u_extinct: v(0.2), u_twinkle: v(new THREE.Vector2(0, 0.16)), ...u });
		this.starMat = this.glaze(G.STAR_VS, G.STAR_FS, this.starUniforms({}));
		this.pointMat = this.glaze(G.POINT_VS, G.STAR_FS, this.starUniforms({ u_limit: v(6), u_close: this.close }));
		this.points = this.mesh(new THREE.BufferGeometry(), this.pointMat, ORDER.body - 1, THREE.Points);
		this.points.visible = false;
		const strand = (u)=>this.strip(this.mesh(new THREE.InstancedBufferGeometry(), this.glaze(G.WEB_VS, G.LINE_FS, { ...this.view, ...u }), ORDER.line));
		strand.rank = (m, top)=>{ m.renderOrder = top ? ORDER.top : ORDER.line; m.material.depthTest = !top; };
		this.web = new LineWeb(strand);                            // 圈与格:几十批一次画完
		this.userLines = new Map();                                // 别的功能画的线:网格 → 线宽
		this.fixed = {};
		this.bodies = {};
		this.pictures = new Map();
		// 小贴图那两趟
		const tri = new THREE.BufferGeometry();
		tri.setDrawRange(0, 3);
		const pass = (fs, u)=>{ const m = new THREE.Mesh(tri, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: G.AIR_VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false })); m.frustumCulled = false; const s = new THREE.Scene(); s.add(m); return s; };
		this.airPass = pass(G.AIR_FS, { u_sun: v(0) });
		this.mirrorPass = pass(G.MIRROR_FS, { ...this.common, u_ridge: v(this.ridge) });
		this.flat = new THREE.Camera();
	}

	resize(){}                                                  // 主仓引擎会叫;尺寸归会话管

	fetchMaps(id){ this.faceOf(id); this.fineMap(id); }

	fineMap(id){ const w = FINE[id]; return w ? this.wrap(this.tex.fine(`${SKY_BASE}bodies/fine/${TEXTURED[id]}`, w, w / 2)) : null; }

	// 主仓的贴图仓库管加载、淘汰、一块块上传;这里只把它的显卡贴图包成 three 认得的
	wrap(rec){
		if(!rec || !rec.tex){ return null; }
		let t = this.wrapped.get(rec.tex);
		if(!t){ t = new THREE.ExternalTexture(rec.tex); this.wrapped.set(rec.tex, t); if(this.wrapped.size > 140){ const old = this.wrapped.keys().next().value; this.wrapped.get(old).dispose(); this.wrapped.delete(old); } }
		return { tex: t, born: rec.born };
	}

	map(url, opts){ return this.wrap(this.tex.get(url, opts)); }

	// ---------- 星 ----------
	uploadTier(t){
		const d = this.catalog.tiers[t];
		if(!d || this.tierBuf[t]){ return this.tierBuf[t]; }
		// 色指数五十分之一一格,一格一个颜色,查过的记在表里:几万颗星一颗颗算,查对照表比查 Map 省得多
		const colors = new Int32Array(1024).fill(-1);
		const colorOf = (i, out, k)=>{
			const key = clamp(Math.round(d.bv[i] * 50) + 256, 0, 1023);
			let c = colors[key];
			if(c < 0){ const [r, g, b] = temperatureRgb(starTemperature(d.bv[i])).map((x)=>Math.round(x * 255)); c = colors[key] = (r << 16) | (g << 8) | b; }
			out[k] = c >> 16; out[k + 1] = (c >> 8) & 255; out[k + 2] = c & 255;
		};
		let g;
		if(d.cells){
			// 几万到几十万颗:分帧备,没备好先不画这一档
			if(!this.slow[t]){ this.slow[t] = new SlowTier(this.renderer.getContext(), d, colorOf); }
			g = this.slow[t].geometry;
			if(!g){ return null; }
		}else{
			const color = new Uint8Array(d.count * 4);
			for(let i = 0; i < d.count; i += 1){ colorOf(i, color, i * 4); color[i * 4 + 3] = 255; }
			g = new THREE.BufferGeometry();
			g.setAttribute('a_pos', new THREE.BufferAttribute(d.pos, 3));
			g.setAttribute('a_move', new THREE.BufferAttribute(d.move, 3));
			g.setAttribute('a_mag', new THREE.BufferAttribute(d.mag, 1));
			g.setAttribute('a_color', new THREE.BufferAttribute(color, 4, true));
		}
		const m = this.mesh(g, d.cells ? [this.starMat] : this.starMat, ORDER.star, THREE.Points);
		this.tierBuf[t] = m;
		return m;
	}

	aimStars(view){
		this.drawnStars = 0;
		const { catalog } = this, limit = this.limit, on = this.opts.layers.stars !== false && limit >= -2 && !this.starless;
		const c = applyT(this.scene.toHor, view.center()), radius = view.radius();
		for(let t = 0; t < 4; t += 1){
			const info = catalog.meta && catalog.meta.tiers[t], m = this.tierBuf[t];
			if(!on || !info || info.from > limit){ if(m){ m.visible = false; } continue; }
			if(!catalog.tiers[t]){ if(this.opts.wantTier){ this.opts.wantTier(t); } continue; }
			const d = catalog.tiers[t], pts = this.uploadTier(t);
			if(!pts){ continue; }
			const g = pts.geometry;
			if(!d.cells){
				let lo = 0, hi = d.count;
				while(lo < hi){ const k = (lo + hi) >> 1; if(d.mag[k] < limit){ lo = k + 1; } else { hi = k; } }
				g.setDrawRange(0, lo);
				pts.visible = lo > 0;
				this.drawnStars += lo;
				continue;
			}
			g.clearGroups();
			let from = -1, to = 0;
			const flush = ()=>{ if(from >= 0 && to > from){ g.addGroup(from, to - from, 0); this.drawnStars += to - from; } from = -1; };
			for(let i = 0; i < catalog.cones.length; i += 1){
				const k = catalog.cones[i], seen = radius >= 3 || Math.acos(clamp(dot(k.dir, c), -1, 1)) < k.radius + radius + 0.02;
				if(!seen){ flush(); continue; }
				if(from < 0){ from = d.cells[i]; }
				to = d.cells[i + 1];
			}
			flush();
			pts.visible = g.groups.length > 0;
		}
	}

	// ---------- 线 ----------
	// near:放大镜里的那一份,能照一颗星来记位置(见 glsl.js 的 NEAR_LINE_VS)
	segments(near = false){
		return this.strip(this.mesh(new THREE.InstancedBufferGeometry(), this.glaze(near ? G.NEAR_LINE_VS : G.LINE_VS, G.LINE_FS, { ...this.view, ...(near ? { u_base: { value: new THREE.Vector4() } } : {}), u_proj: { value: new THREE.Vector4(1, 1, 0, 1) }, u_enu: { value: new THREE.Matrix3() }, u_width: { value: 1 }, u_color: { value: new THREE.Vector4(1, 1, 1, 1) } }), ORDER.line));
	}

	// 一段线 = 四个点拼成的一条带子
	strip(m){
		m.geometry.setIndex([0, 1, 2, 2, 1, 3]);
		m.geometry.setDrawRange(0, 6);
		m.geometry.instanceCount = 0;
		m.visible = false;
		return m;
	}

	fill(m, list){
		const n = list.count, g = m.geometry, cap = m.userData.cap || 0;
		if(cap < n){
			const size = Math.max(256, Math.ceil(n * 1.5));
			g.dispose();
			m.userData.cap = size;
			g.setAttribute('a_a', new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3));
			g.setAttribute('a_b', new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3));
			g.setAttribute('a_style', new THREE.InstancedBufferAttribute(new Uint8Array(size * 4), 4, true));
		}
		const a = g.attributes.a_a, b = g.attributes.a_b, s = g.attributes.a_style, bytes = new Uint8Array(list.buf);
		for(let i = 0; i < n; i += 1){
			const k = i * 7;
			a.array[i * 3] = list.f[k]; a.array[i * 3 + 1] = list.f[k + 1]; a.array[i * 3 + 2] = list.f[k + 2];
			b.array[i * 3] = list.f[k + 3]; b.array[i * 3 + 1] = list.f[k + 4]; b.array[i * 3 + 2] = list.f[k + 5];
			for(let c = 0; c < 4; c += 1){ s.array[i * 4 + c] = bytes[i * 28 + 24 + c]; }
		}
		[a, b, s].forEach((x)=>{ x.clearUpdateRanges(); x.addUpdateRange(0, n * x.itemSize); x.needsUpdate = true; });
		g.instanceCount = n;
	}

	style(m, frame, alpha, width, bend, color){
		const u = m.material.uniforms, c = color || [200, 180, 140];
		setMat3(u.u_enu, frame || IDENTITY);
		u.u_proj.value.set(1, 1, this.ball ? 1 : 0, bend !== false && this.bend ? 1 : 0);
		u.u_width.value = width * this.view.u_dpr.value;
		u.u_color.value.set(c[0] / 255, c[1] / 255, c[2] / 255, alpha);
		m.visible = alpha > 0.002 && m.geometry.instanceCount > 0;
	}

	fixedLines(name){
		if(!this.fixed[name]){
			if(!this.fixedSets){ this.fixedSets = buildFixedLines(this.catalog); }
			if(!this.fixedSets[name]){ return null; }
			const m = this.segments();
			this.fill(m, this.fixedSets[name]);
			this.fixed[name] = m;
		}
		return this.fixed[name];
	}

	// 这几批线换了内容(图层、时刻、量角……);from 之前的没换。平时只转 frame,不重传
	setBatches(list, from = 0){
		this.web.set(list, from);
	}

	// ---------- 一帧 ----------
	draw(scene, view, opts){
		const { layers } = opts, ball = !!this.ball;
		this.scene = scene; this.opts = opts;
		keepTarget(this.renderer, ()=>this.tex.pump());
		const slow = this.slow.find((x)=>x && !x.geometry);
		if(slow){ slow.step(); }
		this.bend = scene.observer.refraction !== false && !ball;
		this.airOn = layers.atmosphere !== false && !ball;
		const light = opts.daylight === undefined ? 1 : opts.daylight, eclipseLight = (1 - scene.solarEclipse + 0.0016) ** 0.42;
		this.airGain = this.airOn && scene.sunAlt > -18.4 ? eclipseLight * light : 0;
		this.day = this.airOn ? veiledLimit(daylightLimit(scene.sunAlt, scene.totality ? 1 : 0), light) : 99;
		this.dark = clamp((this.day + 1) / 6, 0, 1);
		this.gain = (ball ? 0.72 : 1) * this.starGain;
		this.starless = this.starGain < 0.02;
		const c = this.common, sun = scene.bodies.Sun.seen, moon = scene.bodies.Moon;
		c.u_sunDir.value.set(sun[0], sun[1], sun[2], this.airGain);
		c.u_night.value.w = this.airOn ? 1 : 0;
		const md = moon ? moon.seen : [0, 0, -1], glow = this.airOn && moon ? clamp((md[2] + 0.05) * 2.2, 0, 1) * moon.lit * (1 - scene.lunarEclipse) * light : 0;      // 天光隐去时月光也隐去:快放时月亮一秒升落几回,不许一闪一闪
		c.u_moonDir.value.set(md[0], md[1], md[2], glow);
		c.u_ball.value.set(ball ? this.ball.center.x : 0, ball ? this.ball.center.y : 0, ball ? this.ball.center.z : 0, ball ? this.ball.radius : 0);
		this.refresh(scene.sunAlt);
		setMat3(this.sky.u_enu, scene.toHor);
		this.sky.u_proj.value.set(1, 1, ball ? 1 : 0, this.bend ? 1 : 0);
		const s = this.starMat.uniforms;
		s.u_beta.value.set(...scene.beta);
		s.u_years.value = scene.years;
		[s, this.pointMat.uniforms].forEach((u)=>{ u.u_extinct.value = this.airOn ? 0.2 : 0; u.u_twinkle.value.set(this.time, this.airOn && !this.calm ? 0.16 : 0); });
		const milky = layers.milkyWay ? this.map(`${SKY_BASE}milkyway.webp`, { repeat: true, mipmap: false, pinned: true }) : null;
		this.milky.material.uniforms.u_milky.value = milky ? milky.tex : this.blank;
		this.milkyBase = milky && !ball && !this.plain ? 0.62 * this.starGain * this.milkyGain * clamp((this.day - 3.2) / 3, 0, 1) : 0;
		this.dome.visible = !ball && !this.room;
		this.ground(layers.ground !== false && !ball && !this.room, opts.groundAlpha === undefined ? 1 : opts.groundAlpha);
		this.web.style(this.lineGain, this.bend);
		LINE_SETS.forEach(([name, alpha, w])=>{
			const on = layers[name] && !(name === 'su28' && layers.xingguan) && this.lineGain > 0.02, m = on ? this.fixedLines(name) : this.fixed[name];
			if(m){ if(on){ this.style(m, scene.toHor, alpha * this.lineGain * (0.35 + 0.65 * this.dark), w, true); } else { m.visible = false; } }
		});
		if(view){ this.aim(view); }
	}

	// 天光表、倒影表:太阳挪了百分之几度、月光变了才重画;快放时太阳帧帧都在挪,隔一帧画一回(一回差不到十分之一度,看不出)
	refresh(sunAlt){
		this.rested = !this.rested && this.painted && this.airSun !== undefined && Math.abs(this.airSun - sunAlt) < 0.2;
		this.painted = false;
		if(this.rested){ return; }
		const r = this.renderer, m = this.common.u_moonDir.value, s = this.common.u_sunDir.value, lit = s.w > 0 ? 2600 : 0, key = [s.x, s.y, s.z].map((x)=>x * lit);
		const air = this.airGain > 0 && (this.airSun === undefined || Math.abs(this.airSun - sunAlt) > 0.02);
		const k2 = [...key, m.x * m.w * 260, m.y * m.w * 260, m.z * m.w * 260, m.w * 120, s.w * 200, this.common.u_night.value.w];
		const mirror = air || !this.mirrorKey || k2.some((x, i)=>Math.abs(x - this.mirrorKey[i]) > 1);
		if(!air && !mirror){ return; }
		this.painted = true;
		const was = r.getRenderTarget(), xr = r.xr.enabled, clear = r.autoClear;
		r.xr.enabled = false; r.autoClear = false;
		if(air){ this.paints = (this.paints || 0) + 1; this.airSun = sunAlt; this.airPass.children[0].material.uniforms.u_sun.value = sunAlt / R2D; r.setRenderTarget(this.air); r.render(this.airPass, this.flat); }
		if(mirror){ this.mirrorKey = k2; r.setRenderTarget(this.mirror); r.render(this.mirrorPass, this.flat); }
		r.setRenderTarget(was);
		r.xr.enabled = xr; r.autoClear = clear;
	}

	// 天光、倒影的着色器头一次用是在第一个天亮,那时才编就停一下:加载时先各画一回
	warmAir(){
		const was = this.airGain;
		this.airGain = 1; this.airSun = undefined; this.mirrorKey = null; this.painted = false;
		this.refresh(4);
		this.airGain = was; this.airSun = undefined; this.mirrorKey = null; this.painted = false;
	}

	ground(on, alpha){
		const thin = alpha < 0.985, shown = on && alpha > 0.02;
		this.common.u_stay.value = alpha;
		this.groundOn = shown;
		this.low.value = shown && alpha > 0.6 ? 1 : 0;
		this.land.forEach((m)=>{ m.visible = shown && (m !== this.grass || !this.plain); m.material = m.userData.mats[thin ? 1 : 0]; });
		// 画得省一点:远山不画,湖面不起波
		if(this.landPlain !== this.plain){ this.landPlain = this.plain; this.ridges.forEach((m)=>m.geometry.setDrawRange(0, this.plain ? m.userData.near : m.userData.all)); this.lake.userData.mats[0].uniforms.u_plain.value = this.plain ? 1 : 0; }
		this.clock.value = this.time;
	}

	// 从哪扇窗看:view = 主仓 SkyView 一样的东西(给眼睛的那扇按头显视野铺开,给放大镜的按镜子)。window = { width, height(像素), pxPerRad(画布上每弧度几像素) }
	// axes = 放大镜那扇:镜头的右、上、前(地平坐标,双精度),天体照它摆(见 glsl.js 的 BODY_VS)
	aim(view, window, axes = null){
		const { opts } = this, { layers } = opts, ball = !!this.ball;
		this.axes = axes; this.close.value = axes ? 1 : 0;
		this.at = view;
		if(window){ this.view.u_res.value.set(window.width, window.height); this.view.u_dpr.value = window.pxPerRad / view.pxPerRad; this.window = window; }
		this.limit = Math.min(ball ? Math.min(opts.baseLimit, 5) : magnitudeLimitForFov(view.fov, opts.baseLimit), this.day + Math.max(0, Math.log2(60 / Math.max(view.fov, 0.05))) * 0.6);
		this.view.u_limit.value = this.limit;
		this.view.u_gain.value = this.gain;
		const gain = this.milkyBase * (0.35 + 0.65 * clamp((view.fov - 4) / 26, 0, 1));
		this.milky.material.uniforms.u_gain.value = gain;
		this.milky.visible = gain > 0.004 && !this.starless;
		const wide = this.view.u_dpr.value, thick = (m, w)=>{ if(m){ m.material.uniforms.u_width.value = w * wide; } };
		LINE_SETS.forEach(([n, , w])=>thick(this.fixed[n], w));
		this.userLines.forEach((w, m)=>thick(m, w));
		const c = view.center(), az = Math.atan2(c[0], c[1]), cone = view.radius() + 0.05;
		if(this.groundOn){
			const near = c[2] < Math.sin(Math.min(1.5, cone + RIDGE_TOP));
			this.ridges.forEach((m)=>{ m.visible = near && Math.abs(c[2]) < 0.94 ? Math.abs(Math.atan2(Math.sin(m.userData.az - az), Math.cos(m.userData.az - az))) < m.userData.half + cone / Math.max(0.35, Math.sqrt(1 - c[2] * c[2])) : near; });
		}
		this.aimStars(view);
		this.aimBodies(view);
		this.aimPictures(view, layers);
	}

	aimBodies(view){
		const { scene, opts } = this, sun = scene.bodies.Sun, moon = scene.bodies.Moon, off = opts.layers.bodies === false || this.starless;
		const wide = opts.big !== false && view.fov > 40 && !(dot(sun.dir, moon.dir) > 0.9986 || scene.shadow.near);
		const list = Object.values(scene.bodies).filter((b)=>!b.point && !b.hidden && (opts.layers.minorPlanets || MINOR.indexOf(b.id) < 0 || b.id === opts.picked) && (!b.comet || opts.layers.comets || b.id === opts.picked)).sort((a, b)=>b.dist - a.dist), points = [];
		this.bodyPx = {}; this.faceless = 0;      // 这一眼里有几颗圆面的图还没取到(先画着暗的一片)
		Object.values(this.bodies).forEach((m)=>{ m.disc.visible = false; m.glow.visible = false; m.corona.visible = false; });
		list.forEach((b, i)=>{
			// 画多大只看角度:平面画面越靠边拉得越开,那是投影的事,眼睛里的天上没有。放大镜里一律真实大小
			const ang = Math.max(b.radius, wide && (b.id === 'Sun' || b.id === 'Moon') ? DISC_FLOOR : 0), px = ang * view.pxPerRad;
			b.screen = view.toScreen(b.seen); b.ang = ang; b.flat = px;
			b.px = Math.max(px, view.radiusPx(b.seen, ang));      // 名字让开圆面用的:名牌是按那张画面排的,这里要带上拉伸
			this.bodyPx[b.id] = b.px;
			if(off || (this.hiddenBodies && this.hiddenBodies.has(b.id)) || (this.veiled && this.veiled(b.id))){ return; }
			if(b.id !== 'Sun' && b.id !== 'Moon' && b.mag !== null && b.mag !== undefined && px < 7){ points.push({ dir: b.dir, seen: b.seen, mag: b.mag, color: POINT_COLOR[b.id] || [0.92, 0.88, 0.82] }); }
			if(!b.screen || (this.rising && (b.id === 'Sun' || b.id === 'Moon') && b.seen[2] < UNDER)){ return; }      // 地面还没长出来:脚下的太阳、月亮先不画(xr-boot.js 同一条)
			const order = ORDER.body + i * 0.3;
			if(b.id === 'Sun'){
				const left = 1 - scene.solarEclipse;
				if(left > 0){ this.glow(b, 'glow', order, 0, Math.max(9, (this.airOn ? 260 : 130) / px), (this.airOn ? 0.62 : 0.42) * Math.sqrt(left) * clamp(1.25 - px / 260, 0.16, 1), clamp(26 / px, 0.22, 1.6), [1, 0.93, 0.8]); }
			}
			if(b.id === 'Moon' && !scene.solarEclipse){ this.glow(b, 'glow', order, 0, Math.max(7, 70 / px), 0.16 * b.lit * (scene.lunarEclipse > 0.9 ? 0.2 : 1), 0.85, [0.86, 0.88, 0.92]); }
			if(px >= 1.3){ this.body(b, order + 0.1, view); }
			if(b.id === 'Moon' && scene.totality){ this.glow(b, 'corona', order + 0.2, 1, 6, 1, 1, [1, 0.97, 0.93]); }
		});
		const limit = Math.max(this.limit, this.airOn && scene.sunAlt > -6 ? Math.min(this.limit, -3) : this.limit);
		this.pointMat.uniforms.u_limit.value = limit;
		this.setPoints(points);
	}

	setPoints(list){
		const g = this.points.geometry, n = list.length;
		this.points.visible = n > 0;
		if(!n){ return; }
		if(!g.attributes.a_pos){
			g.dispose();
			g.setAttribute('a_pos', new THREE.BufferAttribute(new Float32Array(DOTS * 3), 3)); g.setAttribute('a_move', new THREE.BufferAttribute(new Float32Array(DOTS * 3), 3));
			g.setAttribute('a_mag', new THREE.BufferAttribute(new Float32Array(DOTS), 1)); g.setAttribute('a_color', new THREE.BufferAttribute(new Uint8Array(DOTS * 4), 4, true));
		}
		const at = g.attributes, x = this.axes;
		list.slice(0, DOTS).forEach((p, i)=>{
			if(x){      // 放大镜里:离镜头正中偏多少。在背后的挪到画面外
				const z = dot(p.seen, x.front), k = z > 0.2 ? 1 / z : 0;
				at.a_pos.setXYZ(i, k ? dot(p.seen, x.right) * k : 99, dot(p.seen, x.up) * k, -1);
				at.a_move.setXYZ(i, 0, 0, p.seen[2]);
			}else{ at.a_pos.setXYZ(i, ...p.dir); }
			at.a_mag.setX(i, p.mag); at.a_color.setXYZW(i, ...p.color, 1);
		});
		at.a_pos.needsUpdate = true; at.a_move.needsUpdate = true; at.a_mag.needsUpdate = true; at.a_color.needsUpdate = true;
		g.setDrawRange(0, Math.min(DOTS, n));
	}

	bodyMeshes(id){
		if(!this.bodies[id]){
			const quad = new THREE.BufferGeometry();
			quad.setIndex([0, 1, 2, 2, 1, 3]);
			const v = (x)=>({ value: x }), place = ()=>({ u_proj: this.sky.u_proj, u_enu: this.sky.u_enu, u_close: this.close, u_look: v(new THREE.Matrix3()), u_frame: v(new THREE.Matrix3()), u_size: v(0.01), u_ext: v(1.02) });
			const glow = ()=>{ const m = this.mesh(quad, this.glaze(G.BODY_VS, G.GLOW_FS, { ...place(), u_glow: v(new THREE.Vector4()), u_glowColor: v(new THREE.Vector4()) }), ORDER.body); m.visible = false; return m; };
			const disc = this.mesh(quad, this.glaze(G.BODY_VS, G.BODY_FS, { ...place(), u_body: v(new THREE.Matrix3()), u_light: v(new THREE.Vector3()), u_kind: v(new THREE.Vector4()), u_shadow: v(new THREE.Vector4()), u_shadowAxis: v(new THREE.Vector3()), u_ring: v(new THREE.Vector2()), u_here: v(new THREE.Vector3()), u_tint: v(new THREE.Vector3(1, 1, 1)), u_map: v(this.blank), u_bump: v(this.blank), u_ringMap: v(this.blank), u_fine: v(this.blank), u_clear: v(0), u_limb: v(0) }), ORDER.body);
			disc.visible = false;
			this.bodies[id] = { disc, glow: glow(), corona: glow() };
		}
		return this.bodies[id];
	}

	// 那个方向上的一副坐标架:右、上(朝天顶)、前(背着人往外)
	local(h){
		const flat = Math.hypot(h[0], h[1]), r = flat > 1e-3 ? [h[1] / flat, -h[0] / flat, 0] : [1, 0, 0];
		return [...r, ...cross(r, h), ...h];
	}

	place(m, b, ext, order){
		const u = m.material.uniforms, f = this.local(b.seen), a = this.axes;
		setMat3(u.u_frame, f);
		if(a){
			const on = (v, k)=>f[k * 3] * v[0] + f[k * 3 + 1] * v[1] + f[k * 3 + 2] * v[2];
			u.u_look.value.set(on(a.right, 0), on(a.right, 1), on(a.right, 2), on(a.up, 0), on(a.up, 1), on(a.up, 2), -on(a.front, 0), -on(a.front, 1), -on(a.front, 2));
		}
		u.u_size.value = Math.tan(Math.min(b.ang, 1.4));
		u.u_ext.value = ext;
		m.renderOrder = order;
		m.visible = true;
		return u;
	}

	tint(b){ return this.airOn ? airTint(Math.asin(clamp(b.seen[2], -1, 1)) * R2D) : [1, 1, 1]; }

	glow(b, part, order, kind, extent, strength, falloff, color){
		if(strength <= 0.003){ return; }
		const reach = Math.min(extent, 0.9 / Math.max(b.ang, 1e-6)), u = this.place(this.bodyMeshes(b.id)[part], b, reach, order), t = this.tint(b);
		u.u_glow.value.set(kind, reach, strength, falloff);
		u.u_glowColor.value.set(color[0] * t[0], color[1] * t[1], color[2] * t[2], 1);
	}

	// 没有表面图的(土星的小卫星、小行星):一整面它自己的颜色
	plainFace(id){
		if(!this.plains[id]){
			const t = new THREE.DataTexture(new Uint8Array([...(POINT_COLOR[id] || [0.92, 0.88, 0.82]).map((x)=>Math.round(x * 214)), 255]), 1, 1);
			t.needsUpdate = true;
			this.plains[id] = { tex: t };
		}
		return this.plains[id];
	}

	faceOf(id){ return TEXTURED[id] ? this.map(`${SKY_BASE}bodies/${TEXTURED[id]}.webp`, { repeat: true, pinned: true }) : this.plainFace(id); }

	body(b, order, view){
		const { scene } = this, id = b.id, moon = id === 'Moon', sh = scene.shadow, now = performance.now();
		const map = this.faceOf(id);
		if(!map){ this.faceless += 1; }
		const fine = b.flat * this.view.u_dpr.value > 70 ? this.fineMap(id) : null, ring = id === 'Saturn' ? this.map(`${SKY_BASE}bodies/saturn-ring.png`, { mipmap: false, pinned: true }) : null;
		const bump = moon && b.flat > 60 ? this.wrap(this.tex.fine(`${SKY_BASE}bodies/fine/moon-normal`, 2048, 1024)) : null;
		const frame = this.local(b.seen), u = this.place(this.bodyMeshes(id).disc, b, ring ? SATURN_RING[1] * 1.02 : 1.02, order), t = this.tint(b);
		setMat3(u.u_body, mul(frameOf(scene, id), mul(transpose(scene.toHor), transpose(frame))));
		u.u_light.value.set(...(id === 'Sun' ? [0, 0, -1] : apply(frame, apply(scene.toHor, unit(sub(scene.bodies.Sun.pos, b.pos))))));
		u.u_kind.value.set(id === 'Sun' ? 1 : (moon ? 2 : 0), 1 / (1 - (BODY_SIZE[id] ? BODY_SIZE[id][1] : 0)), bump ? clamp((now - bump.born) / 260, 0.01, 1) : 0, b.flat);
		u.u_limb.value = LIMB[id] || 0;
		u.u_clear.value = fine ? clamp((now - fine.born) / 260, 0, 1) : 0;
		const off = moon && sh.near ? apply(frame, apply(scene.toHor, sh.offset)) : [0, 0, 0];
		u.u_shadow.value.set(off[0], off[1], moon && sh.near ? sh.umbra : 0, moon ? clamp(1 - b.lit * 1.6, 0, 1) * (this.airGain > 0.4 && scene.sunAlt > -4 ? 0 : 1) : 0);
		u.u_shadowAxis.value.set(...apply(frame, apply(scene.toHor, sh.axis)));
		u.u_ring.value.set(ring ? SATURN_RING[0] : (moon ? sh.penumbra : 0), ring ? SATURN_RING[1] : 0);
		u.u_here.value.set(...b.seen);
		u.u_tint.value.set(...t);
		u.u_map.value = map ? map.tex : this.blank;
		u.u_bump.value = bump ? bump.tex : this.blank;
		u.u_fine.value = fine ? fine.tex : this.blank;
		u.u_ringMap.value = ring ? ring.tex : this.blank;
		return view;
	}

	// ---------- 图画:古典星座与深空照片 ----------
	picture(key, make, edge){
		let m = this.pictures.get(key);
		if(!m){
			const { verts, index } = make(), g = new THREE.BufferGeometry(), b = new THREE.InterleavedBuffer(verts, 5);
			g.setAttribute('a_pos', new THREE.InterleavedBufferAttribute(b, 3, 0)); g.setAttribute('a_uv', new THREE.InterleavedBufferAttribute(b, 2, 3));
			g.setIndex(new THREE.BufferAttribute(index, 1));
			m = this.mesh(g, this.glaze(G.PICTURE_VS, G.PICTURE_FS, { u_enu: this.sky.u_enu, u_proj: this.sky.u_proj, u_map: { value: this.blank }, u_tint: { value: new THREE.Vector4() }, u_edge: { value: edge } }), ORDER.picture);
			this.pictures.set(key, m);
		}
		m.visible = true;
		return m.material.uniforms;
	}

	// 编着色器用的样张:平时不画
	sample(){ this.picture('sample', ()=>({ verts: new Float32Array(20), index: new Uint16Array([0, 1, 2, 0, 2, 3]) }), 0); this.pictures.get('sample').visible = false; }

	swapLand(k){ this.land.forEach((m)=>{ m.material = m.userData.mats[k]; }); }

	aimPictures(view, layers){
		this.pictures.forEach((m)=>{ m.visible = false; });
		this.photoShown = new Set();
		const { scene, catalog } = this;
		if(this.starless){ return; }
		// 地面不透明时,整张都在地平线下的画了也看不见:一张一次绘制,图画全开时省下的不少
		const hid = this.groundOn && this.opts.groundAlpha > 0.98 && !this.ball, under = (h, r)=>hid && h[2] < -Math.sin(Math.min(Math.PI / 2, r + 0.03));
		const alpha = layers.figures ? 0.24 * this.lineGain * this.dark * clamp((view.fov - 5) / 20, 0.15, 1) : 0;
		if(alpha > 0.01){
			catalog.figures.forEach((g)=>{
				if(!g.img || !g.at || g.at.length < 3){ return; }
				if(!g.mesh){ g.mesh = figureMesh(g.at); }
				const h = apply(scene.toHor, g.mesh.dir);
				if(!this.ball && (under(h, g.mesh.radius) || !view.inside(view.toScreen(h), view.radiusPx(h, g.mesh.radius)))){ return; }
				const t = this.map(`${SKY_BASE}figures/${g.img}`, { pinned: true });
				if(t){ const u = this.picture(`f${g.k}`, ()=>g.mesh, 0); u.u_map.value = t.tex; u.u_tint.value.set(1, 0.86, 0.64, alpha); }
			});
		}
		const light = layers.photos !== false && !this.ball && !this.plain ? clamp((this.day - 1.5) / 4, 0, 1) : 0;
		if(light <= 0.01){ return; }
		const now = performance.now(), wide = 0.42 + 0.58 * clamp((48 - view.fov) / 26, 0, 1);
		catalog.photos.forEach((p)=>{
			const h = apply(scene.toHor, p.dir), px = p.radius * view.pxPerRad;
			const most = 0.95 * clamp((px - 16) / 40, 0, 1) * light * wide;
			if(most < PHOTO_FAINT || under(h, p.radius) || !view.inside(view.toScreen(h), view.radiusPx(h, p.radius))){ return; }
			const t = this.map(`${SKY_BASE}photos/${p.file}`);
			if(!t){ return; }
			const u = this.picture(`p${p.i}`, ()=>({ verts: new Float32Array([0, 1, 2, 3].reduce((a, k)=>a.concat(p.corners[k], [p.uv[k * 2], 1 - p.uv[k * 2 + 1]]), [])), index: new Uint16Array([0, 1, 2, 0, 2, 3]) }), 0.13);
			u.u_map.value = t.tex;
			u.u_tint.value.set(1, 1, 1, most * clamp((now - t.born) / 350, 0, 1));
			this.photoShown.add(p.i);
		});
		if(this.pictures.size > 90){ Array.from(this.pictures.entries()).filter(([k, m])=>k[0] === 'p' && !m.visible).slice(0, 40).forEach(([k, m])=>{ this.root.remove(m); m.geometry.dispose(); m.material.dispose(); this.pictures.delete(k); }); }
	}

	restore(){}

	dispose(){
		this.onReady = null;
		this.root.traverse((m)=>{ if(m.geometry){ m.geometry.dispose(); } (Array.isArray(m.material) ? m.material : [m.material]).forEach((x)=>{ if(x){ x.dispose(); } }); if(m.userData && m.userData.mats){ m.userData.mats.forEach((x)=>x.dispose()); } });
		[this.airPass, this.mirrorPass].forEach((s)=>s.children.forEach((m)=>{ m.geometry.dispose(); m.material.dispose(); }));
		[this.air, this.mirror, this.ridge, this.wave, this.blank, ...Object.values(this.plains).map((p)=>p.tex)].forEach((t)=>t.dispose());
		this.slow.forEach((x)=>{ if(x){ x.dispose(); } });
		this.wrapped.forEach((t)=>t.dispose());
		this.tex.dispose();
		if(this.root.parent){ this.root.parent.remove(this.root); }
	}
}
export { mat3 };
