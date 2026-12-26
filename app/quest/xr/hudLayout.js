// 全息界面在空间里的摆位(纯数据):准星、名牌、信息卡、引线都按「从眼睛看过去」的方向摆。
// 准星与名牌放在星那么远的地方,角大小固定(离得远就放大)。原先放在眼前两米二:两只眼睛隔着六厘米多,盯着远处的星看时,
// 左眼里圈偏右、右眼里圈偏左,各偏 0.8 度 —— 圈的半径才 1.7 度,看着就是两个圈、哪个都没套住星。
// handed:坐标是右手系(three,缺省)还是左手系(「右边」的叉乘次序不同)。
import { v3, add, sub, scale, cross, norm, len, dot } from './vecMath';

const UP = v3(0, 1, 0);
const DEG = Math.PI / 180;
// 名牌 / 信息卡在头显里的角宽:画布上最小的字(名牌 28/960、信息卡 26/1120 像素)落到约 0.6° 以上 ——
// 头显一度约 25 个像素,原来 12° / 26° 时小字只有 0.35° / 0.6°(九到十五个像素),指向远处的星时弹出来的字发糊
export const TAG_DEG = 20;
export const CARD_DEG = 30;

export function hudFrame(head, target, { maxDist = Infinity, handed = 'right' } = {}){
	const to = sub(target, head);
	const dist = len(to);
	const dir = norm(to);
	let right = handed === 'left' ? cross(UP, dir) : cross(dir, UP);
	if(len(right) < 1e-6){
		right = v3(1, 0, 0);   // 正对天顶 / 天底:随便取一个水平向右
	}
	right = norm(right);
	const up = norm(handed === 'left' ? cross(dir, right) : cross(right, dir));
	const D = Math.max(0.3, Math.min(maxDist, dist));
	return { head, dir, dist, D, right, up, handed };
}

// 准星:在星那么远、角直径 deg 度
export function reticlePose(f, deg = 3.2){
	return { pos: add(f.head, scale(f.dir, f.D)), size: 2 * f.D * Math.tan(deg / 2 * DEG) };
}

// 名牌:准星右上方(side = −1 时左上方);按深度缩放,保持在头显里约 tagDeg 度宽
export function tagPose(f, retSize, tagM, tagDeg = TAG_DEG, side = 1){
	const k = (2 * f.D * Math.tan(tagDeg / 2 * DEG)) / tagM.width;
	const w = tagM.width * k;
	const h = tagM.height * k;
	const sr = scale(f.right, side < 0 ? -1 : 1);
	const c = add(add(f.head, scale(f.dir, f.D)), add(scale(sr, retSize * 0.62 + w / 2), scale(f.up, retSize * 0.35 + h * 0.1)));
	return { pos: c, k };
}

// 名牌放哪边:信息卡开着(avoid = 卡心位置)时放在背着卡片的那一边 —— 名牌 20° 宽,指着选中那颗左边的星时
// 往右伸就压到卡片上(卡片更近,反把名牌挡住);没有卡片照旧放右边
export function tagSide(f, avoid){
	if(!avoid){
		return 1;
	}
	return dot(norm(sub(avoid, f.head)), f.right) > 0 ? -1 : 1;
}

// 信息卡放星的哪边:背着指着它的那只手(手到星的射线不穿过卡片)。选中时判一次;之后星在眼前挪开较多(连捏两下锁定、
// 自己转过身)再判 —— 还照原来那边,卡片正好挡在手与星之间,再捏两下解锁就点到卡片上了。
//   st = { sideKey, side, sideHand, sideDir }(调用方存着,sideKey = null 即重判);hand() = 那只手此刻的位置(与 f 同一坐标)
const RESIDE_COS = Math.cos(12 * DEG);
const RESIDE_MIN = 0.03;      // 手几乎正对着星时两边都行:不来回换
export function cardSide(st, key, f, hand){
	if(st.sideKey !== key){
		st.sideKey = key;
		st.sideHand = hand() || null;
		st.sideDir = null;
	}
	if(!st.sideDir || dot(st.sideDir, f.dir) < RESIDE_COS){
		const off = st.sideHand ? dot(sub(st.sideHand, f.head), f.right) : 0;
		if(!st.sideDir || Math.abs(off) > RESIDE_MIN){ st.side = off > 0 ? -1 : 1; }
		st.sideDir = f.dir;
	}
	return st.side;
}

