// 太阳系模型:悬在人面前的一套真行星,和天文馆走同一个时钟 —— 播放、拨时间,它跟着转。
//   all   —— 八大行星与冥王星。真按比例的话外圈在院子外面、内圈挤成一点,距离压缩过(次序与各自的方向不变);
//   inner —— 只看地球附近这一圈(到火星),距离按真实比例。从地球拉一条视线穿过选中的那颗,落到外圈的刻度环上:
//            那个光点就是它在天上的位置 —— 走着走着光点倒着退,就是逆行。
// 位置取公开的近似轨道根数(见 planets.js;模型上看不出差),个头统一放大(按真实比例谁也看不见)。
// 摆法:人本地坐标(米),y 向上。黄道面放平:模型的 x / z = 黄道的 x / y,从上往下看行星逆时针走(与真的一样)。
import { bodyAxes, helio, orbitPath, poleOf, eclToEq, PLANET_IDS } from './planets';
import { toDisplayScript } from '../../utils/scriptMode';
import { ballMaterial, bodyTexture, ringMaterial, ringPlane } from './skyBodies';

export const ORRERY_R = 0.60;       // 外沿半径(米)
const EDGE = 0.69;                  // 刻度环
const SUN_R = 0.026;
// 画多大(米,半径):次序按真实大小,差距压小
const SIZE = { Mercury: 0.0075, Venus: 0.0115, Earth: 0.0120, Mars: 0.0090, Jupiter: 0.0290, Saturn: 0.0240, Uranus: 0.0165, Neptune: 0.0160, Pluto: 0.0060 };
const ORBIT_RGB = { Mercury: [0.62, 0.58, 0.52], Venus: [0.92, 0.80, 0.52], Earth: [0.42, 0.68, 1.0], Mars: [1.0, 0.46, 0.28], Jupiter: [0.92, 0.74, 0.56], Saturn: [0.92, 0.80, 0.54], Uranus: [0.52, 0.84, 0.90], Neptune: [0.42, 0.56, 1.0], Pluto: [0.66, 0.58, 0.52] };
export const INNER = ['Mercury', 'Venus', 'Earth', 'Mars'];
const TRAIL = 90;                   // 视线落点留多少个旧点

// 离太阳 au 天文单位 → 模型里离中心多少米
export function spread(mode, au){
	return mode === 'inner' ? au / 1.72 * ORRERY_R : ORRERY_R * Math.pow(au / 31.5, 0.46);
}
// 黄道坐标(天文单位)→ 模型里的位置(米)
export function place(mode, p){
	const r = Math.hypot(p[0], p[1], p[2]) || 1e-9;
	const k = spread(mode, r) / r;
	return [p[0] * k, p[2] * k, p[1] * k];
}
// 从 a 出发朝 b 的方向(水平)打到半径 R 的圆上
export function castTo(a, b, R){
	const dx = b[0] - a[0];
	const dz = b[2] - a[2];
	const A = dx * dx + dz * dz;
	if(A < 1e-12){ return null; }
	const half = a[0] * dx + a[2] * dz;
	const t = (-half + Math.sqrt(Math.max(0, half * half - A * (a[0] * a[0] + a[2] * a[2] - R * R)))) / A;
	return [a[0] + dx * t, 0, a[2] + dz * t];
}

const LINE_VERT = `precision highp float;
attribute vec3 position;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec4 vC;
void main(){ vC = color; gl_Position = viewProjection * world * vec4(position, 1.0); }`;
const LINE_FRAG = `precision highp float;
varying vec4 vC;
uniform float gain;
void main(){ gl_FragColor = vec4(vC.rgb * gain, vC.a); }`;

