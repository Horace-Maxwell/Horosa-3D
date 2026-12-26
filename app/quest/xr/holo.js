// 沉浸模式里「指向 → 提示 → 点开」那一套全息界面的画法(与引擎无关:画布由 three/hud 贴到板上)。
//   名牌(tag):指着一颗星时浮在它旁边,写名字和「扳机看详情」;
//   信息卡(card):点开后在它旁边展开,列出这颗星此刻的全部数据(与平面画面详情卡同一出处),
//     顶上「锁定到视野中央 / 解除锁定」与关闭;主限法天球还列出它参与的全部应期,点一条就播那一条;
//   准星(reticle):指着 / 已选中 / 已锁定 三种样式;
//   镜框(lens):放大镜的外圈刻度与倍数。
// 色调:冷青的全息线框 + 星阙的金色标题,深色半透明底;字号按头显里约 0.8°–1.2° 视角定。
import { textWidth } from './xrPanel';
import { uiFont } from './uiFont';
import { toDisplayScript } from '../../utils/scriptMode';

const FONT = uiFont('"Inter", "SF Pro Text", "PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", -apple-system');
const H = {
	bg: 'rgba(5, 14, 24, 0.95)',
	bgHead: 'rgba(12, 34, 52, 0.96)',
	line: 'rgba(110, 230, 255, 0.85)',
	lineSoft: 'rgba(110, 230, 255, 0.28)',
	glow: 'rgba(110, 230, 255, 0.55)',
	cyan: '#6ee6ff',
	gold: '#e9c377',
	text: '#eef7fb',
	soft: '#9fc3cf',
	btn: 'rgba(110, 230, 255, 0.08)',
	btnHover: 'rgba(110, 230, 255, 0.26)',
	btnOn: '#6ee6ff',
	onBtnOn: '#04121c',
	press: 'rgba(233, 195, 119, 0.55)',
};

function rr(g, x, y, w, h, r){
	g.beginPath();
	g.moveTo(x + r, y);
	g.arcTo(x + w, y, x + w, y + h, r);
	g.arcTo(x + w, y + h, x, y + h, r);
	g.arcTo(x, y + h, x, y, r);
	g.arcTo(x, y, x + w, y, r);
	g.closePath();
}

