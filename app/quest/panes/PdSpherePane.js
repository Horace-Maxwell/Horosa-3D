// 主限法天球:桌面版 AstroPDSphere 原样挂载。已落库口径 / 构参 / 改口径后回写 fields
// 全部走桌面版主限页同一组纯函数(direction/main/pdRequest + fetchFields)。
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { releaseThreeRenderer } from '../xr/releaseGl';
import AstroPDSphere from '../../components/astro3d/AstroPDSphere';
import PDSphereEngine from '../../components/astro3d/PDSphereEngine';
import { PD_LABEL_INK } from '../../components/astro3d/pdSphere/sceneConst';
import { appliedPdConfigFor, buildPrimaryDirectionRequestFor } from '../../components/direction/main/pdRequest';
import { buildPrimaryDirectionFetchFields, normalizePdYears } from '../../components/direction/main/fetchFields';
import { createPdPlayer, pdSphereInspect, pdSurface } from '../xr/pdInspect';
import { createStay, pinPrograms } from '../xr/keep';
import { retrying } from '../xrLoading';
import { L } from '../questI18n';

// 桌面版先把名牌整句译好再画。英文名牌在头显里另有一套短写(挤在一圈点里,见 questCanvasLang.js 的 SCENE_SHORT),要拿到原文才认得
PD_LABEL_INK.scope = '';

// 人在头显里时,网页上那张画布没人看得见。引擎一建好却当场就画一帧:编的是平面用的着色器,进头显还得另编一份,
// 加载画面白白停一下。沉浸会话开着就不画;会话结束后这一页会整个重挂(画布是借来的,见 xr/glPool.js),到那时照画
const drawFlat = PDSphereEngine.prototype.render;
PDSphereEngine.prototype.render = function(...a){
	const pool = typeof window !== 'undefined' ? window.__horosaGlPool : null;
	return pool && pool.live && pool.live() ? undefined : drawFlat.apply(this, a);
};
// 桌面版画好以后隔 0.6 秒先编一遍播放用的平面着色器:头显里用不上,白占画面那条线;换走了歇着的天球(见 xr/keep.js)被它往显卡里写一笔还会叫不醒
const warmFlat = PDSphereEngine.prototype._warmPlayback;
if(warmFlat){
	PDSphereEngine.prototype._warmPlayback = function(...a){
		const pool = typeof window !== 'undefined' ? window.__horosaGlPool : null;
		return pool && pool.live && pool.live() ? undefined : warmFlat.apply(this, a);
	};
}

// 改推运方法要写回的只有推运自己的几项。桌面版那个函数还拿 chartObj 的生辰、地点、宫制盖掉 fields:
// 刚换盘、刚挪时刻(新盘还没算好)或算不出来时 chartObj 是上一盘的,一存就把上一盘的生日写进这一盘
const PD_ALSO = ['predictive', 'showPdBounds', 'termsVariant'];
const isPdField = (k)=>(k.startsWith('pd') && k !== 'pdaspects') || PD_ALSO.includes(k);

