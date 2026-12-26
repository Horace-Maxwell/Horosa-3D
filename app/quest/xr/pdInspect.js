// 主限法天球交给头显的一切「字与动作」(不碰 three.js,可单测;画的部分在 pdLabels.js / pdRig.js):
//   点位与推运的中英文写法、指向与查看(inspector.js 的 adapter)、播放(停在此刻、快慢、按年龄一条条走)、
//   面板里的显示开关与「推运」「方法」两页(时间带在 pdStrip.js)。
// 数据、口径、说法一律取自桌面版组件(inst = AstroPDSphere 实例,引擎 inst.engine),不另算一份;改一项走的也是桌面版那条路。
import { L, getLang, trRows, uiText, englishName } from '../questI18n';
import { sceneEnglish } from '../questCanvasLang';
import { safeLocalStorageSet } from '../../utils/safeStorage';
import {
	parsePdStarPointId, SUPPORTED_PD_TIME_KEYS, PD_TIME_KEY_LABELS, SUPPORTED_PD_FRAMES, PD_FRAME_LABELS,
	PD_SIGNIFICATOR_OPTIONS, PD_PROMISSOR_TYPE_OPTIONS, PD_EXTRA_SETTING_SPECS, pickPdExtraSettings,
	pdProjectionChoiceOptions, pdProjectionChoiceValue, pdSettingInertReason, pdExtensionOptionInertReason,
} from '../../utils/primaryDirectionSync';
import {
	PD_TYPE_OPTIONS, PD_TERMS_VARIANT_OPTIONS, pdPresetPatch, pdPresetOfConfig, pdProjectionPatch, pdProjectionContextOf,
	pdMotionPatch, pdInertContextOf, pdMethodNameOf, PD_FIELD_HELP,
} from '../../components/astro/pdMethodConfig';
import { PD_SCHOOL_PRESET_OPTIONS, PD_SCHOOL_PRESET_CUSTOM } from '../../components/astro/pdSchoolPresets';
import { SPHERE_CIRCLES } from '../../components/astro3d/PdSphereDisplay';
import { rowStory, skyTimeText, nextRowIndex, arcDegreeText, pdPointFullName } from '../../components/astro3d/pdSphereText';
import { isConverseRow, rowAgeYears, trueMotionDeltaLon, elapsedDaysForArc } from '../../components/astro3d/pdSphereMath';
import { basePointIdOf } from '../../components/astro3d/pdSphere/pointNames';
import { textWidth } from './xrPanel';
import { STRIP_ID, createPdStrip, isMajor, nearestAt } from './pdStrip';

const zh = ()=>getLang() === 'zh';
const YEAR_MS = 365.2425 * 86400000;

// —— 英文写法 ——
// 点位 id → 英文短名(与平面版点位短名同一套 id 语法:N_/D_/S_/A_/C_/T_/PD_/PC_/MP_/RP_/LT_/HC_ 与恒星点)
const enBody = (id)=>{
	const s = `${id || ''}`;
	const house = /^House(\d+)$/.exec(s);
	if(house){ return `House ${house[1]}`; }
	const cusp = /^Cusp(\d+)$/.exec(s);
	if(cusp){ return `Cusp ${cusp[1]}`; }
	return englishName(s, s);
};
const enStar = (name)=>`★${sceneEnglish(name) || name}`.replace(/_/g, ' ');
export function pdPointEnglish(pid){
	const text = `${pid || ''}`;
	const sp = parsePdStarPointId(text);
	if(sp){
		const nm = enStar(sp.name);
		if(sp.head === 'D'){ return `${nm} ${sp.deg}° dexter`; }
		if(sp.head === 'S'){ return `${nm} ${sp.deg}° sinister`; }
		return sp.deg ? `${nm} ${sp.deg}°` : nm;
	}
	const p = text.split('_');
	if(p.length < 2){
		return enBody(text);
	}
	const a = enBody(p[1]);
	switch(p[0]){
	case 'T': return `${a} term of ${enBody(p[2])}`;
	case 'A': return `${a} antiscion`;
	case 'C': return `${a} contra-antiscion`;
	case 'D': return `${a} ${p[2]}° dexter`;
	case 'S': return `${a} ${p[2]}° sinister`;
	case 'N': return p[2] && p[2] !== '0' ? `${a} ${p[2]}°` : a;
	case 'PD': return `${a} parallel`;
	case 'PC': return `${a} contra-parallel`;
	case 'MP': case 'RP': {
		const axis = { 0: 'MC', 90: 'ASC', 180: 'IC', 270: 'DSC' }[p[2]] || p[2];
		return `${a} ${p[0] === 'MP' ? 'mundane' : 'rapt'} parallel · ${axis}`;
	}
	case 'LT': return a.replace(/^Pars /, '');
	case 'HC': { const m = /^Cusp(\d+)$/.exec(p[1] || ''); return `Cusp ${m ? m[1] : p[1]}`; }
	default: return text.replace(/_/g, ' ');
	}
}
// 一条方向的英文摘要(中文界面照用平面版那句)
export function pdDirectionEnglish(r){
	return `${r.converse ? 'Converse' : 'Direct'} ${arcDegreeText(r.arc)} ${pdPointEnglish(r.prom)} → ${pdPointEnglish(r.sig)}`;
}
// 名单里一格写不下英文全称时的短写法
const EN_BRIEF = { conjunction: 'conj.', opposition: 'opp.' };
const EN_ASPECT = { 0: 'conjunction', 60: 'sextile', 90: 'square', 120: 'trine', 180: 'opposition' };
function promissorEnglish(pid){
	const star = parsePdStarPointId(pid);
	const m = star ? null : /^([DSN])_(.+)_(\d+)$/.exec(`${pid || ''}`);
	if(!star && !m){ return { name: pdPointEnglish(pid), aspect: '' }; }
	const deg = Number(star ? star.deg : m[3]) || 0;
	return { name: star ? enStar(star.name) : enBody(m[2]), aspect: EN_ASPECT[deg] || `${deg}°` };
}
function ageEnglish(age){
	if(!Number.isFinite(age) || age < 0){ return ''; }
	const total = Math.floor(age * 12 + 1e-6);
	const y = Math.floor(total / 12);
	const m = total % 12;
	if(y === 0){ return `${Math.max(1, m)} mo`; }
	return m === 0 ? `${y} y` : `${y} y ${m} mo`;
}
function skyTimeEnglish(days){
	const min = Math.max(1, Math.round(Math.abs(Number(days) || 0) * 1440));
	const h = Math.floor(min / 60);
	return `${h ? `${h} h ${min % 60} min` : `${min} min`} ${Number(days) < 0 ? 'before' : 'after'} birth`;
}
// 桌面版给每个阿拉伯点的名字后头都添一个「点」,本来就叫「精神点」「婚姻点（通式）」的成了两个:去掉添的那个
const oneDot = (s)=>`${s || ''}`.replace(/(点(?:（[^）]*）)?)点$/, '$1');
export const pdPointName = (pid)=>(zh() ? oneDot(pdPointFullName(pid)) : pdPointEnglish(pid));

// 一次推运拆成几段话(与桌面版那一行大字同一组字段,按当前语言)
export function pdStoryOf(row, birthMs){
	if(!row){ return null; }
	const st = rowStory(row, birthMs);
	if(zh()){ return { ...st, from: oneDot(st.from), to: oneDot(st.to) }; }
	const p = promissorEnglish(row.prom);
	const q = promissorEnglish(row.sig);
	return {
		...st,
		age: ageEnglish(rowAgeYears(row, birthMs)),
		from: p.name,
		to: q.aspect && q.aspect !== EN_ASPECT[0] ? pdPointEnglish(row.sig) : q.name,
		aspect: p.aspect,
	};
}
const STORY_W = 1300;     // 说明牌一行写得下的字宽(见 pdRig.js 的 drawStory)
const way = (converse)=>(converse ? L('逆推', 'Converse') : L('顺推', 'Direct'));

