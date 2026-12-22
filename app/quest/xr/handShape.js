// 手的样子(两种引擎共用):头显只给二十五个关节的位置,这里把它们连成一只圆润的手 —— 每节指骨一截两头圆的胶囊,
// 指根之间、掌骨之间再搭几截填出掌面。深蓝半透明,看得见手后面的星;迎着视线的边上一圈暖金的轮廓光,捏合时亮一些。
// 一只手一次画完:胶囊的几何固定,两端跟着关节走(着色器里一张骨头端点表)。先只写一遍深度再上色:胶囊叠在一起的地方不会花。
const F = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const J = (f, k)=>`${F[f]}-${k}`;
export const JOINTS = ['wrist', ...['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'].map((k)=>J(0, k)),
	...[1, 2, 3, 4].flatMap((f)=>['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((k)=>J(f, k)))];
const at = (n)=>JOINTS.indexOf(n);
// 各关节处多粗(米)
const THICK = [0.0195, 0.0150, 0.0125, 0.0100, 0.0070, ...[0, 1, 2, 3].flatMap((i)=>[0.0125, 0.0112, 0.0088, 0.0076, 0.0056].map((v)=>v * [1, 1.03, 0.97, 0.86][i]))];
const bones = [];
const bone = (a, b, ka = 1, kb = 1)=>bones.push([at(a), at(b), THICK[at(a)] * ka, THICK[at(b)] * kb]);
bone('wrist', J(0, 'metacarpal'), 0.9, 1);
[0, 1, 2, 3, 4].forEach((f)=>{
	const line = f === 0 ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'] : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
	for(let i = 1; i < line.length; i += 1){ bone(J(f, line[i - 1]), J(f, line[i])); }
	if(f > 0){ bone('wrist', J(f, 'metacarpal'), 0.95, 1.05); }
});
// 掌面:相邻两根掌骨之间斜着搭
[[1, 2], [2, 3], [3, 4]].forEach(([a, b])=>{
	bone(J(a, 'phalanx-proximal'), J(b, 'phalanx-proximal'), 0.92, 0.92);
	bone(J(a, 'metacarpal'), J(b, 'phalanx-proximal'), 1, 0.95);
	bone(J(b, 'metacarpal'), J(a, 'phalanx-proximal'), 1, 0.95);
	bone(J(a, 'metacarpal'), J(b, 'metacarpal'), 1.05, 1.05);
});
bone(J(0, 'metacarpal'), J(1, 'metacarpal'), 1, 1);
bone(J(0, 'phalanx-proximal'), J(1, 'metacarpal'), 0.8, 0.95);
bone(J(0, 'metacarpal'), J(1, 'phalanx-proximal'), 0.95, 0.75);
export const BONES = bones;

// 胶囊的几何:顶点 = (单位球面方向, 第几截骨头 + 哪一头)
export function handArrays(seg = 10, cap = 4){
	const positions = [];
	const which = [];        // 骨头序号、哪一头
	const indices = [];
	bones.forEach((_, n)=>{
		const base = positions.length / 3;
		const rows = [];
		for(let i = 0; i <= cap; i += 1){ rows.push([-Math.PI / 2 + Math.PI / 2 * i / cap, 0]); }
		for(let i = 0; i <= cap; i += 1){ rows.push([Math.PI / 2 * i / cap, 1]); }
		rows.forEach(([a, end])=>{
			for(let k = 0; k < seg; k += 1){
				const t = 2 * Math.PI * k / seg;
				positions.push(Math.cos(a) * Math.cos(t), Math.cos(a) * Math.sin(t), Math.sin(a));
				which.push(n, end);
			}
		});
		for(let i = 0; i < rows.length - 1; i += 1){
			for(let k = 0; k < seg; k += 1){
				const p = base + i * seg + k;
				const q = base + i * seg + ((k + 1) % seg);
				indices.push(p, p + seg, q, q, p + seg, q + seg);
			}
		}
	});
	return { positions, which, indices };
}

const N = JOINTS.length;
// WORLD / VIEW_PROJ / EYE 由各引擎换成自己的名字
export const handVert = ({ world, viewProjection, position, which, varying = 'varying', attribute = 'attribute', head = '' })=>`${head}
${attribute} vec3 ${position};
${attribute} vec2 ${which};
uniform mat4 ${world};
${viewProjection.map((m)=>`uniform mat4 ${m};`).join('\n')}
uniform vec4 joints[${N}];
uniform vec4 bones[${bones.length}];
${varying} vec3 vN;
${varying} vec3 vP;
${varying} float vTip;
void main(){
	vec4 b = bones[int(${which}.x + 0.5)];
	vec3 a0 = joints[int(b.x + 0.5)].xyz;
	vec3 a1 = joints[int(b.y + 0.5)].xyz;
	vec3 ax = a1 - a0;
	float l = length(ax);
	ax = l > 1e-5 ? ax / l : vec3(0.0, 0.0, 1.0);
	vec3 u = abs(ax.y) < 0.9 ? normalize(cross(vec3(0.0, 1.0, 0.0), ax)) : normalize(cross(vec3(1.0, 0.0, 0.0), ax));
	vec3 v = cross(ax, u);
	vec3 n = u * ${position}.x + v * ${position}.y + ax * ${position}.z;
	vec3 p = mix(a0, a1, ${which}.y) + n * mix(b.z, b.w, ${which}.y);
	vec4 w = ${world} * vec4(p, 1.0);
	vN = mat3(${world}) * n;
	vP = w.xyz;
	vTip = mix(joints[int(b.x + 0.5)].w, joints[int(b.y + 0.5)].w, ${which}.y);
	gl_Position = ${viewProjection.join(' * ')} * w;
}`;
export const handFrag = ({ varying = 'varying', eye, head = '' })=>`${head}
${varying} vec3 vN;
${varying} vec3 vP;
${varying} float vTip;
uniform vec3 ${eye};
uniform vec2 glow;       // 捏得多紧、整只手显多少
void main(){
	float f = 1.0 - abs(dot(normalize(vN), normalize(${eye} - vP)));
	float rim = pow(f, 2.6);
	vec3 deep = vec3(0.050, 0.068, 0.110);
	vec3 gold = mix(vec3(0.92, 0.74, 0.44), vec3(1.0, 0.90, 0.66), glow.x);
	vec3 c = deep + gold * (rim * (0.85 + 0.5 * glow.x) + vTip * (0.10 + 0.55 * glow.x) * (1.0 - f));
	float a = clamp(0.46 + rim * 0.5 + vTip * 0.18, 0.0, 0.96) * glow.y;
	gl_FragColor = vec4(c, a);
}`;
export const BONE_ROWS = bones.map((b)=>[b[0], b[1], b[2], b[3]]);
// 指尖亮一点(拇指、食指捏合处)
export const TIPS = JOINTS.map((n)=>(/^(thumb|index-finger)-tip$/.test(n) ? 1 : (/tip$/.test(n) ? 0.35 : 0)));

const HEAD = 'precision highp float;';
const smooth = (a, b, x)=>{ const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 关节位置(次序同 JOINTS,x/y/z 各一)→ 着色器要的数组 + 捏得多紧
export function handPose(points, out = new Float32Array(N * 4)){
	for(let i = 0; i < N; i += 1){
		out[i * 4] = points[i * 3];
		out[i * 4 + 1] = points[i * 3 + 1];
		out[i * 4 + 2] = points[i * 3 + 2];
		out[i * 4 + 3] = TIPS[i];
	}
	const t = at(J(0, 'tip')) * 3;
	const f = at(J(1, 'tip')) * 3;
	const gap = Math.hypot(points[t] - points[f], points[t + 1] - points[f + 1], points[t + 2] - points[f + 2]);
	return { joints: out, pinch: 1 - smooth(0.014, 0.055, gap) };
}

// 天文馆(Babylon):挂在 ui 下(人本地坐标,米)。hands(h) = 引擎的那只手(取关节网格的位置)
export function babylonHands(B, scene, ui, { hands, group = 4 }){
	B.Effect.ShadersStore.questHandVertexShader = handVert({ world: 'world', viewProjection: ['viewProjection'], position: 'position', which: 'uv', head: HEAD });
	B.Effect.ShadersStore.questHandFragmentShader = handFrag({ eye: 'eyeAt', head: HEAD });
	const { positions, which, indices } = handArrays();
	const made = {};
	const make = (h)=>{
		const mat = new B.ShaderMaterial(`quest-xr-hand-${h}-mat`, scene, 'questHand', { attributes: ['position', 'uv'], uniforms: ['world', 'viewProjection', 'joints', 'bones', 'eyeAt', 'glow'], needAlphaBlending: true });
		mat.backFaceCulling = false;
		mat.needDepthPrePass = true;       // 先写一遍深度:叠在一起的几截胶囊只留最外面那层
		mat.setArray4('bones', BONE_ROWS.flat());
		mat.onBindObservable.add(()=>{ const c = scene.activeCamera; if(c && c.globalPosition){ mat.getEffect().setVector3('eyeAt', c.globalPosition); } });
		const mesh = new B.Mesh(`quest-xr-hand-${h}`, scene);
		const d = new B.VertexData();
		d.positions = positions;
		d.uvs = which;
		d.indices = indices;
		d.applyToMesh(mesh, false);
		mesh.material = mat;
		mesh.parent = ui;
		mesh.isPickable = false;
		mesh.alwaysSelectAsActiveMesh = true;
		mesh.renderingGroupId = group;
		mesh.alphaIndex = 1e6;             // 手伸到面板前面:画在面板之上
		mesh.metadata = { questXR: true };
		mesh.setEnabled(false);
		return { mesh, mat, points: new Float32Array(N * 3), joints: new Float32Array(N * 4), pinch: 0 };
	};
	return {
		tick(dt){
			['left', 'right'].forEach((h)=>{
				const hand = hands(h);
				let ok = !!(hand && hand.getJointMesh);
				const g = made[h] || (ok ? (made[h] = make(h)) : null);
				if(!g){ return; }
				for(let i = 0; ok && i < N; i += 1){
					const m = hand.getJointMesh(JOINTS[i]);
					if(!m || !m.isVisible){ ok = false; break; }
					m.layerMask = 0;       // 引擎自己的关节点不画
					g.points[i * 3] = m.position.x;
					g.points[i * 3 + 1] = m.position.y;
					g.points[i * 3 + 2] = m.position.z;
				}
				if(g.mesh.isEnabled() !== ok){ g.mesh.setEnabled(ok); }
				if(!ok){ return; }
				const { joints, pinch } = handPose(g.points, g.joints);
				g.pinch += (pinch - g.pinch) * (1 - Math.exp(-(dt || 0.014) * 18));
				g.mat.setArray4('joints', Array.from(joints));
				g.mat.setVector2('glow', new B.Vector2(g.pinch, 1));
			});
		},
		check: ()=>Object.fromEntries(Object.keys(made).map((h)=>[h, { on: made[h].mesh.isEnabled(), pinch: +made[h].pinch.toFixed(2) }])),
		dispose(){ Object.values(made).forEach((g)=>{ g.mesh.dispose(); g.mat.dispose(); }); },
	};
}

// 3D 星盘、主限法天球(three):挂在引擎给的那只手下
export function threeHands(THREE){
	if(!THREE.RawShaderMaterial || !THREE.Float32BufferAttribute){ return null; }
	const { positions, which, indices } = handArrays();
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geo.setAttribute('uv', new THREE.Float32BufferAttribute(which, 2));
	geo.setIndex(indices);
	const vertexShader = handVert({ world: 'modelMatrix', viewProjection: ['projectionMatrix', 'viewMatrix'], position: 'position', which: 'uv', head: HEAD });
	const fragmentShader = handFrag({ eye: 'cameraPosition', head: HEAD });
	const made = new Map();
	return {
		update(hand){
			const list = hand && hand.joints;
			if(!list){ return; }
			let g = made.get(hand);
			if(!g){
				const uniforms = { joints: { value: Array.from({ length: N }, ()=>new THREE.Vector4()) }, bones: { value: BONE_ROWS.map((b)=>new THREE.Vector4(...b)) }, glow: { value: new THREE.Vector2(0, 1) } };
				const base = { vertexShader, fragmentShader, uniforms, side: THREE.DoubleSide };
				const depth = new THREE.Mesh(geo, new THREE.RawShaderMaterial({ ...base, colorWrite: false }));
				const skin = new THREE.Mesh(geo, new THREE.RawShaderMaterial({ ...base, transparent: true, depthWrite: false }));
				[depth, skin].forEach((m, i)=>{ m.renderOrder = 10002 + i; m.frustumCulled = false; hand.add(m); });
				depth.material.transparent = true;       // 与面板同在透明那一批里排,按 renderOrder 画在它后面
				g = { depth, skin, uniforms, points: new Float32Array(N * 3), joints: new Float32Array(N * 4), pinch: 0 };
				made.set(hand, g);
			}
			let ok = true;
			for(let i = 0; i < N; i += 1){
				const j = list[JOINTS[i]];
				if(!j || !j.visible){ ok = false; break; }      // 这一帧没追到
				g.points[i * 3] = j.position.x;
				g.points[i * 3 + 1] = j.position.y;
				g.points[i * 3 + 2] = j.position.z;
			}
			g.depth.visible = ok;
			g.skin.visible = ok;
			if(!ok){ return; }
			const { joints, pinch } = handPose(g.points, g.joints);
			g.pinch += (pinch - g.pinch) * 0.25;
			g.uniforms.joints.value.forEach((v, i)=>v.set(joints[i * 4], joints[i * 4 + 1], joints[i * 4 + 2], joints[i * 4 + 3]));
			g.uniforms.glow.value.set(g.pinch, 1);
		},
		dispose(){
			made.forEach((g, hand)=>{ [g.depth, g.skin].forEach((m)=>{ hand.remove(m); m.material.dispose(); }); });
			made.clear();
			geo.dispose();
		},
	};
}
