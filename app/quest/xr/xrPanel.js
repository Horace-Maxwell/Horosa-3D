// 沉浸模式里的「调整」面板:头显里看不到网页,面板画在一张画布上、贴成场景里的一块板,用手柄射线点选。
// 本文件只管版面 / 绘制 / 命中(与 three.js / Babylon 无关),两种引擎各自把画布贴到板上、把射线落点换成 uv 交过来。
//
// 面板状态(由应用拼好交过来):
//   { title, summary, busy, tab,
//     time: { current, own, steps: [{ id, label }], nowLabel } | null,
//     profiles: [{ id, label, active }],
//     play: [{ id, label, active }],
//     toggles: [{ id, label, on }],
//     toggleGroups: [{ page: 'show' | 'circles' | 'marks', label, items: [{ id, label, on }] }] | null,
//     mag: [{ id, label, active }], presets: [{ id, label }],
//     view: [{ id, label, active }],
//     lens: [{ id, label, active }],
//     modules: [{ id, label, active }],
//     langs: [{ id, label, active }] }
// 分页:顶上标题行(「退出沉浸」「收起」),下面一排页签 —— 时间(当前时刻 / 往前 / 往后 / 播放 / 命盘)、显示(各图层;
//   天文馆按组:场景、天体、星等、预设)、参考圈(参考圈、网格)、刻度(刻度标注、极点与高阶)、
//   视角(视角 / 放大镜大小)、更多(模块 / 语言);没内容的页不出。板高取各页里最高的那页,切页时板不跳
// 按钮的 id 带前缀,点中后原样交回调用方:time:<步> / now / profile:<id> / play:<档> / toggle:<键> / mag:<星等> / preset:<键> /
//   view:<档> / lens:<档> / label:<档> /
//   module:<键> / lang:<语言> / tab:<页> / close / exit
// 界面上的字按当前语言取(L);版面每次重排都重新取,换语言后整板重排即可

import { toDisplayScript } from '../../utils/scriptMode';
import { L } from '../questI18n';

export const PANEL_W = 1600;
export const PANEL_H = 1000;
export const PANEL_M = { width: 1.04, height: 0.65 };   // 板在场景里的大小(米)
export const HANDLE_W = 360;
export const HANDLE_H = 112;
export const HANDLE_M = { width: 0.22, height: 0.0684 };

// 摆位(米,相对头部:正前方 dist、视线下方 drop;两种引擎共用)
//   面板:斜距约 1.2 米、中心俯角约 24°,板顶约在视线下 8°,地平线以上的天空不挡;按钮高约 55 毫米、视角约 2.6°
//   把手:斜距约 1.08 米、俯角约 23°,低头即见;面板打开时把手藏起来(面板里有「收起」)
//   提示:在把手上方,开场几秒
export const PANEL_POSE = { dist: 1.1, drop: 0.48 };
export const HANDLE_POSE = { dist: 1.0, drop: 0.42 };
export const HINT_POSE = { dist: 1.2, drop: 0.3 };
// 「退出沉浸」点第一下只是待确认(按钮变成「再点退出」),这么久之内再点一下才退出
export const EXIT_ARM_SECONDS = 3;

const PAD = 48;
const ROW_LABEL_W = 190;
const BTN_H = 84;
const BTN_GAP = 20;
const ROW_GAP = 26;
const CLOSE_W = 150;
const EXIT_GAP = 40;
const EXIT_W = 220;
const TAB_H = 76;
const PROFILE_MAX_W = 312; // 命盘按钮最宽(四个命盘排得下一行;更长的名字由 fitText 截成省略号),免得长名字把后面的行挤出板外
const BTN_MAX_W = 480;    // 其余按钮最宽(「Primary directions」这类英文模块名整名放得下)
const STEP_MAX_W = 300;   // 「往前」「往后」两行的步长按钮:等宽、按单位上下对齐
const FONT = '"PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", -apple-system, sans-serif';

