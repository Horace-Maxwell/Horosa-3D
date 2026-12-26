// 3D 星盘:桌面版 AstroChartMain3D 原样挂载,「浑天仪」与「简洁」两种画法都在。显示哪些星体、希腊点与盘面选项见 chartPrefs.js(缺省同桌面版)。
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import AstroChartMain3D from '../../components/astro3d/AstroChartMain3D';
import { STYLE_ARMILLARY } from '../../components/astro3d/astro3dMain/sceneConst';
import { releaseThreeRenderer } from '../xr/releaseGl';
import { retrying } from '../xrLoading';
import { EMPTY_DESK } from '../questDesk';
import { L } from '../questI18n';
import { useShownFields } from './shownFields';
import { chartPrefs } from '../chartPrefs';
import { hush } from '../xr/skyball/hush';
import { createStay } from '../xr/keep';

const noopDispatch = ()=>{};
const engineOf = (main)=>(main && main.chart3dRef && main.chart3dRef.astro3d) || null;
// 浑天仪那一包没下载成(宿主提示过「请再点一次」):平面里等人再点,进头显就换成简洁画法
const ballLost = (main)=>!!main && main.state.look === STYLE_ARMILLARY && !main.state.ball && !main._ballAsked;
const ready = (main)=>{
	const x = engineOf(main);
	if(!x){ return ballLost(main); }
	return main.state.look === STYLE_ARMILLARY ? !!(x.sky && x.now) : !!x.renderer;
};