// 播放时那张说明牌上的几行:{ main, sub, more, converse }。info = 落定后的 { days, drifts }(历时、各星自己又走了多远)
export function pdStoryLines(row, birthMs, { info = null, held = false } = {}){
	const s = pdStoryOf(row, birthMs);
	if(!s){ return null; }
	const main = [s.age ? L(s.age, `Age ${s.age}`) : '', s.date, L(`${s.from} 推到 ${s.to}`, `${s.from} → ${s.to}`), s.aspect].filter(Boolean).join(' · ');
	const sub = [way(s.converse), L(`弧 ${s.arc}`, `arc ${s.arc}`)];
	let more = '';
	if(info && Array.isArray(info.drifts) && info.drifts.length){
		const far = info.drifts.slice().sort((a, b)=>Math.abs(Number(b.dLon) || 0) - Math.abs(Number(a.dLon) || 0)).slice(0, 4);
		sub.push(zh() ? skyTimeText(info.days) : skyTimeEnglish(info.days));
		const each = far.map((d)=>{ const v = Number(d.dLon) || 0; return `${pdPointName(d.pid)} ${v > 0 ? '+' : ''}${v.toFixed(2)}°`; });
		const line = (n)=>`${L('这段时间里星自己又走了', 'Meanwhile the bodies moved')}  ${each.slice(0, n).join('   ')}`;
		let n = each.length;
		while(n > 1 && textWidth(line(n), 28) > STORY_W){ n -= 1; }      // 一行写不下就少写一颗,不截半截
		more = line(n);
	}
	if(held){ sub.push(L('停在此刻', 'paused')); }
	return { main, sub: sub.join(' · '), more, converse: s.converse };
}

// —— 此刻球上是什么情形(没有推运可播时说一句) ——
export function pdStatus(inst){
	const st = (inst && inst.state) || {};
	const rows = inst && typeof inst.shownRows === 'function' ? inst.shownRows() : [];
	if(st.err){ return { kind: 'err', text: uiText(st.err, 'direction') }; }
	if(st.loading){ return { kind: 'busy', text: rows.length ? L('正在按新设置重算', 'Recalculating…') : L('主限天球计算中…', 'Computing the primary directions…') }; }
	if(!rows.length){ return { kind: 'none', text: L('这些岁数里没有推运', 'No directions in these ages') }; }
	return null;
}

// —— 按年龄排好的推运 ——
const LUMINARIES = new Set(['Sun', 'Moon']);
const ANGLES = new Set(['Asc', 'MC', 'Desc', 'IC']);
const bodyOf = (pid)=>{ const s = parsePdStarPointId(pid); return s ? s.name : basePointIdOf(pid); };
export const ROW_FILTERS = [
	{ id: 'all', label: ()=>L('全部', 'All'), keep: ()=>true },
	{ id: 'direct', label: ()=>L('顺推', 'Direct'), keep: (r)=>!isConverseRow(r) },
	{ id: 'converse', label: ()=>L('逆推', 'Converse'), keep: (r)=>isConverseRow(r) },
	{ id: 'major', label: ()=>L('要紧', 'Major'), keep: isMajor },
	{ id: 'lights', label: ()=>L('日月', 'Sun & Moon'), keep: (r)=>LUMINARIES.has(bodyOf(r.prom)) || LUMINARIES.has(bodyOf(r.sig)) },
	{ id: 'angles', label: ()=>L('四轴', 'Angles'), keep: (r)=>ANGLES.has(bodyOf(r.sig)) || ANGLES.has(bodyOf(r.prom)) },
];
// rows → [{ idx, age }](年龄从小到大)。算年龄要逐条读日期,几百上千条不小:每份表行只算一回
const agesOf = (rows, birthMs)=>(rows || []).map((r)=>(r ? rowAgeYears(r, birthMs) : NaN));
const inOrder = (rows, ages)=>(rows || []).map((r, idx)=>({ idx, age: ages[idx] })).filter((x)=>rows[x.idx] && Number.isFinite(x.age)).sort((a, b)=>(a.age - b.age) || (a.idx - b.idx));
export const rowsByAge = (rows, birthMs, keep = ()=>true)=>inOrder(rows, agesOf(rows, birthMs)).filter((x)=>keep(rows[x.idx]));
const WARM_ROWS = 60;      // 沉浸里表行一到就先算起来,一帧算这么多条(约 0.1 毫秒):翻到「推运」那一下不顿
function orderKeeper(inst){
	let seen = null;
	const fresh = ()=>{
		const rows = inst.shownRows(), birth = inst.getBirthMs();
		if(!seen || seen.rows !== rows || !Object.is(seen.birth, birth)){ seen = { rows, birth, by: {}, ages: [] }; }
		return seen;
	};
	const measure = (s, upTo)=>{ for(let i = s.ages.length; i < upTo; i += 1){ s.ages.push(s.rows[i] ? rowAgeYears(s.rows[i], s.birth) : NaN); } };
	const order = (filter = 'all')=>{
		const s = fresh();
		if(!s.by.all){ measure(s, s.rows.length); s.by.all = inOrder(s.rows, s.ages); }
		if(!s.by[filter]){ const { keep } = ROW_FILTERS.find((f)=>f.id === filter) || ROW_FILTERS[0]; s.by[filter] = s.by.all.filter((x)=>keep(s.rows[x.idx])); }
		return s.by[filter];
	};
	let warmed = null;      // 这份表行已经算完:之后每帧只比一下是不是还是它
	order.warm = ()=>{
		const now = inst.state && inst.state.rows;
		if(now && now === warmed){ return; }
		const s = fresh();
		measure(s, Math.min(s.rows.length, s.ages.length + WARM_ROWS));
		if(s.ages.length >= s.rows.length){ warmed = now; }
	};
	order.ageOf = (idx)=>{ order(); return idx >= 0 && idx < seen.ages.length ? seen.ages[idx] : NaN; };
	return order;
}

