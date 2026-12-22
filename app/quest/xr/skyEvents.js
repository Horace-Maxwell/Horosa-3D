// 天象(面板「天象」页):向本机引擎要「从这一刻起接下来的若干件」,配上人看的名字与说明。
// 分类、每件带什么见 engine/py/sky_events.py。
import { matchLocalComputeRoute } from '../../utils/localCompute';
import { L } from '../questI18n';
import { QUEST_YEAR_MIN, QUEST_YEAR_MAX } from '../questProfile';

export const EVENT_CATS = [
	{ id: 'today', label: ()=>L('此地今日', 'Today') },
	{ id: 'moon', label: ()=>L('月相', 'Moon') },
	{ id: 'eclipse', label: ()=>L('日月食', 'Eclipses') },
	{ id: 'planets', label: ()=>L('行星', 'Planets') },
	{ id: 'terms', label: ()=>L('节气', 'Solar terms') },
	{ id: 'meteors', label: ()=>L('流星雨', 'Meteors') },
];
export const EVENTS_PER_PAGE = 8;

export function askEvents(params, route = matchLocalComputeRoute){
	return Promise.resolve().then(()=>{
		const handler = route('/sky/events');
		return handler ? handler(params) : null;
	});
}

const BODY = {
	Sun: ['太阳', 'Sun'], Moon: ['月亮', 'Moon'], Mercury: ['水星', 'Mercury'], Venus: ['金星', 'Venus'], Mars: ['火星', 'Mars'],
	Jupiter: ['木星', 'Jupiter'], Saturn: ['土星', 'Saturn'], Uranus: ['天王星', 'Uranus'], Neptune: ['海王星', 'Neptune'], Pluto: ['冥王星', 'Pluto'],
};
export const bodyLabel = (id)=>(BODY[id] ? L(BODY[id][0], BODY[id][1]) : `${id}`);
export const BODY_IDS = Object.keys(BODY);

const PHASE = { new: ['朔 · 新月', 'New Moon'], firstQuarter: ['上弦月', 'First quarter'], full: ['望 · 满月', 'Full Moon'], lastQuarter: ['下弦月', 'Last quarter'] };
const DAY = {
	sunrise: ['日出', 'Sunrise'], sunnoon: ['太阳最高', 'Sun at its highest'], sunset: ['日落', 'Sunset'],
	dusk: ['天全黑', 'Fully dark'], dawn: ['天开始亮', 'First light'],
	moonrise: ['月出', 'Moonrise'], moontransit: ['月亮最高', 'Moon at its highest'], moonset: ['月落', 'Moonset'],
};
// 太阳黄经(度)/ 15 → 节气
const TERMS = [
	['春分', 'Spring Equinox'], ['清明', 'Clear and Bright'], ['谷雨', 'Grain Rain'], ['立夏', 'Start of Summer'], ['小满', 'Grain Buds'], ['芒种', 'Grain in Ear'],
	['夏至', 'Summer Solstice'], ['小暑', 'Minor Heat'], ['大暑', 'Major Heat'], ['立秋', 'Start of Autumn'], ['处暑', 'End of Heat'], ['白露', 'White Dew'],
	['秋分', 'Autumn Equinox'], ['寒露', 'Cold Dew'], ['霜降', 'Frost Descent'], ['立冬', 'Start of Winter'], ['小雪', 'Minor Snow'], ['大雪', 'Major Snow'],
	['冬至', 'Winter Solstice'], ['小寒', 'Minor Cold'], ['大寒', 'Major Cold'], ['立春', 'Start of Spring'], ['雨水', 'Rain Water'], ['惊蛰', 'Insects Awaken'],
];
const SOLAR = { total: ['日全食', 'Total solar eclipse'], annular: ['日环食', 'Annular solar eclipse'], hybrid: ['全环食', 'Hybrid solar eclipse'], partial: ['日偏食', 'Partial solar eclipse'] };
const EDGE = { rise: ['此地带食月出', 'Moon rises eclipsed here'], set: ['此地带食月落', 'Moon sets eclipsed here'] };
const LUNAR = { total: ['月全食', 'Total lunar eclipse'], partial: ['月偏食', 'Partial lunar eclipse'] };
const SHOWER = {
	QUA: ['象限仪座流星雨', 'Quadrantids'], LYR: ['天琴座流星雨', 'Lyrids'], ETA: ['宝瓶座 η 流星雨', 'Eta Aquariids'], CAP: ['摩羯座 α 流星雨', 'Alpha Capricornids'],
	SDA: ['宝瓶座 δ 南流星雨', 'S. Delta Aquariids'], PER: ['英仙座流星雨', 'Perseids'], DRA: ['天龙座流星雨', 'Draconids'], ORI: ['猎户座流星雨', 'Orionids'],
	STA: ['金牛座南流星雨', 'Southern Taurids'], NTA: ['金牛座北流星雨', 'Northern Taurids'], LEO: ['狮子座流星雨', 'Leonids'], GEM: ['双子座流星雨', 'Geminids'],
	URS: ['小熊座流星雨', 'Ursids'],
};
export const SHOWER_IDS = Object.keys(SHOWER);
const about = (n)=>(n >= 100 ? Math.round(n / 10) * 10 : n);   // 每小时几颗:过百的只说到十位
const MOONLIT = 0.35;      // 月亮在天上、亮面超过这么多:月光会盖掉不少
const pick = (table, key)=>(table[key] ? L(table[key][0], table[key][1]) : `${key}`);
const NEAR_SUN_DEG = 12;   // 离太阳比这还近,淹在日光里看不见

