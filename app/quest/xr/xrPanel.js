// 沉浸模式里的「调整」面板:头显里看不到网页,面板画在一张画布上、贴成场景里的一块板,用手柄射线点选。
// 本文件只管版面 / 绘制 / 命中(与 three.js / Babylon 无关),两种引擎各自把画布贴到板上、把射线落点换成 uv 交过来。
//
// 面板状态(由应用拼好交过来):
//   { title, summary, busy,
//     time: { label, steps: [{ id, label }], nowLabel } | null,
//     profiles: [{ id, label, active }],
//     play: [{ id, label, active }],
//     toggles: [{ id, label, on }],
//     view: [{ id, label, active }],
//     modules: [{ id, label, active }] }
// 按钮的 id 带前缀,点中后原样交回调用方:time:<步> / now / profile:<id> / play:<档> / toggle:<键> / view:<档> / module:<键> / close / exit

import { toDisplayScript } from '../../utils/scriptMode';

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
const ROW_LABEL_W = 150;
const BTN_H = 84;
const BTN_GAP = 20;
const ROW_GAP = 26;
const CLOSE_W = 150;
const EXIT_GAP = 40;
const EXIT_W = 220;
const BTN_MAX_W = 320;    // 单个按钮最宽(四个命盘排得下一行;更长的名字由 fitText 截成省略号),免得长名字把后面的行挤出板外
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

function rowOf(label, items, kind){
	return items && items.length ? { label, items: items.map((it)=>({ ...it, kind })) } : null;
}

// 版面:返回 { buttons: [{ id, label, x, y, w, h, active, on, kind }], labels: [{ text, x, y }], header }
export function layoutPanel(state){
	const s = state || {};
	const buttons = [];
	const labels = [];
	const size = 38;
	const innerRight = PANEL_W - PAD;
	// 顶行:标题 + 摘要,右端「退出沉浸」「收起」(退出放顶上、离常用按钮远,免得误点)
	buttons.push({ id: 'close', label: '收起', x: innerRight - CLOSE_W, y: PAD, w: CLOSE_W, h: BTN_H, kind: 'plain' });
	// 两键之间多留一截(约 26 毫米),免得想收起时手一抖点成退出;退出还要点两下
	buttons.push({ id: 'exit', label: s.exitArmed ? '再点退出' : '退出沉浸', x: innerRight - CLOSE_W - EXIT_GAP - EXIT_W, y: PAD, w: EXIT_W, h: BTN_H, kind: 'danger', armed: !!s.exitArmed });
	let y = PAD + BTN_H + ROW_GAP + 6;
	const rows = [
		s.time ? rowOf('时间', [...s.time.steps.slice(0, Math.ceil(s.time.steps.length / 2)), { id: 'now', label: s.time.nowLabel || '此刻' }, ...s.time.steps.slice(Math.ceil(s.time.steps.length / 2))], 'time') : null,
		rowOf('播放', s.play, 'choice'),
		rowOf('命盘', s.profiles, 'choice'),
		rowOf('显示', s.toggles, 'toggle'),
		rowOf('视角', s.view, 'choice'),
		rowOf('模块', s.modules, 'choice'),
	].filter(Boolean);
	rows.forEach((row)=>{
		labels.push({ text: row.label, x: PAD, y: y + BTN_H / 2 });
		let x = PAD + ROW_LABEL_W;
		row.items.forEach((it)=>{
			const w = Math.min(BTN_MAX_W, Math.max(116, Math.ceil(textWidth(it.label, size)) + 56));
			if(x + w > innerRight && x > PAD + ROW_LABEL_W){
				x = PAD + ROW_LABEL_W;
				y += BTN_H + BTN_GAP;
			}
			buttons.push({ id: it.id, label: it.label, x, y, w, h: BTN_H, active: !!it.active, on: !!it.on, kind: it.kind });
			x += w + BTN_GAP;
		});
		y += BTN_H + ROW_GAP;
	});
	const bottom = y - ROW_GAP + PAD;   // 板只画到内容底下(下面留透明,不白占视野)
	return { buttons, labels, height: Math.min(PANEL_H, bottom), overflow: bottom > PANEL_H };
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
	g.fillText(fitText(g, `${s.summary || ''}${s.busy ? ' · 正在计算…' : ''}`, PANEL_W - PAD - CLOSE_W - EXIT_GAP - EXIT_W - 24 - sumX), sumX, PAD + BTN_H / 2);
	// 行标签
	g.font = `34px ${FONT}`;
	g.fillStyle = C.soft;
	layout.labels.forEach((l)=>g.fillText(toDisplayScript(l.text), l.x, l.y));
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
	g.fillText(toDisplayScript(open ? '收起' : '调整'), HANDLE_W / 2, HANDLE_H / 2 + 1);
}

export const HINT_W = 1600;
export const HINT_H = 128;
export const HINT_M = { width: 1.2, height: 0.096 };
export const HINT_TEXT = '扳机点选；B / Y 键打开或收起调整面板；摇杆左右一推转 30°、上下缩放';
export const HINT_TEXT_FIXED = '扳机点选；B / Y 键打开或收起调整面板';   // 天文馆:天空不随摇杆转
export const HINT_TEXT_HANDS = '食指与拇指一捏即点选；点视线下方的「调整」打开面板';

// 开场提示随输入方式换:手势(没有按键与摇杆)/ 手柄
export function hintText({ hands = false, sticks = true } = {}){
	if(hands){
		return HINT_TEXT_HANDS;
	}
	return sticks ? HINT_TEXT : HINT_TEXT_FIXED;
}

export function drawHint(g, text){
	g.clearRect(0, 0, HINT_W, HINT_H);
	roundRect(g, 4, 4, HINT_W - 8, HINT_H - 8, 28);
	g.fillStyle = 'rgba(18, 16, 13, 0.8)';
	g.fill();
	g.fillStyle = C.text;
	g.font = `40px ${FONT}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillText(fitText(g, text || HINT_TEXT, HINT_W - 64), HINT_W / 2, HINT_H / 2 + 1);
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
