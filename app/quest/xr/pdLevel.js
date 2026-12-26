// 主限法天球的三种看法(桌面版的「视角」):天球仪 = 捧在面前,天北极朝上;观测者 = 从北边略往下看,面朝正南、东在左、天顶朝上;
// 球心 = 站在球里,天顶在头顶、一进来面朝正东。桌面版靠相机的 up 扶正,头显的相机跟着头走,这里改转天球自己那一组(engine.root):
// 名牌、弧、指向、放大镜、锁定读的都是它底下的世界矩阵,转了它就一起对上。
// 换看法与换盘当场摆好;走进面前的球里要转很大一截,先暗一下再换,不让整片天从身边扫过去。
import { L } from '../questI18n';
import { zenithOf, eastPointOf, northPointOf, unitOf } from '../../components/astro3d/pdSphereMath';
import { QI, qmul, qyaw } from './vecMath';

export const VIEW_OBSERVER = 'observer';
// 观测者从多高往下看(桌面版相机仰角 20°):球心比眼睛低这么多
const OBSERVER_DIST = 1.25;
const OBSERVER_DROP = OBSERVER_DIST * Math.tan(20 * Math.PI / 180);
export const PD_VIEWS = {
	inside: { mode: 'inside', label: ()=>L('站在球心', 'Stand inside') },
	orb: { mode: 'orb', label: ()=>L('捧在面前', 'Globe in front') },
	[VIEW_OBSERVER]: { mode: 'orb', dist: OBSERVER_DIST, drop: OBSERVER_DROP, label: ()=>L('观测者', 'Observer') },
};
const TOLD = {
	inside: ()=>L('站在球心:面前是正东,头顶是天顶', 'Inside the sphere: east is ahead, the zenith is overhead'),
	orb: ()=>L('天球仪:从外面看,天北极朝上', 'Celestial globe: seen from outside, north celestial pole up'),
	[VIEW_OBSERVER]: ()=>L('观测者:面朝正南看,东在左,天顶朝上', 'Observer: facing south, east on the left, zenith up'),
};

// 旋转矩阵的三行(正交、右手)→ 四元数
function quatOf(a, b, c){
	const t = a.x + b.y + c.z;
	let q;
	if(t > 0){ const s = Math.sqrt(t + 1) * 2; q = { x: (c.y - b.z) / s, y: (a.z - c.x) / s, z: (b.x - a.y) / s, w: s / 4 }; }
	else if(a.x > b.y && a.x > c.z){ const s = Math.sqrt(1 + a.x - b.y - c.z) * 2; q = { x: s / 4, y: (a.y + b.x) / s, z: (a.z + c.x) / s, w: (c.y - b.z) / s }; }
	else if(b.y > c.z){ const s = Math.sqrt(1 + b.y - a.x - c.z) * 2; q = { x: (a.y + b.x) / s, y: s / 4, z: (b.z + c.y) / s, w: (a.z - c.x) / s }; }
	else{ const s = Math.sqrt(1 + c.z - a.x - b.y) * 2; q = { x: (a.z + c.x) / s, y: (b.z + c.y) / s, z: s / 4, w: (b.x - a.y) / s }; }
	return q;
}
const neg = (v)=>({ x: -v.x, y: -v.y, z: -v.z });

// 这种看法下天球该怎么转(天球自己的坐标:天北极 = +Y)。会话那边:正前方 −Z,面前的球 +Z 那一面朝着人
export function levelQuat(frame, view){
	const north = view !== 'orb' && frame ? northPointOf(frame) : null;
	if(!north){ return QI; }
	const z = zenithOf(frame), e = eastPointOf(frame), up = unitOf(z.ra, z.decl), east = unitOf(e.ra, e.decl);
	return view === VIEW_OBSERVER ? quatOf(neg(east), up, north) : quatOf(neg(north), up, neg(east));
}

// engine:天球引擎。每帧(摆好之后)与开场各问一次 step;没变就什么也不做
export function createPdLevel(engine){
	const { root, scene } = engine, was = root.quaternion.clone();
	const told = new Set();
	let svc = null;
	let owed = '';           // 换看法时面板开着(观测者只有面板上有),提示板在它后面看不见:记着,收起面板再说
	let at = null;           // 已经摆成的:{ view, armc, phi }
	const apply = (view, frame, armc, phi)=>{
		const q = levelQuat(frame, view);
		root.quaternion.set(q.x, q.y, q.z, q.w);
		scene.quaternion.copy(svc && svc.state && svc.state.q ? svc.state.q : scene.quaternion);
		root.updateWorldMatrix(true, true);      // 这一帧后面的牌、名牌、锁定马上要读
		at = { view, armc, phi };
	};
	return {
		get view(){ return at ? at.view : ''; },
		start(services){ svc = services || null; if(svc && svc.state && svc.state.view){ this.step(svc.state.view, null); } },
		step(view, gaze){
			if(owed && !(svc && svc.panelOpen && svc.panelOpen())){ this.say(owed); }
			const frame = (engine.res && engine.res.frame) || null, armc = frame ? Number(frame.armc) : NaN, phi = frame ? Number(frame.phi) : NaN;
			if(!view || (at && at.view === view && Object.is(at.armc, armc) && Object.is(at.phi, phi))){ return; }
			const st = svc && svc.state, walked = !!(at && at.view !== view && st && st.blend && st.q);
			if(walked && at.view === VIEW_OBSERVER){
				st.q = qmul(st.q, qyaw(Math.PI / 2));      // 两种都是天顶朝上,只差绕竖直轴四分之一圈:补给朝向,看着一点没动
			}else if(walked){
				if(svc.dip && !svc.dip()){ return; }        // 正暗下去:还照原来的样子,下一帧再问
				if(gaze){ st.q = qyaw(Math.atan2(-gaze.x, -gaze.z)); }      // 暗着换:正东摆到他正看着的那边
			}
			apply(view, frame, armc, phi);
		},
		// 换了看法:说一句是怎么看的,一种只说一回
		say(view){
			owed = '';
			if(!svc || !svc.say || !TOLD[view] || told.has(view)){ return; }
			if(svc.panelOpen && svc.panelOpen()){ owed = view; return; }
			told.add(view);
			svc.say(TOLD[view](), 4);
		},
		// 天顶此刻朝着哪(世界里的方向):探针用
		zenith(){
			const f = engine.res && engine.res.frame;
			if(!f){ return null; }
			const z = zenithOf(f), v = unitOf(z.ra, z.decl), m = root.matrixWorld.elements, d = [0, 1, 2].map((i)=>m[i] * v.x + m[i + 4] * v.y + m[i + 8] * v.z), l = Math.hypot(d[0], d[1], d[2]) || 1;
			return d.map((x)=>Math.round(x / l * 1e4) / 1e4 + 0);      // + 0:不留负零
		},
		dispose(){ root.quaternion.copy(was); root.updateWorldMatrix(false, true); svc = null; at = null; owed = ''; },
	};
}
