// 天文馆的第一片天空:在它的脚本还在下载 / 解析时就让引擎先算,挂载之前放进天文馆自己的缓存,一露面就是整片天。
// 桌面版自己的走法是三步(先几颗行星 → 补线网与亮星 → 再补全部星),每一步都重取、重建一遍场景;
// 头显里星表是本机现成的(见 engine/starCatalog.js),一次就能给全。
import { matchLocalComputeRoute } from '../../utils/localCompute';

// 与天文馆自己发的整场请求同一份内容(skyFirst.test.js 拿它的 buildRequestParams 逐键对照;
// 不能直接引那个文件:它载入时就要 window.BABYLON)
export function skyRequest(fields){
	const v = (k)=>(fields[k] ? fields[k].value : null);
	const t = v('time').clone();
	const d = v('date');
	t.year = d.year;
	t.month = d.month;
	t.date = d.date;
	t.ad = d.ad;
	t.zone = v('zone');
	t.calcJdn();
	return {
		date: t.format('YYYY/MM/DD'), time: t.format('HH:mm:ss'), ad: t.ad, zone: t.zone,
		lat: v('lat'), lon: v('lon'), gpsLat: v('gpsLat'), gpsLon: v('gpsLon'),
		name: v('name'), pos: v('pos'), hsys: fields.hsys ? v('hsys') : 1,
		zodiacal: 0, siderealAyanamsa: '', doubingSu28: 0, southchart: 0,
		starLimit: 9000, includeRiseSet: 1,
	};
}

// 算不出来(引擎没起来等):给 null,天文馆照它自己的走法来
export function askSky(fields, route = matchLocalComputeRoute){
	return Promise.resolve().then(()=>{
		const handler = route('/planetarium/state');
		return handler ? handler(skyRequest(fields)) : null;
	}).catch(()=>null);
}