// —— 播放 ——
// 桌面版只有「播放 / 停」:停下就回不到原处。这里另记「停在此刻」与快慢,都交给引擎的 playRate(0 = 停在此刻,改回来接着走)
export const PD_SPEEDS = [50, 100, 200, 400];   // 百分数,也是面板按钮的编号
export const PLAY = { toggle: 1, reset: 2, back: 3, next: 4, retry: 9 };
export function createPdPlayer(inst){
	const order = orderKeeper(inst);
	let held = false;
	let eyed = null;       // 正在时间带上拖到的那条:{ rows, idx }(只换说明牌上的字,松手才转过去)
	let speed = 100;
	const rate = (v)=>{ if(inst.engine){ inst.engine.playRate = v; } };
	const going = ()=>!!(inst.state && inst.state.playing);
	const count = ()=>inst.shownRows().length;
	const now = ()=>(Date.now() - inst.getBirthMs()) / YEAR_MS;
	const free = ()=>{ held = false; rate(speed / 100); };
	const turned = ()=>!!(inst.engine && inst.engine.poseFraction && inst.engine.poseFraction() > 1e-4);
	// 从当前这条(没选过就从今天)往前 / 往后第一条:只转过去停住,不从头播
	const step = (dir)=>{
		const list = order();
		if(!list.length){ return false; }
		const cur = inst.state.selIdx;
		let at = list.findIndex((x)=>x.idx === cur);
		if(at >= 0){
			at += dir;
		}else{
			const next = nextRowIndex(inst.shownRows(), inst.getBirthMs(), now());
			at = list.findIndex((x)=>x.idx === next) - (dir < 0 ? 1 : 0);
		}
		at = Math.max(0, Math.min(list.length - 1, at));
		if(list[at].idx === cur){ return false; }
		free();
		inst.selectOnly(list[at].idx);
		return true;
	};
	const player = {
		toggled: '',      // 刚点的显示开关(「显示」页最下面写它是什么意思)
		order,
		warm: order.warm,
		get preview(){ return eyed && eyed.rows === inst.shownRows() ? eyed.idx : -1; },
		set preview(idx){ eyed = idx >= 0 ? { rows: inst.shownRows(), idx } : null; },
		// 转到这一条停住,不从头播(桌面版拖时间轴松手之后)
		turnTo(idx){ free(); inst.selectOnly(idx); },
		// 一个点参与的几条里,离正看着的那条(没在看就是今天)岁数最近的;同桌面版点一下球上的点
		nearestOf(ids){
			const cur = inst.state.selIdx, from = cur >= 0 ? order.ageOf(cur) : now();
			let best = -1, far = Infinity;
			(ids || []).forEach((i)=>{ const d = Math.abs(order.ageOf(i) - from); if(d < far){ far = d; best = i; } });
			return best;
		},
		get playing(){ return going() && !held; },
		get held(){ return going() && held; },
		get speed(){ return speed; },
		nowAge: now,
		play(idx){
			free();
			if(idx === undefined){ if(!going()){ inst.handlePlay(); } }else{ inst.selectAndPlay(idx); }
		},
		toggle(){
			if(!count()){ return false; }
			if(!going()){ player.play(); return true; }
			held = !held;
			rate(held ? 0 : speed / 100);
			// 停在半路:照桌面版的「停」把历时、各星自己又走了多远报出来(引擎只在播完时报);接着走就收起
			if(!held){ inst.setState({ trueInfo: null }); }else if(inst.engine && inst.engine._emitTrueMotionInfo){ inst.engine._emitTrueMotionInfo(); }
			return true;
		},
		step,
		setSpeed(v){
			if(!PD_SPEEDS.includes(v)){ return; }
			speed = v;
			if(!held){ rate(speed / 100); }
		},
		turned,
		// 第一下回到本命的姿态;已经在本命姿态上再点一下 = 不看这条了,满天的星都回来
		reset(){
			free();
			if(going() || turned()){ inst.handleResetRotation(); return; }
			if(inst.state.selIdx >= 0){
				if(inst.engine && inst.engine.clearSelection){ inst.engine.clearSelection(); inst.engine.wake(2); }
				inst.setState({ selIdx: -1, trueInfo: null });
			}
		},
		// 播着时宿主换了数据 / 改了别的:停住的标记跟着作废,免得下一次一播就不动
		settle(){ if(held && !going()){ free(); } },
		// 离开头显:平面画面照桌面版的快慢走
		leave(){ held = false; eyed = null; if(inst.engine){ inst.engine.playRate = undefined; } },
		options(){
			const err = !!inst.state.err;
			if(!count()){ return err ? [{ id: `play:${PLAY.retry}`, label: L('重试', 'Retry') }] : []; }
			const on = player.playing;
			return [
				{ id: `play:${PLAY.toggle}`, label: on ? L('暂停', 'Pause') : (player.held ? L('接着走', 'Resume') : L('播放', 'Play')), active: on },
				{ id: `play:${PLAY.back}`, label: L('上一条', 'Previous') },
				{ id: `play:${PLAY.next}`, label: L('下一条', 'Next') },
				{ id: `play:${PLAY.reset}`, label: inst.state.selIdx >= 0 && !going() && !turned() ? L('看全天', 'Show all') : L('复位', 'Reset'), ...(inst.state.selIdx < 0 && !going() && !turned() ? { off: true } : {}) },      // 没转过、也没在看哪条:没什么可复位的
				...PD_SPEEDS.map((v)=>({ id: `play:${v}`, label: `${v / 100}×`, active: v === speed })),
				...(err ? [{ id: `play:${PLAY.retry}`, label: L('重试', 'Retry') }] : []),
			];
		},
		set(n){
			const go = { [PLAY.toggle]: player.toggle, [PLAY.reset]: player.reset, [PLAY.back]: ()=>step(-1), [PLAY.next]: ()=>step(1), [PLAY.retry]: ()=>inst.handleRetry() }[n];
			if(go){ go(); }else{ player.setSpeed(n); }
		},
	};
	return player;
}

// —— 面板:显示开关(桌面版「显示」小窗与年龄轴里的同一批,走同一条路) ——
export const PD_AGES = [50, 80, 100, 120, 150, 200, 300, 360];
const CIRCLE_KEYS = SPHERE_CIRCLES.map((c)=>c.key);
// 各圈在球上的颜色:桌面版写成样式变量,画布认不得,按 pdSphere.less 的值写在这里(测试对着那份样式比)
export const CIRCLE_INK = { ecliptic: '#d8ab52', equator: '#5d93c9', horizon: '#6fc283', meridian: '#b487d6', primeVertical: '#5fb8b0', grid: '#43617f' };
// 「显示 · 标注与动法」最下面那一行:刚点的那项是什么意思(桌面版写在悬停提示里)
const TOGGLE_HELP = {
	labels: ()=>L('标注:圈名、四方点与星座符号', 'Labels: circle names, cardinal points and sign glyphs'),
	aspect: ()=>L('相位点:每颗星的六分、四分、三分、对分点。挤在一起的先收成小点,指上去就显出来', 'Aspect points: each body’s sextile, square, trine and opposition points. Crowded ones shrink to dots until you point at them'),
	houses: ()=>L('宫位:在黄道上标十二宫首。宫制在「方法」页选;只是显示,不改弧', 'Houses: marks the twelve cusps on the ecliptic. The house system is on the Method page. Display only: arcs do not change'),
	trueMotion: ()=>L('复合运动:天球转的同时,各星也按同一段时间自己走。银白的字形是星的真实位置', 'Own motion: while the sphere turns, each body also moves on its own over the same time. Silver glyphs show true positions'),
	autoReset: ()=>L('播完回位:播完停一下,再自己转回本命的样子', 'Return after play: pauses at the end, then turns back to the natal sky'),
	focus: ()=>L('只留相关两颗:看一次推运时,别的星都收起来', 'Only the pair: just the two bodies in the direction stay'),
	all: ()=>L('其余淡着留下:看一次推运时,别的星还在原处,淡着', 'All bodies: while viewing a direction, the others stay, faded'),
};
export function toggleHelp(k){
	const age = /^age(\d+)$/.exec(k || '');
	if(age){ return L(`推运列到 ${age[1]} 岁`, `Directions are listed up to age ${age[1]}`); }
	return TOGGLE_HELP[k] ? TOGGLE_HELP[k]() : L('点一项,这里写它是什么意思', 'Tap an item to read what it does');
}
export function pdSurface(inst, player){
	const st = ()=>inst.state || {};
	const eng = ()=>inst.engine;
	const item = (k, label, on)=>({ id: `toggle:${k}`, label, on: !!on });
	const one = (k, label, on)=>({ id: `toggle:${k}`, label, active: !!on });      // 几选一里的一格
	const layerOn = (k)=>(st().frameLayers || {})[k] !== false;
	const groups = ()=>[
		{ page: 'show', label: L('标在球上', 'On globe'), items: [
			item('labels', L('标注', 'Labels'), layerOn('labels')),
			item('aspect', L('相位点', 'Aspect points'), (st().virtualToggles || { aspect: true }).aspect),
			item('houses', L('宫位', 'Houses'), st().showHouses),
		] },
		{ page: 'show', label: L('怎么动', 'Motion'), items: [
			item('trueMotion', L('复合运动', 'Own motion'), st().trueMotion),
			item('autoReset', L('播完回位', 'Return after play'), st().autoResetAfterPlay),
		] },
		{ page: 'show', pick: true, label: L('看推运时', 'Viewing'), items: [
			one('focus', L('只留相关两颗', 'Only the pair'), st().focusMode !== false),
			one('all', L('其余淡着留下', 'All bodies'), st().focusMode === false),
		] },
		{ page: 'show', pick: true, label: L('列到几岁', 'Up to age'), items: PD_AGES.map((y)=>one(`age${y}`, `${y}`, inst.getAxisYears() === y)) },
		{ page: 'circles', label: L('画哪些圈', 'Circles'), items: SPHERE_CIRCLES.map((c)=>({ ...item(c.key, uiText(c.label, 'direction'), layerOn(c.key)), swatch: CIRCLE_INK[c.key] })) },
	];
	const toggle = (k)=>{
		const e = eng();
		player.toggled = k;
		if(k === 'labels' || CIRCLE_KEYS.includes(k)){
			const on = !layerOn(k);
			inst.setState((s)=>({ frameLayers: { ...(s.frameLayers || {}), [k]: on } }));
			if(e){ e.setFrameLayers({ [k]: on }); }
		}else if(k === 'aspect'){
			const vt = st().virtualToggles || { aspect: true, antiscia: false, term: false };
			const next = { ...vt, aspect: !vt.aspect };
			inst.setState({ virtualToggles: next });
			if(e){ e.setVirtualToggles(next); }
		}else if(k === 'houses'){
			const on = !st().showHouses;
			inst.setState({ showHouses: on });
			safeLocalStorageSet('horosa.pdsphere.showHouses', on ? '1' : '0');
			if(e){ e.setHouseDisplay(on); }
		}else if(k === 'trueMotion'){
			const on = !st().trueMotion;
			inst.setState((s)=>({ trueMotion: on, trueInfo: on ? s.trueInfo : null }));
			if(e){ e.setTrueMotion(on); }
		}else if(k === 'autoReset'){
			const on = !st().autoResetAfterPlay;
			inst.setState({ autoResetAfterPlay: on });
			safeLocalStorageSet('horosa.pdsphere.autoResetAfterPlay', on ? '1' : '0');   // 引擎播完时直读这个键
		}else if(k === 'focus' || k === 'all'){
			const on = k === 'focus';
			if((st().focusMode !== false) === on){ return; }
			if(st().playing){ inst.handlePlay(); }      // 换显隐要按当前姿态重摆一次,正播着的先停下(不然组件以为还在播)
			player.settle();
			inst.setState({ focusMode: on });
			if(e){ e.setFocusMode(on); }
		}else{
			const m = /^age(\d+)$/.exec(k);
			const v = m ? Number(m[1]) : 0;
			if(!PD_AGES.includes(v) || inst.getAxisYears() === v){ return; }
			inst.setState({ axisYears: v }, ()=>{ safeLocalStorageSet('horosa.pdsphere.axisYears', String(v)); inst.fetchData(); });
		}
	};
	return {
		play: { options: ()=>player.options(), set: (v)=>player.set(v) },
		toggles: { groups, list: ()=>groups().reduce((a, g)=>a.concat(g.items), []), toggle },
	};
}