// 地点写法:25.5°N 33.2°E
export function placeText(p){
	const one = (v, pos, neg)=>`${Math.abs(v).toFixed(1)}°${v >= 0 ? pos : neg}`;
	return `${one(p.lat, 'N', 'S')} ${one(p.lon, 'E', 'W')}`;
}

// 一件天象 → { title, note };note 是时刻后面那半句(可空)
export function eventText(ev){
	const t = bodyLabel(ev.target);
	switch(ev.kind){
	case 'phase': return { title: pick(PHASE, ev.phase), note: '' };
	case 'term': return { title: L(TERMS[Math.round(ev.lon / 15) % 24][0], TERMS[Math.round(ev.lon / 15) % 24][1]), note: '' };
	case 'solarEclipse': return {
		title: pick(SOLAR, ev.type),
		note: ev.here ? L(`此地食分 ${ev.here.mag.toFixed(2)}`, `here: mag ${ev.here.mag.toFixed(2)}`) : L('此地看不到', 'not visible here'),
	};
	case 'lunarEclipse': return { title: pick(LUNAR, ev.type), note: ev.here ? (EDGE[ev.here.edge] ? pick(EDGE, ev.here.edge) : L('此地看得到', 'visible here')) : L('此地看不到', 'not visible here') };
	case 'opposition': return { title: L(`${t}冲日`, `${t} at opposition`), note: L('整夜可见', 'up all night') };
	case 'elongation': return {
		title: ev.side === 'east' ? L(`${t}东大距`, `${t}: evening best`) : L(`${t}西大距`, `${t}: morning best`),
		note: ev.side === 'east' ? L('日落后看西边', 'west after sunset') : L('日出前看东边', 'east before sunrise'),
	};
	case 'station': return { title: ev.turn === 'retrograde' ? L(`${t}留,转逆行`, `${t} turns retrograde`) : L(`${t}留,转顺行`, `${t} turns direct`), note: '' };
	case 'conjunction': return {
		title: L(`${t}近${bodyLabel(ev.other)}`, `${t} near ${bodyLabel(ev.other)}`),
		note: ev.sun < NEAR_SUN_DEG ? L('太靠近太阳', 'lost in sunlight') : L(`相距 ${ev.deg.toFixed(1)}°`, `${ev.deg.toFixed(1)}° apart`),
	};
	case 'meteors': return {
		title: pick(SHOWER, ev.shower),
		note: ev.here ? L(`每小时约 ${about(ev.here.rate)} 颗${ev.here.moon > MOONLIT ? ',有月光' : ''}`, `~${about(ev.here.rate)} an hour${ev.here.moon > MOONLIT ? ', moonlit' : ''}`) : L('此地看不到', 'not visible here'),
	};
	default: return { title: pick(DAY, ev.kind), note: '' };
	}
}

