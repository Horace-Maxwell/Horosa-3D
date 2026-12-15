// 沉浸里播放天文馆:天空每帧都动,整套重投影只隔一阵做一次。
//
// 天文馆播放时每帧把每颗星、每条线、每个名牌按新时刻重投影一遍,图层开满要十几毫秒,比头显一帧的时间还长(掉到 60 帧以下)。
// 但两次之间星空只是整体绕天轴转:同一个旋转对所有「随天转」的东西都成立。所以:
//   - 隔一阵照旧整套重投影一次(大气折射、行星自己的移动、升落显隐都在这一步更新),花得越多隔得越久;
//   - 其余各帧只算「上次重投影 → 现在」差的那个旋转,设在随天转的图层节点上(每帧一个矩阵)。
// 时刻每帧都取准的,天空转得比隔帧重投影更匀。两次之间只差折射与月亮自行的变化(3600 倍时贴着地平处不到半度、月亮约 0.15°),下一次补上。
//
// 天文馆代码不动:盖住渲染器实例上的 updateProjectedTime,只在播放那一下(playing 里)走旋转;别处调它(暂停、单步、改图层)照旧整套做。
// 随天转的 = 天文馆登记过重投影的网格与线、跟随它们的光晕名牌、星点云。一个图层里两种都有的(地平圈与黄道同在一层),
// 把随天转的挪到该层下面的一个子节点;图层开关照旧由该层管。
import { buildSkyFrame, createSkyFrame } from '../../components/planetarium/planetariumProjection';
import { shadowMethods } from './xrSupport';

export const TURN_FREE_MS = 2;        // 一次重投影不超过这么久:每帧照做,不必省
export const TURN_SHARE = 16;         // 隔多久 = 花费 × 这个倍数(约占 6% 的时间)
export const TURN_MIN_MS = 60;
export const TURN_MAX_MS = 300;
// 两次重投影之间天上最多过这么久(日):平面上可以用「一天 / 一月 每秒」播着进来,那时日月行星自己走得快,不能只跟着天转
export const TURN_MAX_DAYS = 0.025;
// 天文馆每帧把全部网格过一遍、藏起落到地平以下的名牌(星官开着时占主线程约 15%):沉浸里每隔这么久做一次,网格增减过当拍就做
export const LABEL_CHECK_MS = 100;

export function turnInterval(cost){
	if(!(cost > TURN_FREE_MS)){
		return 0;
	}
	return Math.min(TURN_MAX_MS, Math.max(TURN_MIN_MS, cost * TURN_SHARE));
}

// 两个时刻的「天球 → 场景」矩阵(行主序、列向量)之差:now · baseᵀ
export function turnBetween(now, base, out = new Float64Array(9)){
	for(let r = 0; r < 3; r += 1){
		for(let c = 0; c < 3; c += 1){
			out[r * 3 + c] = now[r * 3] * base[c * 3] + now[r * 3 + 1] * base[c * 3 + 1] + now[r * 3 + 2] * base[c * 3 + 2];
		}
	}
	return out;
}

const isOurs = (m)=>!!(m && m.metadata && (m.metadata.questSkyLine || m.metadata.questLabelBundle || m.metadata.questXR));
const jdOf = (t)=>(t ? (t.jdn || (typeof t.calcJdn === 'function' ? t.calcJdn() : NaN)) : NaN);