// —— 面板「推运」页:时间带 + 按年龄排的一页四条;「方法」页:桌面版推运方法小表的每一项 ——
const titleOf = (s)=>`${s.from}${s.aspect ? ` ${EN_BRIEF[s.aspect] || s.aspect}` : ''} → ${s.to}`;
const PAGE = 4;
const METHOD_PAGE = 12;
const BTN_W = 460;        // 方法页一格(三列)写得下的字宽
const TXT = 38;
const PANEL_SPECS = PD_EXTRA_SETTING_SPECS.filter((s)=>!s.inProjection);
const T = (s)=>uiText(s, 'direction');
// 「取点」各项在一格里的短写法与点了之后说明那一行的话(桌面版的说明在悬停提示里,太长,一格 / 一行放不下)。
// 桌面版以后加了这里没有的项:照桌面版的原话写
const FINE = {
	pdAspectSide: { name: ()=>L('相位侧', 'Aspect side'), values: { 0: ()=>L('两侧都出', 'both'), 1: ()=>L('只出右旋', 'dexter'), 2: ()=>L('只出左旋', 'sinister') },
		help: ()=>L('右旋 = 相位点在迫星黄经减相位处,左旋 = 加相位处;冲两侧都出', 'Dexter = the aspect point at the promissor’s longitude minus the aspect, sinister = plus; oppositions always appear') },
	pdTradConverse: { name: ()=>L('传统逆向', 'Traditional converse'),
		help: ()=>L('开 = 应星被周日运动带到迫星相位点;关 = 迫星相位点被带到应星本命位置', 'On: the significator is carried to the aspect point. Off: the aspect point is carried to the natal significator') },
	pdIgnoreSigLat: { name: ()=>L('忽略应星黄纬', 'Ignore sig. latitude'), help: ()=>L('把应星的黄纬当 0', 'Treats the significator’s latitude as 0') },
	pdIgnorePromLat: { name: ()=>L('忽略迫星黄纬', 'Ignore prom. latitude'), help: ()=>L('把迫星的黄纬当 0', 'Treats the promissor’s latitude as 0') },
	pdLunarParallax: { name: ()=>L('月亮视差', 'Lunar parallax'), help: ()=>L('月亮作迫星时用出生地看到的位置;作应星不变', 'As a promissor the Moon is taken as seen from the birthplace; unchanged as significator') },
	pdTruePosition: { name: ()=>L('真位置', 'True position'), help: ()=>L('本体取几何位置,不计光行时、光行差', 'Bodies use geometric positions, without light-time or aberration') },
	pdSolarArcRegressive: { name: ()=>L('逆向用出生前太阳', 'Pre-birth Sun (conv.)'), help: ()=>L('负弧换算日期时,看出生前倒行的太阳;弧不变', 'Dates negative arcs by the Sun’s motion before birth; the arcs do not change') },
	pdYearDays: { name: ()=>L('日期年长', 'Year'), values: { 0: ()=>L('实际天数', 'actual days'), 1: ()=>'365 / 366' }, help: ()=>L('年内零头折成天数时一年算几天;只改日期,弧不变', 'How many days a year has when the fraction of a year is turned into days; only dates change') },
	pdPromAspectLat: { name: ()=>L('相位点黄纬', 'Aspect lat.'), values: { 0: ()=>L('在黄道上', 'ecliptic'), 1: ()=>L('合冲带黄纬', 'con./opp.'), 2: ()=>L('余弦递减', 'cosine'), 3: ()=>L('线性递减', 'linear'), 4: ()=>L('按宫位', 'by house') },
		help: ()=>L('黄道制下迫星相位点带不带黄纬、怎么带', 'Whether and how a promissor’s aspect points carry latitude in zodiacal directions') },
};
// 为什么此刻不起作用:照桌面版的原话;英文那两句太长,说明行写不下会只剩前半句(反倒没说到点上),这里另写短的
const WHY_EN = [[/旧内核/, 'the Horosa Original Method ignores this. Choose another arc method'], [/本就列四轴应星/, 'this table already lists the angles as significators']];
const whyText = (s)=>{ const mine = zh() ? null : WHY_EN.find((x)=>x[0].test(s)); return mine ? mine[1] : T(s); };
const bare = (s)=>s.replace(/\s*[（(][^（()）]*[）)]/g, '').trim();
// 弧算法 / 度数换算的名字:「Placidus（半弧严密）（改进）」一格写不下时去掉说明,改进 / 经典这一档留着(去掉就分不出两项)
export function methodLabel(text, maxW = BTN_W){
	const s = `${text}`;
	const kind = (/（(改进|经典)[^（）]*）/.exec(s) || [])[1];
	if(zh()){ return textWidth(s, TXT) <= maxW ? s : `${bare(s)}${kind ? `（${kind}）` : ''}`; }
	const full = T(s.replace(/（(改进|经典)）$/, ''));
	if(kind){ return `${bare(full)} ${kind === '改进' ? 'improved' : 'classic'}`; }
	if(textWidth(full, TXT) <= maxW){ return full; }
	return bare(full).replace('Right Ascension', 'RA').replace('Longitude Daily Motion', 'daily motion');
}
// 说明最多折成两行(xrPanel 的 noteOf),w = 一行多宽:放不下先从后面一句一句去掉,只剩一句还放不下就去掉括号里的,再不行断在逗号、冒号处
const NOTE_W = 1504;
export function noteText(text, head = '', { w = NOTE_W - 64, lines = 2, size = 32 } = {}){
	const fits = (t)=>textWidth(`${head}${t}`, size) <= lines * w;
	const cut = (t, marks)=>{ let r = t; while(!fits(r)){ const at = Math.max(...marks.map((c)=>r.lastIndexOf(c, r.length - 2))); if(at <= 0){ break; } r = r.slice(0, at); } return r; };
	let r = cut(`${text}`, [';', '；', '。', '. ']);
	if(!fits(r)){ r = cut(cut(r.replace(/\s*\([^()]*\)/g, ''), [',', '，', ' — ']), [':', '：']); }
	return `${head}${r}`;
}
// 一排动作按钮占多宽(与 xrPanel 排法一致):剩下的才是说明那一行的
const noteRoom = (actions)=>NOTE_W - actions.reduce((n, it)=>n + Math.max(116, Math.ceil(textWidth(it.label, TXT)) + 56) + 20, 0);
const kinds = (items, kind)=>items.map((it)=>({ ...it, kind: it.kind || kind }));
const noteRow = (note, actions, bad = false)=>({ label: '', display: note, small: true, ...(bad ? { bad } : {}), items: kinds(actions, 'plain'), alignRight: true });
// 自定义度数:桌面版输入框收 0.001 到 30,敲几位小数都行
const RATE = { min: 0.001, max: 30, digits: 8 };
const decimals = (v)=>(`${v}`.split('.')[1] || '').length;
const rateText = (v)=>v.toFixed(Math.max(3, Math.min(8, decimals(v))));

