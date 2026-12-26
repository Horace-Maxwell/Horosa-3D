// 一次天文馆那样的沉浸会话(target.kind 'sky'):假头显、假手柄,天上一颗跟着内容转的星。用它的测试要先把 three 换成真的(见 threeXRSky.test.js 开头)。
import * as THREE from 'three';
import { enterThreeXR } from '../../xr/threeXR';
import { fakeHead, fakeRenderer, fakeSession } from './xrRoom';

const noop = ()=>{}, DT = 1000 / 72;
// 天上一颗星:方向(没转之前)固定,跟着内容转;pose 由沉浸会话逐帧交来
export async function openSky({ target = {}, session = fakeSession(), view, panel = { getState: ()=>({ module: 'planetarium' }), act: noop }, space = null, frames = 3, detail = (t)=>({ kicker: '', title: t.key, rows: [['高度', '30°']] }) } = {}){
	const head = fakeHead();
	const renderer = fakeRenderer(head);
	renderer.xr.getReferenceSpace = ()=>space;
	const poses = [];
	let pose = null;
	const spin = (d)=>new THREE.Vector3(d.x, d.y, d.z).applyQuaternion(new THREE.Quaternion(pose.q.x, pose.q.y, pose.q.z, pose.q.w));
	const starDir = { x: 0.6, y: 0.5, z: -0.6 };
	const starAt = ()=>{
		const v = spin(starDir);
		const c = pose.ball || pose.head;
		const k = pose.ball ? pose.ball.r / v.length() : 100;
		return { x: c.x + v.x * k, y: c.y + v.y * k, z: c.z + v.z * k };
	};
	const adapter = {
		pick: jest.fn(()=>null),
		label: (t)=>({ title: t.key, kicker: '' }),
		detail,
		position: ()=>starAt(),
	};
	let services = null;
	const t = {
		kind: 'sky', renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
		views: { ground: { mode: 'ground', label: ()=>'站在地面' }, outside: { mode: 'outside', label: ()=>'从外面看' } },
		firstView: 'ground',
		place(p){ pose = p; poses.push({ ...p, q: { ...p.q }, origin: { ...p.origin }, head: { ...p.head }, ball: p.ball ? { ...p.ball } : null }); },
		inspect: ()=>adapter,
		...target,
		onStart(s){ services = s; if(target.onStart){ target.onStart(s); } },
	};
	let now = 1000;
	const run = (n = 1)=>{ for(let i = 0; i < n; i += 1){ now += DT; renderer.loop(now, {}); } };
	const live = Object.getOwnPropertyDescriptor(target, 'views');
	if(live){ Object.defineProperty(t, 'views', live); }      // 展开会把会变的站法读成定值
	const done = enterThreeXR(t, { xr: { requestSession: ()=>Promise.resolve(session) }, view, panel });
	await new Promise((r)=>setTimeout(r, 0));
	run(frames);
	const src = (i, hand = false)=>({ handedness: i ? 'left' : 'right', targetRayMode: 'tracked-pointer', ...(hand ? { hand: new Map() } : {}) });
	const sources = [src(0), src(1)];
	const fire = (i, type)=>{ session.fire(type, { inputSource: sources[i] }); renderer.controllers[i].dispatchEvent({ type, data: sources[i] }); };
	[0, 1].forEach((i)=>renderer.controllers[i].dispatchEvent({ type: 'connected', data: sources[i] }));
	return { target: t, session, renderer, head, run, done, adapter, starAt, fire, sources, probe: window.__horosaXRProbe, get services(){ return services; }, get pose(){ return poses[poses.length - 1]; }, poses };
}
