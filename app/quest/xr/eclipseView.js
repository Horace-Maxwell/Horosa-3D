// 日月食照真的画。
// 天文馆里日月画得比真的大(好认):同一距离上月亮的球比太阳的小,重合时整个藏在太阳里,看不出是食。
// 做法:快到朔 / 望而日月(或月亮与地影)靠得够近时,向本机引擎要这一次的盘面(此地看去,每两分钟一格,见 engine/py/sky_events.py 的 eclipse_track),
//   日食 = 在太阳那里换上一块日面:月亮按真实大小比例咬进去,食既时露出日冕,天跟着暗;
//   月食 = 月亮前面罩上地影:半影微暗,本影暗红。
// 两者都按盘面真实尺寸 × 天文馆画日月的放大倍数,所以食分、食既长短、从哪边咬进去都对得上。
// 平面与沉浸同用;不在食里时什么都不画,每帧只比一次时刻。
import { matchLocalComputeRoute } from '../../utils/localCompute';

const DEG = Math.PI / 180;
const NEAR_NEW = 2.6;        // 日月相距不到这么多度才去问(此地视差最多 1°,食限约 1.6°)
const NEAR_FULL = 2.8;       // 月亮离地影中心不到这么多度才去问
const ASK_STILL_DAYS = 0.15; // 快放时一帧跨过好几个钟头:不问,等慢下来
const KEEP_DAYS = 1.2;       // 问过的一次,前后这么多天内不再问
const MEMO = 6;
const QUAD = 5.2;            // 日面贴片半宽 = 几个日面半径(留给日冕)
const SHADE_LIFT = 0.985;    // 地影贴片在月亮前面一点点