export function createPdPages(inst, player){
	let filter = 'all';
	let page = null;       // 「推运」页看第几页;null = 跟着选中的(没选就是今天)那条
	let cat = 'school';
	const at = {};         // 「方法」各类看第几页
	let why = null;        // 刚点的那项此刻不起作用的原因:{ text, head }
	let help = '';         // 刚点的那项(或刚翻到的这一类)是什么意思
	let pad = null;        // 数字键盘开着:正敲的字
	let padBad = false;
	let drag = null;       // 正在时间带上拖:0–1
	let before = null;     // 拖之前翻在第几页:没松手就丢了的,翻回去
	const strip = createPdStrip();
	let rateTimer = 0;
	let rateDraft = null;  // 自定义度数:连点几下停手再提交,不一下算一次
	const list = ()=>player.order(filter);
	const placeOf = (rows)=>{
		const cur = inst.state.selIdx;
		const i = cur >= 0 ? rows.findIndex((x)=>x.idx === cur) : -1;
		if(i >= 0){ return i; }
		const age = player.nowAge();
		const j = rows.findIndex((x)=>x.age >= age);
		return j < 0 ? Math.max(0, rows.length - 1) : j;
	};
	const pages = (rows)=>Math.max(1, Math.ceil(rows.length / PAGE));
	const pageOf = (rows)=>Math.max(0, Math.min(pages(rows) - 1, page === null ? Math.floor(placeOf(rows) / PAGE) : page));
	const toAge = (age)=>{
		const rows = list();
		const j = rows.findIndex((x)=>x.age >= age);
		page = Math.floor((j < 0 ? Math.max(0, rows.length - 1) : j) / PAGE);
	};

	const events = (shown)=>{
		const base = {
			tab: L('推运', 'Directions'),
			cats: ROW_FILTERS.map((f)=>({ id: `pd:list:${f.id}`, label: f.label(), active: f.id === filter })),
			items: [], note: '', actions: [],
		};
		if(!shown){ return base; }
		const status = pdStatus(inst), retry = status && status.kind === 'err' ? [{ id: 'pd:retry', label: L('重试', 'Retry') }] : [];
		const rows = list();
		if(!rows.length){
			return { ...base, bad: !!retry.length, note: status ? status.text : L('这一类里没有推运', 'None of this kind'), actions: retry };
		}
		const src = inst.shownRows();
		const birth = inst.getBirthMs();
		const p = pageOf(rows), n = pages(rows), eyed = player.preview, lit = eyed >= 0 ? eyed : inst.state.selIdx;
		// 出错时多一颗重试:先让掉三个跳年份的(带子照样能拖),出错的话才写得下
		const jump = (it)=>(retry.length ? [] : [it]);
		const actions = [
			...retry, ...jump({ id: 'pd:age:-10', label: L('−10 岁', '−10 y') }), { id: 'pd:page:-1', label: '‹', off: p === 0 },
			...jump({ id: 'pd:today', label: L('今天', 'Today') }), { id: 'pd:page:1', label: '›', off: p >= n - 1 }, ...jump({ id: 'pd:age:10', label: L('+10 岁', '+10 y') }),
		];
		const about = drag === null ? L(`第 ${p + 1} / ${n} 页,共 ${rows.length} 条。\n圆点越大越要紧,按住拖着找`, `Page ${p + 1}/${n}, ${rows.length} in all.\nDrag to search. Big dots matter more`)
			: L(`${Math.round(drag * inst.getAxisYears())} 岁前后。松手就转到亮着的那条`, `Around age ${Math.round(drag * inst.getAxisYears())}. Let go to turn to the lit one`);
		return {
			...base,
			items: rows.slice(p * PAGE, p * PAGE + PAGE).map(({ idx })=>{
				const s = pdStoryOf(src[idx], birth);
				return {
					id: `pd:row:${idx}`, label: titleOf(s),
					sub: [s.date, zh() ? s.age : s.age.replace(/ (?=y|mo)/g, ''), isMajor(src[idx]) ? L('要紧', 'major') : '', way(s.converse)].filter(Boolean).join(' · '), active: idx === lit,
				};
			}),
			note: status ? noteText(status.text, '', { w: noteRoom(actions) * 0.96 }) : about, bad: !!retry.length, actions,
		};
	};
	// 推运页:四类、时间带、四条、说明(板与原来那页一样高)
	const eventRows = (e)=>{
		const years = inst.getAxisYears(), cur = inst.state.selIdx, eyed = player.preview, at = cur >= 0 ? player.order.ageOf(cur) / years : NaN;
		const track = strip.track({ rows: inst.shownRows(), order: list(), years, lit: [cur, eyed].filter((i, k, a)=>i >= 0 && a.indexOf(i) === k), value: drag !== null ? drag : (at <= 1 ? at : NaN), today: player.nowAge() });
		return [{ seg: true, items: e.cats }, { track }, { grid: { cols: 2, rows: 2, h: 104 }, items: kinds(e.items, 'card') }, noteRow(e.note, e.actions, e.bad)];
	};
	const slide = (id, value, phase)=>{
		if(id !== STRIP_ID){ return; }
		const rows = list();
		if(phase === 'start'){ before = { page }; }
		const i = phase === 'cancel' ? -1 : nearestAt(rows, value * inst.getAxisYears());
		if(i < 0){ if(before){ ({ page } = before); } drag = null; before = null; player.preview = -1; return; }
		page = Math.floor(i / PAGE);
		if(phase !== 'end'){ drag = value; player.preview = rows[i].idx; return; }
		drag = null; before = null; player.preview = -1;
		player.turnTo(rows[i].idx);
	};

	// —— 方法 ——
	const cfg = ()=>inst.currentConfig();
	const rateNow = (c)=>(rateDraft === null ? Number(c.pdTimeKeyCustom) || 1 : rateDraft);
	const change = (patch)=>{ if(patch){ inst.changeConfig({ ...cfg(), ...patch }); } };
	const inert = (key, c = cfg())=>pdSettingInertReason(key, pdInertContextOf(c));
	const CATS = [['school', '流派', 'School'], ['arc', '弧算法', 'Arc'], ['key', '度数换算', 'Time key'], ['frame', '盘面宫制', 'Houses'], ['way', '方向', 'Direction'], ['more', '扩展', 'Extras'], ['fine', '取点', 'Points']];
	const opt = (id, label, active, reason = '', locked = false)=>({ id: `pd:set:${id}`, label, active: !!active, ...(reason ? { dim: true } : {}), reason: reason ? whyText(reason) : '', locked });
	// 能同时开着好几个的:画成打勾的,不与「几选一」的金底混
	const tick = (it)=>{ const { active, ...rest } = it; return { ...rest, kind: 'toggle', on: active }; };
	const flag = (key, label, c, extra)=>tick(opt(key, label, c[key] === 1, inert(key, c), !!inert(key, c) && c[key] !== 1 && extra !== 'free'));
	const LISTS = {
		school: (c)=>{ const cur = pdPresetOfConfig(c); return PD_SCHOOL_PRESET_OPTIONS.filter((o)=>o.value !== PD_SCHOOL_PRESET_CUSTOM || cur === PD_SCHOOL_PRESET_CUSTOM).map((o)=>opt(`school:${o.value}`, methodLabel(o.label), cur === o.value)); },
		arc: (c)=>{ const ctx = pdProjectionContextOf(c); const cur = pdProjectionChoiceValue(ctx, pickPdExtraSettings(c.pdExtra).pdGeometry); return pdProjectionChoiceOptions(ctx).map((o)=>opt(`arc:${o.value}`, methodLabel(o.label), cur === o.value)); },
		key: (c)=>SUPPORTED_PD_TIME_KEYS.map((k)=>opt(`key:${k}`, methodLabel(PD_TIME_KEY_LABELS[k] || k), c.pdTimeKey === k)),
		frame: (c)=>SUPPORTED_PD_FRAMES.map((k)=>opt(`frame:${k}`, methodLabel(PD_FRAME_LABELS[k] || k), c.pdFrame === k)),
		way: (c)=>[
			...PD_TYPE_OPTIONS.map((o)=>opt(`type:${o.value}`, o.label, c.pdtype === o.value)),
			flag('pdDirect', L('顺推', 'Direct'), c, 'free'), flag('pdConverse', L('逆推', 'Converse'), c, 'free'),
			flag('pdAntiscia', L('映点', 'Antiscia'), c), flag('pdTerms', L('界', 'Bounds'), c),
			flag('pdParallel', c.pdtype === 1 ? L('世界平行', 'Mundane parallels') : L('平行', 'Parallels'), c), flag('pdRaptParallel', L('急动', 'Rapt parallels'), c),
			...(c.pdTerms === 1 ? PD_TERMS_VARIANT_OPTIONS.map((o)=>opt(`terms:${o.value}`, T(o.label), c.termsVariant === o.value)) : []),
		],
		more: (c)=>[['pdSignificators', PD_SIGNIFICATOR_OPTIONS, L('应星', 'Sig.')], ['pdPromissorTypes', PD_PROMISSOR_TYPE_OPTIONS, L('迫星', 'Prom.')]].reduce((out, [group, options, head])=>out.concat(options.map((o)=>{
			const on = (c[group] || []).indexOf(o.value) >= 0;
			const reason = pdExtensionOptionInertReason(group, o.value, pdInertContextOf(c));
			return tick(opt(`${group}:${o.value}`, `${head} ${o.value === 'Cusps' ? L('中间宫始点', 'House Cusps') : shortName(T(o.label))}`, on, reason, !!reason && !on));
		})), []),
		// 开关一项一格;几选一的一格里写着现在那一档,点一下换下一档
		fine: (c)=>{
			const v = pickPdExtraSettings(c.pdExtra);
			return PANEL_SPECS.map((spec)=>{
				const reason = inert(spec.key, c);
				const locked = !!reason && v[spec.key] === spec.default;
				const mine = FINE[spec.key];
				const name = mine ? mine.name() : shortName(T(spec.label));
				if(spec.type === 'switch'){ return tick(opt(`fine:${spec.key}`, name, v[spec.key] === 1, reason, locked)); }
				const cur = spec.options.find((o)=>o.value === v[spec.key]) || spec.options[0];
				const say = mine && mine.values && mine.values[cur.value];
				return opt(`fine:${spec.key}`, `${name}${L(':', ': ')}${say ? say() : shortName(T(cur.label))}`, false, reason, locked);
			});
		},
	};
	// 应星 / 迫星扩展:每组各有自己的全选、清空。全选跳过此刻不起作用的(已经选上的留着),同桌面版
	const GROUPS = { pdSignificators: { options: PD_SIGNIFICATOR_OPTIONS, all: ()=>L('应星全选', 'All sig.'), none: ()=>L('应星清空', 'Clear sig.') }, pdPromissorTypes: { options: PD_PROMISSOR_TYPE_OPTIONS, all: ()=>L('迫星全选', 'All prom.'), none: ()=>L('迫星清空', 'Clear prom.') } };
	const allOf = (group, c)=>{ const ctx = pdInertContextOf(c), sel = c[group] || []; return GROUPS[group].options.filter((o)=>!pdExtensionOptionInertReason(group, o.value, ctx) || sel.indexOf(o.value) >= 0).map((o)=>o.value); };
	const bulk = (group, c)=>[
		{ id: `pd:set:all:${group}`, label: GROUPS[group].all(), kind: 'plain', off: allOf(group, c).length === (c[group] || []).length },
		{ id: `pd:set:none:${group}`, label: GROUPS[group].none(), kind: 'plain', off: !(c[group] || []).length },
	];
	// 这一类下拉各管什么(桌面版写在行名的悬停提示里)
	const lead = (id)=>({ arc: T(PD_FIELD_HELP.projection), frame: T(PD_FIELD_HELP.frame) })[id] || '';
	const find = (shown)=>{
		const base = { tab: L('方法', 'Method'), cols: 3, cats: CATS.map(([id, z, e])=>({ id: `pd:cat:${id}`, label: L(z, e), active: id === cat })), items: [], note: '', actions: [] };
		if(!shown){ return base; }
		const c = cfg();
		const all = LISTS[cat](c);
		const n = Math.max(1, Math.ceil(all.length / METHOD_PAGE));
		if(at[cat] === undefined){ at[cat] = Math.max(0, Math.floor(all.findIndex((x)=>x.active) / METHOD_PAGE)); }
		const p = Math.min(n - 1, at[cat]);
		const status = inst.state.loading || inst.state.err ? pdStatus(inst) : null, err = !!status && status.kind === 'err';
		const custom = cat === 'key' && c.pdTimeKey === 'User';
		const actions = [
			...(err ? [{ id: 'pd:retry', label: L('重试', 'Retry') }] : []),
			...(custom ? [-0.1, -0.01, 0.01, 0.1].map((d)=>({ id: `pd:rate:${d}`, label: `${d > 0 ? '+' : '−'}${Math.abs(d)}°` })) : []),
			...(custom ? [{ id: 'pd:pad:open', label: L('敲数字', 'Type it') }] : []),
			...(n > 1 ? [{ id: 'pd:turn:-1', label: '‹', off: p === 0 }, { id: 'pd:turn:1', label: custom ? '›' : L(`下一页 ${p + 1}/${n}`, `Next ${p + 1}/${n}`), off: p >= n - 1 }] : []),      // 自己定度数时那一行已经有五颗:翻页只画箭头,说明才写得下
		];
		const room = cat === 'more' ? { w: NOTE_W * 1.05, lines: 1, size: 34 } : { w: noteRoom(actions) * 0.96 };
		const arcName = methodLabel(pdMethodNameOf(c), Infinity), keyName = methodLabel(PD_TIME_KEY_LABELS[c.pdTimeKey] || c.pdTimeKey, Infinity);
		let note = L(`现在:弧算法 ${arcName},度数换算 ${keyName}`, `Now: arc ${arcName}, time key ${keyName}`);
		if(custom){ note = L(`每年推 ${rateText(rateNow(c))}°`, `${rateText(rateNow(c))}° per year`); }
		if(help){ note = noteText(help, '', room); }
		if(why){ note = noteText(why.text, why.head, room); }
		if(status){ note = noteText(status.text, '', room); }
		return { ...base, items: all.slice(p * METHOD_PAGE, (p + 1) * METHOD_PAGE).map(({ reason, locked, ...it })=>it), note, bad: err, actions };
	};
	// 扩展页:应星七项与它的全选、清空排满三行,迫星三项与它的全选、清空接在下面两行;说明只留一行(板不加高)
	const moreRows = (f, c)=>[
		{ seg: true, items: f.cats },
		{ label: '', grid: { cols: 3, rows: 5, h: 84 }, items: Object.keys(GROUPS).reduce((out, g)=>out.concat(kinds(f.items.filter((x)=>x.id.startsWith(`pd:set:${g}:`)), 'choice'), bulk(g, c)), []).concat(kinds(f.actions, 'plain')) },
		{ text: [f.note], size: 34 },
	];
	const padRows = (c)=>{
		const key = (k, label, more)=>({ id: `pd:pad:${k}`, label, kind: 'plain', ...more });
		return [
			{ label: L('每年推', 'Per year'), ...(pad ? { display: `${pad}_°` } : { display: L(`现在是 ${rateText(rateNow(c))}°`, `Now ${rateText(rateNow(c))}°`), hint: true }), alignRight: true, items: [...(pad ? [key('clear', L('清空', 'Clear'))] : []), key('back', L('返回', 'Back'), { back: true, title: L('每年推多少度', 'Degrees per year') })] },
			{ split: [
				[{ keys: [[1, 2, 3], [4, 5, 6], [7, 8, 9]].map((ln)=>ln.map((n)=>key(`n:${n}`, `${n}`))).concat([[key('dot', '.'), key('n:0', '0'), key('del', L('删', 'Del'))]]) }],
				[{ text: [L('每年推多少度。', 'Degrees moved per year.'), L('0.001 到 30 都行,', 'Anything from 0.001 to 30,'), L('小数敲几位就用几位。', 'with as many decimals as you type.')], size: 36 }],
			] },
			noteRow(padBad ? L('只能是 0.001 到 30', 'It must be from 0.001 to 30') : '', [key('ok', L('就用这个', 'Use this'), pad ? { primary: true } : {})], padBad),
		];
	};
	const setOption = (id)=>{
		const c = cfg();
		const extra = pickPdExtraSettings(c.pdExtra);
		const many = /^(all|none):(.+)$/.exec(id);
		if(many && GROUPS[many[2]]){
			const next = many[1] === 'all' ? allOf(many[2], c) : [];
			why = null; help = '';
			if(next.length !== (c[many[2]] || []).length){ change({ [many[2]]: next }); }
			return;
		}
		const it = LISTS[cat](c).find((x)=>x.id === `pd:set:${id}`);
		if(!it){ return; }
		why = it.reason ? { text: it.reason, head: L('现在不起作用:', 'No effect: ') } : null;
		help = '';
		if(it.locked){ return; }
		const k = id.indexOf(':') < 0 ? id : id.slice(0, id.indexOf(':'));
		const v = id.slice(k.length + 1);
		const pick = {
			school: ()=>change(pdPresetPatch(v, extra)),
			arc: ()=>change(pdProjectionPatch(v, extra)),
			key: ()=>change({ pdTimeKey: v }),
			frame: ()=>change({ pdFrame: v }),
			type: ()=>change({ pdtype: Number(v), ...(Number(v) === 1 ? {} : { pdRaptParallel: 0 }) }),
			terms: ()=>change({ termsVariant: Number(v) }),
			fine: ()=>{
				const spec = PANEL_SPECS.find((s)=>s.key === v);
				const i = spec.type === 'switch' ? -1 : spec.options.findIndex((o)=>o.value === extra[v]);
				help = FINE[v] ? FINE[v].help() : T(spec.help || '');
				change({ pdExtra: pickPdExtraSettings({ ...extra, [v]: i < 0 ? (extra[v] === 1 ? 0 : 1) : spec.options[(i + 1) % spec.options.length].value }) });
			},
		};
		if(pick[k]){
			pick[k]();
		}else if(k === 'pdDirect' || k === 'pdConverse'){
			const patch = pdMotionPatch(c, k, c[k] !== 1);
			if(!patch){ why = { text: L('顺推、逆推至少留一个', 'Keep at least one of Direct and Converse'), head: '' }; }
			change(patch);
		}else if(k === 'pdSignificators' || k === 'pdPromissorTypes'){
			const cur = c[k] || [];
			change({ [k]: cur.indexOf(v) >= 0 ? cur.filter((x)=>x !== v) : [...cur, v] });
		}else{
			change({ [k]: c[k] === 1 ? 0 : 1 });
		}
	};
	const setRate = (v)=>{ clearTimeout(rateTimer); rateDraft = null; if(v !== Number(cfg().pdTimeKeyCustom)){ change({ pdTimeKeyCustom: v }); } };
	// 一点一点加减:原来有几位小数就留几位,不把 0.9856 抹成 0.986
	const nudgeRate = (d)=>{
		const cur = rateNow(cfg());
		rateDraft = Number(Math.max(RATE.min, Math.min(RATE.max, cur + d)).toFixed(Math.max(3, decimals(cur))));
		clearTimeout(rateTimer);
		rateTimer = setTimeout(()=>setRate(rateDraft), 600);
	};
	const padKey = (k)=>{
		const n = /^n:(\d)$/.exec(k);
		padBad = false;
		if(k === 'open'){ pad = ''; }
		else if(k === 'back'){ pad = null; }
		else if(pad === null){ return; }
		else if(k === 'clear'){ pad = ''; }
		else if(k === 'del'){ pad = pad.slice(0, -1); }
		else if(k === 'dot'){ if(pad.indexOf('.') < 0 && pad.length < RATE.digits - 1){ pad = `${pad || '0'}.`; } }
		else if(n){ if(pad.length < RATE.digits){ pad = pad === '0' ? n[1] : `${pad}${n[1]}`; } }
		else if(k === 'ok'){
			const v = Number(pad);
			if(!pad || !(v >= RATE.min && v <= RATE.max)){ padBad = true; return; }
			pad = null; help = ''; why = null;
			setRate(v);
		}
	};
	// 模块自己排的几页:推运、「显示」底下的两小页总是;方法页只在「扩展」与敲数字时
	const over = (tab, e, f)=>{
		if(tab === 'events'){ return { events: eventRows(e) }; }
		if(tab === 'find'){ return pad !== null ? { find: padRows(cfg()) } : (cat === 'more' ? { find: moreRows(f, cfg()) } : null); }
		if(tab !== 'show' && tab !== 'circles'){ return null; }
		const groups = pdSurface(inst, player).toggles.groups().filter((g)=>g.page === tab).map((g)=>(g.pick ? { label: g.label, seg: true, items: g.items } : { label: g.label, grid: { cols: 3 }, items: kinds(g.items, 'toggle') }));
		const note = tab === 'show' ? toggleHelp(player.toggled) : `${L('色点就是球上那一圈的颜色。', 'The dots match the circles’ colors on the globe.')}${inst.state.trueMotion ? L('银白的字形是星的真实位置:按同一段时间里星自己又走了多远画出来的', ' Silver glyphs are true positions: where each body has moved to in the same time') : ''}`;
		return { [tab]: [...groups, noteRow(noteText(note), [])] };
	};

	// 首页大字:正看着的这条推运;没在看就空着(那里写这一盘的名字)。算不出、正在算的写在小字上
	const direction = ()=>{
		const status = pdStatus(inst), src = inst.shownRows(), idx = player.preview >= 0 ? player.preview : inst.state.selIdx, s = src[idx] ? pdStoryOf(src[idx], inst.getBirthMs()) : null;
		return {
			big: s ? titleOf(s) : '', bad: !!status && status.kind === 'err',
			sub: status ? status.text : (s ? [s.date, s.age, way(s.converse)].filter(Boolean).join(' · ') : ''),
		};
	};
	return {
		pages(tab){
			const e = events(tab === 'events'), f = find(tab === 'find'), o = over(tab, e, f);
			return { events: e, find: f, direction: tab === 'home' ? direction() : null, ...(o ? { over: o } : {}) };
		},
		// again = 板收了一下又打开:敲到一半的度数还在
		shown(tab, again){ if(again && pad !== null){ return; } page = null; why = null; help = lead(cat); pad = null; padBad = false; drag = null; before = null; player.preview = -1; player.toggled = ''; },
		owns: (id)=>`${id}`.startsWith('pd:'),
		slide,
		act(id){
			const [, what, ...rest] = `${id}`.split(':');
			const v = rest.join(':');
			const go = {
				list: ()=>{ filter = v; page = null; },
				row: ()=>{ player.play(Number(v)); page = pageOf(list()); },
				page: ()=>{ page = pageOf(list()) + Number(v); },
				today: ()=>toAge(player.nowAge()),
				age: ()=>{ const rows = list(); const first = rows[pageOf(rows) * PAGE]; if(first){ toAge(Math.max(0, first.age + Number(v))); } },
				retry: ()=>inst.handleRetry(),
				cat: ()=>{ cat = v; why = null; help = lead(v); },
				turn: ()=>{ at[cat] = Math.max(0, (at[cat] || 0) + Number(v)); },
				rate: ()=>{ help = ''; why = null; nudgeRate(Number(v)); },
				pad: ()=>padKey(v),
				set: ()=>setOption(v),
			}[what];
			if(go){ go(); }
		},
		dispose(){ clearTimeout(rateTimer); player.preview = -1; },
	};
}
// 长名字缩短(一格写得下):去掉括号里的说明
function shortName(s){
	return textWidth(s, TXT) <= BTN_W * 0.6 ? s : bare(`${s}`);
}