const C = {
	bg: 'rgba(18, 16, 13, 0.94)',
	border: 'rgba(216, 171, 82, 0.55)',
	text: '#efe4d2',
	soft: '#b9ab94',
	btn: 'rgba(255, 255, 255, 0.06)',
	btnBorder: 'rgba(239, 228, 210, 0.22)',
	hover: 'rgba(216, 171, 82, 0.22)',
	press: 'rgba(216, 171, 82, 0.5)',      // 刚点中:暗按钮压一层更深的金
	pressLit: '#f0cf86',                    // 刚点中:亮按钮提亮一档
	active: '#d8ab52',
	onActive: '#1a1712',
	danger: '#e0857a',
};

// 估字宽(不依赖画布量字,jsdom 里也能排版):汉字一个字宽 = 字号,其余约 0.58 字号
export function textWidth(s, size){
	let w = 0;
	for(const ch of `${s}`){
		w += /[\u2E80-\uFFFF]/.test(ch) ? size : size * 0.58;
	}
	return w;
}

function rowOf(label, items, kind, extra){
	return items && items.length ? { label, items: items.map((it)=>({ ...it, kind })), ...(extra || {}) } : null;
}

// 按组给的开关(天文馆):每组一行,行名 = 组名;只取落在这一页的组
const groupRows = (s, page)=>(s.toggleGroups || []).filter((g)=>g.page === page).map((g)=>rowOf(g.label, g.items, 'toggle'));

const isBack = (st)=>/^time:-/.test(st.id);
const isFwd = (st)=>/^time:\+/.test(st.id);

// 各页的行;页里一行都没有 = 这页不出
export const PANEL_TABS = [
	{
		key: 'time',
		label: ()=>L('时间', 'Time'),
		rows: (s)=>[
			s.time ? { label: s.time.own ? L('观测', 'Sky time') : L('时间', 'Time'), display: s.time.current || '', items: [{ id: 'now', label: s.time.nowLabel || L('此刻', 'Now'), kind: 'time' }], alignRight: true } : null,
			s.time ? rowOf(L('往前', 'Back'), s.time.steps.filter(isBack), 'time', { equal: true }) : null,
			s.time ? rowOf(L('往后', 'Forward'), s.time.steps.filter(isFwd), 'time', { equal: true }) : null,
			rowOf(L('播放', 'Play'), s.play, 'choice'),
			rowOf(L('命盘', 'Chart'), s.profiles, 'choice'),
		],
	},
	{
		key: 'show',
		label: ()=>L('显示', 'Show'),
		rows: (s)=>[...groupRows(s, 'show'), rowOf(L('星等', 'Mag'), s.mag, 'choice'), rowOf(L('预设', 'Preset'), s.presets, 'choice'), rowOf(L('显示', 'Show'), s.toggles, 'toggle')],
	},
	{ key: 'circles', label: ()=>L('参考圈', 'Circles'), rows: (s)=>groupRows(s, 'circles') },
	{ key: 'marks', label: ()=>L('刻度', 'Marks'), rows: (s)=>groupRows(s, 'marks') },
	{
		key: 'view',
		label: ()=>L('视角', 'View'),
		rows: (s)=>[rowOf(L('视角', 'View'), s.view, 'choice'), rowOf(L('放大镜', 'Magnifier'), s.lens, 'choice'), rowOf(L('名牌', 'Labels'), s.labels, 'choice')],
	},
	{
		key: 'more',
		label: ()=>L('更多', 'More'),
		rows: (s)=>[rowOf(L('模块', 'Module'), s.modules, 'choice'), rowOf(L('语言', 'Language'), s.langs, 'choice')],
	},
];

// 有内容的页(按 PANEL_TABS 的次序)与当前页(没给 / 给的页不在 = 第一页)
export function panelTabs(state){
	const s = state || {};
	const tabs = PANEL_TABS.map((t)=>({ key: t.key, label: t.label(), rows: t.rows(s).filter(Boolean) })).filter((t)=>t.rows.length);
	const cur = tabs.find((t)=>t.key === s.tab) || tabs[0] || null;
	return { tabs, current: cur ? cur.key : null };
}

const BTN_TEXT = 38;   // 按钮字号(与 drawPanel 一致)
const btnW = (it)=>Math.min(String(it.id).startsWith('profile:') ? PROFILE_MAX_W : BTN_MAX_W, Math.max(116, Math.ceil(textWidth(it.label, BTN_TEXT)) + 56));

