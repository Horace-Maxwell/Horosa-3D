// 浑天仪(立体)· 球心的小地球:真实海岸线、昼夜渐变、大气的一圈亮边。海岸线画在一张贴图上(红 = 陆地、绿 = 海岸),
// 转动与昼夜全在着色器里算。站在球心时人就在它里面:改放一颗小的在脚前下方,自己所在的地方在最上面。
import * as THREE from 'three';
import { HEAD, TAIL, paint, meshOf, ORDER } from './glsl';
import { rgb, toObject, FRAME } from './frames';

export const SIZE = 0.2;                                   // 半径占天球的几成(桌面版同)
export const SMALL = 0.05, FEET = [0, -0.285, 0];           // 站在球心时:多大、放哪
const W = 2048, H = 1024;

const VS = `${HEAD}
layout(location=0) in vec3 position;
uniform vec4 u_place;
uniform vec3 u_sun;
out vec3 v_land, v_eye, v_n;
out float v_lit;
void main(){
	vec3 w = worldOf(u_place.xyz + position * u_place.w);
	v_land = transpose(u_frames[${FRAME.land}]) * position;
	v_n = normalize(mat3(modelMatrix) * position);
	v_eye = cameraPosition - w;
	v_lit = dot(position, u_sun);
	gl_Position = clipOf(w);
}`;
const FS = `${TAIL}
uniform sampler2D u_map;
uniform vec3 u_ocean0, u_ocean1, u_land, u_coast, u_night, u_gold;
uniform vec4 u_sort;
in vec3 v_land, v_eye, v_n;
in float v_lit;
void main(){
	vec3 g = normalize(v_land), N = normalize(v_n), V = normalize(v_eye);
	float face = max(0.0, dot(N, V));
	vec2 uv = vec2(atan(g.y, g.x) / 6.28318530718 + 0.5, asin(clamp(g.z, -1.0, 1.0)) / 3.14159265359 + 0.5);
	// 东经与西经 180 度接头处横坐标跳一整圈,级别要按没跳的算,否则那里露出一条线
	vec2 dx = dFdx(uv), dy = dFdy(uv);
	dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
	vec2 m = u_sort.x > 0.5 ? textureGrad(u_map, uv, dx, dy).rg : vec2(0.0);
	vec3 L = normalize(vec3(-0.35, 0.85, 0.40));
	float key = 0.62 + 0.38 * max(0.0, dot(N, L));
	vec3 c = mix(u_ocean1, u_ocean0, pow(face, 0.8) * 0.75 + 0.25 * max(0.0, dot(N, L)));
	c += vec3(0.75, 0.88, 1.0) * pow(max(0.0, dot(reflect(-V, N), L)), 26.0) * 0.30 * (1.0 - m.r);
	c = mix(c, u_land * key, m.r);
	c = mix(c, u_coast, m.g * 0.75);
	// 桌面版从太阳高度 +6 到 -14 度一层层叠暗,这里连成一条渐变
	float dark = smoothstep(0.105, -0.242, v_lit);
	c = mix(c, u_night, dark * u_sort.y);
	c = mix(c, vec3(0.42, 0.66, 0.98), pow(1.0 - face, 3.2) * 0.55 * (1.0 - 0.75 * dark) * u_sort.z);
	c = mix(c, u_gold, smoothstep(0.24, 0.10, face) * 0.35);
	o = vec4(c, 1.0);
}`;

let shape = null;               // 轮廓只取一次、只画一次;换了显卡上下文只重传
function loadShape(){
	if(!shape){
		shape = import(/* webpackChunkName: "world-geo" */ '../../../components/acg/world.geo.json').then((m)=>drawLand(m.default || m)).catch((e)=>{ shape = null; throw e; });
	}
	return shape;
}
/** 陆地画成一张经纬展开的图:红 = 陆地,绿 = 海岸线 */
export function drawLand(geo){
	const c = document.createElement('canvas');
	c.width = W; c.height = H;
	const g = c.getContext('2d');
	if(!g){ return null; }
	g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
	const trace = ()=>{
		g.beginPath();
		geo.features.forEach((f)=>{
			const q = f.geometry;
			(q.type === 'Polygon' ? [q.coordinates] : q.coordinates).forEach((poly)=>{ poly[0].forEach(([x, y], i)=>{ const u = (x + 180) / 360 * W, v = (90 - y) / 180 * H; if(i){ g.lineTo(u, v); } else { g.moveTo(u, v); } }); g.closePath(); });
		});
	};
	// 先描边、后填陆地:轮廓是一国一圈,国界那一段会被两边的陆地盖掉,只剩海岸
	trace(); g.strokeStyle = '#0e0'; g.lineWidth = 3.4; g.lineJoin = 'round'; g.stroke();
	g.fillStyle = '#f00'; g.fill(); g.strokeStyle = '#f00'; g.lineWidth = 0.8; g.stroke();
	return c;
}

export class EarthBall{
	constructor(shared, renderer){
		const v = (x)=>({ value: x });
		this.renderer = renderer;
		this.blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.blank.needsUpdate = true;
		this.u = { ...shared, u_place: v(new THREE.Vector4(0, 0, 0, SIZE)), u_sun: v(new THREE.Vector3(0, 1, 0)), u_map: v(this.blank), u_sort: v(new THREE.Vector4(0, 0.75, 1, 0)), u_ocean0: v(new THREE.Color()), u_ocean1: v(new THREE.Color()), u_land: v(new THREE.Color()), u_coast: v(new THREE.Color()), u_night: v(new THREE.Color()), u_gold: v(new THREE.Color()) };
		this.geometry = new THREE.SphereGeometry(1, 72, 48);
		this.material = paint(VS, FS, this.u, { depthWrite: true, blending: THREE.NoBlending });
		this.mesh = meshOf(this.geometry, this.material, ORDER.earth);
		this.alive = true;
	}

	load(){
		if(this.asked){ return this.asked; }
		this.asked = loadShape().then((canvas)=>{
			if(!this.alive || !canvas || this.map){ return; }
			const t = new THREE.CanvasTexture(canvas);
			t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
			this.map = t; this.u.u_map.value = t; this.u.u_sort.value.x = 1;
		}).catch(()=>{ this.asked = null; });
		return this.asked;
	}

	color(pal){
		[['u_ocean0', pal.ocean0], ['u_ocean1', pal.ocean1], ['u_land', pal.land], ['u_coast', pal.coast], ['u_night', pal.dark ? '#030714' : '#3c4a66'], ['u_gold', pal.gold]].forEach(([k, c])=>this.u[k].value.fromArray(rgb(c)));
		this.u.u_sort.value.y = pal.dark ? 0.74 : 0.52;
		this.u.u_sort.value.z = pal.dark ? 1 : 0.5;
	}

	place(inside){ const p = this.u.u_place.value; if(inside){ p.set(FEET[0], FEET[1], FEET[2], SMALL); } else { p.set(0, 0, 0, SIZE); } return p; }

	sun(b){ if(b){ this.u.u_sun.value.fromArray(toObject(b.hor)); } }

	dispose(){ this.alive = false; this.geometry.dispose(); this.material.dispose(); this.blank.dispose(); if(this.map){ this.map.dispose(); } }
}
