// 主限法天球:桌面版 AstroPDSphere 原样挂载。已落库口径 / 构参 / 改口径后回写 fields
// 全部走桌面版主限页同一组纯函数(direction/main/pdRequest + fetchFields)。
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import AstroPDSphere from '../../components/astro3d/AstroPDSphere';
import { appliedPdConfigFor, buildPrimaryDirectionRequestFor } from '../../components/direction/main/pdRequest';
import { buildPrimaryDirectionFetchFields, normalizePdYears } from '../../components/direction/main/fetchFields';

const PD_FRAME_LAYERS = [['ecliptic', '黄道'], ['equator', '赤道'], ['grid', '网格'], ['horizon', '地平'], ['meridian', '子午'], ['primeVertical', '卯酉'], ['labels', '标注']];

function PdSpherePane({ height, fields, chartObj, onReplaceFields }, ref){
	const sphereRef = useRef(null);
	const mounted = useRef(true);
	useEffect(()=>()=>{ mounted.current = false; }, []);
	// 沉浸模式:取桌面版组件里的 three.js 场景(AstroPDSphere → engine)
	useImperativeHandle(ref, ()=>({
		isReady(){
			const e = sphereRef.current && sphereRef.current.engine;
			return !!(e && e.renderer);
		},
		// 沉浸面板:天球框架圈的显隐,走天球工具条勾选框同一条路(组件状态 + 引擎图层)
		xrSurface(){
			const inst = sphereRef.current;
			if(!inst){
				return null;
			}
			return {
				toggles: {
					list: ()=>PD_FRAME_LAYERS.map(([k, label])=>({ id: `toggle:${k}`, label, on: ((inst.state && inst.state.frameLayers) || {})[k] !== false })),
					toggle: (k)=>{
						const fl = (inst.state && inst.state.frameLayers) || {};
						const on = fl[k] === false;
						inst.setState({ frameLayers: { ...fl, [k]: on } });
						if(inst.engine && inst.engine.setFrameLayers){ inst.engine.setFrameLayers({ [k]: on }); }
					},
				},
			};
		},
		async enterXR(opts){
			const e = sphereRef.current && sphereRef.current.engine;
			if(!e || !e.renderer){
				throw new Error('主限法天球还没画好');
			}
			const { enterThreeXR } = await import(/* webpackChunkName: "quest-xr" */ '../xr/threeXR');
			const { shadowMethods } = await import(/* webpackChunkName: "quest-xr" */ '../xr/xrSupport');
			return enterThreeXR({
				renderer: e.renderer, scene: e.scene, camera: e.camera, radius: e.radius, wake: (n)=>e.wake && e.wake(n),
				// 等授权 / 开场时模块被卸掉或换了实例(渲染器已释放):拿到会话也不往下进
				alive: ()=>mounted.current && !!e.renderer && !e.disposed && !!(sphereRef.current && sphereRef.current.engine === e),
				suspend: ()=>shadowMethods(e, { render: ()=>{} }),   // 沉浸时天球自己的窗口循环停画,头显帧循环照画
			}, opts);
		},
	}), []);
	const ctx = { chartObj, fields };
	const applied = appliedPdConfigFor(ctx);
	const ext = applied.ext;
	const buildRequest = useCallback((obj, override)=>buildPrimaryDirectionRequestFor({ chartObj, fields }, obj, override || {}), [chartObj, fields]);
	// 天球工具条「计算」:与桌面版主限页 applyPrimaryDirectionConfig 同口径写回 fields → 主盘重算 → 天球按新口径重取
	const onPdConfigApply = useCallback((pdMethod, pdTimeKey, pdYears, options)=>{
		const years = pdYears !== undefined && pdYears !== null ? normalizePdYears(pdYears) : applied.pdYears;
		onReplaceFields(buildPrimaryDirectionFetchFields(fields, chartObj, pdMethod, pdTimeKey, years, options || {}));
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
