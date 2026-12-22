// 天文馆:桌面版 PlanetariumMain 原样挂载(观测时间地点取当前命盘;改时间 / 地点 / 播放都在天文馆自己的控件里)。
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { releaseBabylonEngine } from '../xr/releaseGl';
import PlanetariumMain from '../../components/planetarium/PlanetariumMain';

import { findPlanetariumScene } from '../xr/babylonXR';
import { installSkyLines } from '../xr/skyLines';
import { installLabelBundles } from '../xr/labelBundle';
import { installSkyTurn } from '../xr/skyTurn';
import { createDayStep, DAY_STEP_SPEED } from '../xr/dayStep';
import { roomVeil } from '../xr/roomView';
import { clockTime } from '../clockTime';
import { clockIn } from '../questProfile';
import { L } from '../questI18n';
import { retrying } from '../xrLoading';
import { skyStepArgs } from '../questXrBridge';
import { askSky } from './skyFirst';
// 星官数据(天文馆本来就载入的那份):头显里「描二十八宿」用其中二十八宿的星与连线
import CHINESE_ASTERISMS from '../../data/chineseAsterisms.json';

const noopDispatch = ()=>{};

// 天文馆的两份脚本(Babylon 与渲染核心)在挂载之前先取好。天文馆自己取只取一次,失败了留下的脚本标签再也等不到结果;
// 放在这里,取不到由应用的重试与兜底接着(见 QuestApp 的 loadPane)。脚本地址与标记同天文馆,取到后它直接用
export function loadBabylonScript(doc = document, win = window){
	if(win.BABYLON){
		return Promise.resolve();
	}
	return new Promise((resolve, reject)=>{
		const old = doc.querySelector('script[data-horosa-babylon="1"]');
		if(old){ old.remove(); }
		const el = doc.createElement('script');
		el.src = './vendor/babylon/babylon.js';
		el.async = true;
		el.setAttribute('data-horosa-babylon', '1');
		el.onload = ()=>resolve();
		el.onerror = ()=>{ el.remove(); reject(new Error('babylon.js 没有取到')); };
		doc.head.appendChild(el);
	});
}
let scripts = null;
function loadScripts(){
	if(!scripts){
		scripts = loadBabylonScript()
			.then(()=>Promise.all([
				import(/* webpackChunkName: "planetarium-babylon" */ '../../components/planetarium/PlanetariumBabylon'),
				import(/* webpackChunkName: "planetarium-babylon" */ '../../components/planetarium/babylon/sceneParams'),
			]))
			.catch((e)=>{ scripts = null; throw e; });
	}
	return scripts;
}
// 挂载之前:脚本取好,这一盘(命盘或等它定下来的 Promise)的天空也算好、放进天文馆的缓存(见 skyFirst.js)
export function preload(fields = null){
	const sky = Promise.resolve(fields).then((f)=>(f ? askSky(f) : null));
	sky.catch(()=>{});
	return loadScripts().then(async ([, scene])=>{
		const data = await sky.catch(()=>null);
		if(data){ scene.cachePlanetariumState(data); }
	});
}
// 名牌纹理按 4 倍画(补丁里的 HOROSA_LABEL_SUPERSAMPLE):头显浏览器报 dpr = 1,天文馆按 2 倍画字;
// 沉浸里名牌按视角放大好几倍(见 labelPref),2 倍画的字放大着看发糊。名牌只在建时画,所以在本模块载入时
// (天文馆渲染核心按需载入之前)就设好。不能在这里静态引天文馆的渲染模块:它载入时就要 window.BABYLON
export const LABEL_SUPERSAMPLE = 4;
// 头显版的出厂图层:桌面版缺省不显恒星(开盘图简洁);头显里人站在夜空下,没有星星就不成天空。肉眼看得见的全显,加上银河
export const SKY_DEFAULTS = { layers: { stars: true, milkyWay: true }, magLimit: 6.5 };
const SKY_KEY = 'horosa.planetarium.settings.v1';
const SKY_SEEN = 'horosa.quest.skyDefaults.v1';
// 用过旧版的:那时缺省没有星星,随手改过一项就把「不显恒星」一起存下来了。换到新夜空时补开一次,之后照用户自己的
export function adoptSkyDefaults(store = (typeof localStorage !== 'undefined' ? localStorage : null)){
	try{
		if(!store || store.getItem(SKY_SEEN)){ return false; }
		store.setItem(SKY_SEEN, '1');
		const saved = JSON.parse(store.getItem(SKY_KEY) || 'null');
		if(!saved || !saved.values){ return false; }
		const v = saved.values;
		if(v.layers){ v.layers = { ...v.layers, ...SKY_DEFAULTS.layers }; }
		if(v.magLimit === undefined || v.magLimit === 4){ v.magLimit = SKY_DEFAULTS.magLimit; }
		store.setItem(SKY_KEY, JSON.stringify(saved));
		return true;
	}catch(e){
		return false;
	}
}
if(typeof window !== 'undefined'){
	window.HOROSA_LABEL_SUPERSAMPLE = LABEL_SUPERSAMPLE;
	window.HOROSA_PLANETARIUM_DEFAULTS = SKY_DEFAULTS;
	adoptSkyDefaults();
}
// 一键换一种看法:每套只写开着的那些,其余一律关(场景两项不动)
const ALWAYS = ['atmosphere', 'ground'];
export const SKY_PRESETS = [
	{ id: 'clean', label: ['只看星空', 'Just the sky'], on: ['stars', 'bodies', 'milkyWay'] },
	{ id: 'west', label: ['西方星座', 'Constellations'], on: ['stars', 'bodies', 'milkyWay', 'starNames', 'constellationLines', 'horizon', 'ecliptic', 'celestialPoles'] },
	{ id: 'china', label: ['中国星官', 'Chinese sky'], on: ['stars', 'bodies', 'milkyWay', 'su28', 'threeEnclosures', 'beidou', 'xingguan', 'horizon', 'ecliptic', 'celestialPoles'] },
	{ id: 'astro', label: ['黄道与宫位', 'Zodiac & houses'], on: ['stars', 'bodies', 'milkyWay', 'horizon', 'equator', 'ecliptic', 'zodiacSectors', 'houses'] },
];
export function presetLayers(id, now){
	const p = SKY_PRESETS.find((x)=>x.id === id);
	if(!p){ return null; }
	const out = {};
	Object.keys(now || {}).forEach((k)=>{ out[k] = ALWAYS.includes(k) ? now[k] : p.on.includes(k); });
	return out;
}
// 沉浸面板里的播放档与常用图层(与平面画面同名同义;更细的图层仍在平面画面里调)
const PLAY_SPEEDS = [[0, '暂停', 'Pause'], [1, '实时', 'Real time'], [60, '60 倍', '60×'], [600, '600 倍', '600×'], [3600, '3600 倍', '3600×'], [DAY_STEP_SPEED, '一天一步', 'Day by day']];
// 沉浸面板里的图层:天文馆平面画面「图层」一栏的全部开关,分组、键与中文名同它(constants.js 的 LAYER_GROUPS,
// 测试逐项对照;这里不能直接引那个文件:它载入时就要 window.BABYLON),英文名头显版自己给。分到面板三页:
// 显示(场景、天体)/ 参考圈(参考圈、网格)/ 刻度(刻度标注、极点与高阶)
export const XR_LAYER_GROUPS = [
	{ id: 'scene', page: 'show', label: ['场景', 'Scene'], chips: [['atmosphere', '大气层', 'Atmosphere'], ['ground', '地面', 'Ground']] },
	{ id: 'objects', page: 'show', label: ['天体', 'Objects'], chips: [
		['stars', '恒星', 'Stars'], ['bodies', '星体', 'Planets'], ['starNames', '星名', 'Star names'], ['su28', '二十八宿', 'Lunar mansions'],
		['su28Sectors', '宿区间', 'Mansion sectors'], ['threeEnclosures', '三垣', 'Enclosures'], ['beidou', '北斗', 'Big Dipper'], ['xingguan', '星官', 'Asterisms'],
	] },
	{ id: 'circles', page: 'circles', label: ['参考圈', 'Circles'], chips: [
		['horizon', '地平/子午', 'Horizon'], ['equator', '天赤道', 'Equator'], ['ecliptic', '黄道', 'Ecliptic'], ['zodiacSectors', '星座区间', 'Zodiac sectors'],
		['houses', '宫位', 'Houses'], ['galacticEquator', '银道', 'Galactic eq.'], ['constellationLines', '星座连线', 'Constellations'], ['constellationBounds', '星座边界', 'Boundaries'],
	] },
	{ id: 'grids', page: 'circles', label: ['网格', 'Grids'], chips: [['horizontalGrid', '地平网格', 'Alt-az'], ['equatorialGrid', '赤道网格', 'Equatorial'], ['eclipticGrid', '黄道网格', 'Ecliptic'], ['su28Grid', '宿度网格', 'Mansions']] },
	{ id: 'scales', page: 'marks', label: ['刻度', 'Scales'], chips: [
		['coordLabels', '坐标数字', 'Coordinates'], ['raHourScale', '赤经时标', 'RA hours'], ['eclipticDegreeScale', '黄道度标', 'Ecliptic deg.'],
		['azimuthScale', '方位刻度', 'Azimuth'], ['altitudeScale', '高度刻度', 'Altitude'],
	] },
	{ id: 'poles', page: 'marks', label: ['高阶', 'More'], chips: [
		['celestialPoles', '天极', 'Celestial poles'], ['eclipticPoles', '黄极', 'Ecliptic poles'], ['galacticPoles', '银极', 'Galactic poles'], ['milkyWay', '银河', 'Milky Way'],
		['precessionCircle', '岁差圈', 'Precession'], ['analemma', '日行迹', 'Analemma'], ['planetTrails', '行星轨迹', 'Planet trails'],
	] },
];
// 面板上这几行按钮的写法(排版测试也用它:中英文都要放得下)
export const playItems = (speed = 0)=>PLAY_SPEEDS.map(([v, zh, en])=>({ id: `play:${v}`, label: L(zh, en), active: speed === v }));
export const presetItems = ()=>[...SKY_PRESETS.map((p)=>({ id: `preset:${p.id}`, label: L(p.label[0], p.label[1]) })), { id: 'preset:pro', label: L('加专业坐标', 'Add grids') }, { id: 'preset:reset', label: L('重置图层', 'Reset layers') }];
// 「真实大小」不是天文馆的图层:日月半度、行星一点光(见 xr/realSky.js);缺省放大了好认。truth = null:还没取到那个模块
export const layerGroups = (item, truth)=>XR_LAYER_GROUPS.map((g)=>({
	page: g.page, label: L(g.label[0], g.label[1]),
	items: [...g.chips.map(item), ...(g.id === 'scene' && truth !== null ? [{ id: 'toggle:trueSize', label: L('真实大小', 'True size'), on: truth }] : [])],
}));
// 星等上限(只管恒星层):平面画面是 1.0–6.5 的滑块,面板给几档常用的;6.5 = 全部
export const XR_MAG_STEPS = [2, 3, 4, 5, 6, 6.5];

