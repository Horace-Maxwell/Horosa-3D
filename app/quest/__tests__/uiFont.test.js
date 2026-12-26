// 头显上英文界面的字不能落到汉字字体(撇号、省略号会占一个汉字宽);中文界面照旧
import { getLang, setLang } from '../questI18n';
import { uiFont } from '../xr/uiFont';

test('英文先走头显自带的西文字体,中文不走;换语言当场跟着变', ()=>{
	const was = getLang(), F = uiFont('"PingFang SC"');
	setLang('en'); expect(`600 30px ${F}`).toBe('600 30px "PingFang SC", system-ui, sans-serif');
	setLang('zh'); expect(`600 30px ${F}`).toBe('600 30px "PingFang SC", sans-serif');
	const R = uiFont('"PingFang SC", "HorosaRareCJK"');      // 补字字体也带着西文:要排在它前头
	setLang('en'); expect(`${R}`).toBe('"PingFang SC", system-ui, "HorosaRareCJK", sans-serif');
	setLang('zh'); expect(`${R}`).toBe('"PingFang SC", "HorosaRareCJK", sans-serif');
	setLang(was);
});
test('画在贴图上的字都走这一处,没有自己写死 sans-serif 的', ()=>{
	const fs = require('fs'), path = require('path'), left = [];
	const walk = (d)=>fs.readdirSync(d, { withFileTypes: true }).forEach((e)=>{ const p = path.join(d, e.name); if(e.isDirectory()){ walk(p); }else if(/\.js$/.test(e.name) && e.name !== 'uiFont.js' && /['"`][^'`]*sans-serif/.test(fs.readFileSync(p, 'utf8'))){ left.push(e.name); } });
	walk(path.join(__dirname, '../xr')); expect(left).toEqual([]);
});
