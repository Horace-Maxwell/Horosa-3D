// 行星在太阳系里的位置、朝向与亮度(纯函数,不依赖引擎):给写实的行星打光(相位)、摆自转轴、转到此刻朝着我们的那一面,
// 也给「太阳系」模型用。轨道 = 公开的近似开普勒根数(1800–2050 年内约一两角分,往外几千年慢慢差到几度 —— 看相位、看朝向足够;
// 天上的位置一律用引擎给的,不用这里的)。自转轴与本初子午线 = 国际天文学联合会公布的常数。坐标:J2000 黄道 / 赤道,天文单位。
const DEG = Math.PI / 180;
const J2000 = 2451545;
const EPS = 23.43928 * DEG;

// [半长轴, 离心率, 倾角, 平黄经, 近日点黄经, 升交点黄经] 与各自每百年的变化
const ELEMENTS = {
	Mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
	Venus: [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
	Earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
	Mars: [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
	Jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
	Saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
	Uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
	Neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
	Pluto: [[39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684], [-0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482]],
};
export const PLANET_IDS = Object.keys(ELEMENTS);

function orbit(id, jd){
	const [e0, rate] = ELEMENTS[id];
	const T = (jd - J2000) / 36525;
	return e0.map((v, i)=>v + rate[i] * T);
}
// 轨道上平近点角 M(度)处的黄道坐标
function onOrbit([a, e, inc, , peri, node], M){
	const m = ((((M + 180) % 360) + 360) % 360 - 180) * DEG;
	let E = m + e * Math.sin(m);
	for(let k = 0; k < 12; k += 1){
		const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
		E -= d;
		if(Math.abs(d) < 1e-10){ break; }
	}
	const x = a * (Math.cos(E) - e);
	const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
	const w = (peri - node) * DEG;
	const o = node * DEG;
	const i = inc * DEG;
	const cw = Math.cos(w), sw = Math.sin(w), co = Math.cos(o), so = Math.sin(o), ci = Math.cos(i), si = Math.sin(i);
	return [
		(cw * co - sw * so * ci) * x + (-sw * co - cw * so * ci) * y,
		(cw * so + sw * co * ci) * x + (-sw * so + cw * co * ci) * y,
		sw * si * x + cw * si * y,
	];
}
// 日心黄道坐标(J2000 黄道,天文单位)
export function helio(id, jd){
	const el = orbit(id, jd);
	return onOrbit(el, el[3] - el[4]);
}
// 整条轨道(n 个点,按偏近点角匀开)
export function orbitPath(id, jd, n = 180){
	const el = orbit(id, jd);
	const e = el[1];
	return Array.from({ length: n }, (_, k)=>{
		const E = 2 * Math.PI * k / n;
		return onOrbit(el, (E - e * Math.sin(E)) / DEG);
	});
}
// 从地球看过去的黄经(J2000 春分点起,弧度);正在往回走 = 逆行
export function geoLongitude(id, jd){
	const p = helio(id, jd), e = helio('Earth', jd);
	return Math.atan2(p[1] - e[1], p[0] - e[0]);
}
export function retrograde(id, jd){
	return Math.sin(geoLongitude(id, jd + 0.25) - geoLongitude(id, jd - 0.25)) < 0;
}
// 春分点从 J2000 起往回挪了多少度(国际天文学联合会 2006 年的黄经总岁差):J2000 黄经加上它 = 当日的黄经
export function precession(jd){
	const T = (jd - J2000) / 36525;
	return (5028.796195 + 1.1054348 * T) * T / 3600;
}
export const eclToEq = ([x, y, z])=>[x, y * Math.cos(EPS) - z * Math.sin(EPS), y * Math.sin(EPS) + z * Math.cos(EPS)];
const sub = (a, b)=>[a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a)=>Math.hypot(a[0], a[1], a[2]);
const unit = (a)=>{ const n = len(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b)=>[a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// 从行星看太阳、看地球的方向(J2000 赤道,单位向量),两边的距离,被照亮的那一份
export function lighting(id, jd){
	const p = eclToEq(helio(id, jd));
	const e = eclToEq(helio('Earth', jd));
	const toSun = unit([-p[0], -p[1], -p[2]]);
	const toEarth = unit(sub(e, p));
	return { toSun, toEarth, r: len(p), d: len(sub(e, p)), lit: (1 + dot(toSun, toEarth)) / 2 };
}

// 自转轴(J2000 赤经、赤纬)、本初子午线在 J2000 的角度与每天转多少度
const SPIN = {
	Sun: [286.13, 63.87, 84.176, 14.1844],
	Mercury: [281.0103, 61.4155, 329.5988, 6.1385108],
	Venus: [272.76, 67.16, 160.20, -1.4813688],
	Earth: [0, 90, 190.147, 360.9856235],
	Mars: [317.68143, 52.88650, 176.630, 350.89198226],
	Jupiter: [268.056595, 64.495303, 284.95, 870.5360000],
	Saturn: [40.589, 83.537, 38.90, 810.7939024],
	Uranus: [257.311, -15.175, 203.81, -501.1600928],
	Neptune: [299.36, 43.46, 253.18, 536.3128492],
	Pluto: [132.993, -6.163, 302.695, 56.3625225],
};
const dirOf = (ra, dec)=>[Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
export const poleOf = (id)=>(SPIN[id] ? dirOf(SPIN[id][0], SPIN[id][1]) : null);
// 星体自己的三根轴在 J2000 赤道坐标里的方向:x = 本初子午线、z = 北极。月亮总拿正面朝着我们(toEarth 必给),北极朝黄道北极(差一度半)
export function bodyAxes(id, jd, toEarth = null){
	let z, x;
	if(id === 'Moon'){
		z = eclToEq([0, 0, 1]);
		x = unit(sub(toEarth, z.map((v)=>v * dot(toEarth, z))));
	}else{
		const s = SPIN[id];
		if(!s){ return null; }
		z = dirOf(s[0], s[1]);
		const q = unit(cross([0, 0, 1], z));
		const w = ((s[2] + s[3] * (jd - J2000)) % 360) * DEG;
		const p = cross(z, q);
		x = q.map((v, i)=>v * Math.cos(w) + p[i] * Math.sin(w));
	}
	return { x, y: cross(z, x), z };
}

// 看上去几等(月亮、太阳不在此列)。土星的光环另加一点
const V10 = { Mercury: [-0.42, 0.038], Venus: [-4.40, 0.013], Mars: [-1.52, 0.016], Jupiter: [-9.40, 0.005], Saturn: [-8.88, 0.044], Uranus: [-7.19, 0.002], Neptune: [-6.87, 0], Pluto: [-1.00, 0.041] };
export function magnitude(id, jd){
	const v = V10[id];
	if(!v){ return null; }
	const { r, d, toSun, toEarth } = lighting(id, jd);
	const phase = Math.acos(Math.max(-1, Math.min(1, dot(toSun, toEarth)))) / DEG;
	const ring = id === 'Saturn' ? -2.6 * Math.abs(dot(poleOf('Saturn'), toEarth)) : 0;
	return v[0] + 5 * Math.log10(r * d) + v[1] * Math.min(phase, 120) + ring;
}