// 沉浸里播放的逐帧来源(见 prepareForXR ②):每帧跑一次天文馆播放的那一下。那一下里的整套重投影很重,
// 由 skyTurn 隔一阵做一次、其余各帧只转整片天空(见 xr/skyTurn.js),所以这里不必隔帧。
// 天文馆播放时每 120 毫秒把时刻写进页面状态,整个平面页面跟着重画一遍 —— 头显里看不见,只占主线程:
// 沉浸时改成每 PLAY_STATE_MS 一次(面板上的时刻直接读最后一帧的,见 xrSurface.time),渲染耗时那一项不写。
export const PLAY_STATE_MS = 1000;
export function playbackPump({ run = (f)=>f() } = {}){
	let pending = null;
	return {
		request: (cb)=>{ pending = cb; return cb; },
		cancel: (id)=>{ if(pending === id){ pending = null; } },
		tick(){
			if(!pending){
				return false;
			}
			const cb = pending;
			pending = null;
			run(cb);
			return true;
		},
	};
}
// 播放的那一下之前:没到时候就把天文馆「上次写状态的时刻」推到现在,它这一帧就不写
export function holdPlaybackState(inst, memo, now){
	if(!inst.playbackAnchorMs){
		return;
	}
	inst.playbackLastMetricMs = now;
	if(memo.anchor !== inst.playbackAnchorTime){   // 新开播 / 换速度:从头算
		memo.anchor = inst.playbackAnchorTime;
		memo.at = now;
	}
	if(now - memo.at >= PLAY_STATE_MS){
		memo.at = now;
		inst.playbackLastStateMs = 0;
	}else{
		inst.playbackLastStateMs = now;
	}
}

