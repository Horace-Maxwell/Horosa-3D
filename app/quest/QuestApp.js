// 头显版应用壳:顶栏(模块切换 / 当前命盘 / 界面大小 / 语言 / 沉浸)+ 当前模块铺满其余空间 + 命盘面板 + 启动屏。
// 三个 3D 模块是桌面版同一份组件;算盘请求经本地计算通道进头显里的计算引擎(quest/engine)。
import React, { Component, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import ReactDOM from 'react-dom';
import { createDeferredResizeObserver } from '../utils/deferredResizeObserver';
import { ConfigProvider, message } from 'antd';
import zhCN from 'antd/es/locale/zh_CN';
import enUS from 'antd/es/locale/en_US';
import 'moment/locale/zh-cn';
// 全站样式:与桌面版布局层同样以 CSS Modules 方式引入(文件里的 :global 块只有这样才生效)
import appGlobalStyles from '../layouts/app.less';
import './quest.less';
import { XQButton, XQDropdown } from '../components/xq-ui';
import XQIcon from '../components/xq-icons';
import { applyAppearanceToDocument, APPEARANCE_DARK } from '../utils/appearance';
import { cachedChart, fetchChart } from '../services/astro';
import { fieldsToParams } from '../models/astro/fields';
import { recordSeedsForFieldWrite } from '../utils/newChartSeeds';
import { randomStr } from '../utils/helper';
import { getEngine } from './engine/engineClient';
import { installSceneLabelLang } from './questCanvasLang';
import { lastQuestComputeError, startAppCharts } from './engine/routes';
import { QUEST_ENGINE_BASE } from './questBoot';
import { forgetNext, noteChart, stocked } from './questStock';
import BootScreen from './BootScreen';
import { xrBoot, setXrLoading, xrLoadingText, XR_FAIL_READ_MS, XR_STALL_MS, CRASH_AGAIN_MS, retrying } from './xrLoading';
import ProfilePanel from './ProfilePanel';
import { nowProfile, homeNowProfile, deviceNowProfile, profileToFields, profileFromFields, skyProfile, keepSettings, patchFields, settleZone, profileSummary, profileDisplayName, momentInRange, yearLimitText } from './questProfile';
import { chartPrefs } from './chartPrefs';
import { MAX_PROFILES, draftShelf, loadProfiles, saveProfile, removeProfile, loadSession, saveSession, newProfileId } from './questStore';
import { SCALE_PRESETS, readScalePref, applyScale } from './questScale';
import { I18N_SCOPE_ATTR } from '../utils/scriptModeScope';
import { MODULES } from './questModules';
import { KEEP_RELAY, KEEP_TRIM_MS, KEEP_WARM, PaneSlot, deafen, heapFull, keepMax, sameStamp, stampOf } from './paneShelf';
import { registerQuestPwa, subscribePwa, applyPwaUpdate, askContentVersion } from './questPwa';
import AboutPanel from './AboutPanel';
import { immersiveSupported } from './xr/xrSupport';
import { createSessionKeeper } from './xr/sessionKeeper';
import { installGlPool } from './xr/glPool';
import { buildXrPanelState, freshPages, runXrAction, launchedAsApp } from './questXrBridge';
import { createChartPage } from './xr/chartPage';
import { createAboutPage } from './xr/aboutPage';
import { forgetResults, isErased } from './eraseAll';
import XrEntry from './XrEntry';
import { L, LANGS, getLang, setLang, onLangChange } from './questI18n';

// 三维场景画在画布上的名牌(方位 / 圈名 / 星名)随界面语言换写法:模块一加载就挂上(引擎建场景时就按当前语言画)
installSceneLabelLang();

const NONE = {};
const moduleNeedsChart = (key)=>!!(MODULES.find((m)=>m.key === key) || {}).needsChart;
// 「没算出来」又没有更具体的原因:状态里存这个记号,显示时按当前语言写(切语言后跟着换)
const NO_CHART = 'quest:no-chart';
// 引擎自己出了事(线程没了、结果读不出来):同样存记号。原话是给开发的人看的,又只有一种语言
const ENGINE_DOWN = 'quest:engine-down';
const ENGINE_DOWN_CODES = ['engine.failed', 'engine.crashed', 'engine.bad_json'];
const ENGINE_AFTER_MS = 500;     // 天空出来以后隔这么久放引擎起来(让路,见 engine/engineClient.js)
const CHART_NOTE_MS = 3000;
const PLACE_WAIT_MS = 4000;   // 认所在城市最多等这么久(城市库没下载下来等),之后先按北京算
// 引擎只回一句内部的错(param error)时换成人话
const failureMessage = (f)=>{
	if(f === NO_CHART){ return L('没能算出这一盘', 'Couldn’t calculate this chart'); }
	if(f === ENGINE_DOWN){ return L('计算引擎停了,过一会儿再试', 'The calculation engine stopped. Try again in a moment.'); }
	return /param error/i.test(`${f}`) ? L('这个日期或地点算不了,换一个试试', 'This date or place can’t be calculated. Try another one.') : f;
};

// 当前命盘(天文馆挂载之前先算好它的天空用);settled = 地点定下来了(首次打开要先认头显在哪座城市)
const skyFields = { current: null, settled: Promise.resolve() };
const loadSky = ()=>import(/* webpackChunkName: "quest-planetarium" */ './panes/PlanetariumPane');
const LOAD = {
	planetarium: ()=>loadSky().then((m)=>m.preload(skyFields.settled.then(()=>skyFields.current)).then(()=>m)),
	chart3d: ()=>import(/* webpackChunkName: "quest-chart3d" */ './panes/Chart3DPane'),
	pdsphere: ()=>import(/* webpackChunkName: "quest-pdsphere" */ './panes/PdSpherePane'),
};
// 脚本取不到隔一会儿再取两次(头显无线网一时断开很常见);还不行由 PaneBoundary 接住
const lazyPane = (key)=>memo(lazy(()=>retrying(LOAD[key])));      // 应用自己的开关变了不必连它一起重画:要的东西都从属性给(换语言看 lang)
const PANES = { planetarium: lazyPane('planetarium'), chart3d: lazyPane('chart3d'), pdsphere: lazyPane('pdsphere') };

// 某一页载入或画的时候出错:只换掉这一页。不接住的话 React 会把整个应用卸掉,头显里会话跟着结束、应用被关
class PaneBoundary extends Component{
	constructor(props){
		super(props);
		this.state = { broken: false };
	}
	static getDerivedStateFromError(){
		return { broken: true };
	}
	componentDidCatch(){
		const { module, onBroken } = this.props;
		PANES[module] = lazyPane(module);   // 失败的结果 React 会一直记着:换一个新的,下次重新取
		onBroken(module);
	}
	render(){
		// 赶在这一页被拆掉之前说一声:拆的时候引擎会结束会话(见 QuestApp 的 leaveBroken)
		if(this.state.broken && this.props.onThrow){ this.props.onThrow(this.props.module); }
		return this.state.broken ? this.props.fallback : this.props.children;
	}
}
export const QUEST_GLOBAL_STYLES = appGlobalStyles;   // 引用一次,免得被当成无用导入摇掉

function initialProfile(){
	const session = loadSession();
	if(session && session.profileId){
		const hit = loadProfiles().find((p)=>p.id === session.profileId);
		if(hit){
			return hit;
		}
	}
	return homeNowProfile() || nowProfile();
}

// 两份命盘看的是同一刻、同一处
const sameMoment = (a, b)=>['id', 'date', 'time', 'zone'].every((k)=>a[k] === b[k]) && ['gpsLat', 'gpsLon'].every((k)=>(a.place || {})[k] === (b.place || {})[k]);

function initialModule(){
	const session = loadSession();
	const m = session && session.module;
	return MODULES.some((x)=>x.key === m) ? m : 'planetarium';
}

// 舞台高度(布局像素,与桌面版组件的 height 同一口径):挂载时同步量一次,之后跟 ResizeObserver。
// 只靠 ResizeObserver 不行 —— 它的回调跟着画面帧走,页面没在出帧(头显休眠 / 标签页在后台)时永远等不到,模块就挂不上。
function useStageHeight(ref){
	const [h, setH] = useState(0);
	useLayoutEffect(()=>{
		const el = ref.current;
		if(!el){
			return undefined;
		}
		const measure = ()=>{
			const next = Math.floor(el.clientHeight);
			setH((prev)=>(Math.abs(prev - next) > 2 ? next : prev));
		};
		measure();
		window.addEventListener('resize', measure);
		const ro = createDeferredResizeObserver(measure);   // 统一入口:回调挪到下一帧、同帧多次合并
		if(ro){
			ro.observe(el);
		}
		return ()=>{
			window.removeEventListener('resize', measure);
			if(ro){ ro.disconnect(); }
		};
	}, [ref]);
	return h;
}

// 界面语言:切了整个应用重画(界面上的字都是渲染时按当前语言取的);根元素的 lang 跟着换(读屏 / 断词 / 字体回退)
function useQuestLang(){
	const [lang, setLangState] = useState(getLang);
	useEffect(()=>onLangChange(setLangState), []);
	useEffect(()=>{
		document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
		document.title = L('星阙 3D', 'Horosa 3D');
	}, [lang]);
	return lang;
}

export default function QuestApp(){
	const lang = useQuestLang();
	const engine = useMemo(()=>getEngine({ baseUrl: QUEST_ENGINE_BASE }), []);
	const [engineState, setEngineState] = useState(engine.getState());
	const [profiles, setProfiles] = useState(()=>loadProfiles());
	const [profile, setProfile] = useState(initialProfile);
	const [fields, setFields] = useState(()=>profileToFields(profile));
	const [placed, setPlaced] = useState(()=>profile.id !== 'now' || !!homeNowProfile());
	const [chartObj, setChartObj] = useState(null);
	const [computing, setComputing] = useState(false);
	const [failure, setFailure] = useState(null);
	const [again, setAgain] = useState(0);      // 同一张盘再算一遍(上回没算出来,又点了要命盘的模块)
	const [module, setModule] = useState(initialModule);
	const [early] = useState(()=>placed && stocked(fields));      // 头显里存着这一刻的星历:天文馆不等引擎就画得出来(见 questStock.js)
	const [sheetOpen, setSheetOpen] = useState(false);
	const [aboutOpen, setAboutOpen] = useState(false);
	const [contentVersion, setContentVersion] = useState(null);
	const openAbout = ()=>{
		setAboutOpen(true);
		askContentVersion().then((v)=>{ if(mountedRef.current){ setContentVersion(v); } });
	};
	const closeAbout = useCallback(()=>setAboutOpen(false), []);
	const [scalePref, setScalePref] = useState(readScalePref);
	const [pwa, setPwa] = useState({});
	const [xrOk, setXrOk] = useState(false);
	const [xrOn, setXrOn] = useState(false);
	const [wiped, setWiped] = useState(false);       // 资料清掉以后:页面上那些都是清掉以前的,换成一句话
	const [xrWant, setXrWant] = useState(null);      // 想自动进天球的模块(启动时 / 面板里换模块后);就绪了就进
	const [entryOpen, setEntryOpen] = useState(false); // 「进入天球」入口(网页里打开、或自动进入没被允许时)
	const [paneReadyOf, setPaneReadyOf] = useState(null);   // 哪个模块画好了(记模块名:刚换模块那一拍,上一个的「画好了」不能算数)
	const paneReady = paneReadyOf === module;
	const [tries, setTries] = useState(NONE);      // 每一页重新挂过几回(加一 = 拆掉重挂)
	const again1 = (key)=>setTries((t)=>({ ...t, [key]: (t[key] || 0) + 1 }));
	const [paneBroken, setPaneBroken] = useState(null);     // 脚本没下载下来 / 画的时候出错的模块
	const [notice, setNotice] = useState(null);
	// 一页一个把手;paneRef 总指着看得见的那一页
	const paneRefs = useRef({}).current;
	const refOf = (key)=>{ if(!paneRefs[key]){ paneRefs[key] = { current: null }; } return paneRefs[key]; };
	const moduleRef = useRef(module);
	moduleRef.current = module;
	const paneRef = useMemo(()=>({ get current(){ return refOf(moduleRef.current).current; } }), []);      // eslint-disable-line react-hooks/exhaustive-deps
	// 换走了还留着没拆的几页 → 停下那一刻画的是什么(见 paneShelf.js、xr/keep.js),先停的在前。只在一场会话里留
	const [kept, setKeptState] = useState(NONE);
	const keptRef = useRef(kept);
	const setKept = (next)=>{ keptRef.current = next; setKeptState(next); };
	const without = (key)=>{ const { [key]: gone, ...rest } = keptRef.current; return rest; };
	const woken = useRef(new Set()).current;      // 这一场里停过又叫醒过的:回到平面窗口要重新挂一次
	const brokenRef = useRef(false);              // 眼前这一页画不下去了才走的:不留
	const drawn = useRef({}).current;             // 每一页最近一次照着画的 { fields, chartObj, lang }
	const xrExitRef = useRef(null);
	const mountedRef = useRef(true);
	// 应用整个卸载时(关页、热更新)还在沉浸里:把会话关掉,不留一个没人管的头显会话
	useEffect(()=>()=>{
		mountedRef.current = false;
		const k = keeperRef.current;
		if(k){ k.unpark(); }   // 真退出,不是换模块
		if(xrExitRef.current){
			try{ xrExitRef.current(); }catch(e){ /* 已在结束中 */ }
		}
		if(k && k.state === 'parked'){ k.endForReal(); }
	}, []);
	const xrSwitchRef = useRef(null);
	// 人在头显里、这一页坏了(画的时候抛错,或一连很多帧画不出来):会话不结束,换到天文馆;坏的就是天文馆则重来一次,
	// 紧接着又坏就照常退出(会话结束)。返回要不要由应用去叫引擎撒手
	const crashAt = useRef(0);
	const goodRef = useRef(null);   // 最近一次真进去过的模块
	const leaveBroken = ()=>{
		const k = keeperRef.current;
		if(!k || k.state !== 'live' || !mountedRef.current){
			return false;
		}
		brokenRef.current = true;
		if(!xrSwitchRef.current){
			if(module === 'planetarium'){
				const again = Date.now() - crashAt.current < CRASH_AGAIN_MS;
				crashAt.current = Date.now();
				if(again){ return !!xrExitRef.current; }
			}
			goodRef.current = null;
			xrSwitchRef.current = 'planetarium';
			setXrLoading({ ...xrLoadingText({ engine: engineState, module: 'planetarium' }), sub: '' });
		}
		k.park();
		return !!xrExitRef.current;
	};
	const leaveBrokenRef = useRef(leaveBroken);
	leaveBrokenRef.current = leaveBroken;
	const paneThrew = useCallback((key)=>{ if(key === moduleRef.current){ leaveBrokenRef.current(); } }, []);
	const paneGone = useCallback((key)=>{
		// 停着的那一份坏了:扔掉就是,正看着的那一页、会话都不受牵连;正要叫醒它的,从头搭一遍再进
		if(keptRef.current[key]){ forget(key); return; }
		setPaneBroken(key);
		if(xrSwitchRef.current && xrExitRef.current){ xrExitRef.current(); }
	}, []);      // eslint-disable-line react-hooks/exhaustive-deps
	// 会话管家(见 xr/sessionKeeper.js):整个应用只开一个沉浸会话。装好的头显应用里会话一结束系统就关掉应用,
	// 所以换模块时会话不结束,停在管家手里(画加载点),新模块画好了交给它的引擎
	const keeperRef = useRef(null);
	const startingRef = useRef(false);
	const lostRef = useRef(false);      // 换模块当中人退出去了:早先排着的「自动进入」全不作数 —— 照进就会另开一个会话,把人又拉回头显里
	const broke = ()=>{ const b = xrBoot(); if(b){ b.broke = true; } };      // 画不下去了才退,不是人要退(见 site/xr-boot.js)
	const keeper = ()=>{
		if(!keeperRef.current && typeof navigator !== 'undefined' && navigator.xr){
			const b0 = xrBoot();
			keeperRef.current = createSessionKeeper({
				// 申请会话经启动脚本记一笔(见 site/xr-boot.js):它管着「会话没了自动回来」与「别的页面来要会话」
				...(b0 && b0.request ? { xr: { isSessionSupported: (...a)=>navigator.xr.isSessionSupported(...a), requestSession: (...a)=>b0.request(...a) } } : {}),
				// 换模块加载中用户按系统键退出了:不再自动进
				onLost: ()=>{ lostRef.current = true; xrSwitchRef.current = null; if(mountedRef.current){ setXrWant(null); } closeShelf(); freshPane(); },
				// 新模块迟迟接不上(载入失败等):会话已结束,改弹入口
				onTimeout: ()=>{ broke(); if(mountedRef.current){ setXrWant(null); setEntryOpen(true); } closeShelf(); },
				onLeave: ()=>{ const b = xrBoot(); if(b){ b.leaving = true; } if(startingRef.current){ broke(); } },      // 还没进成就结束的是引擎出错,不是人要退
				onCrash: ()=>{ broke(); if(leaveBrokenRef.current()){ xrExitRef.current(); } },
				makePainter: xrBoot() ? xrBoot().createPainter : null,
			});
		}
		return keeperRef.current;
	};
	// 停着的会话没人接了(作废 / 失败 / 卸载):真结束,不把人困在加载画面里
	const dropParked = ()=>{ const k = keeperRef.current; if(k && k.state === 'parked'){ k.endForReal(); } };
	const glPoolRef = useRef(null);
	// 会话真没了、这一页却是在会话里挂上的:画布借的是回收池的上下文,平面窗口里是空白的 —— 重新挂一次才看得见
	const freshPane = ()=>{
		window.setTimeout(()=>{
			const k = keeperRef.current;
			if(!mountedRef.current || (k && k.state !== 'none')){ return; }
			const key = moduleRef.current, was = woken.has(key);
			woken.clear();
			if(was || (glPoolRef.current && glPoolRef.current.onPage())){ again1(key); }
		}, 0);
	};
	// —— 换走了还留着的几页 ——
	const dropPane = (key)=>{ const p = refOf(key).current; if(p && typeof p.dropKept === 'function'){ try{ p.dropKept(); }catch(e){ console.error('[quest] 拆停着的一页', e); } } };
	// 不要停着的这一份了:显卡上的先还掉,页面重新挂(看得见的)或就此拆掉
	function forget(key){
		if(!keptRef.current[key]){ return; }
		dropPane(key);
		if(key === moduleRef.current){ needPicture(); }
		if(mountedRef.current){ ReactDOM.unstable_batchedUpdates(()=>{ setKept(without(key)); again1(key); }); }
	}
	// 会话真没了:停着的全拆。正要叫醒的那一页也在里头,它看得见 —— 重新挂一次(见 freshPane)
	const closeShelf = ()=>{
		const keys = Object.keys(keptRef.current);
		keys.forEach(dropPane);
		if(keys.includes(moduleRef.current)){ woken.add(moduleRef.current); }
		if(keys.length && mountedRef.current){ setKept(NONE); }
	};
	// 这一页此刻该画的 / 它停着时画的,是不是一回事
	const chartRef = useRef(chartObj), langRef = useRef(lang);
	chartRef.current = chartObj; langRef.current = lang;
	const stampNow = (key)=>stampOf(moduleNeedsChart(key), { fields: fieldsRef.current, chartObj: chartRef.current, lang: langRef.current });
	const fits = (key)=>sameStamp(keptRef.current[key], stampNow(key));
	// 要从头搭了:本来想着不画加载画面的,这就画
	const needPicture = ()=>{ const k = keeperRef.current; if(k && k.pictureNow){ k.pictureNow(); } };
	// 换到哪一页都走这里:停着的那一份对不上了,就重新挂
	const goModule = (key)=>{ if(keptRef.current[key] && !fits(key)){ forget(key); } if(!keptRef.current[key]){ needPicture(); } setModule(key); };
	const stageRef = useRef(null);
	// 沉浸期间画面高度定住:进出头显时容器高度可能一闪为 0 或抖动,那会把 3D 画面卸掉 / 改尺寸(沉浸中改渲染尺寸三维库会拒绝)
	const stageHLive = useStageHeight(stageRef);
	const stageHHeld = useRef(0);
	const sessionOpen = !!keeperRef.current && keeperRef.current.state !== 'none', holdH = xrOn || sessionOpen;      // 换模块当中(会话停在管家手里)也算:新挂上的一页不能赶上容器正在抖
	if(stageHLive > 0 && (!holdH || !stageHHeld.current)){
		stageHHeld.current = stageHLive;
	}
	// 一打开就在头显里时,平面窗口可能还没有高度:给个常用值,不然模块一直不挂载、加载画面没有尽头
	const stageH = (holdH && stageHHeld.current > 0 ? stageHHeld.current : stageHLive) || (sessionOpen ? 720 : 0);
	const enteringRef = useRef(false);
	const chartSeq = useRef(0);
	const fieldsRef = useRef(fields);
	fieldsRef.current = fields;
	skyFields.current = fields;
	// 正看着的那一盘换过几回(换盘、挪时刻、存盘都算):等城市查出来才有结果的「此刻」,等的时候人已经换了别的,就不再换上去
	const turns = useRef(0);
	const turned = ()=>{ turns.current += 1; return turns.current; };

	useEffect(()=>{
		applyAppearanceToDocument(APPEARANCE_DARK, APPEARANCE_DARK);
		document.documentElement.classList.add('quest-root');
		const unsub = engine.subscribe(setEngineState);
		engine.start();
		if(!early && module === 'planetarium'){ engine.release(); }      // 天文馆这回用不上存货(换了城市、时区):引擎别再让路
		const unsubPwa = subscribePwa(setPwa);
		applyScale(readScalePref());
		LOAD[initialModule()]().catch(()=>{});   // 引擎启动的同时先取第一个模块的脚本,引擎一好就能画
		const boot = xrBoot();
		// 会话期间换模块,显卡上下文与画面图层循环用(见 xr/glPool.js):头显浏览器不归还图层占的显存,换几次就被系统关掉
		glPoolRef.current = installGlPool(()=>{
			const k = keeperRef.current;
			if(k && k.state !== 'none'){ return k.session; }
			return boot && boot.state === 'live' ? boot.session : null;
		});
		immersiveSupported().then(async (ok)=>{
			// 启动脚本一打开就申请了会话(见 site/xr-boot.js):等它有结果,有会话就接过来,第一个模块画好后交给它的引擎
			const early = ok && boot && boot.promise ? await boot.promise : null;
			if(!mountedRef.current){
				if(early){ try{ early.end(); }catch(e){ /* 已结束 */ } }
				return;
			}
			if(early && boot.state === 'live'){ keeper().adopt(early, boot.painter); }else{ engine.release(); }      // 没进成头显:引擎不用让路
			setXrOk(ok);
			if(ok){
				// 头显上一打开就站进天球:装好的应用(图标启动算一次点按)直接进;网页里打开先给一个大的「进入天球」
				if(launchedAsApp()){
					setXrWant(initialModule());
				}else{
					setEntryOpen(true);
				}
				// 先把沉浸模块取到本地:进入沉浸须在点按后的短时间内发起,不能再等下载
				import(/* webpackChunkName: "quest-xr" */ './xr/threeXR').catch(()=>{});
				import(/* webpackChunkName: "quest-xr-sky" */ './xr/skyTarget').catch(()=>{});
			}
		});
		return ()=>{ unsub(); unsubPwa(); };
	}, [engine]);

	const ready = engineState.ready;
	const needsChart = moduleNeedsChart(module);
	// 这一页现在画不画得出来:引擎好了;或者用不着它 —— 天文馆有存货,要命盘的那两页盘是缓存里现成的
	const open = ready || (needsChart ? !!chartObj : early);

	// 离线缓存:等计算引擎起来(或确定起不来)再装 —— 首次打开时它和应用抢着下载同一批文件,加载会慢一倍
	const engineSettled = ready || engineState.stage === 'failed';
	useEffect(()=>{
		if(engineSettled){ registerQuestPwa(); }
	}, [engineSettled]);

	const chartParamsOf = (f)=>Object.assign(fieldsToParams(f), { cid: null, includePrimaryDirection: false });
	const takeChart = (Result)=>{
		if(!Result || !Result.params){ return false; }
		Result.params.name = fields.name ? fields.name.value : null;
		Result.params.pos = fields.pos ? fields.pos.value : null;
		Result.chartId = randomStr(8);
		setFailure(null);
		setChartObj(Result);
		return true;
	};
	// 引擎还没起来、这一页又等着要盘:先看缓存里有没有;没有就叫引擎起来,照常算
	const peeked = useRef(null);
	const peeking = !ready && needsChart && placed;
	useEffect(()=>{
		if(!peeking){ return; }
		const seq = ++chartSeq.current, mine = ()=>seq === chartSeq.current && mountedRef.current;
		cachedChart(chartParamsOf(fields)).catch(()=>null).then((rsp)=>{
			if(!mine()){ return; }
			const hit = takeChart(rsp && rsp.Result);
			setComputing(!hit);      // 没有:手上若还画着上一盘,别让人拿它当这一盘进去
			if(hit){ peeked.current = fields; }else{ engine.release(); }
		});
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fields, peeking]);

	// 盘:fields 变了且引擎就绪 → 重算(只认最新一发);首次打开等地点认完,不先算一张没人要的
	useEffect(()=>{
		if(!ready || !placed){
			return;
		}
		if(peeked.current === fields && !again){      // 已经从缓存里拿到了:不再排一遍,画着的不重画
			startAppCharts();
			return;
		}
		const seq = ++chartSeq.current;
		setComputing(true);
		startAppCharts();
		const fail = (fallback)=>{
			const err = lastQuestComputeError();
			setFailure(err ? (ENGINE_DOWN_CODES.includes(err.code) ? ENGINE_DOWN : err.message) : fallback);
		};
		fetchChart(chartParamsOf(fields), { silent: true }).then((rsp)=>{
			if(seq !== chartSeq.current || !mountedRef.current){
				return;
			}
			setComputing(false);
			if(!takeChart(rsp && rsp.Result)){ fail(NO_CHART); }
		}).catch((e)=>{
			// 取数本身抛错(或上面整理结果时出错):进度条收起、失败条给出原因,不留未处理的异常
			if(seq !== chartSeq.current || !mountedRef.current){
				return;
			}
			setComputing(false);
			fail((e && e.message) || NO_CHART);
		});
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fields, ready, placed, again]);

	// 等着引擎排的那一盘,引擎却怎么也起不来:不再写「正在排盘」,照实说
	useEffect(()=>{
		if(engineState.stage === 'failed' && needsChart && computing){ setComputing(false); setFailure(ENGINE_DOWN); }
	}, [engineState.stage, needsChart, computing]);

	// 没有上次的命盘、也还不知道头显在哪座城市:按系统时区名在离线城市库里认,把「此刻」换成那里
	useEffect(()=>{
		if(placed){
			return;
		}
		const at = turns.current;
		skyFields.settled = Promise.race([deviceNowProfile(), new Promise((r)=>{ window.setTimeout(r, PLACE_WAIT_MS); })]).catch(()=>null).then((p)=>{
			if(!mountedRef.current){
				return;
			}
			if(p && turns.current === at){   // 等的时候用户已经换了别的命盘、挪了时刻:不动
				const next = keepSettings(profileToFields(p), fieldsRef.current);
				fieldsRef.current = next;
				skyFields.current = next;
				setProfile(p);
				setFields(next);
			}
			setPlaced(true);
		});
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(()=>{
		saveSession({ profileId: profile.id, module });
	}, [profile.id, module]);

	// 存进去没有(头显存储满了会写不进;存满了也不收新的)
	const store = useCallback((p)=>{
		const since = Date.now(), list = saveProfile(p);
		setProfiles(list);
		return !!list[0] && list[0].id === p.id && list[0].updatedAt >= since;
	}, []);
	const applyProfile = useCallback((p, { save } = {})=>{
		const next = keepSettings(profileToFields(p), fieldsRef.current);
		turned();
		fieldsRef.current = next;
		setProfile(p);
		setFields(next);
		if(save && !store(p)){
			message.warning({ content: loadProfiles().length >= MAX_PROFILES ? L(`最多存 ${MAX_PROFILES} 个,这一盘没有存。先删掉几个`, `Not saved: ${MAX_PROFILES} charts is the limit. Delete some first.`) : L('没能存下来', 'Couldn’t save it'), key: 'quest-save' });
		}
		setSheetOpen(false);
	}, [store]);

	const deleteProfile = useCallback((id)=>{
		const p = loadProfiles().find((x)=>x.id === id);
		setProfiles(removeProfile(id));
		chartPage.forget(id);
		if(p){ forgetResults({ ...fieldsToParams(keepSettings(profileToFields(p), fieldsRef.current)), name: p.name }); }
	}, []);

	const profileRef = useRef(profile);
	profileRef.current = profile;
	// 3D 页里改时间 / 地点 / 宫制等:与桌面版同口径改 fields;命盘跟着走(不自动存,存靠「排盘」)
	// 宫制、黄道、主限法口径随手记作「上次亲手设的值」(与桌面版同一套):不记的话,换个命盘、挪一步时间,字段重建就退回出厂值
	const changeCond = useCallback((given)=>{
		const values = settleZone(given, fieldsRef.current, profileRef.current);
		// 出了头显版的年代:不动,说一声;换一份同样的 fields,让页面上敲进去的那一格退回原样
		if(values && values.tm && !momentInRange(values.tm)){
			message.info({ content: yearLimitText(), key: 'quest-years' });
			setFields((f)=>({ ...f }));
			return;
		}
		const next = patchFields(fieldsRef.current, values || {});
		recordSeedsForFieldWrite(fieldsRef.current, next, values);
		if(values && (values.orbs !== undefined || values.orbScale !== undefined)){ chartPrefs.set({ orbs: next.orbs && next.orbs.value, orbScale: next.orbScale && next.orbScale.value }); }      // 容许度也记着,重开还在(见 chartPrefs.js)
		if(values && (values.tm || values.lon !== undefined)){ turned(); }      // 只换宫制之类的不算换了一盘
		fieldsRef.current = next;
		setFields(next);
		setProfile((p)=>profileFromFields(next, p));
	}, []);

	const replaceFields = useCallback((next)=>{
		recordSeedsForFieldWrite(fieldsRef.current, next);
		fieldsRef.current = next;
		setFields(next);
		setProfile((p)=>profileFromFields(next, p));
	}, []);

	// 天文馆里「起盘」:正看着的那一刻、那个地点另起一盘(不自动存,原来那盘不动);旧盘先撤下,免得新开的模块先画一遍旧的
	const castSky = useCallback((sky)=>{
		const p = skyProfile(sky, newProfileId(), profileRef.current), next = { ...sky, southchart: { ...sky.southchart, value: p.southchart ? 1 : 0 } };
		turned();
		fieldsRef.current = next;
		setFields(next);
		setChartObj(null);
		setProfile(p);
	}, []);
	// 桌面版的页面要换页时在窗口上说一声;头显版有的页才换,人在头显里时换模块只走沉浸面板
	useEffect(()=>{
		const go = (e)=>{
			const key = e && e.detail ? e.detail.key : '';
			if(!xrExitRef.current && MODULES.some((m)=>m.key === key)){ goModule(key); }
		};
		window.addEventListener('horosa:navigate', go);
		return ()=>window.removeEventListener('horosa:navigate', go);
	}, []);      // eslint-disable-line react-hooks/exhaustive-deps
	// 页面英文按「在哪一页」查对照。桌面版靠主页签认,头显版没有页签,写在 body 上:弹到 body 下的菜单、浮层也认得
	useLayoutEffect(()=>{
		document.body.setAttribute(I18N_SCOPE_ATTR, (MODULES.find((m)=>m.key === module) || MODULES[0]).page);
		return ()=>document.body.removeAttribute(I18N_SCOPE_ATTR);
	}, [module]);
	const desks = useMemo(()=>MODULES.reduce((all, m)=>({ ...all, [m.key]: { module: m.key, profile, profiles, pick: (p)=>applyProfile(p), manage: ()=>setSheetOpen(true) } }), {}), [profile, profiles, applyProfile]);      // 一页一份:换了模块,停着的那一页拿到的还是原来那份,不必重画

	// 沉浸面板读写应用:每次渲染把最新状态放进 ref,面板按需来取(不随渲染重建面板)
	// 「命盘」「关于」两页的状态放在这里:收起面板、换语言都还在;换模块、菜单回首页时小页收起,改过的命盘草稿留着(见 freshPages)
	const chartPage = useMemo(()=>createChartPage({ shelf: draftShelf }), []);
	const aboutPage = useMemo(()=>createAboutPage(), []);
	const optionOf = (k)=>(fields[k] ? fields[k].value : undefined);
	const xrCtxRef = useRef(null);
	xrCtxRef.current = {
		profile, profiles, module, computing, chartPage, aboutPage,
		failure: failure ? failureMessage(failure) : '',
		options: { hsys: optionOf('hsys'), zodiacal: optionOf('zodiacal'), siderealAyanamsa: optionOf('siderealAyanamsa') },
		applyProfile: (p)=>applyProfile(p),
		// 存盘;recalc = 日期地点也变了,要重算;shown = 正看着的改成什么样(只改名时,存着的和正看着的可以不是同一刻)
		saveProfile: (p, recalc, shown = p)=>{
			const ok = store(p);
			if(recalc){ applyProfile(p); }else{ turned(); setProfile(shown); }
			return ok;
		},
		deleteProfile,
		setOptions: changeCond,
		castSky,
		setNow: ()=>{
			const at = turned(), apply = (p)=>{ if(mountedRef.current && turns.current === at){ applyProfile(p); } };
			deviceNowProfile().then(apply).catch(()=>apply(nowProfile()));
		},
		switchModule: (key)=>{
			// 换模块:先渐暗、再让当前引擎撒手(会话不结束,停在管家手里画加载点),退出回调里换模块并排队自动再进
			// (新引擎接手后先黑、稳了再渐亮,见 xr/fade.js)
			if(!xrExitRef.current){
				return;
			}
			xrSwitchRef.current = key;
			if(failure && moduleNeedsChart(key)){ setFailure(null); setComputing(true); setAgain((n)=>n + 1); }
			setXrLoading({ ...xrLoadingText({ engine: engineState, module: key }), sub: '' });
			// 要去的那一页还好好地留着、画的正是眼下这一盘:马上接得上,不画加载画面。
			// 对的是 fieldsRef,不是状态:「化成盘」同一下里先换盘、后换页,状态要下一次重画才变
			const k = keeper(), to = refOf(key).current, quick = !!keptRef.current[key] && fits(key) && !computing && !failure && !!to && to.kept() && to.isReady();
			if(k){ k.park({ relay: quick && KEEP_RELAY }); }
			xrExitRef.current({ fade: true, ...(quick && KEEP_WARM ? { quick } : {}) });
		},
	};
	// 应用这边变了(开始算、算完、换了盘、出了岔子):开着的面板当场跟上,不等它隔十几帧来比一次
	const xrRefreshRef = useRef(null);
	useEffect(()=>{ if(xrRefreshRef.current){ xrRefreshRef.current(); } }, [computing, failure, profile, profiles, chartObj, lang]);
	const xrPanel = useMemo(()=>{
		const surfaceNow = ()=>(paneRef.current && paneRef.current.xrSurface ? paneRef.current.xrSurface() : null);
		return {
			getState: (tab)=>buildXrPanelState({ ...xrCtxRef.current, surface: surfaceNow() }, tab),
			// 头显里的点按不经 React:一下要改几处状态,并成一回重画
			act: (id)=>{ ReactDOM.unstable_batchedUpdates(()=>{ runXrAction(id, { ...xrCtxRef.current, surface: surfaceNow() }); }); },
			fresh: ()=>freshPages(xrCtxRef.current),
			typing: ()=>chartPage.typing(),
			bindRefresh: (fn)=>{ xrRefreshRef.current = fn; },
			bindExit: (fn)=>{
				xrExitRef.current = fn;
				// 会话还在建、应用已经卸载了:一建好就关掉
				if(!mountedRef.current && fn){
					try{ fn(); }catch(e){ /* 已在结束中 */ }
				}
			},
		};
	}, []);

	const giveUpTimer = useRef(null);
	const whyRef = useRef('');      // 没进成的那一页是为什么:退回去以后在那边说一声
	const cancelGiveUp = ()=>{ window.clearTimeout(giveUpTimer.current); giveUpTimer.current = null; };
	useEffect(()=>cancelGiveUp, []);

	const enterXR = async ({ auto = false } = {})=>{
		// 同步锁:连点两下「进入天球」时,第二下在状态提交前也拦得住(不发起第二个会话)
		if(!paneRef.current || xrOn || enteringRef.current || (auto && lostRef.current)){
			return;
		}
		enteringRef.current = true;
		lostRef.current = false;
		// 换模块后自动再进:会话停在管家手里,新引擎经管家的「xr」申请时拿到的就是它。手动进入时若还停着(按理不会):先真结束
		const k = keeper();
		const parked = !!(k && k.state === 'parked');
		if(parked && !auto){ k.endForReal(); }
		cancelGiveUp();
		brokenRef.current = false;
		const warm = !!keptRef.current[module];      // 叫醒停着的那一份,不是从头搭
		ReactDOM.unstable_batchedUpdates(()=>{ setXrOn(true); setNotice(null); setEntryOpen(false); if(warm){ woken.add(module); setKept(without(module)); } });
		try{
			if(!paneRef.current){
				throw new Error(L('模块已关闭', 'this page was closed'));
			}
			startingRef.current = true;
			await paneRef.current.enterXR({
				// 自动进入(人已经在头显里):引擎搭场景时出错也不结束会话,停回管家手里,由下面的 catch 换一页
				// 会话在它备料时已经没了 = 人自己退出去的:不再另外申请一个
				...(k ? { xr: parked && auto ? { ...k.xr, requestSession: (...a)=>(k.state === 'none' ? Promise.reject(Object.assign(new Error(L('已经退出沉浸模式', 'VR was closed')), { name: 'AbortError' })) : k.xr.requestSession(...a).then((s)=>{ k.park(); return s; })) } : k.xr } : {}),
				// 真进去了(上面那个 enterXR 要到会话结束才返回,不能拿它当准;面板登记退出又比这早):此后引擎结束会话就是退出,不再当「没进成」停着。
				// 途中已经退出(enteringRef 已放下)或已经点了换模块的,不动
				notice: auto ? whyRef.current : '',
				// 收尾时引擎来问:这一套留不留着(下回换回来不用重搭)。只有好好地换去别的模块才留
				brisk: KEEP_WARM,
				keep: ()=>!!k && k.state === 'parked' && !!xrSwitchRef.current && xrSwitchRef.current !== module && !brokenRef.current && keepMax() > 0,
				onStarted: ()=>{
					engine.release(ENGINE_AFTER_MS);
					startAppCharts();      // 天空比引擎先到:这时点「化成平面盘」,排盘等引擎起来,不拿空盘打发
					whyRef.current = '';
					startingRef.current = false;
					if(enteringRef.current){
						goodRef.current = module;
						if(k && !xrSwitchRef.current){ k.unpark(); }
					}
				},
				panel: xrPanel,
				onEnd: ()=>{
					enteringRef.current = false;
					xrExitRef.current = null;
					// 旧模块还在暗下去时人就退出了:会话真没了,点过的换模块作废(真在换时会话停在管家手里)
					const wanted = k && k.state === 'none' ? null : xrSwitchRef.current;
					xrSwitchRef.current = null;
					if(!wanted){
						// 真退出(不是换模块):万一会话还停在管家手里,结束掉
						if(k){ k.unpark(); }
						dropParked();
					}
					// 推迟一拍:会话结束的派发里还有引擎自己的收尾(还原画布、恢复渲染循环),
					// 这时换模块会把旧模块的渲染器先拆掉
					window.setTimeout(()=>{
						if(!mountedRef.current){
							return;
						}
						// 资料清掉了:网页里打开的重新载入。装好的应用窗口多半跟着会话就关了,没关的话重载会把人又拉回头显 —— 只留一句话
						if(isErased()){ dropParked(); if(launchedAsApp()){ setWiped(true); }else{ window.location.reload(); } return; }
						const next = k && k.state === 'none' ? null : wanted;      // 就在这一拍里人退出了:也不换了
						ReactDOM.unstable_batchedUpdates(()=>{      // 并成一回重画:分开的话整页白画三遍,人正看着加载画面
							setXrOn(false);
							const left = refOf(module).current, slept = !!left && typeof left.kept === 'function' && left.kept();
							if(slept && next && next !== module && k.state !== 'none'){ setKept({ ...without(module), [module]: stampOf(moduleNeedsChart(module), drawn[module]) }); }
							else if(slept){ dropPane(module); woken.add(module); }      // 刚停好会话就没了、或又不换了:不留
							if(next){
								if(next === module){ setPaneBroken(null); again1(module); }   // 重来同一页:重新挂一次
								goModule(next);
								setXrWant(next);
							}else{
								closeShelf();
								freshPane();
							}
						});
					}, 0);
				},
			});
			startingRef.current = false;
		}catch(e){
			startingRef.current = false;
			const inside = auto && mountedRef.current && !!k && k.state === 'parked';
			// 人还在头显里、马上要接着进(重搭、换一页):等新的那一页排上了再放下。先放下的话,「没有排着要进的」那一条(见 dropParked)赶在前头把会话结束掉
			if(!inside){ enteringRef.current = false; }
			if(parked && !inside){ dropParked(); }   // 停着的会话没交出去(模块进入前就出错):结束,不把人困在加载画面里
			xrExitRef.current = null;    // 进不去:面板可能已登记过退出,作废(不然以后换模块会去关一个不存在的会话)
			xrSwitchRef.current = null;
			if(!mountedRef.current){
				return;
			}
			if(inside && warm){
				// 停着的那一份没叫醒:从头搭一遍再进,还不行才换一页。三样并成一回:分开的话,旧的那份答的「画好了」会算到新搭的头上,进早了
				console.error('[quest] 停着的一页没叫醒', e);
				needPicture();
				ReactDOM.unstable_batchedUpdates(()=>{ setXrOn(false); again1(module); setXrWant(module); });
				enteringRef.current = false;
				return;
			}
			setXrOn(false);
			if(!inside){ closeShelf(); }
			freshPane();
			if(inside){
				giveUpAuto();   // 人还在头显里:换一页,或说明原因再退出
				enteringRef.current = false;
				return;
			}
			if(e && e.name === 'AbortError'){
				return;   // 用户自己退出的:不提示、不弹入口
			}
			if(auto){
				// 自动进入没被允许(网页里没有点按、或点按已过期):给入口,扳机点一下就进
				setEntryOpen(true);
			}else{
				setNotice(`${L('没能进入天球：', 'Couldn’t enter VR: ')}${(e && e.message) || e}`);
			}
		}
	};

	// 头显里加载画面上的字与进度(启动、换模块共用;不在头显里时只是记着)
	useEffect(()=>{
		if(!xrOn && !giveUpTimer.current){ setXrLoading(xrLoadingText({ engine: open ? { ready: true } : engineState, module, computing, failure: failure ? failureMessage(failure) : '' })); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [engineState, open, module, computing, failure, xrOn, lang]);

	// 排着自动进入、却进不去了。人已经在头显里(会话停在管家手里)时不能直接结束会话 —— 那会把整个应用关掉:
	// 换到不要命盘的天文馆;天文馆也不行,就把原因写在加载画面上,留几秒给人看,再退出
	const giveUpAuto = (reason, why = '')=>{
		const k = keeperRef.current;
		const label = (MODULES.find((m)=>m.key === module) || MODULES[0]).label;
		whyRef.current = why || L(`「${label}」没能打开`, `${label} couldn’t be opened`);
		if(!k || k.state !== 'parked'){
			setXrWant(null);
			setEntryOpen(true);
			return;
		}
		forget(module);      // 进不去的这一份不留在架上
		if(module !== 'planetarium' && (ready || early || engineState.stage !== 'failed')){      // 引擎还没起来也去:天文馆在加载画面上等它
			engine.release();
			goModule('planetarium');
			setXrWant('planetarium');
			return;
		}
		// 天文馆进不去、但刚从一个好好的模块换过来:回那一个(只回一次)
		const back = goodRef.current;
		goodRef.current = null;
		if(back && back !== module && (ready || (moduleNeedsChart(back) && !!chartObj))){
			goModule(back);
			setXrWant(back);
			return;
		}
		if(giveUpTimer.current){
			return;
		}
		setXrLoading({ text: reason || L('这一页没能载入', 'This view couldn’t be loaded'), sub: L('请检查头显的网络连接,退出后重新打开', 'Check the headset’s internet connection, then close and reopen the app.') });
		giveUpTimer.current = window.setTimeout(()=>{
			giveUpTimer.current = null;
			if(mountedRef.current){ setXrWant(null); setEntryOpen(true); if(!reason){ broke(); } dropParked(); }
		}, XR_FAIL_READ_MS);
	};

	// 停着的那一份叫不醒(一直没就绪、说画不出来了):先从头搭一遍,不急着换一页。返回真 = 正在重搭
	const secondTry = ()=>{ if(!keptRef.current[module]){ return false; } forget(module); return true; };

	// 计算引擎没起来(多半首次下载断了):头显里同样说清楚再退出
	useEffect(()=>{
		if(xrWant && !xrOn && !open && engineState.stage === 'failed'){ giveUpAuto(L('计算引擎没能启动', 'The calculation engine didn’t start')); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, xrOn, open, engineState.stage]);

	// 当前模块画好了没有(进天球要等它):入口开着、或排着自动进入时每 300 毫秒看一次;人在头显里看着加载画面等的,每 50 毫秒看一次
	useEffect(()=>{
		setPaneReadyOf(null);
		if(!xrOk || xrOn){
			return undefined;
		}
		let t = null;
		const check = ()=>{
			const ok = !!(paneRef.current && paneRef.current.isReady && paneRef.current.isReady());
			setPaneReadyOf(ok ? module : null);
			if(ok && !entryOpen && !xrWant){ window.clearInterval(t); return; }      // 平面上只等它画好一回(顶栏「进入天球」)
			// 排着自动进入的模块载入失败(画不出来了):不再等,停在管家手里的会话结束、改弹入口(入口上看得到原因)
			if(!ok && xrWant && paneRef.current && typeof paneRef.current.loadFailed === 'function' && paneRef.current.loadFailed()){
				if(!secondTry()){ giveUpAuto(); }
			}
		};
		t = window.setInterval(check, xrWant && keeperRef.current && keeperRef.current.state === 'parked' ? 50 : 300);
		check();
		return ()=>window.clearInterval(t);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrOk, entryOpen, xrWant, xrOn, module, chartObj, tries[module]]);

	// 这一页的脚本没下载下来(首次打开还没存好离线副本、网断了)或画的时候出错
	useEffect(()=>{
		if(paneBroken && paneBroken === module && xrWant && !xrOn){ giveUpAuto(); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [paneBroken, module, xrWant, xrOn]);

	// 加载一直没有进展:计算引擎还在下载时只在加载画面上说一声(网慢就让它慢慢下);引擎好了却迟迟画不出来,按画不出来处理
	useEffect(()=>{
		if(!xrWant || xrOn){
			return undefined;
		}
		const t = window.setTimeout(()=>{
			if(open){ if(!secondTry()){ giveUpAuto(); } return; }
			setXrLoading({ sub: L('网络较慢,还在下载。也可以退出,稍后再打开', 'The connection is slow. Still downloading. You can also close the app and try again later.') });
		}, XR_STALL_MS);
		return ()=>window.clearTimeout(t);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, xrOn, module, open, engineState.stage, computing, tries[module]]);

	// 排着自动进入、要命盘的模块这一盘却算不出来:不再干等(免得用户改好命盘的一刻突然被拉进天球),改弹入口,入口上写明原因
	useEffect(()=>{
		if(failure && xrWant && !xrOn && moduleNeedsChart(xrWant)){ giveUpAuto(undefined, `${L('这一盘没能算出来：', 'This chart couldn’t be calculated: ')}${failureMessage(failure)}`); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [failure, xrWant, xrOn]);

	// 不再排着自动进入(作废 / 改弹入口 / 失败)时,停在管家手里的会话结束 —— 不然人停在加载画面里
	useEffect(()=>{
		if(!xrWant && !enteringRef.current){ dropParked(); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant]);
	useEffect(()=>()=>{ dropParked(); }, []);

	// 排着的自动进入只对它要的那个模块有效:用户在平面里换了别的模块,就作废(免得以后切回来突然进天球);
	// 人在头显里看着加载画面时(会话停在管家手里)改成进新选的那个
	useEffect(()=>{
		cancelGiveUp();
		setPaneBroken(null);
		const k = keeperRef.current;
		const inside = !!k && k.state === 'parked';
		setXrWant((w)=>(w && w !== module ? (inside ? module : null) : w));
	}, [module]);

	useEffect(()=>{
		// 要命盘的模块这一盘算失败了 / 还在算:手上那张是上一盘,不拿它进(失败时上面那条改弹入口;在算就等算完再进)
		if(xrWant && xrWant === module && paneReady && !xrOn && !((failure || computing) && moduleNeedsChart(xrWant))){
			if(keptRef.current[module] && !fits(module)){ forget(module); return; }      // 等着进的工夫里又换了盘、换了语言:停着的那一份不作数了
			setXrWant(null);
			enterXR({ auto: true });
		}
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, module, paneReady, xrOn, failure, computing]);

	// 进来一阵子、引擎也闲着了:把下次打开要用的存好(天文馆存一段星历、记下那片天;看某一刻的盘,盘本身在请求缓存里,只记一笔)
	// 记的是「下次真会打开的那一盘」,不是眼前这一盘:起了没存的,下次开的是「此刻」;存过又改了没存的,开的是存着的那份
	const stocking = ready && placed && (xrOn || paneReady), settled = !!chartObj && !failure && !computing, opened = useRef(false);
	useEffect(()=>{
		if(opened.current){ forgetNext(); }      // 换了盘、存了、删了:上一笔作废,过几秒再记
		opened.current = true;
	}, [profile, profiles]);
	useEffect(()=>{
		if(!stocking || module !== 'planetarium'){ return undefined; }
		const next = initialProfile();
		let stop = null, over = false;
		loadSky().then((m)=>{ if(!over){ stop = m.keepStocked({ fields: profileToFields(next), live: next.id === 'now' }); } }).catch(()=>{});
		return ()=>{ over = true; if(stop){ stop(); } };
	}, [stocking, module, profile, profiles]);
	useEffect(()=>{
		if(!stocking || module === 'planetarium' || profile.id === 'now' || !settled || !sameMoment(initialProfile(), profile)){ return undefined; }
		const t = window.setTimeout(noteChart, CHART_NOTE_MS);
		return ()=>window.clearTimeout(t);
	}, [stocking, module, fields, profile, profiles, settled]);

	// 换了语言:停着的几页全是旧语言写的,拆掉
	useEffect(()=>{ Object.keys(keptRef.current).forEach((key)=>{ if(!fits(key)){ forget(key); } }); }, [lang]);      // eslint-disable-line react-hooks/exhaustive-deps
	// 停着的超出了上限、网页内存吃紧:进来一阵子再拆最早停下的
	useEffect(()=>{
		if(!xrOn || kept === NONE){ return undefined; }
		const t = window.setTimeout(()=>{ const keys = Object.keys(keptRef.current); keys.slice(0, heapFull() ? keys.length : Math.max(0, keys.length - keepMax())).forEach(forget); }, KEEP_TRIM_MS);
		return ()=>window.clearTimeout(t);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrOn, kept]);

	// 藏着的不接键盘,回来了再接
	useLayoutEffect(()=>{ if(stageRef.current){ stageRef.current.querySelectorAll('.quest-slot').forEach((el)=>deafen(el, el.classList.contains('is-parked'))); } }, [module, kept]);

	const changeScale = (pref)=>{
		setScalePref(pref);
		applyScale(pref);
	};

	const moduleMeta = MODULES.find((m)=>m.key === module);
	// 要命盘的模块:没有盘、这一盘还在算、或算失败了(后两种手上那张是上一盘,和顶栏写的命盘对不上)都不能进
	const chartBlocked = !!needsChart && (!chartObj || !!failure || computing);
	// 语言切换:显示「另一种」语言的名字(用那种语言写,认得的人一眼看见)
	const otherLang = LANGS.find((l)=>l.id !== lang) || LANGS[0];
	const failureText = failure ? `${L('这一盘没能算出来：', 'This chart couldn’t be calculated: ')}${failureMessage(failure)}` : '';

	// 一页一格:看得见的那一页,加上换走了还留着的(藏着、停在藏起来那一刻,见 paneShelf.js)
	const slot = ({ key, page, label })=>{
		const Pane = PANES[key], seen = key === module, waits = seen && needsChart && !chartObj;
		if(seen && !waits){ drawn[key] = { fields, chartObj, lang }; }
		return (
			<div key={`${key}:${tries[key] || 0}`} className={`quest-slot${seen ? '' : ' is-parked'}`} aria-hidden={seen ? undefined : true} {...{ [I18N_SCOPE_ATTR]: page }}>
				<PaneSlot parked={!seen}>
					{waits ? (
						<div className="quest-placeholder">{failure ? '' : L('正在排盘…', 'Calculating chart…')}</div>
					) : (
						<PaneBoundary
							module={key} onThrow={paneThrew} onBroken={paneGone}
							fallback={(
								<div className="quest-placeholder">
									<span>{L(`${label}没能载入,请检查网络`, `${label} couldn’t be loaded. Check your connection.`)}</span>
									<XQButton size="large" onClick={()=>{ setPaneBroken(null); again1(key); }}>{L('重试', 'Try again')}</XQButton>
								</div>
							)}
						>
							<Suspense fallback={<div className="quest-placeholder">{L(`正在载入${label}…`, `Loading ${label}…`)}</div>}>
								{stageH > 0 ? (
									<Pane
										ref={refOf(key)}
										height={stageH}
										fields={fields}
										chartObj={chartObj}
										onChange={changeCond}
										onReplaceFields={replaceFields}
										desk={desks[key]}
										onCast={castSky}
										lang={lang}
									/>
								) : null}
							</Suspense>
						</PaneBoundary>
					)}
				</PaneSlot>
			</div>
		);
	};

	if(wiped){
		return (
			<div className="quest-placeholder">
				<span>{L('资料已清掉,可以关掉这个窗口', 'Your data has been erased. You can close this window.')}</span>
				<XQButton size="large" onClick={()=>window.location.reload()}>{L('重新打开', 'Open again')}</XQButton>
			</div>
		);
	}

	return (
		<ConfigProvider locale={lang === 'zh' ? zhCN : enUS} autoInsertSpaceInButton={false}>
			<div className="quest-app horosa-workspace-shell">
				<header className="quest-bar">
					<div className="quest-brand" aria-label={L('星阙 3D', 'Horosa 3D')}>
						<span className="quest-brand-mark">{L('星阙', 'Horosa')}</span>
						<span className="quest-brand-sub">3D</span>
					</div>
					<nav className="quest-modules" aria-label={L('模块', 'Modules')}>
						{MODULES.map((m)=>(
							<button
								key={m.key} type="button"
								className={`quest-module${m.key === module ? ' is-active' : ''}`}
								aria-pressed={m.key === module}
								disabled={xrOn}
								onClick={()=>goModule(m.key)}
							>
								<XQIcon name={m.icon} />
								<span>{m.label}</span>
							</button>
						))}
					</nav>
					<div className="quest-bar-tail">
						{pwa.updateReady ? (
							<XQButton size="large" type="primary" disabled={xrOn} onClick={applyPwaUpdate}>{L('更新到新版本', 'Update to new version')}</XQButton>
						) : null}
						<button type="button" className="quest-profile-chip" disabled={xrOn} onClick={()=>setSheetOpen(true)} aria-haspopup="dialog">
							<XQIcon name="user" />
							<span className="quest-profile-chip-name">{profileDisplayName(profile)}</span>
							<span className="quest-profile-chip-summary">{profileSummary(profile)}</span>
						</button>
						{xrOk ? (
							<XQButton
								size="large" type="primary" iconName="sphere3d"
								disabled={xrOn || !open || chartBlocked || !paneReady}
								onClick={()=>enterXR()}
							>
								{xrOn ? L('在天球里', 'In VR') : L('进入天球', 'Enter VR')}
							</XQButton>
						) : null}
						<XQDropdown
							trigger={['click']}
							menu={{
								selectedKeys: [scalePref],
								items: SCALE_PRESETS.map((s)=>({ key: s.key, label: s.label })),
								onClick: ({ key })=>changeScale(key),
							}}
						>
							<XQButton size="large" iconName="zoomIn" aria-label={L('界面大小', 'Interface size')} disabled={xrOn}><span className="quest-bar-label">{L('界面大小', 'Size')}</span></XQButton>
						</XQDropdown>
						<XQButton
							size="large" iconName="script" className="quest-lang-switch"
							aria-label={L('界面语言:切换到 English', 'Interface language: switch to 中文')}
							title={L('界面语言', 'Interface language')}
							disabled={xrOn}
							onClick={()=>setLang(otherLang.id)}
						>
							<span lang={otherLang.id === 'zh' ? 'zh-CN' : 'en'}>{otherLang.label}</span>
						</XQButton>
						<XQButton size="large" iconName="help" aria-label={L('关于与许可', 'About and licenses')} disabled={xrOn} onClick={openAbout}><span className="quest-bar-label">{L('关于', 'About')}</span></XQButton>
					</div>
				</header>
				<div className={`quest-progress${computing ? ' is-on' : ''}`} aria-hidden="true" />

				<main className="quest-stage" ref={stageRef}>
					{open ? null : <BootScreen engine={engineState} lang={lang} onRetry={()=>window.location.reload()} />}
					{open && notice ? (
						<div className="quest-banner" role="alert">
							<span>{notice}</span>
							<XQButton size="large" onClick={()=>setNotice(null)}>{L('知道了', 'OK')}</XQButton>
						</div>
					) : null}
					{open && failure ? (
						<div className="quest-banner" role="alert">
							<span>{failureText}</span>
							<XQButton size="large" disabled={xrOn} onClick={()=>setSheetOpen(true)}>{L('改时间地点', 'Edit time and place')}</XQButton>
						</div>
					) : null}
					{MODULES.filter((m)=>(m.key === module ? open : !!kept[m.key])).map(slot)}
				</main>

				<ProfilePanel
					open={sheetOpen}
					lang={lang}
					profile={profile}
					profiles={profiles}
					onApply={applyProfile}
					onDelete={deleteProfile}
					onClose={()=>setSheetOpen(false)}
				/>
				{aboutOpen ? <AboutPanel version={contentVersion} lang={lang} onClose={closeAbout} /> : null}
				{entryOpen && xrOk && !xrOn ? (
					<XrEntry
						module={module}
						lang={lang}
						onPick={setModule}
						ready={open && paneReady && !chartBlocked}
						status={!open ? L('正在准备计算引擎…', 'Starting the calculation engine…') : (chartBlocked ? (failure && !computing ? failureText : L('正在排盘…', 'Calculating chart…')) : (!paneReady ? L(`正在画${moduleMeta.label}…`, `Drawing the ${moduleMeta.label}…`) : ''))}
						onEnter={()=>enterXR()}
						onDismiss={()=>setEntryOpen(false)}
					/>
				) : null}
			</div>
		</ConfigProvider>
	);
}
