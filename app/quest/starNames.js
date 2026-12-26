// 亮星的名字:天文馆自带二十八颗(天狼、织女、北斗……),别的亮星指着只看得到星表编号「HR 5459」。这里补到全天亮于 2.5 等的,
// 再加一批有名的双星、变星与古书里的星。星表编号(HR)→ 中国传统星名、国际天文学联合会定名;没有定名的写拜耳编号。
// 英文名逐颗对过 IAU Catalog of Star Names,中文名对过中国传统星名表;编号逐颗按坐标对过星官数据(starNames.test.js 只核对星官在、颗数够)。
// 并进天文馆自己的那张表(名牌、搜索、信息卡都读它);它已有的不动。
import { STAR_PROPER_NAMES } from '../components/planetarium/planetariumStarNames';

export const MORE_STAR_NAMES = {
	5459: ['南门二', 'Rigil Kentaurus'], 5267: ['马腹一', 'Hadar'], 4853: ['十字架三', 'Mimosa'], 4730: ['十字架二', 'Acrux'], 4763: ['十字架一', 'Gacrux'],
	2618: ['弧矢七', 'Adhara'], 2693: ['弧矢一', 'Wezen'], 2827: ['弧矢二', 'Aludra'], 3165: ['弧矢增二十二', 'Naos'], 2294: ['军市一', 'Mirzam'],
	6527: ['尾宿八', 'Shaula'], 6553: ['尾宿五', 'Sargas'], 6241: ['尾宿二', 'Larawag'], 6580: ['尾宿七', 'κ Sco'], 5953: ['房宿三', 'Dschubba'],
	1791: ['五车五', 'Elnath'], 2088: ['五车三', 'Menkalinan'], 1017: ['天船三', 'Mirfak'], 2421: ['井宿三', 'Alhena'],
	1903: ['参宿二', 'Alnilam'], 1948: ['参宿一', 'Alnitak'], 1852: ['参宿三', 'Mintaka'], 2004: ['参宿六', 'Saiph'], 1865: ['厕一', 'Arneb'], 1666: ['玉井三', 'Cursa'], 1231: ['天苑一', 'Zaurak'],
	3685: ['南船五', 'Miaplacidus'], 3307: ['海石一', 'Avior'], 3699: ['海石二', 'Aspidiske'],
	3207: ['天社一', 'γ Vel'], 3485: ['天社三', 'Alsephina'], 3734: ['天社五', 'Markeb'], 3634: ['天记', 'Suhail'],
	8425: ['鹤一', 'Alnair'], 8636: ['鹤二', 'Tiaki'], 6217: ['三角形三', 'Atria'], 7790: ['孔雀十一', 'Peacock'], 99: ['火鸟六', 'Ankaa'],
	6879: ['箕宿三', 'Kaus Australis'], 7121: ['斗宿四', 'Nunki'], 3748: ['星宿一', 'Alphard'],
	617: ['娄宿三', 'Hamal'], 553: ['娄宿一', 'Sheratan'], 188: ['土司空', 'Diphda'], 911: ['天囷一', 'Menkar'], 681: ['蒭藁增二', 'Mira'],
	15: ['壁宿二', 'Alpheratz'], 39: ['壁宿一', 'Algenib'], 337: ['奎宿九', 'Mirach'], 603: ['天大将军一', 'Almach'],
	168: ['王良四', 'Schedar'], 21: ['王良一', 'Caph'], 264: ['策', 'γ Cas'], 403: ['阁道三', 'Ruchbah'],
	5288: ['库楼三', 'Menkent'], 4819: ['库楼七', 'γ Cen'], 5440: ['库楼二', 'η Cen'], 5132: ['南门一', 'ε Cen'], 5469: ['骑官十', 'α Lup'],
	5563: ['北极二', 'Kochab'], 5735: ['北极一', 'Pherkad'], 5291: ['右枢', 'Thuban'], 6705: ['天棓四', 'Eltanin'], 8974: ['少卫增八', 'Errai'], 8162: ['天钩五', 'Alderamin'],
	6556: ['候', 'Rasalhague'], 6378: ['宋', 'Sabik'], 5854: ['蜀', 'Unukalhai'], 6148: ['河中', 'Kornephoros'], 6406: ['帝座', 'Rasalgethi'], 5793: ['贯索四', 'Alphecca'],
	4534: ['五帝座一', 'Denebola'], 4357: ['西上相', 'Zosma'], 4057: ['轩辕十二', 'Algieba'], 4932: ['东次将', 'Vindemiatrix'], 4825: ['东上相', 'Porrima'], 4662: ['轸宿一', 'Gienah'],
	5506: ['梗河一', 'Izar'], 5235: ['右摄提一', 'Muphrid'], 4915: ['常陈一', 'Cor Caroli'], 5685: ['氐宿四', 'Zubeneschamali'], 5531: ['氐宿一', 'Zubenelgenubi'],
	7796: ['天津一', 'Sadr'], 7949: ['天津九', 'Aljanah'], 7417: ['辇道增七', 'Albireo'], 7525: ['河鼓三', 'Tarazed'], 7602: ['河鼓一', 'Alshain'], 7106: ['渐台二', 'Sheliak'], 7178: ['渐台三', 'Sulafat'],
	8308: ['危宿三', 'Enif'], 8414: ['危宿一', 'Sadalmelik'], 8232: ['虚宿一', 'Sadalsuud'], 8322: ['垒壁阵四', 'Deneb Algedi'], 8775: ['室宿二', 'Scheat'], 8781: ['室宿一', 'Markab'],
	1165: ['昴宿六', 'Alcyone'],
};
Object.keys(MORE_STAR_NAMES).forEach((hr)=>{
	if(!STAR_PROPER_NAMES[hr]){ STAR_PROPER_NAMES[hr] = { zh: MORE_STAR_NAMES[hr][0], proper: MORE_STAR_NAMES[hr][1] }; }
});
export { STAR_PROPER_NAMES };
