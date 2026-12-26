// 天文馆资料卡的英文。桌面版把天体整理成条目时一律给中文(components/planetarium/sky/info.js),这里按「条目名 / 值的写法」换成英文;
// 中文界面原样返回。info.js 添了新条目这里没跟上时,对应的测试会把漏掉的那条打出来。
import { L, getLang, mansionName } from '../questI18n';

const CJK = /[㐀-鿿]/;

// 太阳系里认得的全部:中文、英文
const BODY = {
	Sun: ['太阳', 'Sun'], Moon: ['月亮', 'Moon'], Mercury: ['水星', 'Mercury'], Venus: ['金星', 'Venus'], Mars: ['火星', 'Mars'],
	Jupiter: ['木星', 'Jupiter'], Saturn: ['土星', 'Saturn'], Uranus: ['天王星', 'Uranus'], Neptune: ['海王星', 'Neptune'], Pluto: ['冥王星', 'Pluto'],
	Ceres: ['谷神星', 'Ceres'], Pallas: ['智神星', 'Pallas'], Juno: ['婚神星', 'Juno'], Vesta: ['灶神星', 'Vesta'],
	Node: ['北交点', 'North Node'], SouthNode: ['南交点', 'South Node'],
	Io: ['木卫一', 'Io'], Europa: ['木卫二', 'Europa'], Ganymede: ['木卫三', 'Ganymede'], Callisto: ['木卫四', 'Callisto'],
	Mimas: ['土卫一', 'Mimas'], Enceladus: ['土卫二', 'Enceladus'], Tethys: ['土卫三', 'Tethys'], Dione: ['土卫四', 'Dione'], Rhea: ['土卫五', 'Rhea'], Titan: ['土卫六', 'Titan'], Iapetus: ['土卫八', 'Iapetus'],
	'1P': ['哈雷彗星', 'Halley\'s Comet'], '10P': ['坦普尔二号彗星', 'Comet Tempel 2'], '24P': ['肖马斯彗星', 'Comet Schaumasse'], '88P': ['豪厄尔彗星', 'Comet Howell'], '109P': ['斯威夫特－塔特尔彗星', 'Comet Swift–Tuttle'],
};
export const bodyLabel = (id)=>(BODY[id] ? L(BODY[id][0], BODY[id][1]) : `${id}`);
// 彗星的轨道数据只管一段年代,拨到外头天上就没有它
export const noOrbit = (id)=>L(`${bodyLabel(id)}:这个日期没有它的轨道数据,换个日期再看`, `${bodyLabel(id)}: no orbit data for this date. Try another date.`);

const LABELS = {
	高度: 'Altitude', 方位: 'Azimuth', 赤经: 'Right ascension', 赤纬: 'Declination', 黄经: 'Ecliptic longitude', 黄纬: 'Ecliptic latitude',
	银经: 'Galactic longitude', 银纬: 'Galactic latitude', 真高度: 'True altitude', 时角: 'Hour angle', 本地恒星时: 'Local sidereal time',
	'赤经（J2000）': 'RA (J2000)', '赤纬（J2000）': 'Dec (J2000)', 大气质量: 'Air mass',
	星座度数: 'Sign degree', 落宫: 'House', 入宿: 'Mansion', 距星: 'Mansion star', 黄经速度: 'Daily motion', 行向: 'Motion',
	亮度: 'Brightness', 视直径: 'Apparent diameter', 照亮部分: 'Lit part', 月龄: 'Moon\'s age', 与太阳夹角: 'Angle from the Sun', 相位角: 'Phase angle',
	距离: 'Distance', 光到地球要: 'Light reaches us in', 离太阳: 'From the Sun', 被月亮遮住: 'Covered by the Moon', 没入本影: 'In Earth\'s shadow',
	直径: 'Diameter', 质量: 'Mass', 自转一圈: 'One rotation', 自转方向: 'Spin direction', 绕行一圈: 'One orbit', 公转一圈: 'One orbit',
	'颜色（B−V）': 'Color (B−V)', 光谱: 'Spectrum', 表面温度: 'Surface temperature', 绝对星等: 'Absolute magnitude', 发光: 'Shines like', 自行: 'Proper motion',
	正在远离: 'Moving away', 正在靠近: 'Moving closer', 类型: 'Type', 亮度变化: 'Brightness range', 变幅: 'Amplitude', 周期: 'Period',
	两星相距: 'Separation', 位置角: 'Position angle', 测量年份: 'Measured in', 大小: 'Size', 实际跨度: 'True size',
	哈勃分类: 'Hubble type', 疏散星团分类: 'Trumpler class', '密集度（I 最密，XII 最疏）': 'Concentration (I densest)', 发现者: 'Discovered by', 发现年份: 'Discovered in', 中国古名: 'Old Chinese name',
	每小时最多: 'Peak per hour', 流星速度: 'Meteor speed', 前后看得到: 'Active',
	离木星: 'Angle from Jupiter', 离土星: 'Angle from Saturn', 此刻: 'Right now', 大约亮度: 'Approximate brightness', 下次离太阳最近: 'Next perihelion', 上次离太阳最近: 'Last perihelion', 离太阳最近时: 'Closest to the Sun', 离太阳最远时: 'Farthest from the Sun', 它的轨道: 'Its orbit',
	星盘位置: 'Chart position', 看上去: 'As seen', 它本身: 'The object itself', 变星: 'Variable star', 双星: 'Double star', 这场流星雨: 'This shower',
};