// 沉浸里打开星官:天文馆自己的分片是按平面页面定的(一片几毫秒、一帧一片),头显每帧只有 13.9 毫秒,建的那三秒只剩十几帧。
// 这里分得更细;另外建名牌时每设一次材质属性,引擎都把场景里所有网格查一遍(几百个名牌越建越慢)——
// 新材质还没有网格在用,这一查没有意义,建的时候关掉。
// 名牌的贴图也先不传显卡:露出后马上合进一张大图(见 xr/labelBundle),单张的那份用不上,逐张传却要占三秒;
// 过一阵还没被合并的(合并没装上、退出沉浸)再补传
// 名牌的画布也放内存里画:头显浏览器给每张小画布都开一块显卡画布,三百多张一起开占掉大半时间
export const ASTERISM_XR_SLICE_MS = 3;
export const ASTERISM_XR_PER_FRAME = 2;
export const LABEL_FLUSH_FRAMES = 120;
export function calmAsterismBuild(r, { now = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()), raf = (f)=>requestAnimationFrame(f), slice = ASTERISM_XR_SLICE_MS, perFrame = ASTERISM_XR_PER_FRAME, B = (typeof window !== 'undefined' ? window.BABYLON : null) } = {}){
	if(!r || typeof r.beginChineseAsterisms !== 'function' || typeof r.buildChineseAsterismAt !== 'function' || typeof r.ensureChineseAsterismsBuilt !== 'function'){
		return ()=>{};
	}
	const Tex = B && B.DynamicTexture && B.DynamicTexture.prototype;
	const unsent = new Map();   // 还没传过显卡的名牌贴图 → 当时的上传参数
	const defer = (f)=>{
		const send = Tex && Tex.update;
		if(typeof send !== 'function'){ return f(); }
		const Canvas = typeof HTMLCanvasElement !== 'undefined' ? HTMLCanvasElement.prototype : null;
		const getContext = Canvas && Canvas.getContext;
		Tex.update = function(...a){ unsent.set(this, a); };
		if(Canvas){ Canvas.getContext = function(type, attrs){ return getContext.call(this, type, type === '2d' ? { ...(attrs || {}), willReadFrequently: true } : attrs); }; }
		try{ return f(); }finally{
			Tex.update = send;
			if(Canvas){ Canvas.getContext = getContext; }
		}
	};
	// 合进大图的那些:update 被合并那边接管了(自有属性),显卡副本随后释放,不用补
	const flush = (all)=>{
		unsent.forEach((a, t)=>{
			if(t._texture && (all || !Object.prototype.hasOwnProperty.call(t, 'update'))){
				try{ Tex.update.apply(t, a); }catch(e){ /* 已释放 */ }
			}
		});
		unsent.clear();
	};
	const mine = function(){
		if(r._asterismsBuilt){ return; }
		r._asterismsBuilt = true;
		const token = (r._asterismBuildToken = (r._asterismBuildToken || 0) + 1);
		const job = r.beginChineseAsterisms((r.lastData && r.lastData.observer) || {});
		r._asterismBuildJob = job;
		job.group.setEnabled(false);
		// 走这个只拨开关的入口:公开的那个属性一放开就把全部材质标成要重算(一千七百个,每帧一遍,头显实测只剩一两帧)
		const hold = (v)=>{ if(typeof r.scene._forceBlockMaterialDirtyMechanism === 'function'){ r.scene._forceBlockMaterialDirtyMechanism(v); } };
		const pump = ()=>{
			if(token !== r._asterismBuildToken || r.disposed || !r.scene){ return; }
			const started = now();
			const held = r.scene.blockMaterialDirtyMechanism;
			let more = true;
			hold(true);
			try{
				defer(()=>{ for(let n = 0; more && n < perFrame && now() - started < slice; n += 1){ more = r.buildChineseAsterismAt(job); } });
			}finally{ hold(held); }
			if(more){ raf(pump); return; }
			r._asterismBuildJob = null;
			r.applyLayerVisibility();
			r.reprojectStarsToDisplayTime();   // 建的那几秒天可能转过了:露出前摆到当前时刻(与天文馆自己的一致)
			let left = LABEL_FLUSH_FRAMES;
			const later = ()=>{ if(unsent.size && (left -= 1) > 0){ raf(later); }else{ flush(false); } };
			raf(later);
		};
		pump();
	};
	r.ensureChineseAsterismsBuilt = mine;
	return ()=>{
		if(r.ensureChineseAsterismsBuilt === mine){ delete r.ensureChineseAsterismsBuilt; }
		flush(true);
	};
}

