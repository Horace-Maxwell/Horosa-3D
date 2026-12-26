// 天文馆进沉浸:页面上那一个天空引擎(bridge.current.engine)+ 立体画法(sky/skyHost)+ 看天的各样功能(skyRig)→ 交给三维会话(threeXR)。
import * as THREE from 'three';
import { L } from '../questI18n';
import { enterThreeXR } from './threeXR';
import { SkyHost } from './sky/skyHost';
import { LENS_OPEN, lensReach } from './sky/lensReach';
import { createSkyRig } from './skyRig';
import { planetariumInspect } from './planetariumInspect';
import { releaseThreeRenderer } from './releaseGl';
import { createPace } from './pace';
import { maxAniso, quietShaders } from './warmUp';
import { brew, readAmbience } from './ambience';
import { readLabelSize, labelDeg } from './labelPref';
import { lensFactor, readLensSize } from './lensPref';
import { joinSky } from './skyOpen';
import { setLiveSky } from './sky/nextSky';
import { createStay } from './keep';

const BALL = 0.6;                        // 从外面看:天球半径(米)
export const VIEW_GROUND = 'ground';
export const VIEW_OUTSIDE = 'outside';

export const SKY_VIEWS = {
	[VIEW_GROUND]: {
		label: ()=>L('站在地面', 'On the ground'), mode: 'ground',
		// 推到多近随锁着的那一个(见 skyTargetOf);三十倍往上镜心认得的范围跟着收,木星的卫星才分得开
		lens: { max: LENS_OPEN, stickRate: 2, aimWiden: (l)=>Math.max(0.08, 1.5 / l) * Math.min(1, LENS_OPEN / l), followLocked: true },
		lock: 'yaw', lockTau: 0.25, unlockTau: 0.4,
	},
	[VIEW_OUTSIDE]: {
		label: ()=>L('从外面看', 'From outside'), mode: 'outside',
		radiusM: BALL, scaleMin: 0.25 / BALL, scaleMax: 1.6 / BALL, dist: 1.35, drop: 0.2, clear: 0.3, walkIn: 0.8,
		lens: null, lock: 'arc', lockTau: 0.25, unlockTau: 0.4,
	},
};

// hold = 页面手里的一个格子:进来以后放上 { stay, enter(opts) },换走时留着没拆的话下回叫醒它(见 keep.js)
export async function enterSkyXR(bridge, opts = {}, hold = { current: null }){
	const engine = bridge && bridge.current && bridge.current.engine;
	if(!engine || !engine.alive){ throw new Error(L('天文馆还没画好', 'the planetarium isn’t ready yet')); }
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	quietShaders(renderer); maxAniso(renderer);
	const pace = createPace({ xr: opts.xr || null, gone: ()=>!engine.alive });
	const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 1000);
	let sky = null, rig = null, done = false, unjoin = null, stay = null;
	const close = ()=>{
		if(done){ return; }
		done = true;
		setLiveSky(null);
		if(bridge.sky === sky){ bridge.sky = null; }
		[()=>rig && rig.dispose && rig.dispose(), ()=>sky && sky.dispose(), ()=>renderer.dispose(), ()=>releaseThreeRenderer(renderer)].forEach((f)=>{ try{ f(); }catch(e){ /* 会话已经没了,能还多少还多少 */ } });
	};
	const drop = ()=>{ if(hold.current && hold.current.stay === stay){ hold.current = null; } if(stay){ stay.drop(); } close(); };
	// 停得住吗:页面看的是命盘那一刻那一路(不是某一课的),星空好好的
	const canRest = ()=>{ const page = bridge.current; return engine.alive && sky.boarded && !!engine.scene && !!page && page.engine === engine && !page.moment && !page.broken; };
	const rest = ()=>{ setLiveSky(null); rig.dispose(); rig = null; bridge.rest(); sky.rest(); };
	const go = (o)=>{
		stay.begin(o && o.keep);
		return enterThreeXR(skyTargetOf({ sky, rig, renderer, camera, close, stay }), { ...o, view: VIEW_GROUND, onEnd: ()=>{ if(!stay.resting){ drop(); } if(o && o.onEnd){ o.onEnd(); } } });
	};
	// 叫醒再进。哪一步不行都整个拆掉、报错:应用会从头搭一遍
	const enter = async (o = {})=>{
		try{
			if(!engine.alive || !sky.boarded || !stay.wake()){ throw new Error('叫不醒'); }
			const again = createPace({ xr: o.xr || null, gone: ()=>!engine.alive });
			rig = createSkyRig({ sky, bridge, app: o.panel || null });
			await sky.rouse(again);
			again.check();
			setLiveSky(engine);
			return await go({ ...o, warm: o.brisk !== false });
		}catch(e){ drop(); throw e; }
	};
	try{
		renderer.setPixelRatio(1);
		sky = new SkyHost({ engine, renderer, bridge, letter: labelDeg(readLabelSize()) });
		bridge.sky = sky;
		sky.board();
		rig = createSkyRig({ sky, bridge, app: opts.panel || null });
		if(readAmbience()){ brew(); }      // 风声虫声趁现在算着(头显的声音一秒四万八千个采样;不是的话进去以后按真的再算)
		await sky.warmUp(pace);
		pace.check();
		setLiveSky(engine);
		unjoin = joinSky({ sky, xr: opts.xr });
		stay = createStay({ renderer, close, canRest, rest });
		hold.current = { stay, enter };
		return await go(opts);
	}catch(e){
		drop();
		throw e;
	}finally{
		if(unjoin){ unjoin(); }
	}
}