// —— 指向与查看(inspector.js 的 adapter) ——
const vec = (m, p)=>({
	x: m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
	y: m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
	z: m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
});
function worldPos(obj){
	if(!obj || !obj.parent || !obj.parent.matrixWorld){ return null; }
	if(typeof obj.parent.updateWorldMatrix === 'function'){ obj.parent.updateWorldMatrix(true, false); }
	return vec(obj.parent.matrixWorld.elements, obj.position);
}
const NONE = [];
const driftText = (v, days)=>`${v > 0 ? '+' : ''}${v.toFixed(2)}° (${zh() ? skyTimeText(days) : skyTimeEnglish(days)})`;
const angleTo = (ray, p)=>{
	const d = ray.direction, v = { x: p.x - ray.origin.x, y: p.y - ray.origin.y, z: p.z - ray.origin.z };
	const l = Math.hypot(v.x, v.y, v.z) * Math.hypot(d.x, d.y, d.z);
	return l > 0 ? Math.acos(Math.max(-1, Math.min(1, (v.x * d.x + v.y * d.y + v.z * d.z) / l))) * 180 / Math.PI : 180;
};

export function pdSphereInspect(inst, player){
	const eng = ()=>inst && inst.engine;
	const entry = (pid)=>{
		const e = eng();
		return e && e.pointMeshMap ? e.pointMeshMap.get(pid) || null : null;
	};
	// 正被推着走的那个字形(随天球转):与它本命位置上那个是同一个点,另有自己的位置
	const mover = (pid)=>{
		const sel = eng() && eng()._selection;
		return sel && sel.marker && sel.marker.parent && sel.row && (!pid || sel.row.prom === pid) ? sel : null;
	};
	// 银白的那几个字形 = 星的真实位置(复合运动开着、推离了本命姿态才画)
	const twins = ()=>{ const e = eng(); return e && e.trueGroup && e.trueGroup.visible && e._selection && e._trueEntries ? e._trueEntries : NONE; };
	const twin = (pid)=>twins().find((x)=>x.pid === pid) || null;
	// 这颗星此刻自己又走了多远、历时几天(与引擎停下时报的同一算法)
	const drifted = (en)=>{ const e = eng(), { arc } = e._selection.row, f = e.poseFraction(); return { days: elapsedDaysForArc(arc) * f, dLon: trueMotionDeltaLon(en.mu, arc, f) }; };
	const objOf = (t)=>{
		if(t.real){ const en = twin(t.pid); return en ? en.mesh : null; }
		const m = t.mark ? mover(t.pid) : null;
		const en = m ? null : entry(t.pid);
		return m ? m.marker : (en && en.dot) || null;
	};
	return {
		pick(ray, widen = 1){
			const e = eng();
			if(!e || typeof e.pickPointByRay !== 'function' || !ray){
				return null;
			}
			const tol = 3 * (Number(widen) > 0 ? Number(widen) : 1);
			const pid = e.pickPointByRay(ray.origin, ray.direction, tol);
			const m = mover();
			const at = m ? worldPos(m.marker) : null;
			const near = at ? angleTo(ray, at) : 180;
			if(near < tol){
				const en = pid ? entry(pid) : null;
				const p = en ? worldPos(en.dot) : null;
				if(!p || near <= angleTo(ray, p) + 1e-6){ return { key: `pd:${m.row.prom}@`, pid: m.row.prom, mark: true }; }
			}
			// 真实位置的字形常常紧挨着本体:明明白白更近的才算指着它
			const list = twins();
			if(list.length){
				const en = pid ? entry(pid) : null, p = en ? worldPos(en.dot) : null;
				let best = null, far = Math.min(tol, near, p ? angleTo(ray, p) : 180) - 0.15;
				for(let i = 0; i < list.length; i += 1){ const q = worldPos(list[i].mesh), d = q ? angleTo(ray, q) : 180; if(d < far){ far = d; best = list[i]; } }
				if(best){ return { key: `pd:${best.pid}~`, pid: best.pid, real: true }; }
			}
			return pid ? { key: `pd:${pid}`, pid } : null;
		},
		label(t){
			if(t.real){ return { title: pdPointName(t.pid), kicker: L('星的真实位置', 'True position') }; }
			const d = inst.pointDetail(t.pid);
			const n = d && d.directions ? d.directions.length : 0;
			return {
				title: pdPointName(t.pid),
				kicker: n ? L(`${n} 条相关方向`, `${n} direction${n === 1 ? '' : 's'}`) : L('主限法点', 'Directions point'),
			};
		},
		detail(t){
			if(t.real){
				const en = twin(t.pid), x = en && !player.playing ? drifted(en) : null;      // 正走着就不逐刻重写,停下来写
				return {
					kicker: L('主限法天球 · 星的真实位置', 'Primary directions · true position'),
					title: pdPointName(t.pid),
					rows: [[L('银白字形', 'Silver glyph'), L('同一段时间里,星自己走到了这里', 'Where the body has moved to on its own in the same time')], ...(x ? [[L('自己又走了', 'Own motion'), driftText(x.dLon, x.days)]] : [])],
					list: null,
				};
			}
			const d = inst.pointDetail(t.pid);
			if(!d){
				return null;
			}
			const sel = inst.state ? inst.state.selIdx : -1;
			// 正看着的那条不经过这个点:名单从岁数离它最近的那条看起(没在看哪条就从今天),同桌面版点一下球上的点
			const ids = (d.directions || []).map((r)=>r.idx), near = ids.indexOf(sel) < 0 ? player.nearestOf(ids) : -1;
			const nearText = sel >= 0 ? L('离正看的最近', 'nearest in age') : L('离今天最近', 'nearest to today');
			// 一条一项:上面是方向(长了折两行),下面单独一行是完整的应期日期时刻
			const items = (d.directions || []).map((r)=>({
				id: `${r.idx}`,
				text: zh() ? r.text.replace(/^[顺逆]向/, way(r.converse)).replace(/ · \d{4}-.*$/, '') : pdDirectionEnglish(r),
				sub: [r.date ? `${r.date}` : '', r.idx === near ? nearText : ''].filter(Boolean).join(' · '),
				active: r.idx === sel,
				...(r.idx === near ? { near: true } : {}),
			}));
			// 播到位后:这颗星在这段时间里自己又走了多远(桌面版画面上的那个小框)
			const info = inst.state && inst.state.trueInfo;
			const base = basePointIdOf(t.pid);
			const drift = info && info.drifts ? info.drifts.find((x)=>basePointIdOf(x.pid) === base) : null;
			return {
				kicker: t.mark ? L('主限法天球 · 正被推着走', 'Primary directions · on the move') : L('主限法天球 · 点', 'Primary directions · point'),
				title: pdPointName(t.pid),
				rows: [...trRows(d.rows), ...(drift ? [[L('自己又走了', 'Own motion'), driftText(Number(drift.dLon) || 0, info.days)]] : [])],
				// 卡上一颗键:一点就播岁数最近的一条;正看着的就是这个点的,管停、接着走、再播(键一直在,名单的分页就不会忽多忽少)
				...(ids.length ? { go: { id: 'near', label: near >= 0 ? L('播岁数最近的一条', 'Play the nearest in age') : (player.playing ? L('停在此刻', 'Pause') : (player.held ? L('接着走', 'Resume') : L('再播一遍', 'Play again'))) } } : {}),
				list: items.length ? {
					title: L(`相关方向 ${items.length} 条(点一条播放;‹ › 翻页)`, `${items.length} directions (tap to play; ‹ › for more)`),
					items,
				} : null,
			};
		},
		position: (t)=>worldPos(objOf(t)),
		// 摘到手上时照天上那件的样子:宿主那张在相机看不见的图层上、可能带着平面画面的挪位,另拿一张干净的
		figure(t){
			const o = objOf(t);
			if(!o || typeof o.clone !== 'function'){ return null; }
			const c = o.clone();
			if(c.layers && c.layers.set){ c.layers.set(0); }
			if(c.center && c.center.set){ c.center.set(0.5, 0.5); }
			c.visible = true;
			return c;
		},
		hover(t){
			const e = eng();
			if(e && typeof e.setHoverPoint === 'function'){
				e.setHoverPoint(t && !t.mark && !t.real ? t.pid : null);
			}
		},
		// 点名单里的一条就播它;正播着的那条再点 = 停在此刻 / 接着走
		act(id, t){
			const d = id === 'near' && t ? inst.pointDetail(t.pid) : null;
			const ids = d ? d.directions.map((r)=>r.idx) : null, sel = inst.state.selIdx;
			const idx = ids ? (ids.indexOf(sel) >= 0 ? sel : player.nearestOf(ids)) : (/^\d+$/.test(`${id}`) ? Number(id) : -1);
			if(idx < 0){ return; }
			if(idx === inst.state.selIdx && inst.state.playing){ player.toggle(); }else{ player.play(idx); }
		},
	};
}
