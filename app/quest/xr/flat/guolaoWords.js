// 七政四余盘上与卡片上的字:中文照古法的单字,英文界面换成能认的写法。
// 桌面版的英文界面里盘面仍留汉字(只译宫名);头显里看盘的人够不着悬停提示,盘上就得认得出:
// 曜用占星符号、宿 / 支 / 神煞用拼音、十二宫用桌面版的英文宫名。
import * as AstroConst from '../../../constants/AstroConst';
import { AstroMsg } from '../../../constants/AstroText';
import { HOUSE_BRANCH, PLANET_DEFS } from '../../../components/guolao/moiraWheel/constants';
import { L, getLang } from '../../questI18n';

export const GLYPHS = 'ywastrochart';
const NORTH = AstroConst.NORTH_NODE, SOUTH = AstroConst.SOUTH_NODE;
// 桌面版的七政盘上 NORTH_NODE 这个标识就是「罗」、SOUTH_NODE 就是「计」。缺省口径「北计南罗」= 计在升交点、罗在降交点,
// 所以盘上的标识与天文上的(引擎给的、天上那颗的)正好对调。这一个函数两个方向都用
export const otherNode = (id)=>({ [NORTH]: SOUTH, [SOUTH]: NORTH }[id] || id);

const OF = PLANET_DEFS.reduce((m, d)=>{ m[d.label] = d.id; return m; }, {});
/** 盘上一个字是哪颗曜(天文上的标识) */
export const bodyOfChar = (ch)=>(OF[ch] ? otherNode(OF[ch]) : null);
/** 盘上的曜怎么写:中文 = 那个字;英文 = 占星符号,升、顶写 Asc、MC */
export function starMark(ch){
	const id = bodyOfChar(ch), angle = { [AstroConst.ASC]: 'Asc', [AstroConst.MC]: 'MC' }[id];
	return getLang() === 'zh' || !id ? { text: ch } : angle ? { text: angle, small: true } : { text: AstroMsg[id], glyph: true };
}

// 天文标识 → 全名
const NAMES = {
	Sun: ['太阳', 'Sun'], Moon: ['月亮', 'Moon'], Mercury: ['水星', 'Mercury'], Venus: ['金星', 'Venus'], Mars: ['火星', 'Mars'], Jupiter: ['木星', 'Jupiter'], Saturn: ['土星', 'Saturn'],
	Uranus: ['天王星', 'Uranus'], Neptune: ['海王星', 'Neptune'], Pluto: ['冥王星', 'Pluto'],
	[NORTH]: ['计都', 'Ji Du'], [SOUTH]: ['罗睺', 'Luo Hou'], [AstroConst.PURPLE_CLOUDS]: ['紫炁', 'Zi Qi'], [AstroConst.DARKMOON]: ['月孛', 'Yue Bei'],
	[AstroConst.ASC]: ['上升点', 'Ascendant'], [AstroConst.MC]: ['天顶', 'Midheaven'],
};
export const starName = (id)=>(NAMES[id] ? L(...NAMES[id]) : `${id}`);
// 四余在天上看不见,说一句它是哪一点
const POINTS = {
	[NORTH]: ['月亮的升交点', 'Moon’s ascending node'], [SOUTH]: ['月亮的降交点', 'Moon’s descending node'],
	[AstroConst.DARKMOON]: ['月亮的远地点', 'Moon’s farthest point'], [AstroConst.PURPLE_CLOUDS]: ['推算的虚点，约 28 年一周', 'A reckoned point, about 28 years a round'],
};
export const pointOf = (id)=>(POINTS[id] ? L(...POINTS[id]) : '');

const HOUSES_EN = ['Life', 'Wealth', 'Siblings', 'Property', 'Children', 'Servants', 'Spouse', 'Health', 'Travel', 'Career', 'Fortune', 'Appearance'];
/** 第几宫(0 = 命宫)→ 名字 */
export const houseName = (k)=>L(HOUSE_BRANCH[k], HOUSES_EN[k]);

