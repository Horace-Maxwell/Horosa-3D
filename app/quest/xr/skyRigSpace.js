// 面板「宇宙」页:摆在面前的太阳系模型(orrery.js)与走进星空(deepStars.js)。这里管何时建、摆在哪、按钮与说明,画法在那两个文件里。
import { L } from '../questI18n';
import { ERAS, FLY_LY } from './deepStars';
import { bodyLabel } from './skyEvents';
import { yawOfForward } from './xrPanel';

const STICK_LY = 36;           // 走进星空时摇杆推到底:每秒飞多少光年
const DEAD = 0.15;             // 摇杆的死区
const eraText = (y)=>(y === 0 ? L('今天', 'Today') : L(`${y > 0 ? '+' : '−'}${Math.abs(y) / 10000} 万年`, `${y > 0 ? '+' : '−'}${Math.abs(y) / 1000}k yr`));
export const orreryName = (id)=>(id === 'Earth' ? L('地球', 'Earth') : bodyLabel(id));
// 模型下面那行说明。lon = 环上的光点在当日的黄经几度(与信息卡同一个数),retro = 正在往回走
export function orreryCaption(mode, target, day, lon = null, retro = false){
	if(mode !== 'inner'){ return L(`${day}  次序与方向是真的,距离压缩过`, `${day}   order and directions are real, distances are squeezed`); }
	const at = lon === null ? '' : `${Math.floor(lon)}°`;
	return retro ? L(`${day}  从地球看,${orreryName(target)}在黄经 ${at},正在逆行`, `${day}   From Earth, ${orreryName(target)} is at ${at}, now retrograde`)
		: L(`${day}  从地球看,${orreryName(target)}在黄经 ${at}(环上的光点)`, `${day}   From Earth, ${orreryName(target)} is at ${at} (the bright dot)`);
}