// 一条折线 → 有粗细的细管(三棱):远近、两眼看着都是一根线,不闪
export function tube(pts, half, rgb, alpha, closed, out){
	const n = pts.length;
	const base = out.positions.length / 3;
	for(let i = 0; i < n; i += 1){
		const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
		const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
		const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const l = Math.hypot(t[0], t[1], t[2]) || 1;
		const u = Math.abs(t[1] / l) > 0.9 ? [1, 0, 0] : [0, 1, 0];
		const s = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
		const sl = Math.hypot(s[0], s[1], s[2]) || 1;
		const v = [(s[1] * t[2] - s[2] * t[1]) / (sl * l), (s[2] * t[0] - s[0] * t[2]) / (sl * l), (s[0] * t[1] - s[1] * t[0]) / (sl * l)];
		const al = typeof alpha === 'function' ? alpha(i / Math.max(1, n - 1)) : alpha;
		for(let k = 0; k < 3; k += 1){
			const c = Math.cos(k * 2.0944) * half;
			const d = Math.sin(k * 2.0944) * half;
			out.positions.push(pts[i][0] + s[0] / sl * c + v[0] * d, pts[i][1] + s[1] / sl * c + v[1] * d, pts[i][2] + s[2] / sl * c + v[2] * d);
			out.colors.push(rgb[0], rgb[1], rgb[2], al);
		}
		if(closed ? true : i < n - 1){
			const p = base + i * 3;
			const q = base + ((i + 1) % n) * 3;
			for(let k = 0; k < 3; k += 1){ const j = (k + 1) % 3; out.indices.push(p + k, q + k, p + j, p + j, q + k, q + j); }
		}
	}
	return out;
}

