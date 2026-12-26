// 画在贴图上的字用哪几种字体。头显上没有苹果那几种,名字全落空就到 sans-serif —— 那是汉字字体,它的西文撇号、省略号、引号
// 都占一个汉字宽(can’ t),也只有一档粗细,粗字是硬描出来的。英文界面先走 system-ui(头显自带的西文字体,有真的粗体);
// 里面夹着的汉字仍会落到后面那一种。中文界面照旧:中文的引号、省略号本来就该是全宽。
import { getLang } from '../questI18n';

// 桌面版带的补字字体(HorosaRareCJK)里也有一套西文:西文字体要排在它前头
const RARE = '"HorosaRareCJK"';
export const uiFont = (names)=>{
	const list = names.split(', '), rare = list.includes(RARE), own = list.filter((n)=>n !== RARE);
	return { toString: ()=>[...own, ...(getLang() === 'en' ? ['system-ui'] : []), ...(rare ? [RARE] : []), 'sans-serif'].join(', ') };
};
