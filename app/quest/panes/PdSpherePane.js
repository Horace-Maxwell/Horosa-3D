// 主限法天球:桌面版 AstroPDSphere 原样挂载。已落库口径 / 构参 / 改口径后回写 fields
// 全部走桌面版主限页同一组纯函数(direction/main/pdRequest + fetchFields)。
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { releaseThreeRenderer } from '../xr/releaseGl';
import AstroPDSphere from '../../components/astro3d/AstroPDSphere';
import { appliedPdConfigFor, buildPrimaryDirectionRequestFor } from '../../components/direction/main/pdRequest';
import { buildPrimaryDirectionFetchFields, normalizePdYears } from '../../components/direction/main/fetchFields';
import { L } from '../questI18n';
import { isConverseRow } from '../../components/astro3d/pdSphereMath';
import { registerSceneText } from '../questCanvasLang';
import { pdPointEnglish } from '../xr/paneInspect';
import { retrying } from '../xrLoading';

// 播放一条方向时天球上方的说明卡:平面版拼的是中文短名(「逆向 Converse 0°47′ · 天右60° → 海」),翻不干净;
// 这里在它交给引擎的那一刻按这一行的结构化数据登记一份英文对照,画布按当前语言取用(换语言重画也跟着换)
function arcText(arc){
	const n = Math.abs(Number(arc));
	if(!Number.isFinite(n)){ return `${arc || ''}`; }
	let d = Math.floor(n);
	let m = Math.round((n - d) * 60);
	if(m >= 60){ m = 0; d += 1; }
	return `${d}°${m < 10 ? '0' : ''}${m}′`;
}
const proto = AstroPDSphere && AstroPDSphere.prototype;
if(proto && typeof proto.selectAndPlay === 'function' && !proto.selectAndPlay.questWrapped){
	const orig = proto.selectAndPlay;
	const wrapped = function selectAndPlay(idx){
		const rows = typeof this.shownRows === 'function' ? this.shownRows() : null;
		const row = rows ? rows[idx] : null;
		const eng = this.engine;
		if(!row || !eng || typeof eng.playRow !== 'function'){
			return orig.call(this, idx);
		}
		const own = Object.prototype.hasOwnProperty.call(eng, 'playRow');
		const play = eng.playRow;
		eng.playRow = function playRow(i, card, ...rest){
			registerSceneText(card, `${isConverseRow(row) ? 'Converse' : 'Direct'} ${arcText(row.arc)} · ${pdPointEnglish(row.prom)} → ${pdPointEnglish(row.sig)}`);
			return play.call(this, i, card, ...rest);
		};
		try{
			return orig.call(this, idx);
		}finally{
			if(own){ eng.playRow = play; }else{ delete eng.playRow; }
		}
	};
	wrapped.questWrapped = true;
	proto.selectAndPlay = wrapped;
}

const PD_FRAME_LAYERS = [['ecliptic', '黄道', 'Ecliptic'], ['equator', '赤道', 'Equator'], ['grid', '网格', 'Grid'], ['horizon', '地平', 'Horizon'], ['meridian', '子午', 'Meridian'], ['primeVertical', '卯酉', 'Prime vertical'], ['labels', '标注', 'Labels']];

function PdSpherePane({ height, fields, chartObj, onReplaceFields }, ref){
	const sphereRef = useRef(null);
	const mounted = useRef(true);
	useEffect(()=>()=>{ mounted.current = false; }, []);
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
		// 沉浸面板:天球框架圈的显隐,走天球工具条勾选框同一条路(组件状态 + 引擎图层)
		xrSurface(){
			const inst = sphereRef.current;
			if(!inst){
				return null;
			}
			return {
				toggles: {
					list: ()=>PD_FRAME_LAYERS.map(([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: ((inst.state && inst.state.frameLayers) || {})[k] !== false })),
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
			const { enterThreeXR } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/threeXR'));
			const { shadowMethods } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/xrSupport'));
			const { pdSphereInspect } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/paneInspect'));
			const { repaintTextSprites } = await import('../../components/astro3d/labelSprite');
			return enterThreeXR({
				renderer: e.renderer, scene: e.scene, camera: e.camera, radius: e.radius, wake: (n)=>e.wake && e.wake(n),
				// 等授权 / 开场时模块被卸掉或换了实例(渲染器已释放):拿到会话也不往下进
				alive: ()=>mounted.current && !!e.renderer && !e.disposed && !!(sphereRef.current && sphereRef.current.engine === e),
				suspend: ()=>shadowMethods(e, { render: ()=>{} }),   // 沉浸时天球自己的窗口循环停画,头显帧循环照画
				// 指向点看坐标与相关方向、点一条就播放;天球的 1 像素细线在头显里几乎看不见:换粗线、淡线托亮、名牌放大
				inspect: ()=>pdSphereInspect(sphereRef.current),
				legible: { widthPx: 3.2, opacityFloor: 0.6, minDeg: 1.0, maxBoost: 2.5 },
				repaintLabels: ()=>repaintTextSprites(),   // 沉浸里换语言当场重画名牌(同 3D 星盘)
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
