// 下次打开时加载画面上的真星空:人在天文馆里的时候,把「画那片天要的数」整理成一小包记下(questStock.js 的 noteNext),
// 启动脚本(site/xr-boot.js)一有会话就照着画 —— 肉眼看得见的星 + 日月行星,按打开那一刻、这个地点转好。画法与 SkyStage 同式,
// 进去以后的天空接得上(skyOpen.js)。这里只整理数,不碰画面。
//
// 一包 = { lat, lon, jd(看的是某一刻;null = 打开那一刻), lim 画到几等, air 有没有大气, ground 有没有地面, big 日月放大到半度, set 当时的显示设置(原文,下次对不上就不画),
//   rot 当日真赤道(9 个数), g [儒略日, 那时的恒星时(度), 一天转多少度], n 几颗星, stars 每颗 12 字节, ids 天体, at / step / eph 天体位置表 }
import { starTemperature, temperatureRgb } from '../../../components/planetarium/sky/catalog';
import { sampleBlock } from '../../../components/planetarium/sky/ephemeris';
import { computeScene, starDirection } from '../../../components/planetarium/sky/scene';

export const SETTINGS_KEY = 'horosa.planetarium.settings.v1';
export const MAG_CODE = 16;                // 星等存成 −16…16 之间的一个 16 位数
const MOST = 9500;                         // 六等半以内约八千四百颗;调到更暗的,一包太大,加载画面照旧画星点
const NODE = 0.25;                         // 天体位置表六小时一格
const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'], MINOR = ['Ceres', 'Pallas', 'Juno', 'Vesta'];
const COLOR = { Sun: [1, 0.96, 0.86], Moon: [0.96, 0.95, 0.92], Mercury: [0.9, 0.86, 0.8], Venus: [1, 0.97, 0.88], Mars: [1, 0.66, 0.44], Jupiter: [1, 0.93, 0.82], Saturn: [1, 0.9, 0.7], Uranus: [0.74, 0.93, 0.97], Neptune: [0.62, 0.76, 1], Pluto: [0.9, 0.85, 0.8], Titan: [1, 0.81, 0.45] };      // 与 SkyStage 的 POINT_COLOR 同(测试对照)
export const bodyColor = (id)=>COLOR[id] || [0.92, 0.88, 0.82];

export function toBase64(bytes){
	let s = '';
	for(let i = 0; i < bytes.length; i += 8190){ s += btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 8190))); }      // 8190 是三的倍数:一段段的可以直接接起来
	return s;
}

// 星:J2000 方向(自行、光行差已加上)+ 星等 + 颜色,12 字节一颗,显卡直接认
export function packStars(catalog, scene, limit){
	const picked = [], tiers = (catalog.meta && catalog.meta.tiers) || [];
	if(tiers.some((t, k)=>t.from < limit && !(catalog.tiers && catalog.tiers[k]))){ return null; }      // 还有一档没取到
	(catalog.tiers || []).forEach((d)=>{ for(let i = 0; d && i < d.count; i += 1){ if(d.mag[i] < limit){ picked.push([d, i]); } } });
	if(!picked.length || picked.length > MOST){ return null; }
	const out = new Uint8Array(picked.length * 12), v = new DataView(out.buffer), tone = new Map();
	picked.forEach(([d, i], n)=>{
		const k = i * 3, dir = starDirection([d.pos[k], d.pos[k + 1], d.pos[k + 2]], [d.move[k], d.move[k + 1], d.move[k + 2]], scene), o = n * 12, bv = d.bv[i];
		dir.forEach((x, a)=>v.setInt16(o + a * 2, Math.round(x * 32767), true));
		v.setInt16(o + 6, Math.round(d.mag[i] / MAG_CODE * 32767), true);
		if(!tone.has(bv)){ tone.set(bv, temperatureRgb(starTemperature(bv)).map((x)=>Math.round(x * 255))); }
		tone.get(bv).forEach((x, a)=>{ out[o + 8 + a] = x; });
		out[o + 11] = 255;
	});
	return { n: picked.length, bytes: out };
}

// engine = 正开着的天文馆引擎(图层、画到几等、星表);place = 这一盘的地点;block = 存货里管着那段日子的星历;jd = 看的那一刻,null = 打开时的「此刻」
export function packSky({ engine, place, block, jd, now, settings }){
	const { layers } = engine, at = jd === null ? now : jd, air = layers.atmosphere !== false;
	if(layers.stars === false || layers.bodies === false || !block){ return null; }
	const observer = { lat: place.lat, lon: place.lon, height: 0, refraction: air }, scene = computeScene(sampleBlock(block, at), observer, '');
	const stars = packStars(engine.catalog, scene, engine.baseLimit);
	if(!stars){ return null; }
	const ids = [...BODIES, ...(layers.minorPlanets ? MINOR : [])].filter((id)=>scene.bodies[id]);
	const count = jd === null ? Math.floor((block.end - Math.max(block.jd0, at - 2 * NODE)) / NODE + 1e-6) + 1 : 1, from = jd === null ? block.end - (count - 1) * NODE : at;      // 从末尾往前排:最后一格正落在那段日子的尽头
	const eph = new Float32Array(count * ids.length * 4);
	for(let k = 0; k < count; k += 1){
		const { bodies } = sampleBlock(block, from + k * NODE);
		ids.forEach((id, i)=>{ const b = bodies[id], o = (k * ids.length + i) * 4; eph.set(b ? [...b.pos, Number.isFinite(b.mag) ? b.mag : 99] : [0, 0, 0, 99], o); });
	}
	return {
		lat: place.lat, lon: place.lon, jd, lim: engine.baseLimit, air: air ? 1 : 0, big: engine.big !== false ? 1 : 0, ground: layers.ground !== false ? 1 : 0, set: settings,
		rot: Array.from(scene.rot, (x)=>Number(x.toFixed(9))), g: [at, scene.lst - place.lon, block.sidereal[1]], n: stars.n, stars: toBase64(stars.bytes),
		ids, colors: ids.map(bodyColor), at: from, step: NODE, count, eph: toBase64(new Uint8Array(eph.buffer)),
	};
}

// 正开着的那一个天文馆引擎(skyTarget 进来时登记、退出时撤掉)
let live = null;
export const setLiveSky = (engine)=>{ live = engine; };
export const liveSky = ()=>(live && live.alive !== false && live.catalog && live.catalog.tiers[0] ? live : null);