// 四角的折线括号(全息框的标志)
function brackets(g, x, y, w, h, k, color, width = 4){
	g.strokeStyle = color;
	g.lineWidth = width;
	g.beginPath();
	[[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([px, py, sx, sy])=>{
		g.moveTo(px + sx * k, py);
		g.lineTo(px, py);
		g.lineTo(px, py + sy * k);
	});
	g.stroke();
}

function shadowText(g, text, x, y, color, blur = 12){
	g.save();
	g.shadowColor = H.glow;
	g.shadowBlur = blur;
	g.fillStyle = color;
	g.fillText(text, x, y);
	g.restore();
}

// 一行放不下时字收到多大(不小于 min)
export const shrink = (text, size, min, maxW)=>{ const w = textWidth(toDisplayScript(`${text}`), size); return w > maxW ? Math.max(min, Math.floor(size * maxW / w)) : size; };

// 按估算字宽断行(不依赖画布量字,jsdom 里也能排版);一个词太长时按字断
/** 用「 · 」连着的几段,一行放不下就从头上一段一段省(说「是什么」的那段在最后) */
export function lastParts(text, size, maxW){
	const parts = `${text || ''}`.split(' · ');
	while(parts.length > 1 && textWidth(toDisplayScript(parts.join(' · ')), size) > maxW){ parts.shift(); }
	return parts.join(' · ');
}

export function wrapText(text, size, maxW, maxLines = 3){
	const s = toDisplayScript(`${text === undefined || text === null ? '' : text}`);
	const lines = [];
	let cur = '';
	const tokens = s.split(/(\s+)/).flatMap((tk)=>(/[⺀-￿]/.test(tk) ? Array.from(tk) : [tk]));
	tokens.forEach((tk)=>{
		const next = cur + tk;
		if(textWidth(next, size) <= maxW || !cur.trim()){
			if(textWidth(next, size) > maxW && !cur.trim()){
				// 单个词就超宽:逐字塞
				Array.from(tk).forEach((ch)=>{
					if(textWidth(cur + ch, size) > maxW && cur){ lines.push(cur); cur = ''; }
					cur += ch;
				});
			}else{
				cur = next;
			}
		}else{
			lines.push(cur.trimEnd());
			cur = tk.trimStart();
		}
	});
	if(cur.trim()){ lines.push(cur.trimEnd()); }
	if(lines.length > maxLines){
		const kept = lines.slice(0, maxLines);
		kept[maxLines - 1] = `${kept[maxLines - 1].replace(/.$/, '')}…`;
		return kept;
	}
	return lines.length ? lines : [''];
}

// —— 名牌 ——
export const TAG_W = 960;
export const TAG_H = 176;
const TAG_SMALL = 36;          // 上下两行小字:头显里约一度高,再小就看不清了
export const TAG_M = { width: 0.44, height: 0.44 * TAG_H / TAG_W };

export function drawTag(g, { title = '', kicker = '', hint = '' } = {}){
	g.clearRect(0, 0, TAG_W, TAG_H);
	rr(g, 6, 6, TAG_W - 12, TAG_H - 12, 22);
	g.fillStyle = H.bg;
	g.fill();
	g.lineWidth = 2;
	g.strokeStyle = H.lineSoft;
	g.stroke();
	brackets(g, 6, 6, TAG_W - 12, TAG_H - 12, 26, H.line, 5);
	// 左侧的小准星
	g.strokeStyle = H.cyan;
	g.lineWidth = 4;
	g.beginPath();
	g.arc(64, TAG_H / 2, 22, 0, Math.PI * 2);
	g.stroke();
	g.fillStyle = H.cyan;
	g.beginPath();
	g.arc(64, TAG_H / 2, 7, 0, Math.PI * 2);
	g.fill();
	g.textAlign = 'left';
	g.textBaseline = 'middle';
	const x = 112;
	const maxW = TAG_W - x - 36;
	if(kicker){
		g.font = `600 ${TAG_SMALL}px ${FONT}`;
		g.fillStyle = H.soft;
		g.fillText(wrapText(kicker, TAG_SMALL, maxW, 1)[0], x, 41);
	}
	g.font = `600 56px ${FONT}`;
	shadowText(g, wrapText(title, 56, maxW, 1)[0], x, kicker ? 91 : 70, H.text, 14);
	if(hint){
		g.font = `500 ${TAG_SMALL}px ${FONT}`;
		g.fillStyle = H.cyan;
		g.fillText(wrapText(hint, TAG_SMALL, maxW, 1)[0], x, kicker ? 142 : 129);
	}
}

// —— 信息卡 ——
export const CARD_W = 1120;
export const CARD_H = 2160;         // 写不下的分几面,见 skyCard.js 与 skyball/cardFaces.js;下面用不到的是透明的
export const CARD_M = { width: 0.68, height: 0.68 * CARD_H / CARD_W };
const CP = 44;                 // 边距
const HEAD_H = 196;            // 抬头(类别 / 名字 / 副名)
const SUB_SIZE = 32, SUB_LINE = 42;      // 副名一行写不下折第二行,抬头跟着高一行
const BTN_H = 80;
const ROW_SIZE = 34;
const ROW_LINE = 44;
const LABEL_W = 320;
const LABEL_SIZE = 30;
const ITEM_SIZE = 30;
const ITEM_LINE = 38;
const ITEM_SUB = 28;
const ITEM_GAP = 12;
const PAGE_MAX = 8;            // 一页最多几项(还受卡片高度限制)
const CURVE = { head: 56, plot: 212, foot: 40, gap: 14, min: -30, max: 90 };       // 高度曲线那一块:标题、画面、底下的钟点;画到地平线下 30°
const PAGER_H = 80;
const PHOTO_H = 420;
export const CARD_CURVE = 'card:curve';      // 高度曲线那一块:捏住左右拖 = 拨到那一刻

// 一项列表占多高:正文最多折两行,副行(主限法:应期的完整日期时刻)单独一行,不截
function itemBox(it, w){
	const lines = wrapText(it.text, ITEM_SIZE, w, 2);
	const sub = it.sub ? wrapText(it.sub, ITEM_SUB, w, 1) : [];
	return { lines, sub, h: 26 + lines.length * ITEM_LINE + sub.length * (ITEM_LINE - 2) + 12 };
}

// 名单按卡片剩下的高度分页(每页最多 PAGE_MAX 项);返回 [[序号…], …]
export function paginate(items, w, room){
	const pages = [];
	let cur = [];
	let used = 0;
	(items || []).forEach((it, i)=>{
		const h = itemBox(it, w).h + ITEM_GAP;
		if(cur.length && (used + h > room || cur.length >= PAGE_MAX)){
			pages.push(cur);
			cur = [];
			used = 0;
		}
		cur.push(i);
		used += h;
	});
	if(cur.length){ pages.push(cur); }
	return pages;
}

// card = { kicker, title, subtitle, rows: [[标签, 值]], list?: { title, items: [{ id, text, sub?, active, near? }], page? },go?: { id, label }(一颗键,点了交给 adapter.act),
//          curve?: 见 skyCard.js 的 curveOf(一昼夜的高度曲线;drag = 能在上面拖),photo?: { url, note? }(本站的照片,取到了才画),locked, held, actions: { lock, unlock, ret: 文字 }, footer }
// list.page:看第几页(null = 正在播的那一条所在的页);名单长了分页,底下「‹ 11–18 / 32 ›」翻页
export function layoutCard(card){
	const c = card || {};
	const buttons = [];
	const innerW = CARD_W - CP * 2;
	// 抬头右端:锁定 / 关闭
	const closeW = 96;
	buttons.push({ id: 'card:close', label: '×', x: CARD_W - CP - closeW, y: CP, w: closeW, h: BTN_H, kind: 'close' });
	const lockLabel = c.locked ? (c.actions && c.actions.unlock) || 'Unlock' : (c.actions && c.actions.lock) || 'Lock';
	const lockW = Math.min(420, Math.max(220, Math.ceil(textWidth(lockLabel, 34)) + 64));
	buttons.push({ id: 'card:lock', label: lockLabel, x: CARD_W - CP - closeW - 18 - lockW, y: CP, w: lockW, h: BTN_H, kind: 'lock', on: !!c.locked });
	const titleMaxW = CARD_W - CP * 2 - closeW - 18 - lockW - 24;
	const sub = c.subtitle ? wrapText(c.subtitle, SUB_SIZE, innerW, 2) : [], headH = HEAD_H + Math.max(0, sub.length - 1) * SUB_LINE;
	let y = CP + headH;
	if(c.held){
		// 星摘在手上:最显眼的一颗按钮「放回天上」(也可以手往外一推、或这只手再捏一下)
		buttons.push({ id: 'card:return', label: (c.actions && c.actions.ret) || 'Put back', x: CP, y, w: innerW, h: BTN_H, kind: 'return', on: true });
		y += BTN_H + 18;
	}
	const rows = [];
	(c.rows || []).forEach(([label, value])=>{
		const lines = wrapText(value, ROW_SIZE, innerW - LABEL_W - 12, 3);
		const labelLines = wrapText(label, LABEL_SIZE, LABEL_W - 16, 2);   // 英文标签长:放不下折两行,不截断
		const h = Math.max(1, lines.length, labelLines.length) * ROW_LINE + 18;
		rows.push({ label, labelLines, lines, y, h });
		y += h;
	});
	let photo = null;
	if(c.photo && c.photo.url){
		y += CURVE.gap;
		photo = { x: CP, y, w: innerW, h: PHOTO_H };
		y += PHOTO_H + 12;
	}
	let curve = null;
	if(c.curve && c.curve.alt && c.curve.alt.length > 1){
		y += CURVE.gap;
		curve = { x: CP, w: innerW, head: y, y: y + CURVE.head, h: CURVE.plot };
		y += CURVE.head + CURVE.plot + CURVE.foot;
		if(c.curve.drag){ buttons.push({ id: CARD_CURVE, label: '', x: CP, y: curve.y, w: innerW, h: curve.h, kind: 'track' }); }
	}
	if(c.go && c.go.id){
		// 模块给的一颗键(主限法:播岁数最近的一条):与名单里的一条同一条路,交给 adapter.act
		buttons.push({ id: `card:item:${c.go.id}`, label: c.go.label, x: CP, y: y + 18, w: innerW, h: BTN_H, kind: 'go' });
		y += BTN_H + 18;
	}
	let list = null;
	if(c.list && c.list.items && c.list.items.length){
		y += 18;
		const head = { text: c.list.title || '', y };
		y += 58;
		const all = c.list.items;
		const tw = innerW - 48;
		// 不管手上拿没拿着都按「有放回键」留位:不然拿起 / 放回时分页变了,停在第 3 页的人看到的换成别的几条
		const room = CARD_H - y - (c.held ? 0 : BTN_H + 18) - (PAGER_H + 24) - (c.footer ? 74 : 0) - CP;
		const pages = paginate(all, tw, Math.max(room, 200));
		let page = Number.isInteger(c.list.page) ? c.list.page : -1;
		if(page < 0){
			const lit = all.findIndex((it)=>it.active), act = lit >= 0 ? lit : all.findIndex((it)=>it.near);      // 没有正播着的:从标了 near 的那条看起(主限法:岁数最近的)
			page = Math.max(0, pages.findIndex((pg)=>pg.includes(act)));
		}
		page = Math.min(Math.max(0, page), pages.length - 1);
		const items = [];
		pages[page].forEach((i)=>{
			const it = all[i];
			const bx = itemBox(it, tw);
			const b = { id: `card:item:${it.id}`, label: it.text, lines: bx.lines, sub: bx.sub, x: CP, y, w: innerW, h: bx.h, kind: 'item', on: !!it.active };
			buttons.push(b);
			items.push(b);
			y += bx.h + ITEM_GAP;
		});
		let pager = null;
		if(pages.length > 1){
			y += 8;
			const pw = 180;
			const first = pages[page][0] + 1;
			const last = pages[page][pages[page].length - 1] + 1;
			const prev = { id: 'card:page:prev', label: '‹', x: CP, y, w: pw, h: PAGER_H, kind: 'page', off: page === 0 };
			const next = { id: 'card:page:next', label: '›', x: CARD_W - CP - pw, y, w: pw, h: PAGER_H, kind: 'page', off: page === pages.length - 1 };
			buttons.push(prev, next);
			pager = { y, text: `${first}–${last} / ${all.length}` };
			y += PAGER_H + 8;
		}
		list = { head, items, page, pages: pages.length, pager };
	}
	const footY = c.footer ? y + 30 : y;
	const height = Math.min(CARD_H, (c.footer ? footY + 44 : y) + CP);
	return { buttons, rows, photo, curve, list, titleMaxW, sub, headH, footY, height, overflow: (c.footer ? footY + 44 : y) + CP > CARD_H };
}

// 正中一颗就是它;落在边上一点点(射线总有点抖)算最近的那颗
const NEAR_PX = 14;
export function hitCard(layout, u, v){
	if(!layout || !Number.isFinite(u) || !Number.isFinite(v)){
		return null;
	}
	const x = u * CARD_W;
	const y = (1 - v) * CARD_H;
	let near = null, off = NEAR_PX;
	for(const b of layout.buttons){
		const d = Math.max(b.x - x, x - b.x - b.w, b.y - y, y - b.y - b.h);
		if(d <= 0){ return b.off ? null : b; }   // 翻到头的翻页键点不动
		if(!b.off && b.kind !== 'track' && d < off){ off = d; near = b; }      // 高度曲线要按在里头才算:边上碰一下就把时刻拨走了
	}
	return near;
}

// 拿着星的手指在这个按钮上:是伸手去点它,不当往外抛。「放回天上」除外 —— 它占卡片顶上一整行,往外抛时射线正好扫过,而两者本就是同一个意思
export function cardStopsToss(layout, u, v){
	const b = hitCard(layout, u, v);
	return !!b && b.id !== 'card:return';
}

// 落在卡片有内容的那一截(下面透明的部分不算,射线穿过去照样能点天空)
export function onCardBody(layout, v){
	return !!layout && Number.isFinite(v) && (1 - v) * CARD_H <= layout.height;
}

// 一昼夜的高度曲线:底色照太阳的高低分成白天、暮色、夜;地平线一条线,上半截亮、下半截暗;此刻一颗点,最高处写度数
function drawCurve(g, c, box){
	const { x, y, w, h } = box, n = c.alt.length - 1;
	const px = (i)=>x + w * i / n;
	const py = (deg)=>y + h * (1 - (Math.max(CURVE.min, Math.min(CURVE.max, deg)) - CURVE.min) / (CURVE.max - CURVE.min));
	const y0 = py(0), at = (list, t)=>{ const f = t * n, i = Math.min(n - 1, Math.floor(f)); return list[i] + (list[i + 1] - list[i]) * (f - i); };
	g.textAlign = 'left';
	g.font = `600 30px ${FONT}`;
	g.fillStyle = H.cyan;
	g.fillText(toDisplayScript(c.title || ''), x, box.head + 24);
	g.save();
	rr(g, x, y, w, h, 14);
	g.clip();
	g.fillStyle = 'rgba(2, 8, 18, 0.9)';
	g.fillRect(x, y, w, h);
	if(c.sun){
		const sky = g.createLinearGradient(x, 0, x + w, 0);
		c.sun.forEach((a, i)=>{ const k = Math.max(0, Math.min(1, (a + 18) / 21)); sky.addColorStop(i / n, `rgba(96, 156, 214, ${(0.42 * k * k).toFixed(3)})`); });
		g.fillStyle = sky;
		g.fillRect(x, y, w, h);
	}
	const line = ()=>{ g.beginPath(); c.alt.forEach((a, i)=>(i ? g.lineTo(px(i), py(a)) : g.moveTo(px(i), py(a)))); };
	const half = (top, paint)=>{ g.save(); g.beginPath(); g.rect(x, top ? y : y0, w, top ? y0 - y : y + h - y0); g.clip(); paint(); g.restore(); };
	half(true, ()=>{
		line(); g.lineTo(x + w, y0); g.lineTo(x, y0); g.closePath();
		g.fillStyle = 'rgba(233, 195, 119, 0.16)'; g.fill();
		line(); g.strokeStyle = H.gold; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
	});
	half(false, ()=>{ line(); g.strokeStyle = 'rgba(159, 195, 207, 0.45)'; g.lineWidth = 4; g.stroke(); });
	g.fillStyle = H.line;
	g.fillRect(x, y0 - 1, w, 3);
	(c.marks || []).forEach((m)=>{ g.fillStyle = H.lineSoft; g.fillRect(x + w * m.x - 1, y, 2, h); });
	g.restore();
	if(c.top && c.top.alt > 0){
		const text = `${Math.round(c.top.alt)}°`, tx = Math.max(x + 40, Math.min(x + w - 40, x + w * c.top.x)), high = py(c.top.alt);
		g.textAlign = 'center';
		g.font = `600 26px ${FONT}`;
		g.fillStyle = H.gold;
		g.fillText(text, tx, high - y > 34 ? high - 20 : high + 28);
	}
	if(Number.isFinite(c.now)){
		const nx = x + w * c.now, ny = py(at(c.alt, c.now));
		g.fillStyle = H.bg;
		g.beginPath(); g.arc(nx, ny, 15, 0, Math.PI * 2); g.fill();
		g.fillStyle = H.cyan;
		g.beginPath(); g.arc(nx, ny, 10, 0, Math.PI * 2); g.fill();
	}
	g.textAlign = 'center';
	g.font = `500 28px ${FONT}`;
	g.fillStyle = H.soft;
	(c.marks || []).forEach((m)=>g.fillText(m.text, x + w * m.x, y + h + 26));
}

// 卡片上的照片:同一张只取一回;取到了(或取不到)叫一声,好重画。最近的十几张留着
const photos = new Map();
export function cardPhoto(url, ready){
	let p = photos.get(url);
	if(!p){
		p = { img: null, waits: [] };
		photos.set(url, p);
		if(photos.size > 16){ photos.delete(photos.keys().next().value); }
		const img = new Image();
		const done = (ok)=>{ p.img = ok ? img : null; p.gain = ok ? photoGain(img) : 1; const w = p.waits; p.waits = null; w.forEach((f)=>f()); };
		img.onload = ()=>(img.decode ? img.decode().then(()=>done(true), ()=>done(true)) : done(true));
		img.onerror = ()=>{ photos.delete(url); done(false); };
		img.src = url;
	}
	if(p.waits && ready){ p.waits.push(ready); }
	return p.img ? p : null;
}
// 发暗的照片提亮多少(同桌面版的口径:最亮的那百分之三提到差不多全亮,至多 3.2 倍)
function photoGain(img){
	try{
		const c = document.createElement('canvas'), n = 40;
		c.width = n; c.height = n;
		const g = c.getContext('2d', { willReadFrequently: true });
		g.drawImage(img, 0, 0, n, n);
		const px = g.getImageData(0, 0, n, n).data, lum = [];
		for(let i = 0; i < px.length; i += 4){ lum.push(Math.max(px[i], px[i + 1], px[i + 2])); }
		lum.sort((a, b)=>b - a);
		return Math.max(1, Math.min(3.2, 190 / Math.max(20, lum[Math.floor(lum.length * 0.03)])));
	}catch(e){ return 1; }
}
// 整张放进框里,不裁不拉
function drawPhoto(g, photo, box){
	const got = cardPhoto(photo.url), img = got && got.img;
	g.save();
	rr(g, box.x, box.y, box.w, box.h, 14);
	g.clip();
	g.fillStyle = 'rgba(2, 8, 18, 0.9)';
	g.fillRect(box.x, box.y, box.w, box.h);
	if(img){
		const iw = img.naturalWidth || img.width || 1, ih = img.naturalHeight || img.height || 1, k = Math.min(box.w / iw, box.h / ih);
		if(got.gain > 1.02){ g.filter = `brightness(${got.gain.toFixed(2)})`; }
		g.drawImage(img, box.x + (box.w - iw * k) / 2, box.y + (box.h - ih * k) / 2, iw * k, ih * k);
		g.filter = 'none';
	}
	if(photo.note){
		g.textAlign = 'right';
		g.font = `400 26px ${FONT}`;
		g.fillStyle = H.soft;
		g.fillText(wrapText(photo.note, 26, box.w - 32, 1)[0], box.x + box.w - 16, box.y + box.h - 22);
	}
	g.restore();
}

export function drawCard(g, card, layout, hoverId, pressedId){
	const c = card || {};
	const h = layout.height;
	g.clearRect(0, 0, CARD_W, CARD_H);
	// 底板 + 抬头色带 + 细扫描线
	rr(g, 6, 6, CARD_W - 12, h - 12, 26);
	g.fillStyle = H.bg;
	g.fill();
	g.save();
	rr(g, 6, 6, CARD_W - 12, h - 12, 26);
	g.clip();
	g.fillStyle = H.bgHead;
	g.fillRect(6, 6, CARD_W - 12, CP + layout.headH - 24);
	g.fillStyle = 'rgba(110, 230, 255, 0.035)';
	for(let sy = 10; sy < h; sy += 6){
		g.fillRect(6, sy, CARD_W - 12, 1);
	}
	g.restore();
	g.lineWidth = 2;
	g.strokeStyle = H.lineSoft;
	rr(g, 6, 6, CARD_W - 12, h - 12, 26);
	g.stroke();
	brackets(g, 6, 6, CARD_W - 12, h - 12, 54, H.line, 6);
	// 抬头分隔线(带一小段亮的)
	const sepY = CP + layout.headH - 24;
	g.fillStyle = H.lineSoft;
	g.fillRect(CP, sepY, CARD_W - CP * 2, 2);
	g.fillStyle = H.cyan;
	g.fillRect(CP, sepY - 1, 180, 4);
	// 抬头文字
	g.textAlign = 'left';
	g.textBaseline = 'middle';
	g.font = `600 28px ${FONT}`;
	g.fillStyle = H.cyan;
	g.fillText(wrapText(lastParts(c.kicker, 28, layout.titleMaxW), 28, layout.titleMaxW, 1)[0], CP, CP + 22);
	const big = shrink(c.title || '', 60, 42, layout.titleMaxW);      // 名字太长先把字收小,收到底还放不下才截断
	g.font = `700 ${big}px ${FONT}`;
	shadowText(g, wrapText(c.title || '', big, layout.titleMaxW, 1)[0], CP, CP + 84, H.gold, 16);
	if(layout.sub.length){
		g.font = `400 ${SUB_SIZE}px ${FONT}`;
		g.fillStyle = H.soft;
		layout.sub.forEach((ln, i)=>g.fillText(ln, CP, CP + 144 + i * SUB_LINE));
	}
	// 数据行
	layout.rows.forEach((r, i)=>{
		if(i % 2 === 0){
			g.fillStyle = 'rgba(110, 230, 255, 0.045)';
			g.fillRect(CP - 12, r.y, CARD_W - CP * 2 + 24, r.h);
		}
		g.textAlign = 'left';
		g.font = `500 30px ${FONT}`;
		g.fillStyle = H.soft;
		r.labelLines.forEach((ln, k)=>g.fillText(ln, CP, r.y + 9 + ROW_LINE / 2 + k * ROW_LINE));
		g.font = `500 ${ROW_SIZE}px ${FONT}`;
		g.fillStyle = H.text;
		r.lines.forEach((ln, k)=>g.fillText(ln, CP + LABEL_W, r.y + 9 + ROW_LINE / 2 + k * ROW_LINE));
	});
	if(layout.photo){ drawPhoto(g, c.photo, layout.photo); }
	if(layout.curve){ drawCurve(g, c.curve, layout.curve); }
	// 列表(主限法:参与的应期)
	if(layout.list){
		g.font = `600 32px ${FONT}`;
		g.fillStyle = H.cyan;
		g.textAlign = 'left';
		g.fillText(toDisplayScript(layout.list.head.text), CP, layout.list.head.y + 26);
		if(layout.list.pager){
			g.font = `600 32px ${FONT}`;
			g.fillStyle = H.text;
			g.textAlign = 'center';
			g.fillText(layout.list.pager.text, CARD_W / 2, layout.list.pager.y + PAGER_H / 2 + 1);
		}
	}
	// 按钮
	layout.buttons.forEach((b)=>{
		const hover = b.id === hoverId;
		const pressed = b.id === pressedId;
		if(b.kind === 'track'){
			if(hover || pressed){ rr(g, b.x, b.y, b.w, b.h, 14); g.lineWidth = 4; g.strokeStyle = H.cyan; g.stroke(); }
			return;
		}
		rr(g, b.x, b.y, b.w, b.h, b.kind === 'close' ? b.h / 2 : 16);
		g.fillStyle = pressed ? H.press : (b.on ? H.btnOn : (hover ? H.btnHover : H.btn));
		g.fill();
		g.lineWidth = hover ? 4 : 2;
		g.strokeStyle = hover ? H.cyan : H.lineSoft;
		g.stroke();
		g.fillStyle = b.on ? H.onBtnOn : H.text;
		if(b.kind === 'item'){
			g.textAlign = 'left';
			g.font = `500 ${ITEM_SIZE}px ${FONT}`;
			const lines = b.lines || [b.label];
			lines.forEach((ln, k)=>g.fillText(ln, b.x + 24, b.y + 20 + ITEM_LINE / 2 + k * ITEM_LINE));
			if(b.sub && b.sub.length){
				g.font = `600 ${ITEM_SUB}px ${FONT}`;
				g.fillStyle = b.on ? H.onBtnOn : H.gold;
				g.fillText(b.sub[0], b.x + 24, b.y + 20 + ITEM_LINE / 2 + lines.length * ITEM_LINE - 2);
			}
		}else if(b.kind === 'page'){
			g.textAlign = 'center';
			g.font = `600 56px ${FONT}`;
			g.fillStyle = b.off ? H.lineSoft : H.text;
			g.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 - 3);
		}else{
			g.textAlign = 'center';
			g.font = b.kind === 'close' ? `400 56px ${FONT}` : `600 34px ${FONT}`;
			g.fillText(toDisplayScript(b.label), b.x + b.w / 2, b.y + b.h / 2 + (b.kind === 'close' ? -3 : 1));
		}
	});
	if(c.footer){
		g.textAlign = 'left';
		g.font = `400 26px ${FONT}`;
		g.fillStyle = H.soft;
		g.fillText(wrapText(c.footer, 26, CARD_W - CP * 2, 1)[0], CP, layout.footY + 18);
	}
}