//   rig = 见 skyRig.js;makeOrrery() / makeDeep() = 建那两样(建不出来 = 没有这一项)
export function createSpace(rig, { makeOrrery, makeDeep }){
	let orrery = null;
	let stowed = false;            // 模型收着没摆:从外面看天时它与球叠在一处
	let deep = null;
	let due = null;                // 站在地面才做得成的事:等回到地面那一刻再做(散开的中心是人站在地面时的头)
	const mode = ()=>(orrery ? orrery.mode : 'off');
	// 星表的距离还没到:没有「走进星空」
	const deepNow = ()=>(deep && deep.ready ? deep : null);
	const flyBy = (ly)=>{
		const d = deepNow();
		if(!d || !d.open){ return false; }
		d.fly(rig.gaze(), ly);
		rig.sound(ly > 0 ? 'zoomIn' : 'zoomOut');
		return true;
	};
	const own = ()=>{
		if(!orrery){ try{ orrery = makeOrrery(); }catch(e){ orrery = null; } }
		return orrery;
	};
	const put = ()=>{ const g = rig.gaze(); orrery.put(rig.head(), yawOfForward(g.x, g.z)); };
	const set = (next)=>{
		if((next === 'off' && !orrery) || !own()){ return; }
		const was = orrery.mode;
		orrery.set(next);
		if(orrery.mode !== 'off'){
			if(rig.view() !== 'ground'){ stowed = true; rig.svc.setView('ground'); }
			else if(was === 'off' || was === next){ put(); }      // 已经开着又点它:摆回面前
		}
		rig.sound('toggle');
	};
	const grounded = (f)=>{
		if(rig.view() === 'ground'){ f(rig.head()); return; }
		rig.svc.setView('ground');
		due = f;
	};
	const say = ()=>orreryCaption(orrery.mode, orrery.target, rig.day(), orrery.lon, orrery.retro);
	const deepAct = (id)=>{
		const d = deepNow();
		if(!d){ return; }
		if(id.startsWith('era:')){
			const y = Number(id.slice(4));
			rig.sound('toggle');
			if(y === d.era){ return; }
			rig.stopTour();
			if(y){
				rig.stopMeasure();                    // 星各走各的,量好的角度不再是那两颗之间的
				const sel = rig.selected();
				if(sel && !/^s:/.test(sel.key)){ rig.svc.close(); }      // 行星、星云这时都收起了,卡片不留在空处
			}
			grounded(()=>d.travel(y));
		}else if(id === 'deep:fwd' || id === 'deep:back'){
			flyBy(id === 'deep:fwd' ? FLY_LY : -FLY_LY);
		}else if(id === 'deep:home'){
			d.goHome();
			rig.sound('toggle');
		}else{
			const open = id === 'deep:open';
			rig.svc.close();
			rig.stopTour();
			rig.svc.setLens(1);
			if(open){ rig.stopMeasure(); }      // 散开以后两处之间的角度不再是天上量的那个
			grounded((head)=>d.spread(open, head));
			rig.sound('toggle');
		}
	};
	return {
		start(){ try{ deep = makeDeep ? makeDeep() : null; }catch(e){ deep = null; } },
		get active(){ return !!(deep && deep.active); },
		get amount(){ return deep ? deep.amount || 0 : 0; },
		orreryOpen: ()=>mode() !== 'off' && rig.view() === 'ground',
		// 打开「宇宙」这一页:两样先悄悄备着,点下去就能看
		warm(){ own(); const d = deepNow(); if(d){ d.warm(); } },
		reset(){ due = null; if(deep && deep.active){ deep.reset(); } },
		flyBy,
		// 走进星空时前后推摇杆 = 朝看着的方向飞(左右照旧转身)
		stick(y, dt){
			const d = deepNow();
			if(!d || !d.open || !(Math.abs(y) > DEAD)){ return false; }
			d.fly(rig.gaze(), -y * dt * STICK_LY);
			return true;
		},
		page(){
			const d = deepNow();
			const open = !!(d && d.open);
			const m = mode();
			const away = open ? Math.round(d.away(rig.head())) : 0;
			return {
				models: [
					{ id: 'orrery:off', label: L('不摆', 'Nothing'), active: m === 'off' },
					{ id: 'orrery:all', label: L('太阳系', 'Solar system'), active: m === 'all' },
					{ id: 'orrery:inner', label: L('内圈与视线', 'Inner planets'), active: m === 'inner' },
				],
				stars: d ? [{ id: 'deep:dome', label: L('贴在天上', 'On the sky'), active: !open }, { id: 'deep:open', label: L('退到真实远近', 'At true distances'), active: open }] : [],
				fly: d ? [{ id: 'deep:fwd', label: L('往前飞', 'Forward'), off: !open }, { id: 'deep:back', label: L('往后退', 'Backward'), off: !open }, { id: 'deep:home', label: L('回到太阳', 'Return to the Sun'), off: !open }] : [],
				eras: d ? ERAS.map((y)=>({ id: `era:${y}`, label: eraText(y), active: d.era === y })) : [],
				note: d && d.era !== 0 ? L('每颗星按现在的走向直线推过去,看星座怎么散架', 'Each star keeps its present course: watch the constellations come apart')
					: m === 'inner' && !open ? L('距离按真实比例。环上的光点 = 从地球看过去的方向;它往回走(粉色那段)就是逆行', 'True distances. The bright dot on the ring is the direction seen from Earth. Where it runs back (pink), the planet is retrograde')
					: open ? L(`一米是八光年,现在离太阳 ${away} 光年。朝着看的方向飞;走两步也算`, `One meter is 8 light-years. You are ${away} light-years from the Sun. You fly where you look`)
						: L('把太阳系摆在面前;想飞过去,先把「星星」换成「退到真实远近」', 'Set the solar system in front of you. To fly, first set Stars to "At true distances"'),
			};
		},
		owns: (id)=>/^(orrery|deep|era):/.test(id),
		act(id){ if(id.startsWith('orrery:')){ set(id.slice(7)); }else{ deepAct(id); } },
		tickDeep(dt, head){
			if(!deep){ return; }
			if(due && rig.view() === 'ground'){ const f = due; due = null; f(head); rig.refresh(); }
			deep.tick(dt, { head });
		},
		stepOrrery(dt){
			const f = orrery ? rig.frame() : null;
			if(!f){ return; }
			if(orrery.mode === 'off'){ orrery.ahead(); return; }
			if(rig.view() !== 'ground'){ stowed = true; orrery.hide(); return; }
			if(stowed){ stowed = false; put(); }
			const sel = rig.selected();
			const hit = sel ? /^b:(\w+)$/.exec(sel.key) : null;
			if(hit){ orrery.aim(hit[1]); }
			orrery.tick({ jd: f.jd, scene: rig.sky.scn, dt, text: say, head: rig.head() });
		},
		readOrrery: ()=>(orrery ? orrery.check() : null),
		readDeep: ()=>(deepNow() ? deep.check() : null),
		dispose(){
			if(orrery){ orrery.dispose(); orrery = null; }
			if(deep){ deep.dispose(); deep = null; }
			due = null;
		},
	};
}
