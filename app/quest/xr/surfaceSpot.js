// 月面、火星、水星、金星上的一处地名(编号 feature:moon.5,写法同桌面版 sky/search.js):它在哪颗星上、此刻朝不朝着我们、那里是白天还是夜里。
// 点了它就去看那颗星(信息卡也是那颗星的);它的名字贴在圆面上那一处,拿放大镜看得出是哪儿。
// 经纬度、自转都用桌面版那一份(features.json、sky/solar.js 的 bodyFrame)
import { L } from '../questI18n';
import { translated } from '../../components/planetarium/sky/catalog';
import { frameOf } from '../../components/planetarium/sky/scene';
import { add, angleBetween, applyT, dot, fromSpherical, scale, sub, unit } from '../../components/planetarium/sky/vec';
import { speech } from './skyTargets';
import { bodyLabel } from './skyWords';

export const SPOT_TAG = 'found';
const EDGE = 0.24;              // 离圆面边上这么近就看不出形状了:桌面版也从这里起不写地名
const LOOK_MS = 1000;           // 贴着的名字隔这么久看一眼:星在走,名字跟着挪
const UNSEEN = 30;             // 贴上以后一直没人看着那颗星(卡片没开成):看这么多回就揭掉
const DRIFT = 0.03;             // 挪了圆面半径的这么多才重贴
const INK = [255, 246, 226];

export const bodyOfSpot = (id)=>{ const m = /^feature:([a-z]+)\.\d+$/.exec(`${id}`); return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : null; };

export function createSurface(sky, { wait = setTimeout, stop = clearTimeout } = {}){
	const record = (id)=>{ const m = /^feature:([a-z]+)\.(\d+)$/.exec(`${id}`), list = m ? (sky.engine.catalog || sky.catalog).features[m[1]] : null; return (list && list[Number(m[2])]) || null; };
	const name = (id)=>{ const f = record(id); return f ? translated(f[1], f[0], speech()) : ''; };
	// 此刻:side = front 朝着我们 / edge 在边上 / back 背着我们;day = 那里照着太阳;dir = 它在天上的方向(J2000)
	const look = (id)=>{
		const f = record(id), scn = sky.scn, body = bodyOfSpot(id), b = f && scn ? scn.bodies[body] : null;
		if(!b){ return null; }
		const up = applyT(frameOf(scn, body), fromSpherical(f[4], f[3])), tilt = -dot(up, b.dir);
		return { side: tilt > EDGE ? 'front' : (tilt > 0 ? 'edge' : 'back'), day: dot(up, sub(scn.bodies.Sun.pos, b.pos)) > 0, dir: unit(add(b.dir, scale(up, Math.sin(b.radius)))), radius: b.radius };
	};
	const text = (id)=>{
		const s = look(id), on = bodyLabel(bodyOfSpot(id));
		if(!s){ return name(id); }
		const where = { front: ['正朝着我们', 'facing us'], edge: ['在圆面边上', 'at the very edge'], back: ['此刻背着我们', 'on the far side now'] }[s.side];
		const light = s.side === 'back' ? ['', ''] : (s.day ? [',那里是白天', ', in daylight'] : [',那里是夜里', ', in the dark']);
		return L(`${name(id)}在${on}上,${where[0]}${light[0]}`, `${name(id)} on ${on === 'Moon' ? 'the Moon' : on}, ${where[1]}${light[1]}`);
	};

	let mark = null;            // 贴着名字的:{ id, at 贴在哪, words }
	let timer = null;
	const clear = ()=>{ if(timer !== null){ stop(timer); timer = null; } if(mark && mark.at && sky.tags){ sky.tags(SPOT_TAG, null); } mark = null; };
	const paste = ()=>{
		const s = look(mark.id), words = name(mark.id);
		if(!s || s.side === 'back'){ if(mark.at){ sky.tags(SPOT_TAG, null); mark.at = null; } return; }
		if(mark.at && mark.words === words && angleBetween(mark.at, s.dir) < s.radius * DRIFT){ return; }
		mark.at = s.dir; mark.words = words;
		sky.tags(SPOT_TAG, [{ id: 'spot', dir: s.dir, text: words, size: 14, color: INK, dy: -12, pr: 1.4 }]);
	};
	const tick = ()=>{
		const sel = sky.engine.selected;
		mark.seen = mark.seen || (!!sel && sel.id === mark.body);
		mark.left -= mark.seen ? 0 : 1;
		if((mark.seen && !(sel && sel.id === mark.body)) || mark.left < 0){ timer = null; clear(); return; }      // 去看别的了
		paste();
		timer = wait(tick, LOOK_MS);
	};
	return {
		record, name, look, text, clear,
		show(id){ clear(); if(!sky.tags || !record(id)){ return; } mark = { id, body: bodyOfSpot(id), at: null, words: '', seen: false, left: UNSEEN }; tick(); },
	};
}