// 一页的行排到 y0 往下;返回 { buttons, labels, bottom }
function layoutRows(rows, y0){
	const buttons = [];
	const labels = [];
	const innerRight = PANEL_W - PAD;
	const left = PAD + ROW_LABEL_W;
	let y = y0;
	rows.forEach((row)=>{
		labels.push({ text: row.label, x: PAD, y: y + BTN_H / 2 });
		if(row.display !== undefined){
			labels.push({ text: row.display, x: left, y: y + BTN_H / 2, big: true });
		}
		if(row.alignRight){
			// 靠右一排(「此刻」):左边留给当前时刻
			let x = innerRight;
			row.items.slice().reverse().forEach((it)=>{
				const w = btnW(it);
				x -= w;
				buttons.push({ id: it.id, label: it.label, x, y, w, h: BTN_H, active: !!it.active, on: !!it.on, kind: it.kind });
				x -= BTN_GAP;
			});
		}else if(row.equal){
			const n = row.items.length;
			const w = Math.min(STEP_MAX_W, Math.floor((innerRight - left - BTN_GAP * (n - 1)) / n));
			row.items.forEach((it, i)=>{
				buttons.push({ id: it.id, label: it.label, x: left + i * (w + BTN_GAP), y, w, h: BTN_H, active: !!it.active, on: !!it.on, kind: it.kind });
			});
		}else{
			let x = left;
			row.items.forEach((it)=>{
				const w = btnW(it);
				if(x + w > innerRight && x > left){
					x = left;
					y += BTN_H + BTN_GAP;
				}
				buttons.push({ id: it.id, label: it.label, x, y, w, h: BTN_H, active: !!it.active, on: !!it.on, kind: it.kind });
				x += w + BTN_GAP;
			});
		}
		y += BTN_H + ROW_GAP;
	});
	return { buttons, labels, bottom: y - ROW_GAP + PAD };
}

// 版面:返回 { buttons: [{ id, label, x, y, w, h, active, on, kind }], labels: [{ text, x, y, big? }], tab, tabs, divider, height, overflow }
export function layoutPanel(state){
	const s = state || {};
	const buttons = [];
	const innerRight = PANEL_W - PAD;
	// 顶行:标题 + 摘要,右端「退出沉浸」「收起」(退出放顶上、离常用按钮远,免得误点)
	buttons.push({ id: 'close', label: L('收起', 'Hide'), x: innerRight - CLOSE_W, y: PAD, w: CLOSE_W, h: BTN_H, kind: 'plain' });
	// 两键之间多留一截(约 26 毫米),免得想收起时手一抖点成退出;退出还要点两下
	buttons.push({ id: 'exit', label: s.exitArmed ? L('再点退出', 'Tap again') : L('退出沉浸', 'Exit VR'), x: innerRight - CLOSE_W - EXIT_GAP - EXIT_W, y: PAD, w: EXIT_W, h: BTN_H, kind: 'danger', armed: !!s.exitArmed });
	const { tabs, current } = panelTabs(s);
	// 页签一排,等宽铺满
	const tabY = PAD + BTN_H + ROW_GAP;
	if(tabs.length > 1){
		const n = tabs.length;
		const w = Math.floor((innerRight - PAD - BTN_GAP * (n - 1)) / n);
		tabs.forEach((t, i)=>{
			buttons.push({ id: `tab:${t.key}`, label: t.label, x: PAD + i * (w + BTN_GAP), y: tabY, w, h: TAB_H, active: t.key === current, kind: 'tab' });
		});
	}
	const divider = tabs.length > 1 ? tabY + TAB_H + ROW_GAP / 2 : null;
	const y0 = tabs.length > 1 ? tabY + TAB_H + ROW_GAP + 6 : tabY + 6;
	// 每页都排一遍:板高取最高的那页(切页时板不跳),按钮 / 行标签只出当前页的
	let height = 0;
	let body = { buttons: [], labels: [] };
	tabs.forEach((t)=>{
		const lay = layoutRows(t.rows, y0);
		height = Math.max(height, lay.bottom);
		if(t.key === current){
			body = lay;
		}
	});
	if(!tabs.length){
		height = PAD + BTN_H + PAD;
	}
	return {
		buttons: [...buttons, ...body.buttons],
		labels: body.labels,
		tab: current,
		tabs: tabs.map((t)=>t.key),
		divider,
		height: Math.min(PANEL_H, height),
		overflow: height > PANEL_H,
	};
}

