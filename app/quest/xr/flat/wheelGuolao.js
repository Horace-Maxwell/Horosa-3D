// 平面盘 · 七政四余(Moira 圆盘)。数据在 guolaoCast.js,画法在 guolaoBoard.js,盘上与卡片上的字在 guolaoWords.js。
// 单独一个异步分包:只由 import() 引进来。农历库(三百多 KB)、桌面版的圆盘、判读规则表都跟着它走,不进首屏。
//   draw({ fields, chartObj, canvas, pace, signal, ask })   chartObj 不读:七政要另排一盘(口径见 guolaoCast.js);ask 只给单测换取数的几处
//   bodies 的标识是天文上的:计都在升交点,所以盘上「计」字报在 'North Node' 名下,「罗」在 'South Node' 名下 —— 天上那两颗才收得回自己的位置
//   ring = 岁数带的外圈,桌面版登记的黄道圈就是它。盘按赤经摆:赤经 d 度的方向 = 从正右顺时针转 (30 − d) 度
import { stellarIndexForDegree } from '../../../components/guolao/moiraWheel/stellar';
import { buildFixedStars } from '../../../components/guolao/moiraWheel/gods';
import { houseIndexForSector, lifeDegree } from '../../../components/guolao/moiraWheel/limits';
import { isEclipticDisplayChart, norm, objectRa } from '../../../components/guolao/moiraWheel/geometry';
import { PLANET_DEFS } from '../../../components/guolao/moiraWheel/constants';
import { starCombust, starMotionState } from '../../../components/guolao/guolaoData';
import { L, mansionName } from '../../questI18n';
import { stillOn } from './domPaint';
import { told } from './told';
import { castGuolao } from './guolaoCast';
import { paintBoard } from './guolaoBoard';
import { GLYPHS, branchPlace, dignityName, houseName, otherNode, pointOf, signName, starName } from './guolaoWords';

export const KEY = 'guolao';
export const LABEL = ()=>L('七政四余', 'Qi Zheng Si Yu');
const idle = { turn: ()=>new Promise((r)=>{ setTimeout(r, 0); }) };

let fonts = null;
// 英文盘的曜用占星符号:字体没到就画,盘上全是字母。取不到就报错,下回再试
function lettersReady(){
	if(!fonts){
		fonts = document.fonts.load(`30px ${GLYPHS}`).then((got)=>{ if(!got.length){ throw told('星盘符号的字体没取到', 'The chart symbols did not load'); } });
		fonts.catch(()=>{ fonts = null; });
	}
	return fonts;
}

export async function draw({ fields, canvas, pace = idle, signal, ask }){
	stillOn(signal);
	const [data] = await Promise.all([castGuolao({ fields, signal, ask, pace }), lettersReady()]);
	stillOn(signal);
	return { ...await paintBoard({ canvas, data, pace, signal }), data };
}

// ---------- 预热 ----------
// 头一次画要把农历库、判读规则表、圆盘的代码都热一遍,头显上零点几秒:空闲时拿一张编的盘先画一次(画在一块小画布上,扔掉)。不问引擎
const still = { YYYY: '2000', MM: '01', DD: '01', HH: '12', mm: '00', ss: '00' };
function rehearsal(){
	const at = { ad: 1, format: (f)=>f.replace(/YYYY|MM|DD|HH|mm|ss/g, (k)=>still[k]) }, v = (value)=>({ value }), fields = {};
	Object.entries({ date: at, time: at, ad: 1, zone: '+08:00', lat: '39n54', lon: '116e24', gpsLat: 39.9, gpsLon: 116.4, tradition: 0, strongRecption: 0, simpleAsp: 0, virtualPointReceiveAsp: 0, name: null, pos: null }).forEach(([k, x])=>{ fields[k] = v(x); });
	fields.moiraTransitAt = v({ date: '2001/06/01', time: '12:00:00' });
	const chart = { displayCoord: 'equatorial', objects: PLANET_DEFS.map((d, i)=>({ id: d.id, lon: i * 22.3 + 3, ra: i * 22.3 + 3, lonspeed: i % 3 ? 1 : -1 })) };
	return { fields, ask: { chart: async ()=>({ params: {}, chart }), houses: async ()=>({ staticHousesBySystem: { P: Array.from({ length: 12 }, (_, i)=>i * 30 + 3) } }) } };
}
let warmed = null;
/** 取字体、把画法热一遍。叫几次都只做一回;没做成下回再试 */
export function warm({ pace = idle, signal } = {}){
	if(!warmed){
		const canvas = document.createElement('canvas');
		canvas.width = 256; canvas.height = 256;
		warmed = draw({ ...rehearsal(), canvas, pace, signal }).then(()=>true, (e)=>{ warmed = null; if(!e || e.name !== 'AbortError'){ console.error('[沉浸] 七政盘预热', e); } return false; });
	}
	return warmed;
}