const BRANCHES = { 子: 'Zi', 丑: 'Chou', 寅: 'Yin', 卯: 'Mao', 辰: 'Chen', 巳: 'Si', 午: 'Wu', 未: 'Wei', 申: 'Shen', 酉: 'You', 戌: 'Xu', 亥: 'Hai' };
const STEMS = { 甲: 'Jia', 乙: 'Yi', 丙: 'Bing', 丁: 'Ding', 戊: 'Wu', 己: 'Ji', 庚: 'Geng', 辛: 'Xin', 壬: 'Ren', 癸: 'Gui' };
// 地支宫按星座次序:白羊 = 戌,倒着数
export const SIGN_BRANCH = ['戌', '酉', '申', '未', '午', '巳', '辰', '卯', '寅', '丑', '子', '亥'];
const AREAS = ['降娄', '大梁', '实沈', '鹑首', '鹑火', '鹑尾', '寿星', '大火', '析木', '星纪', '玄枵', '娵訾'];
export const branchName = (ch)=>(getLang() === 'zh' ? ch : BRANCHES[ch] || ch);
export const branchPlace = (sign)=>L(`${SIGN_BRANCH[sign]}宫 · ${AREAS[sign]}`, BRANCHES[SIGN_BRANCH[sign]]);
export const pillarName = (gz)=>(getLang() === 'zh' ? `${gz}` : `${STEMS[gz[0]] || ''} ${BRANCHES[gz[1]] || ''}`.trim());

const SIGNS = [['白羊', 'Aries'], ['金牛', 'Taurus'], ['双子', 'Gemini'], ['巨蟹', 'Cancer'], ['狮子', 'Leo'], ['处女', 'Virgo'], ['天秤', 'Libra'], ['天蝎', 'Scorpio'], ['射手', 'Sagittarius'], ['摩羯', 'Capricorn'], ['水瓶', 'Aquarius'], ['双鱼', 'Pisces']];
export const signName = (k)=>L(...SIGNS[k]);

// 二十八宿在盘上的短写(卡片里用 questI18n 的 mansionName,带译名)
const MANSIONS = { 角: 'Jiao', 亢: 'Kang', 氐: 'Di', 房: 'Fang', 心: 'Xin', 尾: 'Wei', 箕: 'Ji', 斗: 'Dou', 牛: 'Niu', 女: 'Nü', 虚: 'Xu', 危: 'Wei', 室: 'Shi', 壁: 'Bi', 奎: 'Kui', 娄: 'Lou', 胃: 'Wei', 昴: 'Mao', 毕: 'Bi', 觜: 'Zi', 参: 'Shen', 井: 'Jing', 鬼: 'Gui', 柳: 'Liu', 星: 'Xing', 张: 'Zhang', 翼: 'Yi', 轸: 'Zhen' };
export const mansionMark = (ch)=>(getLang() === 'zh' ? ch : MANSIONS[ch] || ch);

// 规则给的庙旺(QizhengMoiraRuleService 的 dignity:按入庙、升殿、失垣、落陷四张主星表判)。「平」不写
const DIGNITY = { 入垣: ['入垣', 'Domicile'], 升殿: ['升殿', 'Exaltation'], 失垣: ['失垣', 'Detriment'], 落陷: ['落陷', 'Fall'] };
export const dignityName = (d)=>(DIGNITY[d] ? L(...DIGNITY[d]) : '');