// uv(0–1,原点在左下,与 three / Babylon 贴图坐标同向)→ 点中的按钮
export function hitPanel(layout, u, v){
	if(!layout || !Number.isFinite(u) || !Number.isFinite(v)){
		return null;
	}
	const x = u * PANEL_W;
	const y = (1 - v) * PANEL_H;
	return layout.buttons.find((b)=>x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
}

// 板下部透明的那一截不算点中(射线穿过去,不截短、不吞点选)
export function onPanelBody(layout, v){
	return !layout || !Number.isFinite(v) || (1 - v) * PANEL_H <= (layout.height || PANEL_H);
}

function roundRect(g, x, y, w, h, r){
	g.beginPath();
	g.moveTo(x + r, y);
	g.arcTo(x + w, y, x + w, y + h, r);
	g.arcTo(x + w, y + h, x, y + h, r);
	g.arcTo(x, y + h, x, y, r);
	g.arcTo(x, y, x + w, y, r);
	g.closePath();
}

// 放不下就截成省略号。middle:省略号放中间、首尾都留(命盘名常是同一个前缀带不同的尾巴,只留开头几个就分不出谁是谁)
export function fitText(g, text, maxW, middle = false){
	if(!(maxW > 0)){
		return '';
	}
	let t = toDisplayScript(`${text}`);
	if(g.measureText(t).width <= maxW){
		return t;
	}
	if(middle){
		const chars = Array.from(t);
		let head = Math.ceil(chars.length / 2);
		let tail = chars.length - head;
		const join = ()=>`${chars.slice(0, head).join('')}…${tail > 0 ? chars.slice(chars.length - tail).join('') : ''}`;
		while(head + tail > 1 && g.measureText(join()).width > maxW){
			if(head > tail){ head -= 1; }else{ tail -= 1; }
		}
		return join();
	}
	while(t.length > 1 && g.measureText(`${t}…`).width > maxW){
		t = t.slice(0, -1);
	}
	return `${t}…`;
}

export function drawPanel(g, state, layout, hoverId, pressedId = null){
	const s = state || {};
	g.clearRect(0, 0, PANEL_W, PANEL_H);
	roundRect(g, 4, 4, PANEL_W - 8, (layout.height || PANEL_H) - 8, 36);
	g.fillStyle = C.bg;
	g.fill();
	g.lineWidth = 4;
	g.strokeStyle = C.border;
	g.stroke();
	// 标题与摘要
	g.textBaseline = 'middle';
	g.textAlign = 'left';
	g.fillStyle = C.text;
	g.font = `600 52px ${FONT}`;
	const title = toDisplayScript(s.title || '');
	g.fillText(title, PAD, PAD + BTN_H / 2);
	const titleW = g.measureText(title).width;
	g.font = `36px ${FONT}`;
	g.fillStyle = C.soft;
	const sumX = PAD + titleW + 36;
	g.fillText(fitText(g, `${s.summary || ''}${s.busy ? L(' · 正在计算…', ' · computing…') : ''}`, PANEL_W - PAD - CLOSE_W - EXIT_GAP - EXIT_W - 24 - sumX), sumX, PAD + BTN_H / 2);
	// 页签下的分隔线
	if(layout.divider){
		g.strokeStyle = C.btnBorder;
		g.lineWidth = 2;
		g.beginPath();
		g.moveTo(PAD, layout.divider);
		g.lineTo(PANEL_W - PAD, layout.divider);
		g.stroke();
	}
	// 行标签;big = 当前时刻(大字、亮色)
	layout.labels.forEach((l)=>{
		g.font = l.big ? `600 46px ${FONT}` : `34px ${FONT}`;
		g.fillStyle = l.big ? C.text : C.soft;
		g.fillText(toDisplayScript(l.text), l.x, l.y);
	});
	// 按钮
	layout.buttons.forEach((b)=>{
		// 待确认的「再点退出」整块填成警示色、字反白,与普通按钮一眼分开
		const lit = b.active || b.on || !!b.armed;
		roundRect(g, b.x, b.y, b.w, b.h, 18);
		const pressed = b.id === pressedId;
		const litFill = b.armed ? C.danger : C.active;
		g.fillStyle = pressed ? (lit ? C.pressLit : C.press) : (lit ? litFill : (b.id === hoverId ? C.hover : C.btn));
		g.fill();
		g.lineWidth = b.id === hoverId ? 5 : 2;
		// 悬停:暗按钮描金边;亮着的按钮描浅色边(金底上再描金看不出来)
		g.strokeStyle = b.id === hoverId ? (lit ? C.text : C.active) : (b.kind === 'danger' ? C.danger : C.btnBorder);
		g.stroke();
		g.fillStyle = lit ? C.onActive : (b.kind === 'danger' ? C.danger : C.text);
		g.font = `${lit ? 600 : 500} 38px ${FONT}`;
		g.textAlign = 'center';
		g.fillText(fitText(g, b.label, b.w - 24, String(b.id).startsWith('profile:')), b.x + b.w / 2, b.y + b.h / 2 + 1);
		g.textAlign = 'left';
	});
}

// 常驻的小把手:平时只露这一块,点它打开面板
export function drawHandle(g, open, hover){
	g.clearRect(0, 0, HANDLE_W, HANDLE_H);
	roundRect(g, 4, 4, HANDLE_W - 8, HANDLE_H - 8, (HANDLE_H - 8) / 2);
	g.fillStyle = hover ? 'rgba(216, 171, 82, 0.9)' : 'rgba(18, 16, 13, 0.82)';
	g.fill();
	g.lineWidth = 4;
	g.strokeStyle = C.border;
	g.stroke();
	g.fillStyle = hover ? C.onActive : C.text;
	g.font = `600 46px ${FONT}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillText(toDisplayScript(open ? L('收起', 'Hide') : L('调整', 'Menu')), HANDLE_W / 2, HANDLE_H / 2 + 1);
}

export const HINT_W = 1600;
export const HINT_H = 200;
export const HINT_M = { width: 1.2, height: 0.15 };

// 开场提示随输入方式与视角换:手势(没有按键与摇杆)/ 手柄;球心 / 捧在面前;天文馆(sticks:false 时摇杆另有用途,见 extra)。
// micro = 头显报了拇指微手势按钮(才说「拇指左右划转向」;没报就只能自己转身看)
export function hintText({ hands = false, micro = false, sticks = true, inside = true, extra = '' } = {}){
	if(hands){
		const turn = micro ? L('拇指左右划转向', 'Thumb swipe ←→: turn') : L('转身环顾四周', 'Turn around to look');
		return L(`双手捏住拉开放大、合拢缩小 · ${turn} · 对着星一捏看详情、连捏两下锁定 · 捏下方「调整」打开面板`,
			`Pinch both hands, pull apart: zoom · ${turn} · Pinch a star: details, twice: lock · Pinch "Menu": panel`);
	}
	const base = L('扳机指向星体看详情 · 连按两下或握把锁定 · B / Y 面板', 'Trigger on a star: details · Double-trigger or grip: lock · B / Y: menu');
	if(extra){
		return `${base} · ${extra}`;
	}
	if(!sticks){
		return base;
	}
	return inside
		? `${base} · ${L('摇杆左右转身、上下放大镜 · A / X 捧到面前', 'Stick ←→ turn, ↑↓ magnifier · A / X: globe view')}`
		: `${base} · ${L('摇杆左右转、上下缩放 · A / X 或走进球里:站到球心', 'Stick ←→ rotate, ↑↓ resize · A / X or walk in: stand inside')}`;
}

// 拇指微手势的提示(手势提示之后接着显示一阵;头显支持微手势时才有)。tap = 点一下做什么(各模块不同)
export function microHintText(tap){
	const t = tap === 'play' ? L('播放 / 暂停', 'play / pause') : L('换视角', 'switch view');
	return L(`拇指搭在食指侧面:左右划转身 · 前后划放大缩小 · 点一下${t} · 点两下开关面板`,
		`Thumb on the side of your index finger: swipe ←→ turn · swipe ↑↓ zoom · tap: ${t} · double-tap: menu`);
}

// 「调整」把手只在人看着它时才点得中:它浮在正前下方,捏远处的星 / 卡片时手的射线常从它跟前穿过,一捏就开了面板。
// 真要点它时人总会看它一眼 —— 视线离它不到 HANDLE_GAZE_DEG 才算数。gaze、头位、把手位置同一套坐标
export const HANDLE_GAZE_DEG = 28;
export function gazeNear(gaze, head, pos, deg = HANDLE_GAZE_DEG){
	if(!gaze || !head || !pos){
		return true;   // 量不出来:不拦
	}
	const v = { x: pos.x - head.x, y: pos.y - head.y, z: pos.z - head.z };
	const l = Math.hypot(v.x, v.y, v.z);
	const g = Math.hypot(gaze.x, gaze.y, gaze.z);
	if(!(l > 0) || !(g > 0)){
		return true;
	}
	return (v.x * gaze.x + v.y * gaze.y + v.z * gaze.z) / (l * g) >= Math.cos(deg * Math.PI / 180);
}

// 第三页提示:各模块的招牌动作(微手势那页之后、或没有微手势时捏合那页之后,每次沉浸一次)
export function moreHintText(module){
	const grab = L('捏住星往怀里拉:摘到手上 · 往外一抛:放回', 'Pinch a star, pull in: hold it · Toss it out: put back');
	if(module === 'planetarium'){
		return `${grab} · ${L('捏住太阳 / 月亮停一下再拖:改时刻 / 日期 · 面板「显示」里可描二十八宿', 'Hold Sun / Moon, then drag to shift time · Panel: trace mansions')}`;
	}
	if(module === 'chart3d'){
		return `${grab} · ${L('对着相位线一捏:拨响它的音程 · 捏着扫过几条:像扫弦', 'Pinch an aspect line to hear it · Sweep across lines to strum')}`;
	}
	return grab;
}

// 按「 · 」分段、按估算字宽排成至多两行
export function hintLines(text, size, maxW){
	const parts = `${text || ''}`.split(' · ');
	const lines = [''];
	parts.forEach((p)=>{
		const cur = lines[lines.length - 1];
		const next = cur ? `${cur} · ${p}` : p;
		if(!cur || textWidth(next, size) <= maxW || lines.length >= 2){
			lines[lines.length - 1] = next;
		}else{
			lines.push(p);
		}
	});
	return lines;
}

export function drawHint(g, text){
	g.clearRect(0, 0, HINT_W, HINT_H);
	const lines = hintLines(text || hintText(), 38, HINT_W - 80);
	const h = lines.length > 1 ? HINT_H : 120;
	roundRect(g, 4, (HINT_H - h) / 2 + 4, HINT_W - 8, h - 8, 28);
	g.fillStyle = 'rgba(18, 16, 13, 0.8)';
	g.fill();
	g.fillStyle = C.text;
	g.font = `38px ${FONT}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	const y0 = HINT_H / 2 - (lines.length - 1) * 26;
	lines.forEach((ln, i)=>g.fillText(fitText(g, ln, HINT_W - 64), HINT_W / 2, y0 + i * 52 + 1));
}

// 面板状态的指纹:变了才重画(每隔几帧比一次,不必订阅)
export function panelSignature(state){
	try{
		return JSON.stringify(state);
	}catch(e){
		return `${Date.now()}`;
	}
}

// 面板摆位:使用者当前朝向正前方 dist 米、视线下方 drop 米(低于视线,不挡天空),板面朝向头部
export function panelPose(head, yaw, { dist = PANEL_POSE.dist, drop = PANEL_POSE.drop } = {}){
	return {
		x: head.x - Math.sin(yaw) * dist,
		y: head.y - drop,
		z: head.z - Math.cos(yaw) * dist,
	};
}

// 由头部朝向(视线方向向量)取水平偏航角:0 = 正前(−Z)
export function yawOfForward(fx, fz){
	return Math.atan2(-fx, -fz);
}
