// 天文馆面板上临时占住一页的小页,与通到它们的那几张卡片:
//   拨到某一刻(占「时间」页)、选观测地(占「站在哪里看」)—— 页面本身见 momentPage.js,这里只把「此刻是哪一刻、哪一地」交给它、照它说的去;
//   天空读数(占「时间」页)—— 桌面版左上角那几行:天色、月相、儒略日、恒星时……
// 开着别的小页就换掉;板收一下(手里拿起一颗星、按了 B)不收它们 —— 敲到一半的数字还在;收起久了、菜单回到首页时才都收起(见 panelController 的 fresh)。
import { L, getLang, uiText } from '../questI18n';
import { placeName, yearLimitText } from '../questProfile';
import { loadProfiles } from '../questStore';
import { nightPhase, phaseName, skyState } from '../../components/planetarium/sky/tonight';
import { dayStart } from '../../components/planetarium/sky/observer';
import { dms, hms } from '../../components/planetarium/sky/text';
import { timeAt } from '../../components/planetarium/sky/observer';
import { MOMENT_ID } from './momentPage';
import { pageOf } from './planetariumSky';
import { RETRY_ID } from './skyNotice';

export const READ_ID = 'sky-read';
const TAB = { when: 'time', place: 'view', read: 'time' };
const FRESH_MS = 1000;          // 读数一秒换一回:放着走时不必跟着每帧变,面板也就不必时时重画
const SYNODIC = 29.530588;      // 朔望月(天):月龄按月亮离开太阳多少度折算,同桌面版天体清单

const deg = (v, neg, pos)=>`${v < 0 ? neg : pos} ${dms(Math.abs(v), { seconds: false })}`;
export const placeText = placeName;      // 英文界面写英文地名:命盘带来的地点没存英文名,按坐标到城市表里认

// 读数一条条:[名字, 值]。英文名字压短:一格只写得下十来个字母
export function readings(sky){
	const s = sky.scn, stars = (sky.stage && sky.stage.drawnStars) || 0;
	if(!s){ return []; }
	// 月相叫什么按这一夜的半夜算,同一夜里不变(同桌面版页头);那一刻的星历不在手上才按此刻
	const e = sky.engine, night = e.store ? nightPhase((jd)=>e.store.at(jd), s.observer, dayStart(s.jd - 0.5, e.zoneDays || 0) + 0.5) : null;
	return [
		[L('天色', 'Sky'), uiText(skyState(s.sunAlt)).replace(/^[a-z]/, (x)=>x.toUpperCase())], [L('太阳高度', 'Sun altitude'), dms(s.sunAlt, { sign: true, seconds: false })],
		[L('月相', 'Moon phase'), uiText(night ? night.name : phaseName(s.moonAge))], [L('月龄', 'Moon’s age'), L(`${(s.moonAge / 360 * SYNODIC).toFixed(1)} 天`, `${(s.moonAge / 360 * SYNODIC).toFixed(1)} days`)],
		[L('儒略日', 'Julian Day'), s.jd.toFixed(3)], [L('本地恒星时', 'Sidereal time'), hms(s.lst)],
		[L('黄赤交角', 'Obliquity'), dms(s.eps)], ...(stars && sky.engine.layers.stars !== false ? [[L('画出的恒星', 'Stars drawn'), stars.toLocaleString('en-US')]] : []),
	];
}