// ---------- 指着一颗星:卡片上写什么 ----------
// 向下截,不进位:29°59.9′ 不写成 30°00′
const degrees = (v)=>{ const m = Math.floor(norm(v) * 60 + 1e-7); return `${Math.floor(m / 60)}°${`${m % 60}`.padStart(2, '0')}′`; };
const MOTION = { 逆: ['逆行', 'Retrograde'], 留: ['留', 'Stationary'], 伏: ['伏（离日三度以内）', 'Hidden (within 3° of the Sun)'] };

/** 只写算出来的事实;没有的那一行就不出 */
export function facts(id, data){
	const { natal, fields, rules } = data, chart = { ...natal.chart, params: natal.params }, own = otherNode(id), find = (k)=>chart.objects.find((x)=>x.id === k), o = find(own), def = PLANET_DEFS.find((d)=>d.id === own);
	if(!o || !def){ return { title: starName(id), sub: '', rows: [] }; }
	const rows = [], add = (zh, en, value)=>{ if(value){ rows.push([L(zh, en), value]); } };
	// 宿、宫、支照盘上摆的那个度(缺省按赤经;桌面版的判读规则也是这么分的),星座照黄经。两样差着几度,近宫界的星会分在不同的格子里:在支那一行说一句
	const equatorial = !isEclipticDisplayChart(chart), shown = norm(objectRa(o, !equatorial)), lon = norm(o.lon), sign = Math.floor(lon / 30), cell = Math.floor(shown / 30), stars = buildFixedStars(chart), i = stellarIndexForDegree(stars, shown);
	const k = houseIndexForSector((cell + 11) % 12, lifeDegree(chart, fields)), mansion = i < 0 ? '' : `${mansionName(`${stars[i].name}宿`)} ${degrees(shown - stars[i].ra)}`;
	add('宫位', 'House', houseName(k));      // 只写名字:盘上那圈 1–12 是另一套(不等宫),写上号就对不上
	add('地支宫', 'Branch', branchPlace(cell) + (cell !== sign && equatorial ? L('（按赤经）', ' (by right ascension)') : ''));
	add('星座', 'Sign', `${signName(sign)} ${degrees(lon - sign * 30)}`);
	// 四余没有留伏,罗计永远逆行:桌面版的星点表也写
	const moving = starMotionState(def.label, o.lonspeed, starCombust(def.label, o.lon, (find('Sun') || {}).lon)).split('·').filter((s)=>MOTION[s]);
	if(def.label !== '升' && def.label !== '顶'){ add('行度', 'Motion', moving.map((s)=>L(...MOTION[s]) + (s === '留' && Number(o.lonspeed) < 0 ? L('（方向是逆行）', ' (while retrograde)') : '')).join(L('、', ', '))); }
	const row = rules && (rules.planets || []).find((x)=>x.id === own);
	add('庙旺', 'Dignity', row && dignityName(row.dignity));
	add('是什么', 'What it is', pointOf(id));
	return { title: starName(id), sub: mansion, rows };
}