export function skyTargetOf({ sky, rig, renderer, camera, close, stay = null }){
	const { engine } = sky;
	let svc = null, card = null, k = 1, asked = -Infinity;
	const lensSize = ()=>{ const now = performance.now(); if(now - asked > 500){ asked = now; k = lensFactor(readLensSize()); } return k; };      // 每帧要问几次:本机存的那一档半秒读一回
	const ground = SKY_VIEWS[VIEW_GROUND];
	// 锁着一颗有圆面的:一直推到圆面盖满镜面;解锁、换了一颗,上限落回去,镜子自己慢慢退(见 threeXR 的 stepLensTop)
	const reach = ()=>{
		const ins = svc && svc.ins, t = ins && ins.locked ? ins.selected : null;
		return t ? lensReach(t.target || t, sky.scn, lensSize()) : LENS_OPEN;
	};
	const views = { ...SKY_VIEWS, [VIEW_GROUND]: { ...ground, lens: { ...ground.lens, max: reach } } };
	// 正捏着信息卡上的高度曲线:系统菜单盖上来、换了站法,就此作罢,回到原来的时刻
	const letGo = ()=>{ if(card){ card.letGo(); } };
	return {
		kind: 'sky', renderer, scene: sky.scene, camera,
		views, firstView: VIEW_GROUND, startYaw: 'fixed', floor: false, displayColors: true,
		alive: ()=>engine.alive && sky.boarded,
		suspend: ()=>(how)=>{ if(!stay || !stay.leave(how)){ close(); } },
		staying: ()=>!!stay && stay.staying(),
		// 资料卡里点一颗星、一个星座:同「找星」里点它一样,天转过去
		inspect: ()=>{ card = planetariumInspect(sky, { go: (id)=>rig.panel.act(`find:${id}`), ...(rig.card || {}) }); return card; },
		repaintLabels: ()=>sky.labels.forget(),
		...rig,
		place: (pose)=>sky.place(pose),
		beforeFrame: (ctx)=>{ if(rig.beforeFrame){ rig.beforeFrame(ctx); } sky.step(ctx.now, ctx.dt); },
		// 先让各样功能改好要画的东西,再一起画这一刻的天
		afterPlace: (ctx)=>{ if(rig.afterPlace){ rig.afterPlace(ctx); } sky.draw(ctx); },
		beforeRender: (pass)=>sky.beforeRender(pass),
		room: (veil)=>sky.room(veil),
		// 锁着一颗时地面不跟着它转:快放、天转得快(一小时一秒以上)、正拖曲线。停下来再转回去对准。从外面看转的是球、不是人,照样跟
		still: ()=>sky.leaping() || (sky.view !== 'outside' && sky.spin() > 5) || !!(card && card.dragging),
		// 它从手指前头掠过去得太快:停一下才报名字。快放时星星不动,只有日月行星要等
		hurry: (t)=>sky.spin() > 5 || (sky.leaping() && !!(t && t.target && t.target.kind === 'body')),
		// 走得太快、名字都不写的那几颗:圈它的圈也收起
		swift: (t)=>!!(t && t.target && t.target.kind === 'body' && sky.swift && sky.swift.of.mute.indexOf(t.target.id) >= 0),
		onView: (...a)=>{ letGo(); if(rig.onView){ rig.onView(...a); } },
		onAway: (...a)=>{ letGo(); if(rig.onAway){ rig.onAway(...a); } },
		onStart: (services)=>{ svc = services; sky.yieldFlat(); if(rig.onStart){ rig.onStart(services); } },
		probe: { ...(rig.probe || {}), sky: ()=>sky.check() },
	};
}
