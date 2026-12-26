// 浑天仪(立体)· 英文。桌面版各处给出的是中文(行标签、说明、单位、推算点……),英文界面在这里换;用词照桌面版自己的英文。
// 中文界面原样返回。认不出的整句原样留着(单测把每一种都问一遍,漏了会报)。
import * as AstroText from '../../../constants/AstroText';
import { getLang, trTerm, englishName } from '../../questI18n';
import { mansionPinyin } from '../../../components/astro3d/skyball/names';

const EN = {
	'星与点': 'Stars and Points', '恒星': 'Fixed star', '银河': 'Milky Way', '交点与虚点': 'Nodes and Points',
	'相位线': 'Aspect Lines', '地球': 'Earth',
	'星下点': 'Ground Points', '小行星': 'Asteroid',
	'星云星团': 'Nebulae and Clusters', '圈与带': 'Circles and Bands', '黄道带': 'Zodiac', '十二宫': 'Twelve Houses', '地平环': 'Horizon Ring', '天赤道': 'Celestial Equator', '子午圈': 'Meridian',
	'卯酉圈': 'Prime Vertical', '天极与天顶': 'Poles and zenith', '自转轴': 'Rotation Axis', '银道': 'Galactic Equator', '岁差圈': 'Precession Circle',
	'中国星官': 'Chinese stars', '二十八宿带': 'Mansion Band', '宿连线': 'Mansion Lines', '摇光起宿': 'Mansions From Alkaid',
	'北斗指极': 'Big Dipper Pointer', '三垣': 'Three Enclosures', '全部星官': 'All Chinese constellations', '西方星座': 'Constellations',
	'星座连线': 'Constellation Lines', '星座边界': 'Constellation Boundaries', '名字与刻度': 'Names and Scales', '星名': 'Star Names', '圈名': 'Circle Names', '行星度数': 'Planet Degrees',
	'相位符号': 'Aspect Symbols', '逐度刻度': 'Degree Ticks', '刻度数字': 'Scale Numbers', '经纬网': 'Grid', '黄经黄纬': 'Ecliptic', '赤经赤纬': 'RA & Declination',
	'方位高度': 'Azimuth & Altitude', '宿度': 'Mansion Degree', '银经银纬': 'Galactic', '轨迹': 'Paths', '选中那颗的路': 'Path of Selected Body', '日行迹': 'Analemma',
	'抬头看': 'Look Up', '天光': 'Daylight', '远山': 'Distant Hills', '全套': 'Everything', '只看盘': 'Chart only', '肉眼星空': 'Naked eye', '坐标星图': 'Coordinates',
	'实际快慢': 'Real Time', '一秒一分钟': '1 min/s', '一秒六分钟': '6 min/s', '一秒半小时': '30 min/s', '一秒两小时': '2 hours/s', '一秒一天': '1 day/s', '一秒一周': '1 week/s', '一秒一月': '1 month/s', '一秒一年': '1 year/s', '四分钟': '4 min', '十分钟': '10 min',
	'一小时': '1 hour', '一天': '1 day', '一恒星日': '1 sidereal day', '一周': '1 week', '一个月': '1 month', '一年': '1 year', '天外看': 'Outside', '头顶': 'Zenith', '北天极': 'North Celestial Pole', '黄极': 'Ecliptic Pole', '夜蓝': 'Night Blue',
	'暖黑': 'Warm Black', '随主题': 'Follows the Theme', '按远近': 'By Distance', '等距摆': 'Evenly Spaced', '命财兄': 'Names', '数字': 'Numbers', '按五行': 'Five Elements', '本色': 'Natural', '随星座': 'By Sign', '背景': 'Background', '线条': 'Lines',
	'文字': 'Letters', '日晕': 'Sun Glow', '字的大小': 'Text Size', '行星大小': 'Planet Size', '恒星画到几等': 'Faintest Star', '恒星大小': 'Star Size', '恒星亮度': 'Star Brightness', '恒星远近': 'Star Distance', '日晕亮度': 'Sun Glow Level',
	'东方青龙七宿之一': 'One of the seven mansions of the Azure Dragon (east)', '北方玄武七宿之一': 'One of the seven mansions of the Black Tortoise (north)', '西方白虎七宿之一': 'One of the seven mansions of the White Tiger (west)',
	'南方朱雀七宿之一': 'One of the seven mansions of the Vermilion Bird (south)', '离我们最近的恒星': 'The nearest star', '盘分昼夜，就看它在不在地平上。': 'Above the horizon makes a day chart; below, a night chart.', '地球的卫星': 'Earth’s moon',
	'约二十七天走完一圈。': 'Circles the zodiac in about 27 days.', '内行星': 'Inner planet', '离太阳最近，只在晨昏低空露面。': 'Closest to the Sun, seen only low at dawn or dusk.',
	'日月之外最亮；晨见叫启明，昏见叫长庚。': 'Brightest after the Sun and Moon; the morning star or the evening star.', '外行星': 'Outer planet', '色红，约两年与太阳相对一次。': 'Red; opposite the Sun about every two years.',
	'约十二年一周天，一年大致走过一个星座。': 'About 12 years for a full circuit, roughly one sign a year.', '约二十九年半一周天，古人肉眼能见的最远行星。': 'About 29½ years for a full circuit; the farthest planet known to the ancients.',
	'约八十四年一周天。': 'About 84 years for a full circuit.', '约一百六十五年一周天。': 'About 165 years for a full circuit.', '矮行星': 'Dwarf planet', '约二百四十八年一周天。': 'About 248 years for a full circuit.', '推算点': 'Calculated point',
	'月亮由南向北穿过黄道之处，天上没有实体。': 'Where the Moon crosses the ecliptic going north; no physical body.', '月亮由北向南穿过黄道之处，天上没有实体。': 'Where the Moon crosses the ecliptic going south; no physical body.',
	'由上升、太阳、月亮三者的距离推出。': 'Worked out from the Ascendant, the Sun and the Moon.', '月亮轨道离地球最远的方向，也叫月孛、莉莉丝。': 'The far point of the Moon’s orbit, also called Lilith.',
	'古法推算的星，约二十八年一周天。': 'A traditional calculated star, about 28 years for a full circuit.', '小天体': 'Minor body', '走在土星与天王星之间，约五十年一周天。': 'Travels between Saturn and Uranus, about 50 years for a full circuit.',
	'火星与木星之间最大的一颗。': 'The largest body between Mars and Jupiter.', '在火星与木星之间。': 'Between Mars and Jupiter.', '小行星里最亮的一颗。': 'The brightest asteroid.',
	'起盘之前最近一次朔或望时，月亮所在的黄经。': 'The Moon’s longitude at the last new or full Moon before the chart.', '由上升点与两颗星的距离推出，天上没有实体。': 'Worked out from the Ascendant and two planets; no physical body.',
	'正从东边地平升起的黄道度数。': 'The degree of the ecliptic rising on the eastern horizon.', '正从西边地平落下的黄道度数。': 'The degree of the ecliptic setting on the western horizon.',
	'正过子午圈、走到最高处的黄道度数。': 'The degree of the ecliptic crossing the meridian at its highest.', '正过子午圈、在脚下最低处的黄道度数。': 'The degree of the ecliptic crossing the meridian at its lowest.', '黄道': 'Ecliptic',
	'太阳一年走的路。十二星座排在这条带上，每座三十度。': 'The Sun’s yearly path. The twelve signs lie along it, 30° each.', '把地球的赤道投到天上。二十八宿沿着它排开。': 'Earth’s equator projected onto the sky. The 28 mansions run along it.',
	'过正南、天顶、正北的一圈。星走到这里最高。': 'Runs through south, overhead and north. Stars are highest here.', '过正东、天顶、正西的一圈。': 'Runs through east, overhead and west.', '银河的中线。': 'The midline of the Milky Way.',
	'天极绕黄极走的一圈，约两万五千八百年走完；圈上的数字是年份。': 'The path of the celestial pole around the ecliptic pole, about 25,800 years; the numbers are years.', '地平圈': 'Horizon',
	'天与地相接之处。圈以下此刻看不见。': 'Where sky meets ground. Anything below it is out of sight now.', '满天的星绕着它转；它在地平上的高度就是当地的北纬。': 'The whole sky turns around it; its altitude equals your north latitude.', '南天极': 'South Celestial Pole',
	'南半球的星绕着它转。': 'The southern sky turns around it.', '天顶': 'Zenith', '头顶正上方。': 'Straight overhead.', '天底': 'Nadir', '天顶正对面，脚下的方向。': 'Opposite the zenith, straight down.', '北黄极': 'North Ecliptic Pole',
	'离黄道各处都是九十度。': '90° from every point of the ecliptic.', '南黄极': 'South Ecliptic Pole', '北银极': 'North Galactic Pole', '离银河最远的方向之一。': 'One of the two directions farthest from the Milky Way.', '南银极': 'South Galactic Pole',
	'银心': 'Galactic Center', '银河系中心的方向，在人马座。': 'Toward the center of our galaxy, in Sagittarius.', '正相位': 'Partile', '入相': 'Applying', '出相': 'Separating', '当日升落': 'Rise and Set',
	'过中天就是走到最高处': 'Transit is its highest point of the day', '整天在地平以上': 'Up all day', '过中天': 'Transits', '整天在地平以下': 'Below the horizon all day', '在此地今天看不到它': 'Cannot be seen from here today', '升起': 'Rises', '落下': 'Sets',
	'看得见吗': 'Visible?', '在地平以下': 'Below the horizon', '转到脚下去了': 'On the far side of the Earth', '在地平以上': 'Above the horizon', '推算点，天上没有实体': 'A calculated point with no physical body', '白天，太亮看不出': 'Lost in daylight', '太暗，肉眼看不到': 'Too faint for the naked eye',
	'看得见': 'Visible', '正在天上': 'Above the horizon now', '高度': 'Altitude', '地平是 0°，头顶是 90°': '0° at the horizon, 90° overhead', '方位': 'Azimuth', '正北为 0°，顺时针数': '0° at north, counted clockwise', '时角': 'Hour Angle', '东': 'East',
	'西': 'West', '还没走到最高点': 'Has not reached its highest point yet', '已经过了最高点': 'Past its highest point', '星座度数': 'Sign Degree', '沿黄道量，每座三十度': 'Along the ecliptic, 30° to a sign', '落在哪宫': 'House', '二十八宿': '28 mansions',
	'天上的星座': 'Constellation', '按天文上的边界分，与黄道十二宫不是一回事': 'By astronomical boundaries, not the zodiac signs', '每天走': 'Daily Motion', '交点本来就倒着走': 'The nodes always move backward', '逆行': 'Retrograde', '顺行': 'Direct',
	'黄经 黄纬': 'Ecliptic lon, lat', '从春分点量起的回归黄经': 'Tropical longitude from the vernal point', '离黄道多远，看黄纬': 'Latitude shows its distance from the ecliptic', '赤经 赤纬': 'Right Ascension and Declination',
	'天上的经纬度': 'The sky’s longitude and latitude', '银经 银纬': 'Galactic lon, lat', '以银河为准的经纬度；银纬近零即在银河里': 'Measured from the Milky Way; near 0° latitude means inside it', '星图坐标': 'Star Atlas Position',
	'历元 2000 的赤经赤纬，查星图用': 'J2000 coordinates, as printed in atlases (epoch 2000)', '真高度': 'True Altitude', '去掉大气折射以后的高度': 'Altitude with refraction removed', '看上去': 'As seen', '它本身': 'The object itself', '变星': 'Variable star',
	'双星': 'Double star', '亮度': 'Brightness', '星等，数越小越亮': 'Magnitude; smaller is brighter', '观测状态': 'Observing conditions', '天色': 'Sky Light', '太阳高度': 'Sun Altitude', '月相': 'Moon Phase', '月面照亮': 'Moon Lit',
	'本地恒星时': 'Local Sidereal Time', '黄赤交角': 'Obliquity', '北天极高度': 'North Pole Altitude', '南天极高度': 'South Pole Altitude', '一颗恒星': 'Star', '此刻在哪里': 'Where it is now', '与谁成相位': 'Aspects', '星官': 'Chinese asterism',
	'垣墙': 'Enclosure wall', '星座': 'Constellation', '其中的星': 'Its stars', '宫位': 'House', '宫头': 'Cusp', '宫尾': 'End', '跨多宽': 'Width', '沿黄道量': 'Along the ecliptic', '宫头黄经': 'Cusp Longitude', '落在这一宫的': 'In this house', '四轴': 'Angle',
	'黄道十二座': 'Zodiac sign', '范围': 'Range', '黄经': 'Longitude', '落在这一座的': 'In this sign', '这一宿': 'This mansion', '沿赤道量，从距星到下一宿的距星': 'Along the equator, from its lead star to the next', '赤经': 'Right ascension',
	'落在这一宿的': 'In this mansion', '大圈': 'Great circle', '这一处': 'This place', '纬度': 'Latitude', '北纬为正': 'North is positive', '经度': 'Longitude', '东经为正': 'East is positive', '天上的定点': 'Fixed point', '地平方位': 'Direction', '相位': 'Aspect',
	'这一相位': 'This aspect', '相距': 'Separation', '容许度': 'Orb', '星空中的一处': 'A spot among the stars', '行星': 'Planet', '从那里看过去': 'Seen from there', '距离': 'Distance', '绕行一圈': 'One orbit', '上升': 'Ascendant', '下降': 'Descendant',
	'中天': 'Midheaven', '命宫': 'Life', '财帛': 'Wealth', '兄弟': 'Siblings', '田宅': 'Property', '子女': 'Children', '奴仆': 'Servants', '夫妻': 'Spouse', '疾厄': 'Illness', '迁移': 'Travel', '官禄': 'Career', '福德': 'Fortune', '相貌': 'Appearance',
	'北交': 'North Node', '南交': 'South Node', '暗月': 'Lilith', '紫气': 'Purple Qi', '凯龙': 'Chiron', '朔望点': 'Syzygy', '月远地点': 'Lunar Apogee', '月近地点': 'Lunar Perigee', '观测地': 'Observer', '天上这一点': 'This spot in the sky', '北斗': 'Big Dipper',
	'暂停': 'Pause', '播放': 'Play', '快慢': 'Speed', '复位': 'Reset', '退一步': 'Step Back', '进一步': 'Step Forward', '倒着走': 'Reverse', '回到起盘': 'Back to Chart', '量角': 'Measure', '太阳': 'Sun',
	'月亮': 'Moon', '水星': 'Mercury', '金星': 'Venus', '火星': 'Mars', '木星': 'Jupiter', '土星': 'Saturn', '天王星': 'Uranus', '海王星': 'Neptune', '冥王星': 'Pluto', '谷神星': 'Ceres', '智神星': 'Pallas', '婚神星': 'Juno', '灶神星': 'Vesta', '北交点': 'North Node',
	'南交点': 'South Node', '星系': 'Galaxy', '疏散星团': 'Open cluster', '星团与星云': 'Cluster with nebula', '球状星团': 'Globular cluster', '星云': 'Nebula', '行星状星云': 'Planetary nebula', '暗星云': 'Dark nebula', '超新星遗迹': 'Supernova remnant',
	'星系团': 'Galaxy cluster', '尚未归类': 'Not yet classified', '活动星系': 'Active galaxy', '互扰星系': 'Interacting galaxies', '类星体': 'Quasar', '星协': 'Stellar association', '恒星云': 'Star cloud', '反射星云': 'Reflection nebula',
	'发射星云': 'Emission nebula', '分子云': 'Molecular cloud', '共生星': 'Symbiotic star', '大行星': 'Planet', '月亮轨道与黄道的交点': 'Where the Moon’s path crosses the ecliptic', '食变星': 'Eclipsing variable', '椭球变星': 'Ellipsoidal variable',
	'造父变星': 'Cepheid variable', '天琴 RR 型变星': 'RR Lyrae variable', '盾牌 δ 型变星': 'Delta Scuti variable', '仙王 β 型变星': 'Beta Cephei variable', '剑鱼 γ 型变星': 'Gamma Doradus variable', '米拉型变星': 'Mira variable',
	'半规则变星': 'Semiregular variable', '不规则变星': 'Irregular variable', '金牛 RV 型变星': 'RV Tauri variable', '猎犬 α² 型变星': 'Alpha² CVn variable', '天鹅 α 型变星': 'Alpha Cygni variable', '仙后 γ 型变星': 'Gamma Cassiopeiae variable',
	'发射线 B 型星': 'Be star', '天龙 BY 型变星': 'BY Draconis variable', '猎犬 RS 型变星': 'RS CVn variable', '北冕 R 型变星': 'R Coronae Borealis variable', '慢脉动 B 型星': 'Slowly pulsating B star', '新星': 'Nova', '耀星': 'Flare star',
	'共生变星': 'Symbiotic variable', '剑鱼 S 型变星': 'S Doradus variable', '赤纬': 'Declination', '黄纬': 'Latitude', '银经': 'Galactic longitude', '银纬': 'Galactic latitude', '赤经（J2000）': 'Right ascension (J2000)',
	'赤纬（J2000）': 'Declination (J2000)', '大气质量': 'Air mass', '距星': 'Determinative Star', '视直径': 'Apparent Diameter', '照亮部分': 'Lit part', '月龄': 'Moon’s age', '与太阳夹角': 'Angle from the Sun', '相位角': 'Phase Angle',
	'光到地球要': 'Light reaches us in', '离太阳': 'Distance from the Sun', '被月亮遮住': 'Covered by the Moon', '没入本影': 'Inside Earth’s shadow', '直径': 'Diameter', '质量': 'Mass', '自转一圈': 'One rotation', '自转方向': 'Direction of spin',
	'与公转相反': 'Opposite to its orbit', '公转一圈': 'One orbit', '颜色（B−V）': 'Color (B−V)', '很远，视差小于 1 毫角秒': 'Very far; parallax under 1 mas', '光谱': 'Spectrum', '表面温度': 'Surface temperature', '绝对星等': 'Absolute magnitude', '发光': 'Shining',
	'自行': 'Proper motion', '正在远离': 'Moving away', '正在靠近': 'Moving closer', '类型': 'Type', '亮度变化': 'Brightness range', '变幅': 'Range', '周期': 'Period', '两星相距': 'Separation', '位置角': 'Position angle', '测量年份': 'Year measured',
	'哈勃分类': 'Hubble class', '疏散星团分类': 'Trumpler class', '密集度（I 最密，XII 最疏）': 'Concentration (I densest, XII loosest)', '大小': 'Size', '实际跨度': 'True size', '发现者': 'Discovered by', '发现年份': 'Year discovered', '中国古名': 'Old Chinese name',
	'这一点': 'This point', '新月': 'New Moon', '蛾眉月': 'Crescent Moon', '上弦月': 'First Quarter', '盈凸月': 'Waxing Gibbous', '满月': 'Full Moon', '亏凸月': 'Waning Gibbous', '下弦月': 'Last Quarter', '残月': 'Waning Crescent', '白天': 'Daytime',
	'日出日落前后': 'Around sunrise or sunset', '薄暮或黎明': 'Dusk or dawn', '天色将尽': 'Nearly dark', '夜': 'Night', '白羊': 'Aries', '金牛': 'Taurus', '双子': 'Gemini', '巨蟹': 'Cancer', '狮子': 'Leo', '处女': 'Virgo', '天秤': 'Libra', '天蝎': 'Scorpio',
	'射手': 'Sagittarius', '摩羯': 'Capricorn', '水瓶': 'Aquarius', '双鱼': 'Pisces',
	'北交': 'N Node', '南交': 'S Node', '紫微左垣': 'Purple Palace, Left Wall', '紫微右垣': 'Purple Palace, Right Wall', '太微左垣': 'Supreme Palace, Left Wall', '太微右垣': 'Supreme Palace, Right Wall', '天市左垣': 'Heavenly Market, Left Wall', '天市右垣': 'Heavenly Market, Right Wall',
	'东方七宿': 'Eastern mansions (Azure Dragon)', '北方七宿': 'Northern mansions (Black Tortoise)', '西方七宿': 'Western mansions (White Tiger)', '南方七宿': 'Southern mansions (Vermilion Bird)', '紫微垣': 'Purple Forbidden Enclosure', '太微垣': 'Supreme Palace Enclosure', '天市垣': 'Heavenly Market Enclosure', '近南极星区': 'Stars near the south pole',
};