// 神煞与十二长生的拼音(名目取自规则数据 moira_s.prop 的全部条目)
export const GODS_EN = {
	紫微: 'Zi Wei', 六害: 'Liu Hai', 天厄: 'Tian E', 玉贵: 'Yu Gui', 暴败: 'Bao Bai', 龙德: 'Long De', 地解: 'Di Jie', 天杀: 'Tian Sha', 大耗: 'Da Hao', 岁殿: 'Sui Dian', 卦气: 'Gua Qi', 擎天: 'Qing Tian',
	天哭: 'Tian Ku', 阑干: 'Lan Gan', 福贵: 'Fu Gui', 官贵: 'Guan Gui', 岁破: 'Sui Po', 月空: 'Yue Kong', 灾杀: 'Zai Sha', 囚狱: 'Qiu Yu', 劫杀: 'Jie Sha', 的杀: 'Di Sha', 死符: 'Si Fu', 小耗: 'Xiao Hao',
	学堂: 'Xue Tang', 月德: 'Yue De', 破碎: 'Po Sui', 黄幡: 'Huang Fan', 华盖: 'Hua Gai', 年符: 'Nian Fu', 国印: 'Guo Yin', 空亡: 'Kong Wang', 月廉: 'Yue Lian', 披头: 'Pi Tou', 天耗: 'Tian Hao', 流霞: 'Liu Xia',
	五鬼: 'Wu Gui', 官符: 'Guan Fu', 飞符: 'Fei Fu', 三台: 'San Tai', 唐符: 'Tang Fu', 三刑: 'San Xing', 勾神: 'Gou Shen', 贯索: 'Guan Suo', 红鸾: 'Hong Luan', 飞刃: 'Fei Ren', 太阴: 'Tai Yin', 卒暴: 'Cu Bao',
	天厨: 'Tian Chu', 孤辰: 'Gu Chen', 注受: 'Zhu Shou', 地雌: 'Di Ci', 月符: 'Yue Fu', 驿马: 'Yi Ma', 丧门: 'Sang Men', 地丧: 'Di Sang', 天贵: 'Tian Gui', 天空: 'Tian Kong', 地耗: 'Di Hao', 太阳: 'Tai Yang',
	晦气: 'Hui Qi', 岁合: 'Sui He', 玉堂: 'Yu Tang', 板鞍: 'Ban An', 阴杀: 'Yin Sha', 月杀: 'Yue Sha', 伏尸: 'Fu Shi', 剑锋: 'Jian Feng', 游奕: 'You Yi', 岁驾: 'Sui Jia', 太岁: 'Tai Sui', 将星: 'Jiang Xing',
	文昌: 'Wen Chang', 蓦越: 'Mo Yue', 病符: 'Bing Fu', 亡神: 'Wang Shen', 斗杓: 'Dou Biao', 孤虚: 'Gu Xu', 豹尾: 'Bao Wei', 天狗: 'Tian Gou', 寡宿: 'Gua Su', 血刃: 'Xue Ren', 浮沉: 'Fu Chen', 解神: 'Jie Shen',
	红艳: 'Hong Yan', 吊客: 'Diao Ke', 天解: 'Tian Jie', 八座: 'Ba Zuo', 吞陷: 'Tun Xian', 咸池: 'Xian Chi', 天喜: 'Tian Xi', 卷舌: 'Juan She', 绞杀: 'Jiao Sha', 天德: 'Tian De', 阳刃: 'Yang Ren', 福星: 'Fu Xing',
	福德: 'Fu De', 披麻: 'Pi Ma', 桃花: 'Tao Hua', 年杀: 'Nian Sha', 禄勋: 'Lu Xun', 飞廉: 'Fei Lian', 大杀: 'Da Sha', 天雄: 'Tian Xiong', 白虎: 'Bai Hu', 地杀: 'Di Sha', 指背: 'Zhi Bei', 阴刃: 'Yin Ren',
	长生: 'Chang Sheng', 养: 'Yang', 胎: 'Tai', 绝: 'Jue', 墓: 'Mu', 死: 'Si', 病: 'Bing', 衰: 'Shuai', 帝旺: 'Di Wang', 临官: 'Lin Guan', 冠带: 'Guan Dai', 沐浴: 'Mu Yu',
};
export const godName = (n)=>(getLang() === 'zh' ? n : GODS_EN[n] || n);