// 返回 { sync(), playing(fn), dispose(), turning };装不上返回 null。
// 要在合并连线 / 名牌(skyLines、labelBundle)之前装好、每帧先 sync():它们按父节点合并,先分好随天转的与固定的,合出来的网格才各归各转
export function installSkyTurn(B, renderer, { clock = null } = {}){
	if(!B || !renderer || typeof renderer.updateProjectedTime !== 'function' || !B.TransformNode || !B.Quaternion){
		return null;
	}
	const now = clock || (()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()));
	const nodes = new Set();     // 要转的节点
	const splits = new Map();    // 图层 → 从它拆出来的子节点
	const frame = createSkyFrame();
	const base = new Float64Array(9);
	const diff = new Float64Array(9);
	const mat = new B.Matrix();
	const quat = new B.Quaternion(0, 0, 0, 1);
	let baseOk = false;
	let baseJd = NaN;
	let inPlay = false;
	let turned = false;
	let cost = 0;
	let lastFull = -Infinity;
	let seen = '';
	let lastMs = 0;
	let stale = false;      // 图层刚变过:新建的网格按此刻投影、不按上次的基准,尽快整套补一次

	const registered = ()=>{
		const set = new Set();
		[renderer.projectableMeshes, renderer.projectableLines, renderer.followMeshes].forEach((list)=>{
			(list || []).forEach((it)=>{ if(it && it.mesh){ set.add(it.mesh); } });
		});
		if(renderer.starMesh){ set.add(renderer.starMesh); }
		return set;
	};
	const identity = ()=>{
		if(!turned){
			return;
		}
		turned = false;
		nodes.forEach((n)=>{ if(n.rotationQuaternion && !(n.isDisposed && n.isDisposed())){ n.rotationQuaternion.copyFromFloats(0, 0, 0, 1); n.computeWorldMatrix(true); } });
	};
	const plainNode = (n)=>{
		const q = n.rotationQuaternion;
		const r = n.rotation;
		const p = n.position;
		return (!q || (q.x === 0 && q.y === 0 && q.z === 0)) && (!r || (r.x === 0 && r.y === 0 && r.z === 0)) && (!p || (p.x === 0 && p.y === 0 && p.z === 0));
	};
	// 哪些节点随天转:网格增减过(开图层、换盘重建)才重新分一遍
	const scan = ()=>{
		const scene = renderer.scene;
		const all = (scene && scene.meshes) || [];
		const newest = all.length ? all[all.length - 1] : null;   // 换盘重建时个数可能一样:再认最新那个网格
		const key = [
			all.length, newest ? newest.uniqueId : 0, (renderer.projectableMeshes || []).length, (renderer.projectableLines || []).length,
			(renderer.groups || []).length, renderer.starMesh ? renderer.starMesh.uniqueId : 0,
		].join(':');
		if(key === seen){
			return;
		}
		const wasTurned = turned;
		stale = seen !== '';
		seen = key;
		identity();
		nodes.clear();
		splits.forEach((n, g)=>{ if((g.isDisposed && g.isDisposed()) || (n.isDisposed && n.isDisposed())){ splits.delete(g); } });
		const reg = registered();
		const byParent = new Map();
		reg.forEach((m)=>{
			const p = m.parent;
			if(!p || reg.has(p) || (m.isDisposed && m.isDisposed())){
				return;
			}
			if(!byParent.has(p)){ byParent.set(p, []); }
			byParent.get(p).push(m);
		});
		const splitNodes = new Set(splits.values());
		byParent.forEach((mine, p)=>{
			if(splitNodes.has(p)){
				nodes.add(p);
				return;
			}
			if(!plainNode(p)){
				return;   // 节点自己带变换(今天没有这样的图层):不碰,等下一次重投影
			}
			const kids = p.getChildren ? p.getChildren(undefined, true) : [];
			const fixed = kids.filter((k)=>!reg.has(k) && !isOurs(k) && !splitNodes.has(k));
			if(!fixed.length && !splits.has(p)){
				nodes.add(p);
				return;
			}
			let n = splits.get(p);
			if(!n){
				// 名字以原图层名开头:天文馆按父节点名字的开头判断这个网格归哪个图层开关管
				n = new B.TransformNode(`${p.name}-quest-sky-turn`, scene);
				n.parent = p;
				splits.set(p, n);
			}
			mine.forEach((m)=>{ m.parent = n; });
			nodes.add(n);
		});
		nodes.forEach((n)=>{
			n.rotationQuaternion = wasTurned ? quat.clone() : new B.Quaternion(0, 0, 0, 1);   // 播放途中重分:接着转在原处,不闪回上次重投影
			n.computeWorldMatrix(true);
		});
		turned = wasTurned;
	};

	// 朝着人的名牌(公告板):Babylon 缺省只认父节点的平移与缩放,位置不随父节点转;打开它自带的这一项才转
	const billWas = B.TransformNode.BillboardUseParentOrientation;
	B.TransformNode.BillboardUseParentOrientation = true;

	const orig = renderer.updateProjectedTime;
	const full = (...args)=>{
		scan();
		identity();
		const t0 = now();
		const out = orig.apply(renderer, args);
		const t1 = now();
		const dt = Math.max(0, t1 - t0);
		cost = cost > 0 ? cost * 0.6 + dt * 0.4 : dt;
		lastFull = t1;
		stale = false;
		const f = renderer._skyFrame;
		baseOk = !!(f && f.ok && renderer._readoutObserver);
		if(baseOk){ base.set(f.m); }
		baseJd = jdOf(args[0]);
		lastMs = out;
		return out;
	};
	const turn = (time)=>{
		const jd = jdOf(time);
		if(!(Math.abs(jd - baseJd) <= TURN_MAX_DAYS)){
			return false;
		}
		const f = buildSkyFrame(frame, jd, renderer._readoutObserver, false, renderer._precessionMatrix);
		if(!f.ok){
			return false;
		}
		const d = turnBetween(f.m, base, diff);
		// Babylon 的矩阵按行向量用:转置着填
		B.Matrix.FromValuesToRef(d[0], d[3], d[6], 0, d[1], d[4], d[7], 0, d[2], d[5], d[8], 0, 0, 0, 0, 1, mat);
		B.Quaternion.FromRotationMatrixToRef(mat, quat);
		// 当场算好节点的矩阵:名牌「没动过就不重算」的判断(meshCandidates)看的是父节点矩阵变没变
		nodes.forEach((n)=>{ if(n.rotationQuaternion){ n.rotationQuaternion.copyFrom(quat); n.computeWorldMatrix(true); } });
		turned = true;
		// 「点空处读天区」按这一刻读
		if(typeof renderer.setReadoutContext === 'function'){ renderer.setReadoutContext(jd, null); }
		return true;
	};
	const labels = renderer.applyLabelVisibility;
	let labelAt = -Infinity;
	let labelMeshes = -1;
	const restore = shadowMethods(renderer, {
		...(typeof labels === 'function' ? {
			applyLabelVisibility(...args){
				const t = now();
				const n = renderer.scene && renderer.scene.meshes ? renderer.scene.meshes.length : 0;
				if(n === labelMeshes && t - labelAt < LABEL_CHECK_MS){
					return undefined;
				}
				labelAt = t;
				labelMeshes = n;
				return labels.apply(renderer, args);
			},
		} : {}),
		updateProjectedTime(...args){
			if(inPlay){
				scan();
				if(baseOk && now() - lastFull < (stale ? Math.min(TURN_MIN_MS, turnInterval(cost)) : turnInterval(cost)) && turn(args[0])){
					return lastMs;
				}
			}
			return full(...args);
		},
	});

	scan();
	return {
		sync: scan,
		get turning(){ return turned; },
		get cost(){ return cost; },
		get nodes(){ return nodes; },
		// 播放的那一下在这里面跑
		playing(fn){
			inPlay = true;
			try{ return fn(); }finally{ inPlay = false; }
		},
		dispose(){
			restore();
			identity();
			nodes.forEach((n)=>{ if(!(n.isDisposed && n.isDisposed())){ n.rotationQuaternion = null; } });
			splits.forEach((n, g)=>{
				if(n.isDisposed && n.isDisposed()){
					return;
				}
				(n.getChildren ? n.getChildren(undefined, true) : []).slice().forEach((k)=>{ k.parent = g; });
				n.dispose();
			});
			splits.clear();
			nodes.clear();
			B.TransformNode.BillboardUseParentOrientation = billWas;
		},
	};
}
