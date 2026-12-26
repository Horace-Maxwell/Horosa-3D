// 手在沉浸画面里的样子与声光反馈里要画的(计时与形状见 xrFx.js):关节点、捏合闪光、指尖星尘、摘下来的小球。
// 哪样建不出来就没有那样,不影响别的。
import * as THREE from 'three';
import { createFlash, createDust, drawGlow, drawRing } from '../xrFx';
import { paintedTexture } from './planes';

// 手势追踪时的手:每个关节一个小亮点(不联网、不需要灯光;放下手柄改用手时看得见自己的手)。
// 一只手 25 个点合成一次绘制(每点一个网格的话两手两眼每帧一百次,占 3D 星盘绘制的四成)。
const HAND_JOINTS = 25;
export function handDots(){
	const geo = new THREE.SphereGeometry(1, 10, 8);
	// 手伸到面板前面时关节点要画在面板之上(面板关了深度测试、排在后画)
	const mat = new THREE.MeshBasicMaterial({ color: 0xefe4d2, transparent: true, opacity: 0.7, depthTest: false });
	const made = new Map();   // 手 → 这只手的点
	let m = null;
	let k = null;
	return {
		update(hand){
			const joints = hand && hand.joints;
			if(!joints){
				return;
			}
			let dots = made.get(hand);
			if(!dots){
				dots = new THREE.InstancedMesh(geo, mat, HAND_JOINTS);
				dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
				dots.renderOrder = 10002;
				dots.frustumCulled = false;   // 点随手走,包围球按第一帧算会误剔
				hand.add(dots);
				made.set(hand, dots);
				m = m || new THREE.Matrix4();
				k = k || new THREE.Vector3();
			}
			let n = 0;
			for(const name in joints){
				const j = joints[name];
				if(!j || !j.visible || n >= HAND_JOINTS){
					continue;   // 这一帧没追到的关节不画
				}
				const r = Number(j.jointRadius) > 0 ? j.jointRadius : 0.008;
				dots.setMatrixAt(n, m.copy(j.matrix).scale(k.setScalar(Math.max(0.0035, r * 0.75))));
				n += 1;
			}
			dots.count = n;
			dots.instanceMatrix.needsUpdate = true;
		},
		check: ()=>null,
		dispose(){
			made.forEach((dots, hand)=>{
				hand.remove(dots);
				dots.dispose();
			});
			made.clear();
			geo.dispose();
			mat.dispose();
		},
	};
}

const FX_GOLD = { r: 1, g: 0.82, b: 0.5 };
const TIP = 'index-finger-tip';
const THUMB = 'thumb-tip';
const ORB_CORE = [1, 0xf0 / 255, 0xc8 / 255];
const ORB_GLOW = [1, 0xcc / 255, 0x80 / 255];

// 手上的小球多大:越亮的星越大(星等 0 = 1.25 倍,8 等 = 最小)
export function orbScale(mag){
	const m = mag === null || mag === undefined || mag === '' ? NaN : Number(mag);
	return Number.isFinite(m) ? Math.max(0.6, Math.min(1.5, 1.25 - m * 0.1)) : 1;
}