// 信息卡:在 cardDist 处、目标方向偏右;卡心尽量在平视略高处,离目标的高低差不超过 CARD_OFF 度(原来整张挂在目标下面,看着星时下半截落在视野外头)。
// ratio = 卡片有内容那一截占整张画布的比例。返回 { pos(卡心), k(缩放), from(引线起点:目标方向上的点), to(引线终点:卡片靠星那条边上、与星一样高的地方) }
// side:1 = 目标右边(缺省),−1 = 左边(指着它的手在右边时放左边,免得射线正好穿过卡片)
// over:开着的菜单 { center, width, height }(正对着眼睛):卡片会和它叠上时抬到面板上沿以上(找星页一点就出卡,不抬的话下半截被面板挡住)
const CARD_REST = 6;           // 卡心想待的高度(度)
const CARD_OFF = 12;
export function cardPose(f, cardM, ratio, { cardDist = 1.45, cardDeg = CARD_DEG, gapDeg = 4, side = 1, over = null } = {}){
	const d = Math.min(cardDist, f.D);
	const k = (2 * d * Math.tan(cardDeg / 2 * DEG)) / cardM.width;
	const w = cardM.width * k;
	const h = cardM.height * k * ratio;
	const at = add(f.head, scale(f.dir, d));
	const gap = d * Math.tan(gapDeg * DEG);
	const starAlt = Math.asin(Math.max(-1, Math.min(1, f.dir.y))) / DEG;
	const most = Math.max(0, Math.min(CARD_OFF, Math.atan(h / 2 / d) / DEG - 3));      // 矮卡片:星仍要落在上下沿以内
	const rise = d * Math.tan(Math.max(-most, Math.min(most, CARD_REST - starAlt)) * DEG);
	const sr = scale(f.right, side < 0 ? -1 : 1);
	const c = add(at, add(scale(sr, gap + w / 2), scale(f.up, rise)));
	const corner = add(at, scale(sr, gap));
	const lift = over ? sub(liftOver(f.head, c, w, h, over), c) : v3();
	return { pos: add(c, lift), k, w, h, lifted: !!(over && len(lift) > 1e-6), from: add(at, scale(sr, d * Math.tan(1.8 * DEG))), to: add(corner, lift) };
}

// 面前开着一张平面盘:卡片贴着盘的外侧放(side:1 = 盘的右边),不压着盘。b 见 flat/unfold 的 boardAt
const WALL_DEG = 28 * DEG, WALL_GAP = 1.5 * DEG, WALL_UP = 2 * DEG, WALL_MOST = 37 * DEG;      // 盘很大时宁可压着一点外圈:再偏就得扭头去看
export function wallPose(f, b, cardM, ratio, side){
	const c = polar(f.head, b.P), r = Math.max(0.9, c.r), k = 2 * r * Math.tan(WALL_DEG / 2) / cardM.width, yaw = c.yaw - (side < 0 ? -1 : 1) * Math.min(WALL_MOST, Math.atan(b.width / 2 / c.r) + WALL_DEG / 2 + WALL_GAP), alt = c.alt + WALL_UP;
	return { pos: add(f.head, scale(v3(Math.sin(yaw) * Math.cos(alt), Math.sin(alt), Math.cos(yaw) * Math.cos(alt)), r)), k, w: cardM.width * k, h: cardM.height * k * ratio, lifted: false };
}

// 卡心绕着头往上转,转到卡片下沿高出面板上沿 LIFT_GAP 度;左右错得开、本来就在上面的不动
const LIFT_GAP = 2 * DEG;
const LIFT_MAX = 75 * DEG;
const polar = (head, p)=>{
	const d = sub(p, head);
	return { r: len(d), yaw: Math.atan2(d.x, d.z), alt: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
};
// 提示板与信息卡叠上了:提示板绕着人往卡片外头挪(哪边近往哪边,挪开了就不再换边)。返回 { yaw, side },side 下一帧交回来(0 = 没挪)
//   yaw = 提示板原来的朝向(同 panelPose:0 = −Z);hint = { width, height, dist, drop };card = { center, width, height }(null = 没开着)
const HINT_GAP = 1.5 * DEG;
export function hintClear(head, yaw, hint, card, was = 0){
	if(!card){ return { yaw, side: 0 }; }
	const d = sub(card.center, head);
	const r = len(d);
	const at = Math.atan2(-d.x, -d.z);
	const need = Math.atan(card.width / 2 / r) + Math.atan(hint.width / 2 / hint.dist) + HINT_GAP;
	const tall = Math.atan(card.height / 2 / r) + Math.atan(hint.height / 2 / hint.dist);
	const off = Math.atan2(Math.sin(yaw - at), Math.cos(yaw - at));
	const lap = Math.abs(Math.atan2(d.y, Math.hypot(d.x, d.z)) + Math.atan(hint.drop / hint.dist)) < tall;
	if(Math.abs(off) >= need || !(lap || was)){ return { yaw, side: 0 }; }
	const side = was || (off > 0 ? 1 : -1);
	return { yaw: at + side * need, side };
}

// 卡片(心在 c,宽 w 高 h)正压着开着的面板吗
const TOUCHING = 0.5 * DEG;
export const onPanel = (head, c, w, h, over)=>polar(head, liftOver(head, c, w, h, over)).alt - polar(head, c).alt > TOUCHING;

function liftOver(head, c, w, h, over){
	const p = polar(head, over.center);
	const a = polar(head, c);
	const apart = Math.abs(Math.atan2(Math.sin(a.yaw - p.yaw), Math.cos(a.yaw - p.yaw)));
	if(apart > Math.atan(over.width / 2 / p.r) + Math.atan(w / 2 / a.r)){
		return c;
	}
	const alt = Math.min(LIFT_MAX, p.alt + Math.atan(over.height / 2 / p.r) + LIFT_GAP + Math.atan(h / 2 / a.r));
	if(a.alt >= alt){
		return c;
	}
	return add(head, scale(v3(Math.sin(a.yaw) * Math.cos(alt), Math.sin(alt), Math.cos(a.yaw) * Math.cos(alt)), a.r));
}
