// 头显版应用壳:顶栏(模块切换 / 当前命盘 / 界面大小 / 语言 / 沉浸)+ 当前模块铺满其余空间 + 命盘面板 + 启动屏。
// 三个 3D 模块是桌面版同一份组件;算盘请求经本地计算通道进头显里的计算引擎(quest/engine)。
import React, { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { createDeferredResizeObserver } from '../utils/deferredResizeObserver';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/es/locale/zh_CN';
import enUS from 'antd/es/locale/en_US';
import 'moment/locale/zh-cn';
// 全站样式:与桌面版布局层同样以 CSS Modules 方式引入(文件里的 :global 块只有这样才生效)
import appGlobalStyles from '../layouts/app.less';
import './quest.less';
import { XQButton, XQDropdown } from '../components/xq-ui';
import XQIcon from '../components/xq-icons';
import { applyAppearanceToDocument, APPEARANCE_DARK } from '../utils/appearance';
import { fetchChart } from '../services/astro';
import { fieldsToParams } from '../models/astro/fields';
import { randomStr } from '../utils/helper';
import { getEngine } from './engine/engineClient';
import { installSceneLabelLang } from './questCanvasLang';
import { lastQuestComputeError, startAppCharts } from './engine/routes';
import { QUEST_ENGINE_BASE } from './questBoot';
import BootScreen from './BootScreen';
import { xrBoot, setXrLoading, xrLoadingText, XR_FAIL_READ_MS, XR_STALL_MS, CRASH_AGAIN_MS, retrying } from './xrLoading';
import ProfilePanel from './ProfilePanel';
import { nowProfile, homeNowProfile, deviceNowProfile, profileToFields, profileFromFields, patchFields, profileSummary, profileDisplayName } from './questProfile';
import { loadProfiles, saveProfile, removeProfile, loadSession, saveSession } from './questStore';
import { SCALE_PRESETS, readScalePref, applyScale } from './questScale';
import { MODULES } from './questModules';
import { registerQuestPwa, subscribePwa, applyPwaUpdate, askContentVersion } from './questPwa';
import AboutPanel from './AboutPanel';
import { immersiveSupported } from './xr/xrSupport';
import { createSessionKeeper } from './xr/sessionKeeper';
import { installGlPool } from './xr/glPool';
import { buildXrPanelState, runXrAction, launchedAsApp } from './questXrBridge';
import XrEntry from './XrEntry';
import { L, LANGS, getLang, setLang, onLangChange } from './questI18n';

// 三维场景画在画布上的名牌(方位 / 圈名 / 星名)随界面语言换写法:模块一加载就挂上(引擎建场景时就按当前语言画)
installSceneLabelLang();

const moduleNeedsChart = (key)=>!!(MODULES.find((m)=>m.key === key) || {}).needsChart;
// 「没算出来」又没有更具体的原因:状态里存这个记号,显示时按当前语言写(切语言后跟着换)
const NO_CHART = 'quest:no-chart';
const PLACE_WAIT_MS = 4000;   // 认所在城市最多等这么久(城市库没下载下来等),之后先按北京算
const failureMessage = (f)=>(f === NO_CHART ? L('没能算出这一盘', 'Couldn’t calculate this chart') : f);

// 当前命盘(天文馆挂载之前先算好它的天空用);settled = 地点定下来了(首次打开要先认头显在哪座城市)
const skyFields = { current: null, settled: Promise.resolve() };
const LOAD = {
	planetarium: ()=>import(/* webpackChunkName: "quest-planetarium" */ './panes/PlanetariumPane').then((m)=>(m.preload ? m.preload(skyFields.settled.then(()=>skyFields.current)).then(()=>m) : m)),
	chart3d: ()=>import(/* webpackChunkName: "quest-chart3d" */ './panes/Chart3DPane'),
	pdsphere: ()=>import(/* webpackChunkName: "quest-pdsphere" */ './panes/PdSpherePane'),
};
// 脚本取不到隔一会儿再取两次(头显无线网一时断开很常见);还不行由 PaneBoundary 接住
const lazyPane = (key)=>lazy(()=>retrying(LOAD[key]));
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
		if(this.state.broken && this.props.onThrow){ this.props.onThrow(); }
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
	const [module, setModule] = useState(initialModule);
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
	const [xrWant, setXrWant] = useState(null);      // 想自动进天球的模块(启动时 / 面板里换模块后);就绪了就进
	const [entryOpen, setEntryOpen] = useState(false); // 「进入天球」入口(网页里打开、或自动进入没被允许时)
	const [paneReadyOf, setPaneReadyOf] = useState(null);   // 哪个模块画好了(记模块名:刚换模块那一拍,上一个的「画好了」不能算数)
	const paneReady = paneReadyOf === module;
	const [paneTry, setPaneTry] = useState(0);
	const [paneBroken, setPaneBroken] = useState(null);     // 脚本没下载下来 / 画的时候出错的模块
	const [notice, setNotice] = useState(null);
	const paneRef = useRef(null);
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
	const paneThrew = useCallback(()=>{ leaveBrokenRef.current(); }, []);
	const paneGone = useCallback((key)=>{
		setPaneBroken(key);
		if(xrSwitchRef.current && xrExitRef.current){ xrExitRef.current(); }
	}, []);
	// 会话管家(见 xr/sessionKeeper.js):整个应用只开一个沉浸会话。装好的头显应用里会话一结束系统就关掉应用,
	// 所以换模块时会话不结束,停在管家手里(画加载点),新模块画好了交给它的引擎
	const keeperRef = useRef(null);
	const keeper = ()=>{
		if(!keeperRef.current && typeof navigator !== 'undefined' && navigator.xr){
			const b0 = xrBoot();
			keeperRef.current = createSessionKeeper({
				// 申请会话经启动脚本记一笔(见 site/xr-boot.js):它管着「会话没了自动回来」与「别的页面来要会话」
				...(b0 && b0.request ? { xr: { isSessionSupported: (...a)=>navigator.xr.isSessionSupported(...a), requestSession: (...a)=>b0.request(...a) } } : {}),
				// 换模块加载中用户按系统键退出了:不再自动进
				onLost: ()=>{ xrSwitchRef.current = null; if(mountedRef.current){ setXrWant(null); } freshPane(); },
				// 新模块迟迟接不上(载入失败等):会话已结束,改弹入口
				onTimeout: ()=>{ if(mountedRef.current){ setXrWant(null); setEntryOpen(true); } },
				onLeave: ()=>{ const b = xrBoot(); if(b){ b.leaving = true; } },
				onCrash: ()=>{ if(leaveBrokenRef.current()){ xrExitRef.current(); } },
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
			if(mountedRef.current && glPoolRef.current && (!k || k.state === 'none') && glPoolRef.current.onPage()){ setPaneTry((n)=>n + 1); }
		}, 0);
	};
	const stageRef = useRef(null);
	// 沉浸期间画面高度定住:进出头显时容器高度可能一闪为 0 或抖动,那会把 3D 画面卸掉 / 改尺寸(沉浸中改渲染尺寸三维库会拒绝)
	const stageHLive = useStageHeight(stageRef);
	const stageHHeld = useRef(0);
	if(!xrOn && stageHLive > 0){
		stageHHeld.current = stageHLive;
	}
	// 一打开就在头显里时,平面窗口可能还没有高度:给个常用值,不然模块一直不挂载、加载画面没有尽头
	const stageH = (xrOn && stageHHeld.current > 0 ? stageHHeld.current : stageHLive) || (keeperRef.current && keeperRef.current.state !== 'none' ? 720 : 0);
	const enteringRef = useRef(false);
	const chartSeq = useRef(0);
	const fieldsRef = useRef(fields);
	fieldsRef.current = fields;
	skyFields.current = fields;
	const profileIdRef = useRef(profile.id);
	profileIdRef.current = profile.id;

	useEffect(()=>{
		applyAppearanceToDocument(APPEARANCE_DARK, APPEARANCE_DARK);
		document.documentElement.classList.add('quest-root');
		const unsub = engine.subscribe(setEngineState);
		engine.start();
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
			if(early && boot.state === 'live'){ keeper().adopt(early, boot.painter); }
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
				import(/* webpackChunkName: "quest-xr-babylon" */ './xr/babylonXR').catch(()=>{});
			}
		});
		return ()=>{ unsub(); unsubPwa(); };
	}, [engine]);

	const ready = engineState.ready;

	// 离线缓存:等计算引擎起来(或确定起不来)再装 —— 首次打开时它和应用抢着下载同一批文件,加载会慢一倍
	const engineSettled = ready || engineState.stage === 'failed';
	useEffect(()=>{
		if(engineSettled){ registerQuestPwa(); }
	}, [engineSettled]);

	// 盘:fields 变了且引擎就绪 → 重算(只认最新一发);首次打开等地点认完,不先算一张没人要的
	useEffect(()=>{
		if(!ready || !placed){
			return;
		}
		const seq = ++chartSeq.current;
		const param = fieldsToParams(fields);
		param.cid = null;
		param.includePrimaryDirection = false;
		setComputing(true);
		startAppCharts();
		const fail = (fallback)=>{
			const err = lastQuestComputeError();
			setFailure(err ? err.message : fallback);
		};
		fetchChart(param, { silent: true }).then((rsp)=>{
			if(seq !== chartSeq.current || !mountedRef.current){
				return;
			}
			setComputing(false);
			const Result = rsp && rsp.Result;
			if(!Result || !Result.params){
				fail(NO_CHART);
				return;
			}
			Result.params.name = fields.name ? fields.name.value : null;
			Result.params.pos = fields.pos ? fields.pos.value : null;
			Result.chartId = randomStr(8);
			setFailure(null);
			setChartObj(Result);
		}).catch((e)=>{
			// 取数本身抛错(或上面整理结果时出错):进度条收起、失败条给出原因,不留未处理的异常
			if(seq !== chartSeq.current || !mountedRef.current){
				return;
			}
			setComputing(false);
			fail((e && e.message) || NO_CHART);
		});
	}, [fields, ready, placed]);

	// 没有上次的命盘、也还不知道头显在哪座城市:按系统时区名在离线城市库里认,把「此刻」换成那里
	useEffect(()=>{
		if(placed){
			return;
		}
		skyFields.settled = Promise.race([deviceNowProfile(), new Promise((r)=>{ window.setTimeout(r, PLACE_WAIT_MS); })]).catch(()=>null).then((p)=>{
			if(!mountedRef.current){
				return;
			}
			if(p && profileIdRef.current === 'now'){   // 等的时候用户已经换了别的命盘:不动
				const next = profileToFields(p);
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

	const applyProfile = useCallback((p, { save } = {})=>{
		setProfile(p);
		setFields(profileToFields(p));
		if(save){
			setProfiles(saveProfile(p));
		}
		setSheetOpen(false);
	}, []);

	const deleteProfile = useCallback((id)=>{
		setProfiles(removeProfile(id));
	}, []);

	// 3D 页里改时间 / 地点 / 宫制等:与桌面版同口径改 fields;命盘跟着走(不自动存,存靠「排盘」)
	const changeCond = useCallback((values)=>{
		const next = patchFields(fieldsRef.current, values || {});
		fieldsRef.current = next;
		setFields(next);
		setProfile((p)=>profileFromFields(next, p));
	}, []);

	const replaceFields = useCallback((next)=>{
		fieldsRef.current = next;
		setFields(next);
		setProfile((p)=>profileFromFields(next, p));
	}, []);

	// 沉浸面板读写应用:每次渲染把最新状态放进 ref,面板按需来取(不随渲染重建面板)
	const xrCtxRef = useRef(null);
	xrCtxRef.current = {
		profile, profiles, module, computing,
		applyProfile: (p)=>applyProfile(p),
		setNow: ()=>{
			const apply = (p)=>{ if(mountedRef.current){ applyProfile(p); } };
			deviceNowProfile().then(apply).catch(()=>apply(nowProfile()));
		},
		switchModule: (key)=>{
			// 换模块:先渐暗、再让当前引擎撒手(会话不结束,停在管家手里画加载点),退出回调里换模块并排队自动再进
			// (新引擎接手后先黑、稳了再渐亮,见 xr/fade.js)
			if(!xrExitRef.current){
				return;
			}
			xrSwitchRef.current = key;
			setXrLoading({ ...xrLoadingText({ engine: engineState, module: key }), sub: '' });
			const k = keeper();
			if(k){ k.park(); }
			xrExitRef.current({ fade: true });
		},
	};
	const xrPanel = useMemo(()=>{
		const surfaceNow = ()=>(paneRef.current && paneRef.current.xrSurface ? paneRef.current.xrSurface() : null);
		return {
			getState: ()=>buildXrPanelState({ ...xrCtxRef.current, surface: surfaceNow() }),
			act: (id)=>{ runXrAction(id, { ...xrCtxRef.current, surface: surfaceNow() }); },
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
	const cancelGiveUp = ()=>{ window.clearTimeout(giveUpTimer.current); giveUpTimer.current = null; };
	useEffect(()=>cancelGiveUp, []);

	const enterXR = async ({ auto = false } = {})=>{
		// 同步锁:连点两下「进入天球」时,第二下在状态提交前也拦得住(不发起第二个会话)
		if(!paneRef.current || xrOn || enteringRef.current){
			return;
		}
		enteringRef.current = true;
		// 换模块后自动再进:会话停在管家手里,新引擎经管家的「xr」申请时拿到的就是它。手动进入时若还停着(按理不会):先真结束
		const k = keeper();
		const parked = !!(k && k.state === 'parked');
		if(parked && !auto){ k.endForReal(); }
		cancelGiveUp();
		setXrOn(true);
		setNotice(null);
		setEntryOpen(false);
		try{
			if(!paneRef.current){
				throw new Error('模块已关闭');
			}
			await paneRef.current.enterXR({
				// 自动进入(人已经在头显里):引擎搭场景时出错也不结束会话,停回管家手里,由下面的 catch 换一页
				...(k ? { xr: parked && auto ? { ...k.xr, requestSession: (...a)=>k.xr.requestSession(...a).then((s)=>{ k.park(); return s; }) } : k.xr } : {}),
				panel: xrPanel,
				onEnd: ()=>{
					enteringRef.current = false;
					xrExitRef.current = null;
					const next = xrSwitchRef.current;
					xrSwitchRef.current = null;
					if(!next){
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
						setXrOn(false);
						if(next){
							if(next === module){ setPaneBroken(null); setPaneTry((n)=>n + 1); }   // 重来同一页:重新挂一次
							setModule(next);
							setXrWant(next);
						}else{
							freshPane();
						}
					}, 0);
				},
			});
			// 真进去了(引擎起来后上面才返回;面板登记退出比这早,不能拿那个当准):此后引擎结束会话就是退出,不再当「没进成」停着。
			// 途中已经退出(enteringRef 已放下)或已经点了换模块的,不动
			if(enteringRef.current){
				goodRef.current = module;
				if(k && !xrSwitchRef.current){ k.unpark(); }
			}
		}catch(e){
			enteringRef.current = false;
			const inside = auto && mountedRef.current && !!k && k.state === 'parked';
			if(parked && !inside){ dropParked(); }   // 停着的会话没交出去(模块进入前就出错):结束,不把人困在加载画面里
			xrExitRef.current = null;    // 进不去:面板可能已登记过退出,作废(不然以后换模块会去关一个不存在的会话)
			xrSwitchRef.current = null;
			if(!mountedRef.current){
				return;
			}
			setXrOn(false);
			freshPane();
			if(inside){
				giveUpAuto();   // 人还在头显里:换一页,或说明原因再退出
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
		if(!xrOn && !giveUpTimer.current){ setXrLoading(xrLoadingText({ engine: engineState, module, computing, failure: failure ? failureMessage(failure) : '' })); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [engineState, module, computing, failure, xrOn, lang]);

	// 排着自动进入、却进不去了。人已经在头显里(会话停在管家手里)时不能直接结束会话 —— 那会把整个应用关掉:
	// 换到不要命盘的天文馆;天文馆也不行,就把原因写在加载画面上,留几秒给人看,再退出
	const giveUpAuto = (reason)=>{
		const k = keeperRef.current;
		if(!k || k.state !== 'parked'){
			setXrWant(null);
			setEntryOpen(true);
			return;
		}
		if(module !== 'planetarium' && ready){
			setModule('planetarium');
			setXrWant('planetarium');
			return;
		}
		// 天文馆进不去、但刚从一个好好的模块换过来:回那一个(只回一次)
		const back = goodRef.current;
		goodRef.current = null;
		if(back && back !== module && ready){
			setModule(back);
			setXrWant(back);
			return;
		}
		if(giveUpTimer.current){
			return;
		}
		setXrLoading({ text: reason || L('这一页没能载入', 'This view couldn’t be loaded'), sub: L('请检查头显的网络连接,退出后重新打开', 'Check the headset’s internet connection, then close and reopen the app.') });
		giveUpTimer.current = window.setTimeout(()=>{
			giveUpTimer.current = null;
			if(mountedRef.current){ setXrWant(null); setEntryOpen(true); dropParked(); }
		}, XR_FAIL_READ_MS);
	};

	// 计算引擎没起来(多半首次下载断了):头显里同样说清楚再退出
	useEffect(()=>{
		if(xrWant && !xrOn && engineState.stage === 'failed'){ giveUpAuto(L('计算引擎没能启动', 'The calculation engine didn’t start')); }
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, xrOn, engineState.stage]);

	// 当前模块画好了没有(进天球要等它):入口开着、或排着自动进入时每 300 毫秒看一次
	useEffect(()=>{
		setPaneReadyOf(null);
		if(!(entryOpen || xrWant) || xrOn){
			return undefined;
		}
		const check = ()=>{
			const ok = !!(paneRef.current && paneRef.current.isReady && paneRef.current.isReady());
			setPaneReadyOf(ok ? module : null);
			// 排着自动进入的模块载入失败(画不出来了):不再等,停在管家手里的会话结束、改弹入口(入口上看得到原因)
			if(!ok && xrWant && paneRef.current && typeof paneRef.current.loadFailed === 'function' && paneRef.current.loadFailed()){
				giveUpAuto();
			}
		};
		check();
		const t = window.setInterval(check, 300);
		return ()=>window.clearInterval(t);
	}, [entryOpen, xrWant, xrOn, module, chartObj]);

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
			if(ready){ giveUpAuto(); return; }
			setXrLoading({ sub: L('网络较慢,还在下载。也可以退出,稍后再打开', 'The connection is slow. Still downloading. You can also close the app and try again later.') });
		}, XR_STALL_MS);
		return ()=>window.clearTimeout(t);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, xrOn, module, ready, engineState.stage, computing]);

	// 排着自动进入、要命盘的模块这一盘却算不出来:不再干等(免得用户改好命盘的一刻突然被拉进天球),改弹入口,入口上写明原因
	useEffect(()=>{
		if(failure && xrWant && !xrOn && moduleNeedsChart(xrWant)){ giveUpAuto(); }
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
			setXrWant(null);
			enterXR({ auto: true });
		}
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [xrWant, module, paneReady, xrOn, failure, computing]);

	const changeScale = (pref)=>{
		setScalePref(pref);
		applyScale(pref);
	};

	const Pane = PANES[module];
	const moduleMeta = MODULES.find((m)=>m.key === module);
	const needsChart = moduleMeta && moduleMeta.needsChart;
	// 要命盘的模块:没有盘、这一盘还在算、或算失败了(后两种手上那张是上一盘,和顶栏写的命盘对不上)都不能进
	const chartBlocked = !!needsChart && (!chartObj || !!failure || computing);
	// 语言切换:显示「另一种」语言的名字(用那种语言写,认得的人一眼看见)
	const otherLang = LANGS.find((l)=>l.id !== lang) || LANGS[0];
	const failureText = failure ? `${L('这一盘没能算出来：', 'This chart couldn’t be calculated: ')}${failureMessage(failure)}` : '';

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
								onClick={()=>setModule(m.key)}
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
								disabled={xrOn || !ready || chartBlocked}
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
					{!ready ? (
						<BootScreen engine={engineState} lang={lang} onRetry={()=>window.location.reload()} />
					) : (
						<>
							{notice ? (
								<div className="quest-banner" role="alert">
									<span>{notice}</span>
									<XQButton size="large" onClick={()=>setNotice(null)}>{L('知道了', 'OK')}</XQButton>
								</div>
							) : null}
							{failure ? (
								<div className="quest-banner" role="alert">
									<span>{failureText}</span>
									<XQButton size="large" disabled={xrOn} onClick={()=>setSheetOpen(true)}>{L('改时间地点', 'Edit time and place')}</XQButton>
								</div>
							) : null}
							{needsChart && !chartObj ? (
								<div className="quest-placeholder">{failure ? '' : L('正在排盘…', 'Calculating chart…')}</div>
							) : (
								<PaneBoundary
									key={`${module}:${paneTry}`} module={module} onThrow={paneThrew} onBroken={paneGone}
									fallback={(
										<div className="quest-placeholder">
											<span>{L(`${moduleMeta.label}没能载入,请检查网络`, `${moduleMeta.label} couldn’t be loaded. Check your connection.`)}</span>
											<XQButton size="large" onClick={()=>{ setPaneBroken(null); setPaneTry((n)=>n + 1); }}>{L('重试', 'Try again')}</XQButton>
										</div>
									)}
								>
									<Suspense fallback={<div className="quest-placeholder">{L(`正在载入${moduleMeta.label}…`, `Loading ${moduleMeta.label}…`)}</div>}>
										{stageH > 0 ? (
											<Pane
												ref={paneRef}
												height={stageH}
												fields={fields}
												chartObj={chartObj}
												onChange={changeCond}
												onReplaceFields={replaceFields}
											/>
										) : null}
									</Suspense>
								</PaneBoundary>
							)}
						</>
					)}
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
						ready={ready && paneReady && !chartBlocked}
						status={!ready ? L('正在准备计算引擎…', 'Starting the calculation engine…') : (chartBlocked ? (failure && !computing ? failureText : L('正在排盘…', 'Calculating chart…')) : (!paneReady ? L(`正在画${moduleMeta.label}…`, `Drawing the ${moduleMeta.label}…`) : ''))}
						onEnter={()=>enterXR()}
						onDismiss={()=>setEntryOpen(false)}
					/>
				) : null}
			</div>
		</ConfigProvider>
	);
}