export function handFx(overlay){
	const made = [];
	const tmp = new THREE.Vector3();
	const tmp2 = new THREE.Vector3();
	const at = { x: 0, y: 0, z: 0 };
	const jointPos = (hand, name, out)=>{
		const j = hand && hand.joints && hand.joints[name];
		if(!j || j.visible === false || typeof j.getWorldPosition !== 'function'){
			return null;
		}
		return j.getWorldPosition(out);
	};
	// —— 捏合闪光:每只手一枚,捏下去在拇指与食指尖中间亮一下 ——
	let ringTex = null;
	const flashes = [0, 1].map(()=>{
		if(!ringTex){ ringTex = paintedTexture(128, drawRing); }
		if(!ringTex || !THREE.AdditiveBlending){
			return null;
		}
		const m = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.028), new THREE.MeshBasicMaterial({
			map: ringTex, color: 0xffd58a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
		}));
		m.renderOrder = 10003;
		m.visible = false;
		m.frustumCulled = false;
		overlay.add(m);
		made.push(m);
		return { mesh: m, anim: createFlash() };
	});
	// —— 指尖星尘:每只手一个点云 ——
	const glowTex = THREE.Points && THREE.BufferAttribute ? paintedTexture(64, drawGlow) : null;
	const dusts = [0, 1].map(()=>{
		if(!glowTex){
			return null;
		}
		const pool = createDust();
		const geo = new THREE.BufferGeometry();
		const posAttr = new THREE.BufferAttribute(pool.pos, 3);
		const colArr = new Float32Array(pool.cap * 3);
		const colAttr = new THREE.BufferAttribute(colArr, 3);
		geo.setAttribute('position', posAttr);
		geo.setAttribute('color', colAttr);
		const pts = new THREE.Points(geo, new THREE.PointsMaterial({
			size: 0.007, map: glowTex, vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
		}));
		pts.renderOrder = 10003;
		pts.frustumCulled = false;
		pts.visible = false;
		overlay.add(pts);
		made.push(pts);
		return { pool, pts, posAttr, colAttr, colArr };
	});
	const orbs = {};
	const paint = (o, tint)=>{
		// 芯子往白里提三成(还认得出是什么颜色的星)、光晕照星的颜色;颜色是屏幕上看到的那种数
		const core = tint ? tint.map((x)=>x + (1 - x) * 0.35) : ORB_CORE;
		o.core.material.color.setRGB(core[0], core[1], core[2], THREE.SRGBColorSpace);
		o.shown = core;
		if(o.glow){ const g = tint || ORB_GLOW; o.glow.material.color.setRGB(g[0], g[1], g[2], THREE.SRGBColorSpace); }
	};
	const makeOrb = ()=>{
		if(!THREE.SphereGeometry || !THREE.Sprite || !THREE.SpriteMaterial){
			return null;
		}
		try{
			const core = new THREE.Mesh(new THREE.SphereGeometry(0.013, 32, 24), new THREE.MeshBasicMaterial({ transparent: true, opacity: 1, depthTest: false, depthWrite: false }));
			core.renderOrder = 10004;
			core.frustumCulled = false;
			const glow = glowTex ? new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending })) : null;
			if(glow){
				glow.renderOrder = 10003;
				glow.frustumCulled = false;
				overlay.add(glow);
				made.push(glow);
			}
			overlay.add(core);
			made.push(core);
			return { core, glow, tint: undefined, k: 1, shown: null };
		}catch(e){
			return null;   // 没有小球:摘星照样打开信息卡
		}
	};
	return {
		// 第 i 只手捏下去
		flash(i, hand){
			const f = flashes[i];
			const a = jointPos(hand, TIP, tmp);
			const b = a ? jointPos(hand, THUMB, tmp2) : null;
			if(!f || !a){
				return;
			}
			if(b){ a.add(b).multiplyScalar(0.5); }
			f.mesh.position.copy(a);
			f.anim.start();
		},
		// 每帧:hands = 两只手的 three 手部对象;head = 头位
		step(dt, hands, head){
			for(let i = 0; i < flashes.length; i += 1){
				const f = flashes[i];
				if(!f){ continue; }
				const s = f.anim.step(dt);
				f.mesh.visible = s.on;
				if(s.on){
					f.mesh.scale.setScalar(s.scale);
					f.mesh.material.opacity = s.alpha;
					f.mesh.lookAt(head.x, head.y, head.z);
				}
			}
			for(let i = 0; i < dusts.length; i += 1){
				const d = dusts[i];
				if(!d){ continue; }
				const tip = jointPos(hands[i], TIP, tmp);
				if(tip){ at.x = tip.x; at.y = tip.y; at.z = tip.z; }
				const alive = d.pool.step(dt, tip ? at : null);
				d.pts.visible = alive;
				if(alive){
					for(let k = 0; k < d.pool.cap; k += 1){
						const l = d.pool.life[k];
						d.colArr[k * 3] = FX_GOLD.r * l;   // 叠加混合:颜色越暗越透明
						d.colArr[k * 3 + 1] = FX_GOLD.g * l;
						d.colArr[k * 3 + 2] = FX_GOLD.b * l;
					}
					d.posAttr.needsUpdate = true;
					d.colAttr.needsUpdate = true;
				}
			}
		},
		// 拇指尖与食指尖的中点(世界坐标);没追踪到返回 null
		pinchPoint(hand){
			const a = jointPos(hand, TIP, tmp);
			if(!a){
				return null;
			}
			const b = jointPos(hand, THUMB, tmp2);
			if(b){ a.add(b).multiplyScalar(0.5); }
			return { x: a.x, y: a.y, z: a.z };
		},
		// 摘下来的星的小球(第 i 只手):pos = 世界坐标(null = 收起);tint = 这颗星的颜色 [r,g,b](缺省暖白),mag = 星等(越亮越大)
		orb(i, pos, alpha = 1, tint = null, mag = null){
			let o = orbs[i];
			if(o === undefined && !pos){
				return;   // 还没建过、也不用显示:等真要显示时再建
			}
			if(o === undefined){
				o = makeOrb();
				orbs[i] = o;
			}
			if(!o){
				return;
			}
			const on = !!pos && alpha > 0.01;
			o.core.visible = on;
			if(o.glow){ o.glow.visible = on; }
			if(!on){
				return;
			}
			if(o.tint !== tint){ o.tint = tint; paint(o, tint); }
			o.k = orbScale(mag);
			o.core.position.set(pos.x, pos.y, pos.z);
			o.core.scale.setScalar(o.k);
			o.core.material.opacity = alpha;
			if(o.glow){
				o.glow.position.set(pos.x, pos.y, pos.z);
				o.glow.scale.set(0.12 * o.k, 0.12 * o.k, 1);
				o.glow.material.opacity = 0.85 * alpha;
			}
		},
		// 测试探针用:正亮着的小球(颜色、半径)
		orbInfo(){
			return Object.keys(orbs).filter((i)=>orbs[i] && orbs[i].core.visible).map((i)=>({
				name: `quest-xr-orb-${i}`, slot: Number(i), color: orbs[i].shown.map((x)=>+x.toFixed(2)), radius: +(0.013 * orbs[i].k).toFixed(4),
			}));
		},
		dispose(){
			// Sprite 的几何是所有 Sprite 共用的一份(星盘的文字标签也用):不释放
			made.forEach((m)=>{ if(m.parent){ m.parent.remove(m); } if(m.geometry && !m.isSprite){ m.geometry.dispose(); } if(m.material){ m.material.dispose(); } });
			[ringTex, glowTex].forEach((t)=>{ if(t){ t.dispose(); } });
			made.length = 0;
		},
	};
}
