// 天文馆:桌面版 PlanetariumMain 原样挂载(观测时间地点取当前命盘;改时间 / 地点 / 播放都在天文馆自己的控件里)。
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { releaseBabylonEngine } from '../xr/releaseGl';
import PlanetariumMain from '../../components/planetarium/PlanetariumMain';

import { findPlanetariumScene } from '../xr/babylonXR';
import { installSkyLines } from '../xr/skyLines';
import DateTime from '../../components/comp/DateTime';
import { clockIn } from '../questProfile';
import { L } from '../questI18n';
import { skyStepArgs } from '../questXrBridge';

const noopDispatch = ()=>{};
// 沉浸面板里的播放档与常用图层(与平面画面同名同义;更细的图层仍在平面画面里调)
const PLAY_SPEEDS = [[0, '暂停', 'Pause'], [1, '实时', 'Real time'], [60, '60 倍', '60×'], [3600, '3600 倍', '3600×']];
const XR_LAYERS = [
	['stars', '恒星', 'Stars'], ['constellationLines', '星座连线', 'Constellations'], ['starNames', '星名', 'Star names'], ['milkyWay', '银河', 'Milky Way'],
	['ground', '地面', 'Ground'], ['atmosphere', '大气', 'Atmosphere'], ['horizon', '地平', 'Horizon'], ['ecliptic', '黄道', 'Ecliptic'], ['equator', '赤道', 'Equator'], ['su28', '二十八宿', 'Lunar mansions'],
];

// 进沉浸前的两处准备,返回还原函数(可重复调用,只还原一次):
// ① 平面画面停在「天球外观」:先无动画切回地表观测。沉浸是站在地面上看(地面、大气、折射都按地表口径);
//    且退出时 Babylon 会把头显位置写回进入前的那台相机,写到外观相机上它会缩进球心。退出后再切回外观(存的偏好本就没动)
// ①' 平面正在切视角的过渡动画:当场切完(地表),不留一个跑完会抢相机的动画;
//    地表相机的位置先记下、退出后放回 —— Babylon 退出时把头显位置(站姿约 1.5、第一帧前退出则是 0)写进进入前的相机,
//    地表观测的眼高(5)就被改掉了
// ② 播放改由沉浸帧循环驱动:沉浸期间浏览器的逐帧回调可能不走,开了「实时 / 60 倍」天球也不动。
//    用一个常驻的渲染前观察者取排着的那一帧(Babylon 在通知途中新加的观察者会在同一轮里被调到,逐帧重排会原地死循环)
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
		let pending = null;
		const obs = scene.onBeforeRenderObservable.add(()=>{
			const cb = pending;
			pending = null;
			if(cb){ cb(); }
		});
		inst.setPlaybackFrameSource({
			request: (cb)=>{ pending = cb; return cb; },
			cancel: (id)=>{ if(pending === id){ pending = null; } },
		});
		undo.push(()=>{
			scene.onBeforeRenderObservable.remove(obs);
			if(!inst._isUnmounted){
				inst.setPlaybackFrameSource(null);   // 播放中就从最后一帧接着用浏览器逐帧播
			}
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
	const lines = installSkyLines(typeof window !== 'undefined' ? window.BABYLON : null, scene, {
		getStarMesh: ()=>(inst && inst.renderer && inst.renderer.starMesh) || null,   // 星表重建会换网格,每帧现取
	});
	return lines ? ()=>lines.dispose() : ()=>{};
}

// 「此刻」:现在这一时刻,按当前观测时区记钟面(观测地点不变;平面上改过观测地点时跟那里的时区)。与另两个模块的「此刻」同义;
// 平面画面那颗「回到命盘时间」是回到命盘的时刻,不是此刻
export function observationNow(fields, now = new Date(), zoneNow = null){
	const zone = zoneNow || (fields && fields.zone && fields.zone.value) || '+08:00';
	const c = clockIn(zone, now);
	const dt = new DateTime();
	dt.setZone(zone);
	const t = dt.parse(`${c.date} ${c.time}`, 'YYYY-MM-DD HH:mm:ss');
	if(t && typeof t.calcJdn === 'function'){
		t.calcJdn();
	}
	return t;
}

function PlanetariumPane({ height, fields }, ref){
	const hook = useRef({}).current;
	const mainRef = useRef(null);   // 外层载入壳(看载入失败)
	const instRef = useRef(null);   // 天文馆页组件实例:沉浸面板调它自己的时间 / 播放 / 图层方法(与平面画面同一套)
	// 卸载(换模块)时:布局清理先于宿主组件的卸载,在这里记下引擎,等宿主拆完画布再交还上下文(见 xr/releaseGl.js)
	useLayoutEffect(()=>()=>{
		const scene = findPlanetariumScene();
		const engine = scene && typeof scene.getEngine === 'function' ? scene.getEngine() : null;
		if(engine){ releaseBabylonEngine(engine); }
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
			return {
				time: {
					label: ()=>(inst.state.time && inst.state.time.format ? inst.state.time.format('YYYY-MM-DD HH:mm') : ''),
					step: (amount, unit)=>{
						// 从画面上的那一刻起算(播放中是最后一帧,与宿主 stepTime 同)
						const args = skyStepArgs(inst.playbackLastFrameTime || inst.state.time, amount, unit);
						if(args){ inst.stepTime(args[0], args[1]); }
					},
					now: ()=>inst.jumpToTime(observationNow(inst.props.fields, new Date(), inst.state.time && inst.state.time.zone)),
				},
				play: {
					options: ()=>PLAY_SPEEDS.map(([v, zh, en])=>({ id: `play:${v}`, label: L(zh, en), active: (inst.state.speed || 0) === v })),
					set: (v)=>inst.changeSpeed(v),
				},
				toggles: {
					list: ()=>XR_LAYERS.map(([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: !!(inst.state.layers && inst.state.layers[k]) })),
					toggle: (k)=>inst.toggleLayer(k),
				},
			};
		},
		async enterXR(opts){
			const { enterBabylonXR } = await import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/babylonXR');
			const { planetariumInspect } = await import(/* webpackChunkName: "quest-xr-babylon" */ '../xr/planetariumInspect');
			const scene = findPlanetariumScene();
			if(!scene){
				throw new Error('天文馆还没画好');
			}
			const prepared = prepareForXR(instRef.current, scene);
			let linesOff = null;
			const undo = ()=>{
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
					// 「从外面看」:天文馆切到天球外观的场景(不动相机;沉浸里的视角由头显那边的人节点管)
					sceneMode: (mode)=>{ if(inst && !inst._isUnmounted && inst.renderer && typeof inst.renderer.setSceneMode === 'function'){ inst.renderer.setSceneMode(mode); } },
					// 沉浸里换语言:当场重画名牌(经事件的重画靠窗口逐帧回调,沉浸时未必跑)
					repaintLabels: ()=>{ if(inst && !inst._isUnmounted && inst.renderer && typeof inst.renderer.repaintTextLabels === 'function'){ inst.renderer.repaintTextLabels(); } },
					onEntered: ()=>{ if(!linesOff){ linesOff = installXrSkyLines(inst, scene); } },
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