// —— 准星 ——
export const RETICLE_PX = 256;
export function drawReticle(g, kind = 'hover'){
	const S = RETICLE_PX;
	const c = S / 2;
	g.clearRect(0, 0, S, S);
	g.lineCap = 'round';
	if(kind === 'hover'){
		// 虚线圈 + 四道内指刻度
		g.strokeStyle = H.cyan;
		g.lineWidth = 7;
		for(let i = 0; i < 12; i += 1){
			const a0 = i * Math.PI / 6 + 0.08;
			g.beginPath();
			g.arc(c, c, S * 0.36, a0, a0 + Math.PI / 6 - 0.16);
			g.stroke();
		}
		g.lineWidth = 8;
		[0, 1, 2, 3].forEach((k)=>{
			const a = k * Math.PI / 2;
			g.beginPath();
			g.moveTo(c + Math.cos(a) * S * 0.46, c + Math.sin(a) * S * 0.46);
			g.lineTo(c + Math.cos(a) * S * 0.3, c + Math.sin(a) * S * 0.3);
			g.stroke();
		});
		return;
	}
	const gold = kind === 'locked' ? H.cyan : H.gold;
	g.strokeStyle = gold;
	g.lineWidth = 8;
	g.beginPath();
	g.arc(c, c, S * 0.34, 0, Math.PI * 2);
	g.stroke();
	// 方框四角
	brackets(g, S * 0.1, S * 0.1, S * 0.8, S * 0.8, S * 0.16, gold, 8);
	if(kind === 'locked'){
		g.lineWidth = 5;
		g.beginPath();
		g.arc(c, c, S * 0.24, 0, Math.PI * 2);
		g.stroke();
		g.beginPath();
		[[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy])=>{
			g.moveTo(c + dx * S * 0.06, c + dy * S * 0.06);
			g.lineTo(c + dx * S * 0.18, c + dy * S * 0.18);
		});
		g.stroke();
	}
}