//   rig = 见 skyRig.js;moment = createMomentPage();notices = 见 skyNotice.js
export function createSkyPages(rig, { moment = null, notices }){
	let kind = null;              // 开着哪一张:when / place / read
	let cur = '';                 // 面板正开着哪一页
	let saved = [];               // 存过的命盘(选地点时列出它们用过的地方):打开那一刻读一回
	let refused = false;
	let made = { at: 0, key: '', rows: null };
	const page = ()=>pageOf(rig.sky);

	const go = (f, sound = 'select')=>(arg)=>{
		rig.stopTour(); rig.comeBack();      // 带着看会把时刻、朝向改回去;走在星空里、拨到了别的年代时天不是这一片
		const ok = f(arg);
		refused = !ok;
		rig.sound(ok ? sound : 'tick');
		return ok;
	};
	const env = ()=>{
		const p = page(), { jd } = rig.sky.engine, t = jd === null || jd === undefined ? p.base : timeAt(jd, p.base);
		return {
			now: Date.now(), date: t.format('YYYY-MM-DD'), time: t.format('HH:mm:ss'), zone: t.zone, place: p.placeOf(), profiles: saved,
			goWhen: go((x)=>p.goWhen(x)), goPlace: go((x)=>p.goPlace(x)),
		};
	};
	const shut = ()=>{ if(moment && moment.view !== null){ moment.close(); } kind = null; refused = false; made.rows = null; saved = []; };
	const open = (k)=>{
		shut();
		if(k !== 'read'){
			if(!moment || !page().base || !page().placeOf){ return; }
			try{ saved = loadProfiles(); }catch(e){ saved = []; }
			moment.open(k, env());
		}
		kind = k;
	};
	// 开着的那一张正占着面板这一页吗
	const live = ()=>{
		if(kind && kind !== 'read' && moment.view === null){ shut(); }      // 选好了,它自己收起来
		return !!kind && TAB[kind] === cur;
	};

	const readRows = ()=>{
		const now = performance.now(), note = notices.text(), key = `${getLang()}|${note}`;
		if(made.rows && made.key === key && now - made.at < FRESH_MS){ return made.rows; }
		// 那一刻的星空还没取到:画着的是上一刻的天,它的数不能写在这一刻的名下 —— 只写要看的是哪一刻
		const p = page(), { scn } = rig.sky, want = rig.sky.engine.jd, stale = !!note && Number.isFinite(want) && (!scn || Math.abs(want - scn.jd) > 1 / 86400), jd = stale ? want : (scn && scn.jd);
		const at = p.placeOf ? p.placeOf() : null, t = jd && p.base ? timeAt(jd, p.base) : null, list = stale ? [] : readings(rig.sky), rows = [];
		if(at){ rows.push({ text: [placeText(at) || (p.away ? L('自选地点', 'Chosen place') : L('未命名地点', 'Unnamed place'))], size: 44, strong: true }); }
		if(at && t){ rows.push({ text: [`${deg(at.gpsLat, 'S', 'N')}  ${deg(at.gpsLon, 'W', 'E')} · ${t.format('YYYY-MM-DD HH:mm:ss')} · UTC${t.zone}`], size: 36 }); }
		const cell = (text, strong)=>[{ text: [text], size: 36, ...(strong ? { strong: true } : {}) }];
		for(let i = 0; i < list.length; i += 2){ rows.push({ split: [list[i], list[i + 1] || ['', '']].flatMap(([a, b])=>[cell(a), cell(b, true)]) }); }
		rows.push({ label: '', display: note, small: true, alignRight: true, bad: notices.failed, items: [...(notices.failed ? [{ id: RETRY_ID, label: L('再试一次', 'Try again'), kind: 'plain' }] : []), { id: `${READ_ID}:back`, label: L('返回', 'Back'), kind: 'back', back: true, title: L('天空读数', 'Sky readings') }] });
		made = { at: now, key, rows };
		return rows;
	};
	// 没去成(出了可看的年代):提示板在面板后面看不见,写在小页自己的说明那一行
	const withRefusal = (rows)=>{
		const last = refused && rows ? rows[rows.length - 1] : null;
		return last && last.small ? [...rows.slice(0, -1), { ...last, display: yearLimitText(), bad: true }] : rows;
	};

	return {
		get open(){ return kind; },
		// 首页与「时间」页上的「再试一次」、「时间」页最下面三张卡片、「更多」页上拿这片天起盘的两张
		cards(){
			const p = page(), at = p.placeOf ? p.placeOf() : null, here = at ? placeText(at) : '';
			return {
				retry: notices.failed ? { id: RETRY_ID, label: L('再试一次', 'Try again') } : null,
				timeCards: [
					...(moment ? [{ id: `${MOMENT_ID}when`, label: L('拨到某一刻', 'Go to a date'), sub: L('输入年月日时分', 'Type date and time') }] : []),
					{ id: 'tab:view', label: L('换个地方看', 'Change place'), sub: here ? L(`现在:${here}`, `Now: ${here}`) : L('查城市、写经纬度', 'City or coordinates') },
					{ id: READ_ID, label: L('天空读数', 'Sky readings'), sub: L('月相、恒星时、儒略日', 'Moon phase, sidereal time') },
				],
				casts: notices.failed ? [] : [{ id: 'cast:chart3d', label: L('起 3D 星盘', 'Cast 3D chart'), sub: L('用正看着的这片天', 'From this sky') }, { id: 'cast:pdsphere', label: L('起主限天球', 'Cast directions'), sub: L('用正看着的这片天', 'From this sky') }],
			};
		},
		// 首页大字底下写的:在哪里、天色、钟面用哪个时区
		sky(){
			const p = page(), at = p.placeOf ? p.placeOf() : null, { scn } = rig.sky;
			return { place: at ? placeText(at) || L('自选地点', 'Chosen place') : '', zone: p.base && p.base.zone ? `UTC${p.base.zone}` : '', dark: scn && Number.isFinite(scn.sunAlt) ? uiText(skyState(scn.sunAlt)).replace(/^[a-z]/, (x)=>x.toUpperCase()) : '' };
		},
		// 观测地最后一张。none = 前面几张都没亮着:人在自己选的地方,这一张就写它的名字、亮着
		placeItem(none = false){
			if(!moment){ return []; }
			const p = page(), at = none && p.placeOf ? p.placeOf() : null;
			return [{ id: `${MOMENT_ID}place`, label: at ? placeText(at) || L('自选地点', 'Chosen place') : L('别的地方', 'Somewhere else'), sub: at ? L('点这里换一处', 'Tap to change') : L('查城市、写经纬度', 'City or coordinates'), ...(at ? { active: true } : {}) }];
		},
		// 占住哪一页 → { [页]: 行 } | null
		over(tab){
			cur = tab;
			if(!live()){ return null; }
			return { [tab]: kind === 'read' ? readRows() : withRefusal(moment.rows(env())) };
		},
		owns: (id)=>id.startsWith(MOMENT_ID) || id === READ_ID || id.startsWith(`${READ_ID}:`) || id === RETRY_ID,
		act(id){
			if(id === RETRY_ID){ notices.retry(); made.rows = null; rig.sound('select'); return; }
			if(id === READ_ID){ open('read'); rig.sound('select'); return; }
			if(id.startsWith(`${READ_ID}:`)){ shut(); rig.sound('select'); return; }
			if(!moment){ return; }
			const key = id.slice(MOMENT_ID.length);
			// 小页开着时它自己也可能有叫 when / place 的键:只有它没占着这一页时才是「打开」
			if((!live() || kind === 'read') && (key === 'when' || key === 'place')){ open(key); rig.sound('select'); return; }
			const was = kind;
			refused = false;
			moment.act(key, env());
			if(refused && moment.view === null){ kind = was; moment.open(was, env()); }      // 没去成就别收起来,改一改再拨
		},
		typing: ()=>live() && kind !== 'read' && moment.typing(),
		drop: shut,
	};
}