const KINDS = {
	恒星: 'Star', 地球的卫星: 'Earth\'s moon', 大行星: 'Planet', 矮行星: 'Dwarf planet', 小行星: 'Asteroid', 月亮轨道与黄道的交点: 'Where the Moon crosses the ecliptic', 木星的卫星: 'Moon of Jupiter', 土星的卫星: 'Moon of Saturn', 周期彗星: 'Periodic comet',
	星座: 'Constellation', 星官: 'Chinese constellation', 流星从这一点向四面飞出: 'Meteors fan out from this point',
	星系: 'Galaxy', 疏散星团: 'Open cluster', 星团与星云: 'Cluster with nebula', 球状星团: 'Globular cluster', 星云: 'Nebula', 行星状星云: 'Planetary nebula', 暗星云: 'Dark nebula', 超新星遗迹: 'Supernova remnant', 星系团: 'Galaxy cluster', 尚未归类: 'Unclassified',
	活动星系: 'Active galaxy', 互扰星系: 'Interacting galaxies', 类星体: 'Quasar', 星协: 'Stellar association', 恒星云: 'Star cloud', 反射星云: 'Reflection nebula', 发射星云: 'Emission nebula', 分子云: 'Molecular cloud', 共生星: 'Symbiotic star',
	食变星: 'Eclipsing binary', 椭球变星: 'Ellipsoidal variable', 造父变星: 'Cepheid', '天琴 RR 型变星': 'RR Lyrae star', '盾牌 δ 型变星': 'Delta Scuti star', '仙王 β 型变星': 'Beta Cephei star', '剑鱼 γ 型变星': 'Gamma Doradus star', 米拉型变星: 'Mira variable',
	半规则变星: 'Semiregular variable', 不规则变星: 'Irregular variable', '金牛 RV 型变星': 'RV Tauri star', '猎犬 α² 型变星': 'Alpha² CVn star', '天鹅 α 型变星': 'Alpha Cygni star', '仙后 γ 型变星': 'Gamma Cassiopeiae star', '发射线 B 型星': 'Be star',
	'天龙 BY 型变星': 'BY Draconis star', '猎犬 RS 型变星': 'RS CVn star', '北冕 R 型变星': 'R Coronae Borealis star', '慢脉动 B 型星': 'Slowly pulsating B star', 新星: 'Nova', 耀星: 'Flare star', 共生变星: 'Symbiotic variable', '剑鱼 S 型变星': 'S Doradus star',
	北方七宿: 'Northern mansions', 南方七宿: 'Southern mansions', 东方七宿: 'Eastern mansions', 西方七宿: 'Western mansions', 紫微垣: 'Purple Forbidden Enclosure', 太微垣: 'Supreme Palace Enclosure', 天市垣: 'Heavenly Market Enclosure', 近南极星区: 'Far southern sky',
	'在背后，看不见': 'Hidden behind the planet', 正从前面经过: 'Passing in front',
	逆行: 'Retrograde', 顺行: 'Direct', 与公转相反: 'Opposite to its orbit', 每年多少不一定: 'Varies from year to year', '很远，视差小于 1 毫角秒': 'Very far: parallax under 1 mas',
};
const SIGNS = { 白羊: 'Aries', 金牛: 'Taurus', 双子: 'Gemini', 巨蟹: 'Cancer', 狮子: 'Leo', 处女: 'Virgo', 天秤: 'Libra', 天蝎: 'Scorpio', 射手: 'Sagittarius', 摩羯: 'Capricorn', 水瓶: 'Aquarius', 双鱼: 'Pisces' };
const WINDS = { 北: 'N', 东北: 'NE', 东: 'E', 东南: 'SE', 南: 'S', 西南: 'SW', 西: 'W', 西北: 'NW' };
const UNITS = [[/ 天文单位/, ' AU'], [/ 公里\/秒/, ' km/s'], [/ 公里/, ' km'], [/ 百万光年/, ' million light-years'], [/ 光年/, ' light-years'], [/ 小时/, ' hours'], [/ 分钟/, ' minutes'], [/ 秒/, ' seconds'], [/ 天/, ' days'], [/ 年/, ' years']];
const PATTERNS = [
	[/^(..) (\d+°.*)$/, (m)=>(SIGNS[m[1]] ? `${SIGNS[m[1]]} ${m[2]}` : null)],
	[/^(.*) (东北|东南|西北|西南|东|南|西|北)$/, (m)=>`${m[1]} ${WINDS[m[2]]}`],
	[/^第(\d+)宫$/, (m)=>m[1]],
	[/^(.宿)的距星$/, (m)=>mansionName(m[1])],
	[/^(.宿) ([\d.]+°)$/, (m)=>`${mansionName(m[1])} ${m[2]}`],
	[/^每天 (.+)$/, (m)=>`${m[1]} a day`],
	[/^每年 (.+)$/, (m)=>`${m[1]} a year`],
	[/^每秒 (.+) 公里$/, (m)=>`${m[1]} km/s`],
	[/^(.+) 个地球$/, (m)=>`${m[1]} × Earth`],
	[/^约 (.+) 个太阳$/, (m)=>`about ${m[1]} Suns`],
	[/^约 (.+) 颗$/, (m)=>`about ${m[1]}`],
	[/^暗于 (\d+) 等$/, (m)=>`fainter than mag ${m[1]}`],
	[/^(.+ – .+) 等$/, (m)=>`mag ${m[1]}`],
	[/^(.+) 等$/, (m)=>`mag ${m[1]}`],
];