function PdSpherePane({ height, fields, chartObj, onReplaceFields }, ref){
	const sphereRef = useRef(null);
	const mounted = useRef(true);
	// 播放的快慢、停在此刻跟着天球组件走:面板、信息卡、手势用的是同一个
	const player = useRef(null);
	const playerOf = (inst)=>{
		if(!player.current || player.current.inst !== inst){ player.current = { inst, it: createPdPlayer(inst) }; }
		return player.current.it;
	};
	useEffect(()=>()=>{ mounted.current = false; }, []);
	// 换走了留着没拆的 { e 天球引擎, stay }(见 xr/keep.js)。与另两个模块不同:渲染器就是平面上那一份,停下时先照退出那样把天球还原,
	// 叫醒时照从平面上进来那样再换一遍 —— 省下的是重新挂这一页、重新取数、重新建场与编着色器
	const hold = useRef(null);
	const drop = ()=>{ const h = hold.current; hold.current = null; if(h){ h.stay.drop(); } };
	useLayoutEffect(()=>drop, []);
	// 卸载(换模块)时:等宿主拆完画布再交还上下文(见 xr/releaseGl.js)
	useLayoutEffect(()=>()=>{
		const e = sphereRef.current && sphereRef.current.engine;
		if(e && e.renderer){ releaseThreeRenderer(e.renderer); }
	}, []);
	// 沉浸模式:取桌面版组件里的 three.js 场景(AstroPDSphere → engine)
	useImperativeHandle(ref, ()=>({
		isReady(){
			const e = sphereRef.current && sphereRef.current.engine;
			return !!(e && e.renderer);
		},
		kept: ()=>!!hold.current && hold.current.stay.ok(),
		dropKept: drop,
		// 沉浸面板:播放,与桌面版「显示」小窗、年龄轴里的同一批开关(见 xr/pdInspect.js)
		xrSurface(){
			const inst = sphereRef.current;
			return inst ? pdSurface(inst, playerOf(inst)) : null;
		},
		async enterXR(opts){
			const inst = sphereRef.current;
			const e = inst && inst.engine;
			if(!e || !e.renderer){
				throw new Error(L('主限法天球还没画好', 'the primary-direction sphere isn’t ready yet'));
			}
			const { enterThreeXR } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/threeXR'));
			const { createPdRig } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/pdRig'));
			const { createPace, quietShaders, warmUp } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/opening'));
			const { repaintTextSprites } = await import('../../components/astro3d/labelSprite');
			// 等授权 / 开场时模块被卸掉或换了实例(渲染器已释放):拿到会话也不往下进
			const alive = ()=>mounted.current && !!e.renderer && !e.disposed && !!(sphereRef.current && sphereRef.current.engine === e);
			const was = hold.current && hold.current.e === e && hold.current.stay.resting ? hold.current : null;
			if(!was){ drop(); }else if(!was.stay.wake()){ drop(); throw new Error('叫不醒'); }      // 应用会把这一页重新挂一次
			const loud = quietShaders(e.renderer);      // 这份渲染器平面上接着用:出来时放回
			const rig = createPdRig(inst, playerOf(inst), {
				// 沉浸里选过推运,画布上方那一行字会撑高 / 变矮;会话开着时 three 不许改画布大小,结束后补量一次
				onEnd: ()=>{ loud(); setTimeout(()=>{ if(mounted.current && sphereRef.current === inst){ inst.measureAndEnsureEngine(); } }, 0); },
			});
			// 换模块进来的:趁加载画面还在,先换成头显里的画法(名牌那张大字图也在这时建),着色器、贴图、顶点都备好,头一帧就画得出来。
			// 从平面上点进来的不备:要趁着刚点的那一下申请会话,平面上也早画过了
			const pace = createPace({ xr: (opts && opts.xr) || null, gone: ()=>!alive() });
			const it = was || { e, stay: createStay({ renderer: e.renderer, close: ()=>it.loud(), canRest: ()=>it.rig.canRest(), rest: ()=>{ pinPrograms(e.renderer, [e.scene]); it.rig.rest(); player.current = null; } }) }, { stay } = it;
			Object.assign(it, { rig, loud });
			hold.current = it;
			stay.begin(opts && opts.keep);
			let early = null;
			try{
				if(pace.shown || was){
					early = rig.begin();
					await warmUp(e.renderer, e.scene, { pace, bare: true });
					pace.check();
				}
				return await enterThreeXR({
					renderer: e.renderer, scene: e.scene, camera: e.camera, radius: e.radius, wake: (n)=>e.wake && e.wake(n),
					alive,
					suspend: ()=>{ const back = early || rig.begin(); early = null; return (how)=>{ if(!stay.leave(how)){ back(); } }; },   // 沉浸时天球自己的窗口循环停画,头显帧循环照画
					staying: ()=>stay.staying(),
					inspect: ()=>pdSphereInspect(inst, playerOf(inst)),
					// 天球的 1 像素细线在头显里几乎看不见:换粗线、淡线托亮。名牌自己按视角定大小(xr/pdLabels.js),这里不再放大
					legible: { widthPx: 3.2, opacityFloor: 0.6, minDeg: 0 },
					repaintLabels: ()=>repaintTextSprites(),   // 沉浸里换语言当场重画名牌(同 3D 星盘)
					...rig.hooks,
				}, { ...opts, warm: !!was && (!opts || opts.brisk !== false), onEnd: ()=>{ if(!stay.resting){ drop(); } if(opts && opts.onEnd){ opts.onEnd(); } } });
			}catch(err){
				if(early){ early(); }
				loud();
				drop();
				throw err;
			}
		},
	}), []);
	const ctx = { chartObj, fields };
	const applied = appliedPdConfigFor(ctx);
	const ext = applied.ext;
	const buildRequest = useCallback((obj, override)=>buildPrimaryDirectionRequestFor({ chartObj, fields }, obj, override || {}), [chartObj, fields]);
	// 天球工具条「计算」:与桌面版主限页 applyPrimaryDirectionConfig 同口径写回 fields → 主盘重算 → 天球按新口径重取
	const onPdConfigApply = useCallback((pdMethod, pdTimeKey, pdYears, options)=>{
		const years = pdYears !== undefined && pdYears !== null ? normalizePdYears(pdYears) : applied.pdYears;
		const built = buildPrimaryDirectionFetchFields(fields, chartObj, pdMethod, pdTimeKey, years, options || {}), next = { ...fields };
		Object.keys(built).filter(isPdField).forEach((k)=>{ next[k] = built[k]; });
		onReplaceFields(next);
	}, [fields, chartObj, applied.pdYears, onReplaceFields]);
	return (
		<div className="quest-pane quest-pane-pdsphere" style={{ height }}>
			<AstroPDSphere
				ref={sphereRef}
				value={chartObj}
				height={height}
				active
				pdMethod={applied.pdMethod}
				pdTimeKey={applied.pdTimeKey}
				pdYears={applied.pdYears}
				pdType={applied.pdType}
				pdDirect={applied.pdDirect}
				pdConverse={applied.pdConverse}
				pdAntiscia={applied.pdAntiscia}
				pdTerms={applied.pdTerms}
				pdProjection={ext.pdProjection}
				pdFrame={ext.pdFrame}
				pdFramework={ext.pdFramework}
				pdParallel={ext.pdParallel}
				pdRaptParallel={ext.pdRaptParallel}
				pdTimeKeyCustom={ext.pdTimeKeyCustom}
				pdSignificators={ext.pdSignificators}
				pdPromissorTypes={ext.pdPromissorTypes}
				pdExtra={ext.pdExtra}
				termsVariant={ext.termsVariant}
				buildRequest={buildRequest}
				onPdConfigApply={onPdConfigApply}
			/>
		</div>
	);
}

export default forwardRef(PdSpherePane);