const SHADER = 'questEclipse';
const VERT = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
varying vec2 vP;
void main(void){
	vP = uv;
	gl_Position = projection * view * world * vec4(position, 1.0);
}`;
// vP:贴片上的位置,向东 x、向北 y,以太阳(月亮)半径为 1。other = 月心(影心)的位置,rad = x 月半径 / 本影半径,y 半影半径
const FRAG_SUN = `precision highp float;
varying vec2 vP;
uniform vec2 other;
uniform vec2 rad;
uniform float corona;
uniform float px;
float edge(float d){ return clamp(0.5 - d / px, 0.0, 1.0); }
void main(void){
	float r = length(vP);
	vec2 m = vP - other;
	float rm = length(m);
	float moon = edge(rm - rad.x);
	float mu = sqrt(max(0.0, 1.0 - r * r));
	vec3 disc = mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.95, 0.78), 0.35 + 0.65 * mu);
	float sun = edge(r - 1.0) * (1.0 - moon);
	float a = atan(vP.y, vP.x);
	float rays = 0.72 + 0.16 * sin(a * 2.0 + 0.6) + 0.10 * sin(a * 7.0 + 1.7) + 0.06 * sin(a * 17.0) + 0.04 * sin(a * 31.0 + 0.9);
	float fade = clamp((${QUAD.toFixed(1)} - r) / 2.2, 0.0, 1.0);
	float glow = corona * rays * fade * (0.95 * exp(-(r - 1.0) * 1.9) + 0.16 * exp(-(r - 1.0) * 0.55)) * step(1.0, r + 0.08);
	float haze = (1.0 - corona) * 0.42 * fade * exp(-max(0.0, r - 1.0) * 1.7);
	vec3 light = vec3(0.93, 0.96, 1.0) * glow * (1.0 - moon) + vec3(1.0, 0.82, 0.5) * haze * (1.0 - edge(r - 1.0));   // 眩光在大气里,月亮挡不住它
	float rim = corona * moon * clamp(1.0 - abs(rm - rad.x) / (px * 2.0 + 0.012), 0.0, 1.0) * clamp(1.25 - r, 0.0, 1.0);
	vec3 rgb = light * (1.0 - sun) + disc * sun + vec3(1.0, 0.36, 0.42) * rim;
	float body = max(sun, moon * edge(r - 1.0));
	body = max(body, moon * corona);
	gl_FragColor = vec4(rgb, clamp(body, 0.0, 1.0));
}`;
const FRAG_MOON = `precision highp float;
varying vec2 vP;
uniform vec2 other;
uniform vec2 rad;
uniform float corona;
uniform float px;
void main(void){
	float r = length(vP);
	float d = length(vP - other);
	float inside = clamp(0.5 - (r - 1.0) / px, 0.0, 1.0);
	float pen = clamp((rad.y - d) / max(rad.y - rad.x, 1e-3), 0.0, 1.0);
	float umb = smoothstep(0.05, -0.05, d - rad.x);
	float deep = clamp(1.0 - d / rad.x, 0.0, 1.0);
	vec3 red = mix(vec3(0.62, 0.26, 0.13), vec3(0.26, 0.07, 0.04), deep);
	red = mix(red, vec3(0.03, 0.03, 0.04), 0.82 * (1.0 - corona));
	float a = inside * mix(0.42 * pen * pen, 0.88, umb);
	gl_FragColor = vec4(red * umb * a, a);
}`;

export function askEclipse(params, route = matchLocalComputeRoute){
	return Promise.resolve().then(()=>{
		const handler = route('/sky/eclipse');
		return handler ? handler(params) : null;
	});
}

// 盘面单子里 jd 那一刻的一行(线性插值);不在单子的时段内返回 null
export function trackAt(track, jd){
	if(!track || !Array.isArray(track.rows)){ return null; }
	const u = (jd - track.start) / track.step;
	const last = track.rows.length - 1;
	if(!(u >= 0 && u <= last)){ return null; }
	const i = Math.min(last - 1, Math.floor(u));
	const f = u - i;
	return track.rows[i].map((v, k)=>v + (track.rows[i + 1][k] - v) * f);
}

// 太阳被遮住的面积比例(两圆相交);r = 日面半径,m = 月面半径,d = 圆心距
export function covered(r, m, d){
	if(d >= r + m){ return 0; }
	if(d <= Math.abs(r - m)){ return m >= r ? 1 : (m * m) / (r * r); }
	const a = Math.acos((d * d + r * r - m * m) / (2 * d * r));
	const b = Math.acos((d * d + m * m - r * r) / (2 * d * m));
	return (r * r * (a - Math.sin(a) * Math.cos(a)) + m * m * (b - Math.sin(b) * Math.cos(b))) / (Math.PI * r * r);
}

const SKIES = ['day', 'civilTwilight', 'nauticalTwilight', 'astronomicalTwilight', 'night'];
// 遮到这个份上,天该有多暗(只会比原来更暗):食既 = 日落后大半个钟头那样,差一点点食既 = 刚日落
export function skyUnder(mode, cover){
	const dark = cover >= 1 ? 2 : (cover > 0.94 ? 1 : 0);
	const now = SKIES.indexOf(mode);
	return now < 0 ? mode : SKIES[Math.max(now, dark)];
}

// inst:天文馆组件实例(每帧现取它的渲染器);sky:天空几何(见 planetariumSky);返回 { dispose, state }
export function installEclipseView(B, inst, sky, { ask = askEclipse } = {}){
	const rendererOf = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const first = rendererOf();
	const scene = first && first.scene;
	if(!B || !scene || !B.ShaderMaterial || !B.Effect || !B.Mesh || !scene.onBeforeRenderObservable){
		return null;
	}
	const memo = [];             // 问过的:{ around, place, track }
	let asking = false;
	let shown = null;            // 正画着的:{ kind, r, body, hidden: [[网格, 哪一项, 原值]], quad, sig }
	let lastJd = null;
	let state = null;
	let paints = 0;
	let dim = null;              // 食得深时天跟着暗:{ r, cover, own }(own = 渲染器自己原来挂着的那个取法,没有 = 用类上的)
	const placeOf = (f)=>`${Number(f.obs.lat).toFixed(2)},${Number(f.obs.lon).toFixed(2)}`;

	const quadOf = (kind)=>{
		const name = `${SHADER}${kind === 'solar' ? 'Sun' : 'Moon'}`;
		B.Effect.ShadersStore[`${name}VertexShader`] = VERT;
		B.Effect.ShadersStore[`${name}FragmentShader`] = kind === 'solar' ? FRAG_SUN : FRAG_MOON;
		const mat = new B.ShaderMaterial(`${name}-mat`, scene, name, {
			attributes: ['position', 'uv'],
			uniforms: ['world', 'view', 'projection', 'other', 'rad', 'corona', 'px'],
			needAlphaBlending: true,
		});
		mat.backFaceCulling = false;
		mat.disableDepthWrite = true;
		mat.alphaMode = B.Constants && B.Constants.ALPHA_PREMULTIPLIED !== undefined ? B.Constants.ALPHA_PREMULTIPLIED : 7;
		const mesh = new B.Mesh(`quest-eclipse-${kind}`, scene);
		const h = kind === 'solar' ? QUAD : 1.06;
		const data = new B.VertexData();
		data.positions = new Array(12).fill(0);
		data.indices = [0, 1, 2, 0, 2, 3];
		data.uvs = [-h, -h, h, -h, h, h, -h, h];
		data.applyToMesh(mesh, true);
		mesh.material = mat;
		mesh.isPickable = false;
		mesh.alwaysSelectAsActiveMesh = true;
		mesh.renderingGroupId = 1;   // 与日月的光晕同一批(在地平线那圈景物之前)
		mesh.metadata = { questEclipse: kind };
		return { mesh, mat, half: h };
	};

	// 收起不动显隐开关:宿主每帧按地平线改它,指认星体也认它。名牌用透明度(沉浸里名牌合并着画,只照抄它的透明度)
	const hide = (out, mesh)=>{
		const key = mesh.metadata && mesh.metadata.labelKind ? 'visibility' : 'layerMask';
		if(mesh[key]){ out.push([mesh, key, mesh[key]]); mesh[key] = 0; }
	};
	// 按太阳高度取天色的就这一处,宿主重投影时也问它:改在这里,两边不会一个调亮一个调暗来回重画
	const undim = ()=>{
		if(!dim){ return; }
		const { r, own } = dim;
		dim = null;
		if(own){ r.skyModeFromSunAlt = own; }else{ delete r.skyModeFromSunAlt; }
	};
	const drop = ()=>{
		undim();
		if(!shown){ return; }
		const was = shown;
		shown = null;
		state = null;
		was.r._questEclipseCover = 0;      // 从外面看时下面那句不管天色,这里先放开
		was.hidden.forEach(([m, key, v])=>{ if(!(m.isDisposed && m.isDisposed())){ m[key] = v; } });
		try{ was.quad.mesh.dispose(); was.quad.mat.dispose(); }catch(e){ /* 已随场景释放 */ }
		light(was.r, 0);
	};
	const light = (r, cover)=>{
		if(!r || r.viewMode === 'orbit' || typeof r.updateSky !== 'function' || !r.lastData || !r.bodyMeshes){ return; }
		const sun = r.bodyMeshes.Sun;
		const body = sun && sun.metadata && sun.metadata.body;
		const alt = body ? Number(body.altitudeAppa) : NaN;
		if(dim && (dim.r !== r || !cover)){ undim(); }
		if(cover && !dim){
			const raw = r.skyModeFromSunAlt;
			dim = { r, cover, own: Object.prototype.hasOwnProperty.call(r, 'skyModeFromSunAlt') ? raw : null };
			r.skyModeFromSunAlt = (a)=>skyUnder(raw.call(r, a), dim ? dim.cover : 0);
		}
		if(dim){ dim.cover = cover; }
		r._questEclipseCover = cover;       // 写实天幕(realSky)按它连续地变暗
		const want = Number.isFinite(alt) ? r.skyModeFromSunAlt(alt) : null;
		if(want && want !== r._lastSyncedSkyMode){
			r.lastData.sky = { ...(r.lastData.sky || {}), mode: want };
			r.updateSky(r.lastData);
			paints += 1;
		}
	};
	// 两次重投影之间天是整个转的(挂着日月的那层在转):要取转过之后的位置。引擎一帧里只算一次世界矩阵,这时拿到的还是上一帧的,从最外层起重算
	const placeNow = (node)=>{
		const up = [];
		for(let n = node; n; n = n.parent){ up.push(n); }
		up.reverse().forEach((n)=>n.computeWorldMatrix(true));
		return node.getAbsolutePosition();
	};
	const childrenOf = (r, id)=>{
		const body = r.bodyMeshes[id];
		const list = body && body.parent && typeof body.parent.getChildMeshes === 'function' ? body.parent.getChildMeshes(true) : [];
		return list.filter((m)=>m === body || m.name === `body-halo-${id}` || (id === 'Moon' && m.name === 'moon-phase-disc')
			|| (m.metadata && m.metadata.labelKind === 'body' && m.metadata.bodyMesh === body && id === 'Moon'));
	};

	const angle = (a, b)=>{
		const la = Math.hypot(a.x, a.y, a.z);
		const lb = Math.hypot(b.x, b.y, b.z);
		return la && lb ? Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb)))) / DEG : 180;
	};
	const find = (f, r)=>{
		const place = placeOf(f);
		const hit = memo.find((m)=>m.place === place && Math.abs(m.around - f.jd) < KEEP_DAYS);
		if(hit){ return hit.track; }
		const still = lastJd !== null && Math.abs(f.jd - lastJd) < ASK_STILL_DAYS;
		const sun = r.bodyMeshes.Sun;
		const moon = r.bodyMeshes.Moon;
		if(asking || !still || !sun || !moon){ return null; }
		const gap = angle(sun.position, moon.position);
		if(gap > NEAR_NEW && gap < 180 - NEAR_FULL){ return null; }
		asking = true;
		ask({ jd: f.jd, lat: Number(f.obs.lat), lon: Number(f.obs.lon) }).then((t)=>t, ()=>null).then((track)=>{
			asking = false;
			memo.unshift({ place, around: track && Number.isFinite(track.around) ? track.around : f.jd, track });   // 没算出来的也记着,不反复问
			memo.length = Math.min(memo.length, MEMO);
		});
		return null;
	};

	const tick = ()=>{
		const r = rendererOf();
		const f = r && r.scene === scene && r.bodyMeshes ? sky.frame() : null;
		if(!f){
			if(shown){ drop(); }
			return;
		}
		const track = find(f, r);
		lastJd = f.jd;
		const row = trackAt(track, f.jd);
		const solar = !!track && track.kind === 'solar';
		const body = row ? r.bodyMeshes[solar ? 'Sun' : 'Moon'] : null;
		const reach = row ? (solar ? row[2] + row[3] : row[2] + row[4]) : 0;
		if(!row || !body || !body.isEnabled() || Math.hypot(row[0], row[1]) > reach * (solar ? 1.12 : 1)){
			drop();
			return;
		}
		if(shown && (shown.kind !== track.kind || shown.r !== r || shown.body !== body)){ drop(); }
		if(!shown){
			const hidden = [];
			// 日食:太阳的球与光晕、月亮整个(连名牌)由日面代替;月食:月亮照旧,只罩一层影子
			if(solar){ [...childrenOf(r, 'Sun'), ...childrenOf(r, 'Moon')].forEach((m)=>hide(hidden, m)); }
			shown = { kind: track.kind, r, body, hidden, quad: quadOf(track.kind), sig: '' };
		}
		const at0 = body.position;
		const sig = `${f.jd}|${at0.x}|${at0.y}|${at0.z}|${body.scaling.x}`;   // 转角只随时刻变,两样都没动就不用重摆
		if(sig === shown.sig){ return; }
		shown.sig = sig;
		const p = placeNow(body);
		// 日面上的东与北:从太阳(月亮)那里往东、往北各挪一点投影出来(随地点与时刻转,咬进去的方向才对)
		const eq = sky.angles(p, f);
		const at = eq && sky.project({ ra: eq.ra, decl: eq.decl, ofDate: true }, f, 1);
		const north = eq && sky.project({ ra: eq.ra, decl: eq.decl + 0.2, ofDate: true }, f, 1);
		const east = eq && sky.project({ ra: eq.ra + 0.2 / Math.max(0.02, Math.cos(eq.decl * DEG)), decl: eq.decl, ofDate: true }, f, 1);
		if(!at || !north || !east){ drop(); return; }
		const unit = (a, b)=>{ const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z; const n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n]; };
		const N = unit(north, at);
		const E = unit(east, at);
		const R = body.getBoundingInfo().boundingBox.extendSize.x * body.scaling.x;   // 天文馆把它画多大(「真实大小」时缩过)
		const k = solar ? 1 : SHADE_LIFT;
		const lift = solar ? 1 : 1 - R / Math.hypot(p.x, p.y, p.z);   // 影子罩在球面朝人的那一侧
		const c = [p.x * lift * k, p.y * lift * k, p.z * lift * k];
		const h = shown.quad.half * R * lift * k * (solar ? 1 : 1.04);   // 影子比月面大一丝,边上不漏亮点
		const pos = [];
		[[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([e, n])=>{ for(let i = 0; i < 3; i += 1){ pos.push(c[i] + (E[i] * e + N[i] * n) * h); } });
		shown.quad.mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos, false, false);
		const unitR = row[2];
		const dist = Math.hypot(row[0], row[1]);
		const cover = solar ? covered(row[2], row[3], dist) : 0;
		const { mat } = shown.quad;
		mat.setVector2('other', new B.Vector2(row[0] / unitR, row[1] / unitR));
		mat.setVector2('rad', new B.Vector2(row[3] / unitR, (solar ? row[3] : row[4]) / unitR));
		// 日食:日冕只在食既前后露出来;月食:整个进了本影才显出暗红(偏食时影子看着就是黑的)
		const full = solar ? Math.max(0, Math.min(1, (cover - 0.985) / 0.015)) : Math.max(0, Math.min(1, (row[3] + row[2] - dist) / (2 * row[2]) - 0.35) / 0.65);
		mat.setFloat('corona', full * full * (3 - 2 * full));
		mat.setFloat('px', 0.018);
		state = { kind: track.kind, cover, mag: (row[2] + row[3] - dist) / (2 * row[2]), total: dist <= row[3] - row[2] };
		if(solar){ light(r, cover); }
	};
	const obs = scene.onBeforeRenderObservable.add(tick);
	return {
		get state(){ return state; },
		// 日面(地影)离它该在的地方差多少度、天色一共重画过几回:只有离屏模拟头显读
		check(){
			const pos = shown && shown.quad.mesh.getVerticesData(B.VertexBuffer.PositionKind);
			const mid = pos && { x: pos[0] + pos[6], y: pos[1] + pos[7], z: pos[2] + pos[8] };
			return { paints, gap: mid ? angle(mid, placeNow(shown.body)) : null };
		},
		dispose(){
			scene.onBeforeRenderObservable.remove(obs);
			drop();
		},
	};
}