// 星体与推算点:照编号写,不照中文倒推
const IDS = { 'North Node': 'North Node', 'South Node': 'South Node', 'Dark Moon': 'Lilith', 'Purple Clouds': 'Purple Qi', Intp_Apog: 'Lunar Apogee', Intp_Perg: 'Lunar Perigee', Asc: 'Ascendant', Desc: 'Descendant', MC: 'Midheaven', IC: 'Imum Coeli' };
export const bodyEnglish = (id)=>IDS[id] || englishName(id, AstroText.AstroMsgCN[id] || id);
let byChinese = null;
function idOf(text){
	if(!byChinese){ byChinese = new Map(); Object.keys(AstroText.AstroMsgCN).forEach((id)=>{ const t = AstroText.AstroMsgCN[id]; if(t && !byChinese.has(t)){ byChinese.set(t, id); } }); }
	return byChinese.get(text);
}

const many = (n, one, more)=>`${n} ${n === '1' || n === '1.0' || n === '1.00' ? one : more || `${one}s`}`;
// 带数字的写法
const PATTERNS = [
	[/^第 ?(\d+) ?宫$/, (m)=>`House ${m[1]}`], [/^([角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸])宿$/, (m)=>`${mansionPinyin(m[1])} mansion`],
	[/^(白羊|金牛|双子|巨蟹|狮子|处女|天秤|天蝎|射手|摩羯|水瓶|双鱼)座$/, (m)=>EN[m[1]]], [/^过中天时高 (-?\d+)°$/, (m)=>`${m[1]}° high at transit`],
	[/^(约 )?([−\d.,]+) 个地球$/, (m)=>`${m[1] ? 'about ' : ''}${m[2]} × Earth`], [/^(约 )?([−\d.,]+) 个太阳$/, (m)=>`${m[1] ? 'about ' : ''}${m[2]} × Sun`],
	[/^(约 )?([−\d.,]+) 百万光年$/, (m)=>`${m[1] ? 'about ' : ''}${m[2]} million ly`], [/^(约 )?([−\d.,]+) 光年$/, (m)=>`${m[1] ? 'about ' : ''}${m[2]} ly`], [/^约 ([\d.,]+) K$/, (m)=>`about ${m[1]} K`],
	[/^([−\d.,]+) 公里$/, (m)=>`${m[1]} km`], [/^([−\d.,]+) 公里\/秒$/, (m)=>`${m[1]} km/s`], [/^([−\d.,]+) 天文单位$/, (m)=>`${m[1]} AU`],
	[/^([−\d.,]+) 秒$/, (m)=>`${m[1]} s`], [/^([−\d.,]+) 分钟$/, (m)=>`${m[1]} min`], [/^([−\d.,]+) 小时$/, (m)=>many(m[1], 'hour')], [/^([−\d.,]+) 天$/, (m)=>many(m[1], 'day')], [/^([−\d.,]+) 年$/, (m)=>many(m[1], 'year')],
	[/^([−\d.]+)( – [−\d.]+)? 等$/, (m)=>`mag ${m[1]}${m[2] || ''}`], [/^每年 ([\d.]+)″$/, (m)=>`${m[1]}″ a year`],
];
const CJK = /[\u3400-\u9fff]/;

/** 中文 → 界面语言 */
export function say(text){
	const t = text === undefined || text === null ? '' : `${text}`;
	if(getLang() === 'zh' || !CJK.test(t)){ return t; }
	if(Object.prototype.hasOwnProperty.call(EN, t)){ return EN[t]; }
	for(let i = 0; i < PATTERNS.length; i += 1){ const m = t.match(PATTERNS[i][0]); if(m){ return PATTERNS[i][1](m); } }
	const id = idOf(t);
	return id ? bodyEnglish(id) : trTerm(t);
}
/** 桌面版的几处接口要一个语言代号 */
export const modeOf = ()=>(getLang() === 'zh' ? 'hans' : 'en');
export const known = (t)=>Object.prototype.hasOwnProperty.call(EN, t);
