// 头显版应用壳:顶栏(模块切换 / 当前命盘 / 界面大小 / 沉浸)+ 当前模块铺满其余空间 + 命盘面板 + 启动屏。
// 三个 3D 模块是桌面版同一份组件;算盘请求经本地计算通道进头显里的计算引擎(quest/engine)。
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createDeferredResizeObserver } from '../utils/deferredResizeObserver';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/es/locale/zh_CN';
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
import { lastQuestComputeError } from './engine/routes';
import { QUEST_ENGINE_BASE } from './questBoot';
import BootScreen from './BootScreen';
import ProfilePanel from './ProfilePanel';
import { nowProfile, deviceNowProfile, profileToFields, profileFromFields, patchFields, profileSummary } from './questProfile';
import { loadProfiles, saveProfile, removeProfile, loadSession, saveSession } from './questStore';
import { SCALE_PRESETS, readScalePref, applyScale } from './questScale';
import { MODULES } from './questModules';
import { registerQuestPwa, subscribePwa, applyPwaUpdate, askContentVersion } from './questPwa';
import AboutPanel from './AboutPanel';
import { immersiveSupported } from './xr/xrSupport';
import { buildXrPanelState, runXrAction, launchedAsApp } from './questXrBridge';
import XrEntry from './XrEntry';

const moduleNeedsChart = (key)=>!!(MODULES.find((m)=>m.key === key) || {}).needsChart;

const PlanetariumPane = lazy(()=>import(/* webpackChunkName: "quest-planetarium" */ './panes/PlanetariumPane'));
const Chart3DPane = lazy(()=>import(/* webpackChunkName: "quest-chart3d" */ './panes/Chart3DPane'));
const PdSpherePane = lazy(()=>import(/* webpackChunkName: "quest-pdsphere" */ './panes/PdSpherePane'));
const PANES = { planetarium: PlanetariumPane, chart3d: Chart3DPane, pdsphere: PdSpherePane };
export const QUEST_GLOBAL_STYLES = appGlobalStyles;   // 引用一次,免得被当成无用导入摇掉

