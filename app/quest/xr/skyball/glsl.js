// 浑天仪(立体)· 着色器共用的一段。颜色一律直接写屏幕上的颜色(不过色彩管理),混合按「已乘透明度」。
// 注释里别写英文分号:有的引擎按它断句(shaderComments.test.js 看着)。
import * as THREE from 'three';
import { FRAMES } from './frames';

// u_look = (桌面一像素合多少弧度, 球心处 = 1 / 从外面看 = 0, 一弧度几个像素, 一像素合多少弧度的字)
export const HEAD = `precision highp float;
precision highp int;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform mat3 u_frames[${FRAMES}];
uniform vec4 u_look;
uniform float u_flat;
vec3 worldOf(vec3 p){ return (modelMatrix * vec4(p, 1.0)).xyz; }
vec4 clipOf(vec3 w){ return projectionMatrix * viewMatrix * vec4(w, 1.0); }
// 近侧 1、远侧 0。从外面看:朝着眼睛的半边算近侧。站在球心:地平以上算近侧,以下淡下去。换中心看的平盘不分正反(u_flat)
float sideOf(vec3 p, vec3 w){
	if(u_flat > 0.5){ return 1.0; }
	vec3 n = normalize(mat3(modelMatrix) * p);
	float seen = smoothstep(-0.03, 0.03, dot(n, normalize(cameraPosition - w)));
	float up = mix(0.30, 1.0, smoothstep(-0.02, 0.01, normalize(p).y));
	return mix(seen, up, u_look.y);
}`;

export const TAIL = `precision highp float;
out vec4 o;`;

/** 一份材质。order 由网格的 renderOrder 定;transparent 一律开着,免得 three 自己分两拨画 */
export function paint(vertexShader, fragmentShader, uniforms, extra = {}){
	return new THREE.RawShaderMaterial({
		glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, transparent: true, depthTest: true, depthWrite: false,
		blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
		...extra,
	});
}

export function meshOf(geometry, material, order){
	const m = new THREE.Mesh(geometry, material);
	m.frustumCulled = false;
	m.renderOrder = order;
	m.matrixAutoUpdate = false;       // 都贴着整座仪器,自己不动
	return m;
}

// 先后:天幕 → 玻璃球 → 带与地面 → 铜件 → 地球 → 线 → 星 → 相位 → 记号 → 星体 → 光晕 → 字
export const ORDER = { sky: -60, glass: -50, ground: -45, band: -40, brass: -30, earth: -28, line: -20, star: -18, live: -16, mark: -14, bead: -12, gem: -11, halo: -10, word: -5 };