// parent = 人本地坐标的节点(米);plane(name, w, h, size, paint) = 建一块文字板;name(id) = 行星名;group = 渲染组
export function createOrrery(B, scene, parent, { plane, name, caption, group = 4, base = 'sky/' } = {}){
	B.Effect.ShadersStore.questWireVertexShader = LINE_VERT;
	B.Effect.ShadersStore.questWireFragmentShader = LINE_FRAG;
	const node = new B.TransformNode('quest-orrery', scene);
	node.parent = parent;
	node.setEnabled(false);
	const own = [];         // 随手收的材质 / 贴图
	const keep = (x)=>{ own.push(x); return x; };
	const wireMat = keep(new B.ShaderMaterial('quest-orrery-wire', scene, 'questWire', { attributes: ['position', 'color'], uniforms: ['world', 'viewProjection', 'gain'], needAlphaBlending: true }));
	wireMat.backFaceCulling = false;
	wireMat.disableDepthWrite = true;
	wireMat.setFloat('gain', 1);
	const mesh = (n, data, mat)=>{
		const m = new B.Mesh(n, scene);
		if(data){
			const d = new B.VertexData();
			d.positions = data.positions;
			d.indices = data.indices;
			if(data.colors){ d.colors = data.colors; }
			d.applyToMesh(m, true);
		}
		m.material = mat;
		m.parent = node;
		m.isPickable = false;
		m.alwaysSelectAsActiveMesh = true;
		m.renderingGroupId = group;
		m.metadata = { questXR: true, questOrrery: true };
		return m;
	};
	let mode = 'off';
	let shown = '';           // 轨道按哪种摆法、哪一年画的
	let wires = null;
	let beam = null;
	let target = 'Mars';
	let trail = [];
	let lastJd = null;
	let age = 0;
	const balls = {};
	const tags = {};
	const extra = [];
	const at = {};
	let note = null;
	let ring = null;
	const drop = (m)=>{ if(m && !m.isDisposed()){ m.dispose(false, false); } };

	const build = ()=>{
		const ids = ['Sun', ...PLANET_IDS, 'Moon'];
		ids.forEach((id)=>{
			const tex = keep(bodyTexture(B, scene, id, base));
			const mat = keep(ballMaterial(B, scene, `quest-orrery-${id}-mat`, tex));
			const r = id === 'Sun' ? SUN_R : (id === 'Moon' ? 0.0032 : SIZE[id]);
			const m = B.MeshBuilder.CreateSphere(`quest-orrery-${id}`, { diameter: r * 2, segments: id === 'Moon' ? 12 : 24 }, scene);
			m.material = mat;
			m.parent = node;
			m.isPickable = false;
			m.renderingGroupId = group;
			m.metadata = { questXR: true, questOrrery: true };
			balls[id] = { m, mat, r };
			if(id !== 'Moon' && plane){
				const t = plane(`quest-orrery-tag-${id}`, 320, 72, { width: 0.105, height: 0.0236 }, (g)=>{
					g.clearRect(0, 0, 320, 72);
					g.font = '600 44px "PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
					g.textAlign = 'center';
					g.textBaseline = 'middle';
					g.lineWidth = 7;
					g.strokeStyle = 'rgba(6, 8, 14, 0.8)';
					const word = toDisplayScript(name(id));
					g.strokeText(word, 160, 38);
					const c = id === 'Sun' ? [1, 0.86, 0.6] : ORBIT_RGB[id].map((v)=>0.45 + 0.55 * v);
					g.fillStyle = `rgb(${c.map((v)=>Math.round(v * 255)).join(',')})`;
					g.fillText(word, 160, 38);
				});
				if(t){ t.parent = node; t.isPickable = false; t.billboardMode = B.Mesh.BILLBOARDMODE_ALL; t.renderingGroupId = group; tags[id] = t; }
			}
		});
		// 太阳的光晕
		const halo = plane ? plane('quest-orrery-glow', 256, 256, { width: SUN_R * 7, height: SUN_R * 7 }, (g)=>{
			const c = g.createRadialGradient(128, 128, 14, 128, 128, 126);
			[[0, 0.95], [0.16, 0.62], [0.34, 0.26], [0.62, 0.07], [1, 0]].forEach(([at0, a])=>c.addColorStop(at0, `rgba(255, 190, 96, ${a})`));
			g.clearRect(0, 0, 256, 256);
			g.fillStyle = c;
			g.fillRect(0, 0, 256, 256);
		}) : null;
		if(halo){
			halo.parent = node;
			halo.isPickable = false;
			halo.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
			halo.renderingGroupId = group;
			halo.alphaIndex = -5;
			extra.push(halo);
		}
		const rm = keep(ringMaterial(B, scene, 'quest-orrery-ring-mat'));
		ring = { mat: rm, m: ringPlane(B, scene, 'quest-orrery-ring', SIZE.Saturn, rm) };
		ring.m.parent = balls.Saturn.m;
		ring.m.renderingGroupId = group;
		ring.m.metadata = { questXR: true, questOrrery: true };
		if(plane){
			note = plane('quest-orrery-note', 1100, 90, { width: 0.62, height: 0.0507 }, (g, text)=>{
				g.clearRect(0, 0, 1100, 90);
				g.font = '500 40px "PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
				g.textAlign = 'center';
				g.textBaseline = 'middle';
				g.lineWidth = 7;
				g.strokeStyle = 'rgba(6, 8, 14, 0.8)';
				const word = toDisplayScript(text || '');
				g.strokeText(word, 550, 46);
				g.fillStyle = '#e9dcc4';
				g.fillText(word, 550, 46);
			});
			if(note){ note.parent = node; note.isPickable = false; note.renderingGroupId = group; note.position.set(0, -0.085, -EDGE * 0.92); note.rotation.x = 0.5; }
		}
	};
	const drawWires = (jd)=>{
		drop(wires);
		const out = { positions: [], colors: [], indices: [] };
		(mode === 'inner' ? INNER : PLANET_IDS).forEach((id)=>tube(orbitPath(id, jd, 160).map((p)=>place(mode, p)), 0.00055, ORBIT_RGB[id], 0.55, true, out));
		// 刻度环:三十度一长、十度一短
		const circle = Array.from({ length: 144 }, (_, i)=>[Math.cos(i / 72 * Math.PI) * EDGE, 0, Math.sin(i / 72 * Math.PI) * EDGE]);
		tube(circle, 0.0006, [0.85, 0.67, 0.32], 0.55, true, out);
		for(let d = 0; d < 360; d += 10){
			const a = d * Math.PI / 180;
			const long = d % 30 === 0 ? 0.026 : 0.011;
			tube([[Math.cos(a) * EDGE, 0, Math.sin(a) * EDGE], [Math.cos(a) * (EDGE + long), 0, Math.sin(a) * (EDGE + long)]], 0.0006, [0.85, 0.67, 0.32], 0.7, false, out);
		}
		wires = mesh('quest-orrery-orbits', out, wireMat);
	};
	const drawBeam = ()=>{
		drop(beam);
		beam = null;
		if(mode !== 'inner' || !at.Earth || !at[target]){ return; }
		const end = castTo(at.Earth, at[target], EDGE);
		if(!end){ return; }
		const out = { positions: [], colors: [], indices: [] };
		tube([at.Earth, at[target], end], 0.0007, [1, 0.86, 0.5], 0.85, false, out);
		if(trail.length > 1){ tube(trail, 0.0016, [1, 0.72, 0.30], (t)=>0.05 + 0.85 * t * t, false, out); }
		const dot = (p, r)=>{ const a = [p[0], p[1] + r, p[2]]; const b = [p[0], p[1] - r, p[2]]; tube([a, p, b], r * 0.8, [1, 0.9, 0.6], 1, false, out); };
		dot(end, 0.006);
		beam = mesh('quest-orrery-beam', out, wireMat);
	};
	const v3 = (a)=>new B.Vector3(a[0], a[1], a[2]);

	return {
		node,
		get mode(){ return mode; },
		get target(){ return target; },
		set(next){
			const v = ['all', 'inner'].includes(next) ? next : 'off';
			if(v === mode){ return mode; }
			mode = v;
			shown = '';
			trail = [];
			lastJd = null;
			if(mode !== 'off' && !balls.Sun){ build(); }
			node.setEnabled(mode !== 'off');
			return mode;
		},
		// 视线看谁(内圈里除地球以外的)
		aim(id){ if(INNER.includes(id) && id !== 'Earth' && id !== target){ target = id; trail = []; lastJd = null; return true; } return false; },
		// 摆到人面前:head = 头的位置,yaw = 朝向(本地坐标)
		put(head, yaw){
			node.position.set(head.x + Math.sin(yaw) * 1.2, Math.max(0.6, head.y - 0.20), head.z + Math.cos(yaw) * 1.2);
			node.rotation.set(-0.46, yaw, 0);      // 远的那边抬高一点:坐着、站着都看得见整个面
		},
		repaint(){ Object.values(tags).forEach((t)=>t.metadata.repaint()); },
		// moonDir = 从地球看月亮的方向(J2000 黄道单位向量,没有 = 不画月亮)
		tick({ jd, moonDir = null, dt = 0.014, text = '' }){
			if(mode === 'off' || !Number.isFinite(jd)){ return; }
			const key = `${mode}|${Math.round(jd / 3652)}`;
			if(key !== shown){ shown = key; drawWires(jd); }
			age += dt;
			const ids = mode === 'inner' ? INNER : PLANET_IDS;
			node.computeWorldMatrix(true);
			const wm = node.getWorldMatrix();
			const world = (v)=>B.Vector3.TransformNormal(v3(v), wm).normalize();
			const local = (e)=>[e[0], e[2], e[1]];     // 黄道 → 模型
			const eq2 = (v)=>{ const c = 0.917482062, s = 0.397777156; return local([v[0], v[1] * c + v[2] * s, -v[1] * s + v[2] * c]); };   // J2000 赤道 → 模型
			const dress = (b, id, sunward, back)=>{
				const ax = bodyAxes(id, jd, back);
				if(ax){
					const rows = [ax.x, ax.y, ax.z].map(eq2);
					const m = new Float32Array(9);
					for(let c = 0; c < 3; c += 1){ for(let k = 0; k < 3; k += 1){ m[c * 3 + k] = rows[k][c]; } }
					b.mat.setMatrix3x3('toBody', m);
				}
				b.mat.setVector3('toSun', world(sunward));
				b.mat.setVector4('look', id === 'Sun' ? new B.Vector4(2.6, 0, 0, 1) : new B.Vector4(1.5, 0.6, 0.035, 0));
			};
			dress(balls.Sun, 'Sun', [0, 1, 0]);
			balls.Sun.m.setEnabled(true);
			if(tags.Sun){ tags.Sun.position.set(0, SUN_R + 0.018, 0); }
			PLANET_IDS.forEach((id)=>{
				const b = balls[id];
				const on = ids.includes(id);
				if(b.m.isEnabled(false) !== on){ b.m.setEnabled(on); }
				if(tags[id] && tags[id].isEnabled(false) !== on){ tags[id].setEnabled(on); }
				if(!on){ return; }
				const p = at[id] = place(mode, helio(id, jd));
				b.m.position.set(p[0], p[1], p[2]);
				dress(b, id, [-p[0], -p[1], -p[2]]);
				if(tags[id]){ tags[id].position.set(p[0], p[1] + b.r * (id === 'Saturn' ? 1.3 : 1) + 0.016, p[2]); }
				if(id === 'Saturn'){
					const pole = poleOf('Saturn');
					const ax = bodyAxes('Saturn', jd);
					ring.mat.setVector3('axisX', v3(eq2(ax.x)));
					ring.mat.setVector3('axisY', v3(eq2(ax.y)));
					const l = Math.hypot(p[0], p[1], p[2]) || 1;
					ring.mat.setVector3('toSun', new B.Vector3(-p[0] / l, -p[1] / l, -p[2] / l));
					ring.mat.setVector2('look', new B.Vector2(1.2, 1));
					const w = world(eq2(pole));
					b.mat.setVector4('ring', new B.Vector4(w.x, w.y, w.z, 1));
				}
			});
			// 月亮绕着地球(离多远是示意的,方向是真的)
			const moonOn = !!(moonDir && at.Earth);
			if(balls.Moon.m.isEnabled(false) !== moonOn){ balls.Moon.m.setEnabled(moonOn); }
			if(moonOn){
				const d = local(moonDir);
				const e = at.Earth;
				const q = [e[0] + d[0] * 0.027, e[1] + d[1] * 0.027, e[2] + d[2] * 0.027];
				balls.Moon.m.position.set(q[0], q[1], q[2]);
				dress(balls.Moon, 'Moon', [-q[0], -q[1], -q[2]], eclToEq([-moonDir[0], -moonDir[1], -moonDir[2]]));
			}
			if(lastJd === null || Math.abs(jd - lastJd) > 0.2){
				// 视线的落点:往前走就记一串,跳得太远从头记
				if(mode === 'inner' && at.Earth && at[target]){
					if(trail.length && Math.abs(jd - lastJd) > 25){ trail = []; }
					const end = castTo(at.Earth, at[target], EDGE + 0.004);
					if(end){ trail.push(end); if(trail.length > TRAIL){ trail.shift(); } }
				}
				lastJd = jd;
				drawBeam();
			}else if(!beam && mode === 'inner'){ drawBeam(); }
			if(note && note.metadata.text !== text){ note.metadata.text = text; note.metadata.repaint(text); }
		},
		check: ()=>({ mode, target, earth: at.Earth || null, target3: at[target] || null, trail: trail.length, drawn: !!(wires && !wires.isDisposed()) }),
		dispose(){
			[wires, beam, ring && ring.m, ...Object.values(balls).map((b)=>b.m), ...Object.values(tags), ...extra, note].forEach((m)=>{ if(m && !m.isDisposed()){ m.dispose(false, /tag|note|glow/.test(m.name)); } });
			own.forEach((x)=>{ try{ x.dispose(); }catch(e){ /* 已随场景释放 */ } });
			node.dispose();
		},
	};
}