function initialProfile(){
	const session = loadSession();
	if(session && session.profileId){
		const hit = loadProfiles().find((p)=>p.id === session.profileId);
		if(hit){
			return hit;
		}
	}
	return nowProfile();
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

export default function QuestApp(){
	const engine = useMemo(()=>getEngine({ baseUrl: QUEST_ENGINE_BASE }), []);
	const [engineState, setEngineState] = useState(engine.getState());
	const [profiles, setProfiles] = useState(()=>loadProfiles());
	const [profile, setProfile] = useState(initialProfile);
	const [fields, setFields] = useState(()=>profileToFields(profile));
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
	const [paneReady, setPaneReady] = useState(false);
	const [notice, setNotice] = useState(null);
	const paneRef = useRef(null);
	const xrExitRef = useRef(null);
	const mountedRef = useRef(true);
	// 应用整个卸载时(关页、热更新)还在沉浸里:把会话关掉,不留一个没人管的头显会话
	useEffect(()=>()=>{
		mountedRef.current = false;
		if(xrExitRef.current){
			try{ xrExitRef.current(); }catch(e){ /* 已在结束中 */ }
		}
	}, []);
	const xrSwitchRef = useRef(null);
	const stageRef = useRef(null);
	// 沉浸期间画面高度定住:进出头显时容器高度可能一闪为 0 或抖动,那会把 3D 画面卸掉 / 改尺寸(沉浸中改渲染尺寸三维库会拒绝)
	const stageHLive = useStageHeight(stageRef);
	const stageHHeld = useRef(0);
	if(!xrOn && stageHLive > 0){
		stageHHeld.current = stageHLive;
	}
	const stageH = xrOn && stageHHeld.current > 0 ? stageHHeld.current : stageHLive;
	const enteringRef = useRef(false);
	const chartSeq = useRef(0);
	const fieldsRef = useRef(fields);
	fieldsRef.current = fields;
	const profileIdRef = useRef(profile.id);
	profileIdRef.current = profile.id;

	useEffect(()=>{
		applyAppearanceToDocument(APPEARANCE_DARK, APPEARANCE_DARK);
		document.documentElement.classList.add('quest-root');
		const unsub = engine.subscribe(setEngineState);
		engine.start();
		const unsubPwa = subscribePwa(setPwa);
		registerQuestPwa();
		applyScale(readScalePref());
		immersiveSupported().then((ok)=>{
			if(!mountedRef.current){
				return;
			}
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

	// 盘:fields 变了且引擎就绪 → 重算(只认最新一发)
	useEffect(()=>{
		if(!ready){
			return;
		}
		const seq = ++chartSeq.current;
		const param = fieldsToParams(fields);
		param.cid = null;
		param.includePrimaryDirection = false;
		setComputing(true);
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
				fail('没能算出这一盘');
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
			fail((e && e.message) || '没能算出这一盘');
		});
	}, [fields, ready]);

	// 首次打开(没有上次的命盘):把「此刻」换成头显所在城市(离线城市库按系统时区名找)
	useEffect(()=>{
		if(profile.id !== 'now'){
			return;
		}
		deviceNowProfile().then((p)=>{
			if(!mountedRef.current || profileIdRef.current !== 'now'){
				return;   // 用户已经换了别的命盘
			}
			const next = profileToFields(p);
			fieldsRef.current = next;
			setProfile(p);
			setFields(next);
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
			// 换模块:先退出当前会话,退出回调里换模块并排队自动再进
			xrSwitchRef.current = key;
			if(xrExitRef.current){ xrExitRef.current(); }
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

	const enterXR = async ({ auto = false } = {})=>{
		// 同步锁:连点两下「进入天球」时,第二下在状态提交前也拦得住(不发起第二个会话)
		if(!paneRef.current || xrOn || enteringRef.current){
			return;
		}
		enteringRef.current = true;
		setXrOn(true);
		setNotice(null);
		setEntryOpen(false);
		try{
			await paneRef.current.enterXR({
				panel: xrPanel,
				onEnd: ()=>{
					enteringRef.current = false;
					xrExitRef.current = null;
					const next = xrSwitchRef.current;
					xrSwitchRef.current = null;
					// 推迟一拍:会话结束的派发里还有引擎自己的收尾(还原画布、恢复渲染循环),
					// 这时换模块会把旧模块的渲染器先拆掉
					window.setTimeout(()=>{
						if(!mountedRef.current){
							return;
						}
						setXrOn(false);
						if(next){
							setModule(next);
							setXrWant(next);
						}
					}, 0);
				},
			});
		}catch(e){
			enteringRef.current = false;
			xrExitRef.current = null;    // 进不去:面板可能已登记过退出,作废(不然以后换模块会去关一个不存在的会话)
			xrSwitchRef.current = null;
			if(!mountedRef.current){
				return;
			}
			setXrOn(false);
			if(auto){
				// 自动进入没被允许(网页里没有点按、或点按已过期):给入口,扳机点一下就进
				setEntryOpen(true);
			}else{
				setNotice(`没能进入天球：${(e && e.message) || e}`);
			}
		}
	};

	// 当前模块画好了没有(进天球要等它):入口开着、或排着自动进入时每 300 毫秒看一次
	useEffect(()=>{
		setPaneReady(false);
		if(!(entryOpen || xrWant) || xrOn){
			return undefined;
		}
		const check = ()=>{
			const ok = !!(paneRef.current && paneRef.current.isReady && paneRef.current.isReady());
			setPaneReady(ok);
		};
		check();
		const t = window.setInterval(check, 300);
		return ()=>window.clearInterval(t);
	}, [entryOpen, xrWant, xrOn, module, chartObj]);

	// 排着自动进入、要命盘的模块这一盘却算不出来:不再干等(免得用户改好命盘的一刻突然被拉进天球),改弹入口,入口上写明原因
	useEffect(()=>{
		if(failure && xrWant && !xrOn && moduleNeedsChart(xrWant)){
			setXrWant(null);
			setEntryOpen(true);
		}
	}, [failure, xrWant, xrOn]);

	// 排着的自动进入只对它要的那个模块有效:用户在平面里换了别的模块,就作废(免得以后切回来突然进天球)
	useEffect(()=>{
		setXrWant((w)=>(w && w !== module ? null : w));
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

	return (
		<ConfigProvider locale={zhCN} autoInsertSpaceInButton={false}>
			<div className="quest-app horosa-workspace-shell">
				<header className="quest-bar">
					<div className="quest-brand" aria-label="星阙 3D">
						<span className="quest-brand-mark">星阙</span>
						<span className="quest-brand-sub">3D</span>
					</div>
					<nav className="quest-modules" aria-label="模块">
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
							<XQButton size="large" type="primary" disabled={xrOn} onClick={applyPwaUpdate}>更新到新版本</XQButton>
						) : null}
						<button type="button" className="quest-profile-chip" disabled={xrOn} onClick={()=>setSheetOpen(true)} aria-haspopup="dialog">
							<XQIcon name="user" />
							<span className="quest-profile-chip-name">{profile.name || '未命名'}</span>
							<span className="quest-profile-chip-summary">{profileSummary(profile)}</span>
						</button>
						{xrOk ? (
							<XQButton
								size="large" type="primary" iconName="sphere3d"
								disabled={xrOn || !ready || chartBlocked}
								onClick={()=>enterXR()}
							>
								{xrOn ? '在天球里' : '进入天球'}
							</XQButton>
						) : null}
						<XQDropdown
							trigger={['click']}
							menu={{
								selectedKeys: [scalePref],
								items: SCALE_PRESETS.map((s)=>({ key: s.key, label: `界面${s.label === '自动' ? '大小：自动' : s.label}` })),
								onClick: ({ key })=>changeScale(key),
							}}
						>
							<XQButton size="large" iconName="zoomIn" aria-label="界面大小" disabled={xrOn}>界面大小</XQButton>
						</XQDropdown>
						<XQButton size="large" iconName="help" aria-label="关于与许可" disabled={xrOn} onClick={openAbout}>关于</XQButton>
					</div>
				</header>
				<div className={`quest-progress${computing ? ' is-on' : ''}`} aria-hidden="true" />

				<main className="quest-stage" ref={stageRef}>
					{!ready ? (
						<BootScreen engine={engineState} onRetry={()=>window.location.reload()} />
					) : (
						<>
							{notice ? (
								<div className="quest-banner" role="alert">
									<span>{notice}</span>
									<XQButton size="large" onClick={()=>setNotice(null)}>知道了</XQButton>
								</div>
							) : null}
							{failure ? (
								<div className="quest-banner" role="alert">
									<span>这一盘没能算出来：{failure}</span>
									<XQButton size="large" disabled={xrOn} onClick={()=>setSheetOpen(true)}>改时间地点</XQButton>
								</div>
							) : null}
							{needsChart && !chartObj ? (
								<div className="quest-placeholder">{failure ? '' : '正在排盘…'}</div>
							) : (
								<Suspense fallback={<div className="quest-placeholder">正在载入{moduleMeta.label}…</div>}>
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
							)}
						</>
					)}
				</main>

				<ProfilePanel
					open={sheetOpen}
					profile={profile}
					profiles={profiles}
					onApply={applyProfile}
					onDelete={deleteProfile}
					onClose={()=>setSheetOpen(false)}
				/>
				{aboutOpen ? <AboutPanel version={contentVersion} onClose={closeAbout} /> : null}
				{entryOpen && xrOk && !xrOn ? (
					<XrEntry
						module={module}
						onPick={setModule}
						ready={ready && paneReady && !chartBlocked}
						status={!ready ? '正在准备计算引擎…' : (chartBlocked ? (failure && !computing ? `这一盘没能算出来：${failure}` : '正在排盘…') : (!paneReady ? `正在画${moduleMeta.label}…` : ''))}
						onEnter={()=>enterXR()}
						onDismiss={()=>setEntryOpen(false)}
					/>
				) : null}
			</div>
		</ConfigProvider>
	);
}