// 一张可往前往后翻的天象单子:翻到头了再向引擎要,已经要来的留着
//   where() → { jd, zone, lat, lon } 单子从哪一刻、哪里起算(换分类 / 再点一次同一分类时取)
export function createEventBook({ where, ask = askEvents, onChange = ()=>{} }){
	let cat = null;
	let from = null;       // 这张单子的起算时刻与地点
	let list = [];         // 按时间排好
	let at = 0;            // 本页第一件在 list 里的位置
	let busy = false;
	let ends = { back: false, ahead: false };
	let failed = false;
	let token = 0;

	const inRange = (ev)=>{
		const y = Number(`${ev.date}`.split('-')[0]);
		return y >= QUEST_YEAR_MIN && y <= QUEST_YEAR_MAX;
	};
	const load = async (back, jd)=>{
		const mine = (token += 1);
		busy = true;
		failed = false;
		onChange();
		let got = null;
		try{
			got = await ask({ cat, jd, zone: from.zone, lat: from.lat, lon: from.lon, back, count: EVENTS_PER_PAGE });
		}catch(e){
			got = null;
		}
		if(mine !== token){
			return;   // 这中间换了分类
		}
		busy = false;
		if(!got || !Array.isArray(got.events)){
			failed = true;
			onChange();
			return;
		}
		const fresh = got.events.filter(inRange);
		if(got.end || fresh.length < EVENTS_PER_PAGE){
			ends[back ? 'back' : 'ahead'] = true;
		}
		if(back){
			list = [...fresh.slice().reverse(), ...list];
			at = Math.max(0, at + fresh.length - EVENTS_PER_PAGE);
		}else{
			const start = list.length;
			list = [...list, ...fresh];
			at = fresh.length ? start : at;
		}
		onChange();
	};
	return {
		get cat(){ return cat; },
		get busy(){ return busy; },
		get failed(){ return failed; },
		page: ()=>list.slice(at, at + EVENTS_PER_PAGE).map((ev, i)=>({ ev, index: at + i })),
		at: (index)=>list[index] || null,
		canBack: ()=>!busy && !!cat && (at > 0 || !ends.back),
		canAhead: ()=>!busy && !!cat && (at + EVENTS_PER_PAGE < list.length || !ends.ahead),
		// 从此刻起重开一张(换分类、再点同一分类)
		open(next){
			from = where();
			if(!from){
				return;
			}
			cat = next;
			list = [];
			at = 0;
			ends = { back: false, ahead: false };
			load(false, from.jd);
		},
		// 看天的地方变了:出没时刻与「此地看不看得到」都得重算。留在原来那一页(「此地今日」从此刻重开)
		sync(){
			const w = cat && from ? where() : null;
			if(!w || (Math.abs(w.lat - from.lat) < 1e-4 && Math.abs(w.lon - from.lon) < 1e-4)){
				return;
			}
			from = { ...w, jd: cat === 'today' ? w.jd : (list[at] ? list[at].jd - 2 / 1440 : from.jd) };
			list = [];
			at = 0;
			ends = { back: false, ahead: false };
			load(false, from.jd);
		},
		// 重算过的单子里同一件(没有 = null)
		// (流星雨的时刻是「此地最好看的时候」,换了地方会挪大半天)
		same: (ev)=>list.find((x)=>x.kind === ev.kind && x.target === ev.target && x.shower === ev.shower && Math.abs(x.jd - ev.jd) < (ev.shower ? 1.5 : 0.01)) || null,
		turn(dir){
			if(busy || !cat){
				return;
			}
			if(dir > 0){
				if(at + EVENTS_PER_PAGE < list.length){
					at += EVENTS_PER_PAGE;
					onChange();
				}else if(!ends.ahead){
					load(false, list.length ? list[list.length - 1].jd : from.jd);
				}
			}else if(at > 0){
				at = Math.max(0, at - EVENTS_PER_PAGE);
				onChange();
			}else if(!ends.back){
				load(true, list.length ? list[0].jd : from.jd);
			}
		},
	};
}