// 进沉浸前的两处准备,返回还原函数(可重复调用,只还原一次):
// ① 平面画面停在「天球外观」:先无动画切回地表观测。沉浸是站在地面上看(地面、大气、折射都按地表口径);
//    且退出时 Babylon 会把头显位置写回进入前的那台相机,写到外观相机上它会缩进球心。退出后再切回外观(存的偏好本就没动)
// ①' 平面正在切视角的过渡动画:当场切完(地表),不留一个跑完会抢相机的动画;
//    地表相机的位置先记下、退出后放回 —— Babylon 退出时把头显位置(站姿约 1.5、第一帧前退出则是 0)写进进入前的相机,
//    地表观测的眼高(5)就被改掉了
// ② 播放改由沉浸帧循环驱动:沉浸期间浏览器的逐帧回调可能不走,开了「实时 / 60 倍」天球也不动。
//    用一个常驻的渲染前观察者取排着的那一帧(Babylon 在通知途中新加的观察者会在同一轮里被调到,逐帧重排会原地死循环)
const clockMs = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());
export function prepareForXR(inst, scene){
	const undo = [];
	const r = inst && inst.renderer;
	if(inst && inst.state && inst.state.viewMode === 'orbit' && r && typeof r.setViewMode === 'function'){
		r.setViewMode('ground', false);
		inst.setState({ viewMode: 'ground' });
		undo.push(()=>{
			if(!inst._isUnmounted && inst.renderer){
				inst.renderer.setViewMode('orbit', false);
				inst.setState({ viewMode: 'orbit' });
			}
		});
	}else if(r && r.transitionCamera && r.camera === r.transitionCamera && typeof r.setViewMode === 'function'){
		r.setViewMode('ground', false);
	}
	const gc = r && r.groundCamera;
	const eye = gc && gc.position && typeof gc.position.clone === 'function' ? gc.position.clone() : null;
	if(eye){
		undo.push(()=>{
			if(!inst._isUnmounted && gc.position && typeof gc.position.copyFrom === 'function'){
				gc.position.copyFrom(eye);
			}
		});
	}
	if(inst && typeof inst.setPlaybackFrameSource === 'function' && scene && scene.onBeforeRenderObservable){
		let turn = null;
		let turnOf = null;
		let uncalm = ()=>{};
		const memo = {};
		const step = createDayStep(inst);
		// 一进沉浸就装、每帧先分好哪些随天转(赶在连线与名牌合并之前,见 skyTurn);渲染器换了(页面重建画布)给新的装上
		const ensureTurn = ()=>{
			step.sky(inst.renderer);
			if(turnOf !== inst.renderer){
				if(turn){ turn.dispose(); }
				uncalm();
				turnOf = inst.renderer;
				uncalm = calmAsterismBuild(turnOf);
				turn = installSkyTurn(typeof window !== 'undefined' ? window.BABYLON : null, turnOf);
			}else if(turn){ turn.sync(); }
		};
		ensureTurn();
		const pump = playbackPump({
			run: (frame)=>{
				if(!step.on()){ holdPlaybackState(inst, memo, clockMs()); }
				if(turn){ turn.playing(frame); }else{ frame(); }
			},
		});
		// 排在最前:时刻与天的转角先走到这一帧,别的逐帧活儿(日月食、名牌)再照着画
		const obs = scene.onBeforeRenderObservable.add(()=>{ ensureTurn(); if(!step.on() || step.due(clockMs())){ pump.tick(); } }, undefined, true);
		inst.setPlaybackFrameSource({ request: pump.request, cancel: pump.cancel });
		undo.push(()=>{
			scene.onBeforeRenderObservable.remove(obs);
			if(turn){ try{ turn.dispose(); }catch(e){ /* 已随场景释放 */ } turn = null; }
			uncalm();
			if(!inst._isUnmounted){
				if(step.on()){ inst.changeSpeed(0); }   // 平面画面没有这一档:停在走到的那一天
				inst.setPlaybackFrameSource(null);   // 播放中就从最后一帧接着用浏览器逐帧播
			}
			step.dispose();
		});
	}
	let done = false;
	return ()=>{
		if(done){
			return;
		}
		done = true;
		undo.reverse().forEach((f)=>{ try{ f(); }catch(e){ /* 组件已卸载 */ } });
	};
}