function Chart3DPane({ height, fields, chartObj, onChange, desk = EMPTY_DESK }, ref){
	const shownFields = useShownFields(fields, desk.profile);
	const [prefs, setPrefs] = useState(chartPrefs.get);
	useEffect(()=>chartPrefs.subscribe(setPrefs), []);
	const hook = useRef({}).current;
	const mainRef = useRef(null);
	const mounted = useRef(true);
	useEffect(()=>()=>{ mounted.current = false; }, []);
	// 换走了留着的那一套 { stay, enter }(见 xr/keep.js)
	const hold = useRef(null);
	const drop = ()=>{ const h = hold.current; hold.current = null; if(h){ h.stay.drop(); } };
	useLayoutEffect(()=>drop, []);
	// 卸载(换模块)时:等宿主拆完画布再交还上下文(见 xr/releaseGl.js)。浑天仪在平面上是二维画布,没有上下文可还
	useLayoutEffect(()=>()=>{
		const x = engineOf(mainRef.current);
		if(x && x.renderer && x.renderer.domElement){ releaseThreeRenderer(x.renderer); }
	}, []);
	useImperativeHandle(ref, ()=>({
		// 换模块途中应用隔一会儿来问一次:平面那张画布没人看得见,引擎一有了就让它先歇着(见 hush.js;不在头显里它什么都不做)
		isReady(){ hush(engineOf(mainRef.current)); return ready(mainRef.current); },
		// 面板项由沉浸会话自己给(两种画法各有各的,见 xr/skyball/panel.js);时间、命盘、模块由面板通用部分管
		xrSurface: ()=>null,
		kept: ()=>!!hold.current && hold.current.stay.ok(),
		dropKept: drop,
		async enterXR(opts){
			if(hold.current && hold.current.stay.ok()){ return hold.current.enter(opts); }      // 停着的那一套还好好的:叫醒它
			drop();
			const main = mainRef.current;
			if(!ready(main)){
				throw new Error(L('3D 星盘还没画好', 'the 3D chart isn’t ready yet'));
			}
			const [{ enterThreeXR }, { createChartTarget, lookReady, otherLook, rememberLook }, { createPace, maxAniso, quietShaders, roomVeil }, THREE] = await Promise.all([
				retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/threeXR')), retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/skyball/chartTarget')), retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/opening')), retrying(()=>import('three')),
			]);
			const alive = ()=>mounted.current && mainRef.current === main;
			const paceOf = (o)=>createPace({ xr: (o && o.xr) || null, gone: ()=>!alive() }), pace = paceOf(opts);
			const seeRoom = (o)=>{ const held = o && o.xr && o.xr.holding ? o.xr.holding() : null; if(held){ session.target.room(roomVeil(held)); } };      // 看不看房间先告诉它:头一帧才知道的话,整座仪器要重排一回
			const wanted = main.state.look;
			// 等一种画法挂好:最多 ms 毫秒(进沉浸要趁着刚点的那一下,等久了浏览器不认)
			const settled = async (look, ms)=>{ const t0 = Date.now(); while(alive() && !lookReady(main, look)){ if(Date.now() - t0 > ms){ return false; } await new Promise((r)=>setTimeout(r, 30)); } return alive(); };
			// 换成另一种只为这一次:存着的选择不动
			const fallBack = async ()=>{ const next = otherLook(wanted); main.changeLook(next); rememberLook(wanted); return settled(next, 3500); };
			if(ballLost(main) || !(await settled(wanted, 1200))){
				if(!alive()){ throw new Error(L('模块已关闭', 'this page was closed')); }
				if(!(await fallBack())){ throw new Error(L('3D 星盘还没画好', 'the 3D chart isn’t ready yet')); }
			}
			const renderer = new THREE.WebGLRenderer({ antialias: true });
			let done = false, session = null, stay = null;
			const close = ()=>{
				if(done){ return; }
				done = true;
				[()=>session && session.close(), ()=>renderer.dispose(), ()=>releaseThreeRenderer(renderer)].forEach((f)=>{ try{ f(); }catch(e){ /* 会话已经没了,能还多少还多少 */ } });
			};
			try{
				renderer.setPixelRatio(1);
				quietShaders(renderer); maxAniso(renderer);
				session = createChartTarget({ main, renderer, alive });
				seeRoom(opts);
				// 在加载画面后面一小步一小步备齐,头一帧就画得出来(见 chartTarget 的 open)
				try{ await session.open(main.state.look, pace); }catch(e){
					session.close();
					if(pace.gone()){ throw e; }      // 半路关了、退出了:不是装不起来
					// 这一种在头显里装不起来(着色器、显存):换另一种
					console.error('[沉浸] 3D 星盘', e);
					if(main.state.look !== wanted || !(await fallBack())){ throw e; }
					await session.open(main.state.look, pace);
				}
				stay = createStay({ renderer, close, canRest: ()=>main.state.look === wanted && session.canRest(), rest: session.rest });
				if(session.stayBy){ session.stayBy(stay); }
				const go = (o)=>{ stay.begin(o && o.keep); return enterThreeXR(session.target, { ...o, onEnd: ()=>{ if(!stay.resting){ drop(); stay.drop(); } if(o && o.onEnd){ o.onEnd(); } } }); };
				// 叫醒再进。哪一步不行都整个拆掉、报错:应用会从头搭一遍
				const enter = async (o)=>{
					try{
						if(!alive() || !stay.wake()){ throw new Error('叫不醒'); }
						seeRoom(o);
						await session.rouse(paceOf(o));
						return await go({ ...o, warm: !o || o.brisk !== false });
					}catch(e){ drop(); throw e; }
				};
				hold.current = { stay, enter };
				return await go(opts);
			}catch(e){
				drop();
				close();
				throw e;
			}
		},
	}), []);
	return (
		<div className="quest-pane quest-pane-chart3d" style={{ height }}>
			<AstroChartMain3D
				ref={mainRef}
				value={chartObj}
				onChange={onChange}
				fields={shownFields}
				fieldsAry={[]}
				height={height}
				currentTab="astrochart3D"
				chartDisplay={prefs.display}
				planetDisplay={prefs.planets}
				lotsDisplay={prefs.lots}
				showPlanetHouseInfo={0}
				showAstroMeaning={0}
				dispatch={noopDispatch}
				hook={hook}
			/>
		</div>
	);
}

export default forwardRef(Chart3DPane);