export const hasChinese = (s)=>CJK.test(`${s}`);
// 条目名
export const cardLabel = (s)=>(getLang() === 'zh' ? s : LABELS[s] || s);
// 分类、星官所在的天区
export const cardKind = (s)=>(getLang() === 'zh' ? s : KINDS[s] || s);
// 条目的值
export function cardValue(value){
	const s = `${value}`;
	if(getLang() === 'zh' || !CJK.test(s)){ return s; }
	if(KINDS[s]){ return KINDS[s]; }
	for(let i = 0; i < PATTERNS.length; i += 1){
		const m = PATTERNS[i][0].exec(s), out = m ? PATTERNS[i][1](m) : null;
		if(out){ return out; }
	}
	return UNITS.reduce((t, [zh, en])=>t.replace(zh, en), s.replace(/^约 /, 'about '));
}

const LONG_WINDS = [['北方', 'north'], ['东北方', 'northeast'], ['东方', 'east'], ['东南方', 'southeast'], ['南方', 'south'], ['西南方', 'southwest'], ['西方', 'west'], ['西北方', 'northwest']];
// 方位角(度)→ 八方
const windNo = (az)=>Math.round((((az % 360) + 360) % 360) / 45) % 8;
export function windAt(az){ const w = LONG_WINDS[windNo(az)]; return L(w[0], w[1]); }
// 一格里写不下长的:东南、SE
const SHORT_WINDS = Object.entries(WINDS);
export function windShort(az){ const w = SHORT_WINDS[windNo(az)]; return L(w[0], w[1]); }