// 连线 / 网格线换成有宽度的带子、星点放大(头显里细线断成虚线、星点发糊;见 skyLines)。
// 真进了沉浸才装(enterBabylonXR 的 onEntered):等授权、建会话那几秒平面画面还是原样;返回拆卸函数(装不上返回空操作)
export function installXrSkyLines(inst, scene){
	const B = typeof window !== 'undefined' ? window.BABYLON : null;
	const lines = installSkyLines(B, scene, {
		getStarMesh: ()=>(inst && inst.renderer && inst.renderer.starMesh) || null,   // 星表重建会换网格,每帧现取
	});
	// 名牌一组合成一次绘制(星官三百多个名牌,一个一个画时开着星官掉二十来帧;见 labelBundle)
	const labels = installLabelBundles(B, scene);
	return ()=>{
		if(labels){ labels.dispose(); }
		if(lines){ lines.dispose(); }
	};
}

// 「此刻」:现在这一时刻,按当前观测时区记钟面(观测地点不变;平面上改过观测地点时跟那里的时区)。与另两个模块的「此刻」同义;
// 平面画面那颗「回到命盘时间」是回到命盘的时刻,不是此刻
export function observationNow(fields, now = new Date(), zoneNow = null){
	const zone = zoneNow || (fields && fields.zone && fields.zone.value) || '+08:00';
	const c = clockIn(zone, now);
	return clockTime(`${c.date} ${c.time}`, zone);
}

