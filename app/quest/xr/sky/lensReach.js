// 放大镜能推多近。平常三十倍;锁住一颗有圆面的星(日月行星、木星的四颗卫星、土卫六)就能一直推到圆面盖满镜面 ——
// 木星两千倍上下,海王星几万倍,推得到多近只看它此刻张角多大;深空天体推到长边正好占满。没有表面图的(土星的小卫星、小行星)画的是素面的球,推到占镜面六分之一为止;没有圆面可看的(恒星、彗星、交点、星座)仍是三十倍。
// 算式照桌面版 SkyEngine.nearestFov(圆面最多画到画面短边的 1.24 倍;lensReach.test.js 对着它核),镜面当那张画面。
import { R2D } from '../../../components/planetarium/sky/vec';

export const LENS_OPEN = 30;
// 有表面图的天体与图名:画得出圆面的就是这些
export const TEXTURED = { Sun: 'sun', Moon: 'moon', Mercury: 'mercury', Venus: 'venus', Mars: 'mars', Jupiter: 'jupiter', Saturn: 'saturn', Uranus: 'uranus', Neptune: 'neptune', Pluto: 'pluto', Io: 'io', Europa: 'europa', Ganymede: 'ganymede', Callisto: 'callisto', Titan: 'titan' };
const PLAIN = 6;               // 素面的球推到头时占镜面几分之一(桌面版同样只画到有图的六分之一上下)
const PHOTO_LEAST = 0.03;      // 照片推到这么窄为止(度):再近只剩一格格像素
// 镜面一倍时看到多宽的天(度):镜面半径 0.17 米、离眼 0.8 米,k = 大小档(同 three/lens.js 的 lensFov)
export const lensDeg = (k = 1)=>2 * Math.atan(0.17 * k / 0.8) * R2D;

// 盖满镜面时镜子里只看见多宽的天(度);0 = 没有圆面可推近
export function fillDeg(t, scn){
	if(!t){ return 0; }
	if(t.kind === 'body'){
		const b = scn && scn.bodies ? scn.bodies[t.id] : null;
		if(b && b.hidden && b.parent){ return fillDeg({ ...t, id: b.parent }, scn); }      // 转到行星背后了:按挡在前头的行星算
		return b && !b.point && b.radius > 0 ? 4 * Math.atan(b.radius / 4 / 0.62) * R2D * (TEXTURED[t.id] ? 1 : PLAIN) : 0;
	}
	return t.kind === 'dso' && t.o && t.o.photo && t.size > 0 ? Math.max(t.size * R2D, PHOTO_LEAST) : 0;      // 没有照片的画的是记号,推近了也还是记号
}
// 推得到几倍
export function lensReach(t, scn, k = 1){
	const deg = fillDeg(t, scn);
	return deg > 0 ? Math.max(LENS_OPEN, lensDeg(k) / deg) : LENS_OPEN;
}
