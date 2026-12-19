// 3D 星盘:桌面版 AstroChartMain3D 原样挂载。显示项取桌面版缺省(AstroConst 与 app 模型初值同一出处)。
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import AstroChartMain3D from '../../components/astro3d/AstroChartMain3D';
import * as AstroConst from '../../constants/AstroConst';
import { retrying } from '../xrLoading';

const noopDispatch = ()=>{};

function Chart3DPane({ height, fields, chartObj, onChange }, ref){
	const hook = useRef({}).current;
	const mainRef = useRef(null);
	const mounted = useRef(true);
	useEffect(()=>()=>{ mounted.current = false; }, []);
	// 沉浸模式:取桌面版组件里的 three.js 场景(AstroChartMain3D → chart3dRef → astro3d)
	useImperativeHandle(ref, ()=>({
		isReady(){
			const a = mainRef.current && mainRef.current.chart3dRef && mainRef.current.chart3dRef.astro3d;
			return !!(a && a.renderer);
		},
		xrSurface(){
			return null;   // 3D 星盘没有额外的面板项:时间 / 命盘 / 视角 / 地面由面板通用部分管
		},
		async enterXR(opts){
			const a = mainRef.current && mainRef.current.chart3dRef && mainRef.current.chart3dRef.astro3d;
			if(!a || !a.renderer){
				throw new Error('3D 星盘还没画好');
			}
			const { enterThreeXR } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/threeXR'));
			const { shadowMethods } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/xrSupport'));
			const { chart3dInspect, chart3dInsideHide } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/paneInspect'));
			const { chartAspects } = await retrying(()=>import(/* webpackChunkName: "quest-xr" */ '../xr/aspectStrum'));
			const { repaintTextSprites } = await import('../../components/astro3d/labelSprite');
			return enterThreeXR({
				renderer: a.renderer, scene: a.scene, camera: a.camera, radius: a.radius, wake: (n)=>a.wake && a.wake(n),
				// 等授权 / 开场时模块被卸掉或换了实例(渲染器已释放):拿到会话也不往下进
				alive: ()=>mounted.current && !a.disposed && !!(mainRef.current && mainRef.current.chart3dRef && mainRef.current.chart3dRef.astro3d === a),
				// 沉浸时:头显的帧循环每帧照画,星盘自己的窗口循环停画(否则在帧外往头显画布上画);
				// 换时间 / 命盘不走补间(补间靠窗口 rAF 推进,沉浸时未必跑),直接按新盘重建
				suspend: ()=>shadowMethods(a, { render: ()=>{}, canMorph: ()=>false }),
				// 指向星体看详情 / 锁定(桌面版提示卡同一出处);头显里线加粗、小字放大;站在球心时藏起球心的地球
				inspect: ()=>chart3dInspect(a),
				// 拨响相位线:星盘此刻画着的相位线(两端对回行星、查出相位)
				strings: ()=>chartAspects(a),
				legible: { widthPx: 2.6, opacityFloor: 0.5 },
				insideHide: ()=>chart3dInsideHide(a),
				// 沉浸里换语言:窗口的逐帧回调可能不走(经事件的重画要等退出),当场重画名牌,头显帧循环接着画
				repaintLabels: ()=>repaintTextSprites(),
			}, opts);
		},
	}), []);
	return (
		<div className="quest-pane quest-pane-chart3d" style={{ height }}>
			<AstroChartMain3D
				ref={mainRef}
				value={chartObj}
				onChange={onChange}
				fields={fields}
				fieldsAry={[]}
				height={height}
				currentTab="astrochart3D"
				chartDisplay={AstroConst.CHART_DEFAULTOPTS}
				planetDisplay={AstroConst.DEFAULT_OBJECTS}
				lotsDisplay={AstroConst.DEFAULT_LOTS}
				showPlanetHouseInfo={0}
				showAstroMeaning={0}
				dispatch={noopDispatch}
				hook={hook}
			/>
		</div>
	);
}

export default forwardRef(Chart3DPane);
