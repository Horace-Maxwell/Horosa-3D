// 顶替「命盘 / 事盘 ⇄ 天文馆」的时刻换算:头显版没有事盘,只剩「把天文馆此刻的时间地点起成一盘」(与原件同一份字段,见 stubs.test)。
// 原件还带着事盘存取那一整套。
import { convertLatToStr, convertLonToStr } from '../../components/astro/AstroHelper';

export const openSkyMoment = ()=>{};
export const takeSkyMoment = ()=>null;
export const subscribeSkyMoment = ()=>()=>{};
export const skyMomentOfCase = ()=>null;

export function fieldsAtMoment(base, { time, lat, lon, place }){
	const f = base || {}, set = (k, value)=>({ ...(f[k] || { name: [k] }), value });
	return {
		...f,
		cid: set('cid', null), name: set('name', null),
		ad: set('ad', time.ad), date: set('date', time.clone()), time: set('time', time.clone()), zone: set('zone', time.zone),
		lon: set('lon', convertLonToStr(lon)), lat: set('lat', convertLatToStr(lat)), gpsLon: set('gpsLon', lon), gpsLat: set('gpsLat', lat), pos: set('pos', place || ''),
	};
}