// —— 放大镜的镜框(画一次)与下沿的倍数牌(倍数在变时重画的只有这一小块) ——
export const LENS_PX = 1024;
export const LENS_BADGE = { w: 512, h: 88, y: 0.86 * 1024 + 36 };      // y = 牌心在镜框画布上的高度
export const lensZoomText = (zoom, label = '')=>{
	const n = zoom < 1000 ? Math.round(zoom) : Number(zoom.toPrecision(2));      // 上千倍只写两位有效数字,推的时候不必帧帧重画
	return `${zoom >= 10 ? n.toLocaleString('en-US') : zoom.toFixed(1)}×${label && zoom < 1000 ? `  ${label}` : ''}`;
};
export function drawLensRim(g){
	const S = LENS_PX;
	const c = S / 2;
	g.clearRect(0, 0, S, S);
	g.strokeStyle = H.line;
	g.lineWidth = 10;
	g.beginPath();
	g.arc(c, c, S * 0.485, 0, Math.PI * 2);
	g.stroke();
	g.strokeStyle = H.lineSoft;
	g.lineWidth = 3;
	g.beginPath();
	g.arc(c, c, S * 0.455, 0, Math.PI * 2);
	g.stroke();
	// 刻度:每 10° 一短、每 90° 一长
	g.strokeStyle = H.cyan;
	for(let i = 0; i < 36; i += 1){
		const a = i * Math.PI / 18;
		const long = i % 9 === 0;
		g.lineWidth = long ? 6 : 3;
		g.beginPath();
		g.moveTo(c + Math.cos(a) * S * 0.485, c + Math.sin(a) * S * 0.485);
		g.lineTo(c + Math.cos(a) * S * (long ? 0.43 : 0.455), c + Math.sin(a) * S * (long ? 0.43 : 0.455));
		g.stroke();
	}
	// 中心十字
	g.lineWidth = 3;
	g.strokeStyle = 'rgba(110, 230, 255, 0.5)';
	g.beginPath();
	[[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy])=>{
		g.moveTo(c + dx * S * 0.02, c + dy * S * 0.02);
		g.lineTo(c + dx * S * 0.06, c + dy * S * 0.06);
	});
	g.stroke();
}
export function drawLensBadge(g, text){
	const { w: W, h: H0 } = LENS_BADGE;
	g.clearRect(0, 0, W, H0);
	g.font = `700 48px ${FONT}`;
	const w = Math.min(W - 8, textWidth(text, 48) + 56);
	rr(g, (W - w) / 2, (H0 - 72) / 2, w, 72, 36);
	g.fillStyle = H.bg;
	g.fill();
	g.lineWidth = 3;
	g.strokeStyle = H.line;
	g.stroke();
	g.fillStyle = H.cyan;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillText(toDisplayScript(text), W / 2, H0 / 2 + 2);
}

// 卡片 / 名牌内容的指纹:变了才重画
export function holoSignature(x){
	try{
		return JSON.stringify(x);
	}catch(e){
		return `${Date.now()}`;
	}
}