function PlanetariumPane({ height, fields }, ref){
	const hook = useRef({}).current;
	const mainRef = useRef(null);   // 外层载入壳(看载入失败)
	const sizeRef = useRef(null);   // 写实天幕模块里「真实大小」那两个函数(按需载入,取到才有)
	const inXrRef = useRef(false);  // 在沉浸里
	const realRef = useRef(null);   // 写实天幕那一套(见下)
	const instRef = useRef(null);   // 天文馆页组件实例:沉浸面板调它自己的时间 / 播放 / 图层方法(与平面画面同一套)
	// 卸载(换模块)时:布局清理先于宿主组件的卸载,在这里记下引擎,等宿主拆完画布再交还上下文(见 xr/releaseGl.js)
	useLayoutEffect(()=>()=>{
		const scene = findPlanetariumScene();
		const engine = scene && typeof scene.getEngine === 'function' ? scene.getEngine() : null;
		if(engine){ releaseBabylonEngine(engine); }
	}, []);
	// 日月食照真的画(平面与沉浸同用,见 xr/eclipseView.js):画布建好后装上,换了渲染器重装
	useEffect(()=>{
		let gone = false;
		let on = null;       // 装在哪个渲染器上
		let off = null;
		let real = null;     // 写实的天幕、星星、地面(见 xr/realSky.js)
		const drop = ()=>{
			[off, real].forEach((f)=>{ if(f){ try{ f.dispose(); }catch(e){ /* 已随场景释放 */ } } });
			off = null;
			real = null;
			realRef.current = null;
		};
		const timer = setInterval(()=>{
			const inst = instRef.current;
			const r = inst && inst.renderer;
			if(!r || !r.scene || r === on){ return; }
			on = r;
			drop();
			Promise.all([
				retrying(()=>import(/* webpackChunkName: "quest-eclipse" */ '../xr/eclipseView')),
				retrying(()=>import(/* webpackChunkName: "quest-eclipse" */ '../xr/planetariumSky')),
				retrying(()=>import(/* webpackChunkName: "quest-eclipse" */ '../xr/realSky')),
			]).then(([{ installEclipseView }, { planetariumSky }, { installRealSky, trueSize, setTrueSize }])=>{
				sizeRef.current = { trueSize, setTrueSize };
				if(!gone && on === r && inst.renderer === r){
					off = installEclipseView(window.BABYLON, inst, planetariumSky(inst));
					real = installRealSky(window.BABYLON, inst, planetariumSky(inst));
					realRef.current = real;
					if(real && inXrRef.current){ real.immerse(true, ()=>roomVeil(inXrRef.current)); }
					if(window.__horosaXRProbe){ window.__horosaXRProbe.realSky = ()=>(real ? real.check() : null); window.__horosaXRProbe.easeSky = ()=>!!real && real.ease(); }
					if(window.__horosaXRProbe){ window.__horosaXRProbe.eclipse = ()=>(off && off.state ? { ...off.state, ...off.check() } : null); }   // 离屏模拟头显读它(见 xr/xrProbe.js)
				}
			}).catch(()=>{ /* 取不到就按天文馆原来的样子画 */ });
		}, 120);
		return ()=>{ gone = true; clearInterval(timer); drop(); };
	}, []);
	useImperativeHandle(ref, ()=>({
		isReady(){
			return !!(instRef.current && findPlanetariumScene());
		},
		// 渲染核心载入失败(离线时脚本取不到等):画不出来了,应用不再等它
		loadFailed(){
			return !!(mainRef.current && mainRef.current.state && mainRef.current.state.loadError);
		},
		xrSurface(){
			const inst = instRef.current;
			if(!inst){
				return null;
			}
			const layerItem = ([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: !!(inst.state.layers && inst.state.layers[k]) });
			return {
				time: {
					label: ()=>{
						const t = inst.playbackLastFrameTime || inst.state.time;   // 播放中页面状态里的时刻落后(见 holdPlaybackState)
						return t && t.format ? t.format('YYYY-MM-DD HH:mm') : '';
					},
					step: (amount, unit)=>{
						// 从画面上的那一刻起算(播放中是最后一帧,与宿主 stepTime 同)
						const args = skyStepArgs(inst.playbackLastFrameTime || inst.state.time, amount, unit);
						if(args){ inst.stepTime(args[0], args[1]); }
					},
					now: ()=>inst.jumpToTime(observationNow(inst.props.fields, new Date(), inst.state.time && inst.state.time.zone)),
				},
				play: {
					options: ()=>playItems(inst.state.speed || 0),
					set: (v)=>inst.changeSpeed(v),
				},
				toggles: {
					list: ()=>XR_LAYER_GROUPS.flatMap((g)=>g.chips).map(layerItem),
					groups: ()=>layerGroups(layerItem, sizeRef.current ? sizeRef.current.trueSize() : null),
					toggle: (k)=>{ if(k === 'trueSize'){ if(sizeRef.current){ sizeRef.current.setTrueSize(!sizeRef.current.trueSize()); } }else{ inst.toggleLayer(k); } },
				},
				mag: {
					options: ()=>XR_MAG_STEPS.map((v)=>({
						id: `mag:${v}`,
						label: v >= 6.5 ? L('全部', 'All') : L(`${v} 等`, `≤ ${v}`),
						active: Math.abs(Number(inst.state.magLimit) - v) < 0.05,
					})),
					set: (v)=>inst.changeMagLimit(v),
				},
				presets: {
					options: presetItems,
					apply: (k)=>{
						const layers = presetLayers(k, inst.state.layers);
						if(layers){
							inst.setState({ layers });
							const kept = scripts ? scripts.then(([page])=>page.PLANETARIUM_PAGE_SETTINGS.save({ layers })) : null;
							if(kept){ kept.catch(()=>{}); }
						}else if(k === 'pro'){ inst.applyPreset(); }else if(k === 'reset'){ inst.resetLayers(); }
					},
				},
			};
		},
		async enterXR(opts){
			const { enterBabylonXR } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/babylonXR'));
			const { planetariumInspect } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/planetariumInspect'));
			const { planetariumSky } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/planetariumSky'));
			const { skyGuide } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/skyGuide'));
			const { createMeteors } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/meteorView'));
			const { createSkyPath } = await retrying(()=>import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/skyPath'));
			const scene = findPlanetariumScene();
			if(!scene){
				throw new Error('天文馆还没画好');
			}
			const prepared = prepareForXR(instRef.current, scene);
			let linesOff = null;
			const undo = ()=>{
				inXrRef.current = false;
				if(realRef.current){ realRef.current.immerse(false); }
				if(linesOff){ const off = linesOff; linesOff = null; try{ off(); }catch(e){ /* 已随场景释放 */ } }
				prepared();
			};
			const onEnd = opts && opts.onEnd;
			try{
				// 先还原(相机、播放来源)再告诉应用沉浸结束
				const inst = instRef.current;
				return await enterBabylonXR(scene, {
					...(opts || {}),
					// 指向星体看详情 / 锁定 / 点空处读天区(详情与平面画面详情卡同一出处,选中同步到平面画面)
					inspect: ()=>planetariumInspect(inst),
					// 拖太阳 / 月亮改时间、描二十八宿:天空几何与时钟(天文馆自己的换算与投影),星宿图形用画星官的那份数据
					sky: ()=>planetariumSky(inst),
					cosmos: ()=>realRef.current,
					asterisms: CHINESE_ASTERISMS,
					// 面板「找星」「天象」两页与观测地点(找到了转过去、跳到那一刻、换个纬度看天)
					guide: (sky)=>skyGuide(inst, { sky, asterisms: CHINESE_ASTERISMS, makePath: (o)=>createSkyPath(window.BABYLON, inst, sky, o), makeMeteors: (o)=>createMeteors(window.BABYLON, inst, sky, o) }),
					// 「从外面看」:天文馆切到天球外观的场景(不动相机;沉浸里的视角由头显那边的人节点管)
					sceneMode: (mode)=>{ if(inst && !inst._isUnmounted && inst.renderer && typeof inst.renderer.setSceneMode === 'function'){ inst.renderer.setSceneMode(mode); } },
					// 沉浸里换语言:当场重画名牌(经事件的重画靠窗口逐帧回调,沉浸时未必跑)
					repaintLabels: ()=>{ if(inst && !inst._isUnmounted && inst.renderer && typeof inst.renderer.repaintTextLabels === 'function'){ inst.renderer.repaintTextLabels(); } },
					// 离屏模拟头显的帧率不作数(机器忙时很低):keepSky 时不换画法,由它自己叫 easeSky 来验
					onStruggle: ()=>!(window.__horosaXRProbe && window.__horosaXRProbe.keepSky) && !!realRef.current && realRef.current.ease(),
					onEntered: (session)=>{ inXrRef.current = session || true; if(realRef.current){ realRef.current.immerse(true, ()=>roomVeil(session)); } if(!linesOff){ linesOff = installXrSkyLines(inst, scene); } },
					onEnd: ()=>{ undo(); if(onEnd){ onEnd(); } },
				});
			}catch(e){
				undo();
				throw e;
			}
		},
	}), []);
	return (
		<div className="quest-pane quest-pane-planetarium" style={{ height }}>
			<PlanetariumMain
				height={height}
				fields={fields}
				fieldsAry={[]}
				dispatch={noopDispatch}
				hook={hook}
				instanceRef={instRef}
				ref={mainRef}
				active
			/>
		</div>
	);
}

export default forwardRef(PlanetariumPane);
