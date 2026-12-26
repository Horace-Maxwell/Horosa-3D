// 三维场景画在画布上的名牌:英文界面下整串能完全换成英文的才换,否则原样(不出半中半英、不拆人名);
// 量宽与画字同一份字;换语言广播一次「请重画」(与简繁切换同一条事件,各画布宿主自己重画)
import { setLang } from '../questI18n';
import { sceneEnglish, installSceneLabelLang } from '../questCanvasLang';
import { SCRIPT_APPLIED_EVENT } from '../../utils/scriptMode';

describe('场景名牌换英文', ()=>{
	beforeEach(()=>setLang('en'));
	afterAll(()=>setLang('zh'));

	test('圈名 / 方位 / 点名 / 组合标签', ()=>{
		expect(sceneEnglish('天赤道')).toBe('Celestial equator');
		expect(sceneEnglish('卯酉圈')).toBe('Prime vertical');
		expect(sceneEnglish('东点')).toBe('East point');
		expect(sceneEnglish('西')).toBe('W');
		expect(sceneEnglish('东 · 升 ↑')).toBe('E · Rise ↑');
		expect(sceneEnglish('↓ 西 · 落')).toBe('↓ W · Set');
		expect(sceneEnglish('迫星相位点·赤经圈')).toBe('Promissor aspect point · Hour circle');
		expect(sceneEnglish('迫星·火星·120°')).toBe('Promissor · Mars · 120°');
		expect(sceneEnglish('应星·福点')).toBe('Significator · Fortune');   // 名牌用短写
		expect(sceneEnglish('世俗相位 120°(半弧比例)')).toBe('Mundane aspect 120° (semi-arc proportion)');
		expect(sceneEnglish('白羊座')).toBe('Aries');
		expect(sceneEnglish('5宫')).toBe('House 5');
		expect(sceneEnglish('尾火虎')).toBe('Wei Fire Tiger');
	});
	test('并进来的表:亮星专名、星体中文名', ()=>{
		expect(sceneEnglish('天狼')).toBe('Sirius');
		expect(sceneEnglish('参宿四')).toBe('Betelgeuse');
		expect(sceneEnglish('织女一')).toBe('Vega');
	});
	test('桌面版页面有英文的专名照它的写法;紧挨着的两个词不硬拼', ()=>{
		expect(sceneEnglish('天市垣')).toBe('Heavenly Market');
		expect(sceneEnglish('天顶')).toBe('Zenith');
		expect(sceneEnglish('天顶方向')).toBe('Zenith');
		expect(sceneEnglish('方位高度')).toBe('Azimuth & Altitude');
		expect(sceneEnglish('太阳高度')).toBe('Sun Altitude');
	});
	test('换不干净的原样:专名 / 人名不拆', ()=>{
		expect(sceneEnglish('南门二')).not.toBe('S门二');
		expect(sceneEnglish('张三')).toBe('张三');
		expect(sceneEnglish('某某亭')).toBe('某某亭');
		expect(sceneEnglish('Sun')).toBe('Sun');
		expect(sceneEnglish('12')).toBe('12');
	});
	test('挂到画布上:英文界面量宽与画字都换,中文界面原样;换语言广播一次重画', ()=>{
		const drawn = [];
		const measured = [];
		function Ctx(){}
		Ctx.prototype.fillText = function f(t){ drawn.push(t); };
		Ctx.prototype.strokeText = function s(t){ drawn.push(t); };
		Ctx.prototype.measureText = function m(t){ measured.push(t); return { width: `${t}`.length }; };
		const events = [];
		const win = {
			CanvasRenderingContext2D: Ctx,
			CustomEvent: function CE(type, init){ this.type = type; this.detail = init && init.detail; },
			dispatchEvent: (e)=>{ events.push(e); return true; },
		};
		expect(installSceneLabelLang(win)).toBe(true);
		expect(installSceneLabelLang(win)).toBe(false);   // 只挂一次
		const c = new Ctx();
		setLang('en');
		c.measureText('天赤道');
		c.fillText('天赤道', 0, 0);
		c.strokeText('张三', 0, 0);
		setLang('zh');
		c.fillText('天赤道', 0, 0);
		expect(measured).toEqual(['Celestial equator']);
		expect(drawn).toEqual(['Celestial equator', '张三', '天赤道']);
		expect(events.length).toBeGreaterThanOrEqual(1);
		expect(events[events.length - 1].type).toBe(SCRIPT_APPLIED_EVENT);
		expect(events[events.length - 1].detail).toEqual({ repaint: true });
	});
});

test('截短的串原样画(半个词不翻);装补丁时就把场景术语并进信息卡用的总表', ()=>{
	const { sceneEnglish } = require('../questCanvasLang');
	const { trTerm, setLang } = require('../questI18n');
	setLang('en');
	expect(sceneEnglish('金星…')).toBe('金星…');
	expect(sceneEnglish('金星')).toBe('Venus');
	expect(trTerm('天狼', true)).toBe('Sirius');
});

test('宿主登记的整串对照优先(主限法播放卡)', ()=>{
	const { sceneEnglish, registerSceneText } = require('../questCanvasLang');
	registerSceneText('逆向 Converse 0°47′ · 天右60° → 海', 'Converse 0°47′ · Uranus 60° dexter → Neptune');
	expect(sceneEnglish('逆向 Converse 0°47′ · 天右60° → 海')).toBe('Converse 0°47′ · Uranus 60° dexter → Neptune');
});

test('六个极点名都有英文', ()=>{
	['北天极', '南天极', '北黄极', '南黄极', '北银极', '南银极'].forEach((t)=>expect(sceneEnglish(t)).toMatch(/^(North|South) (celestial|ecliptic|galactic) pole$/));
});

// 桌面版的名牌会先整句译好再画;头显版要拿到原文,才换得上短写
test('主限天球的名牌画之前不先译:英文短写照用', ()=>{
	jest.isolateModules(()=>{
		const { PD_LABEL_INK } = require('../../components/astro3d/pdSphere/sceneConst');
		expect(PD_LABEL_INK).toHaveProperty('scope');
		const pane = require('fs').readFileSync(require('path').join(process.cwd(), 'src/quest/panes/PdSpherePane.js'), 'utf8');
		expect(pane).toMatch(/^PD_LABEL_INK\.scope = '';$/m);
	});
	const sprite = require('fs').readFileSync(require('path').join(process.cwd(), 'src/components/astro3d/labelSprite.js'), 'utf8');
	expect(sprite).toContain('opt.scope && !opt.fontFamily ? toDisplayScript(raw, opt.scope) : raw');
});
