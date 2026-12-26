// 天文馆名牌大小(面板「显示」→「字与刻度」页「名牌」一行):四档、存本机、登记过存储键;面板只在有这一行时出
import { LABEL_SIZES, LABEL_SIZE_KEY, LABEL_SIZE_DEFAULT, readLabelSize, writeLabelSize, labelItems } from '../xr/labelPref';
import { STORAGE_KEY_REGISTRY } from '../../utils/storageKeyRegistry';
import { layoutPanel } from '../xr/xrPanel';
import { setLang } from '../questI18n';

beforeEach(()=>{ window.localStorage.clear(); setLang('zh'); });

test('四档、由小到大;缺省「大」;存本机、读回;坏值回缺省', ()=>{
	expect(LABEL_SIZES.map((x)=>x.key)).toEqual(['m', 'l', 'xl', 'xxl']);
	LABEL_SIZES.reduce((a, x)=>{ expect(x.deg).toBeGreaterThan(a); return x.deg; }, 0);
	expect(readLabelSize()).toBe(LABEL_SIZE_DEFAULT);
	expect(LABEL_SIZE_DEFAULT).toBe('l');
	writeLabelSize('xxl');
	expect(readLabelSize()).toBe('xxl');
	writeLabelSize('bogus');
	expect(readLabelSize()).toBe('xxl');
	window.localStorage.setItem(LABEL_SIZE_KEY, 'bogus');
	expect(readLabelSize()).toBe(LABEL_SIZE_DEFAULT);
	expect(STORAGE_KEY_REGISTRY.some((e)=>e.key === LABEL_SIZE_KEY && e.kind === 'device-local')).toBe(true);
});

test('面板「字与刻度」页有一行「名牌」(只在引擎给了这一行时)', ()=>{
	const view = [{ id: 'view:ground', label: '站在地面', active: true }];
	const lay = layoutPanel({ module: 'planetarium', tab: 'text', view, labels: labelItems('xl') });
	const ids = lay.buttons.map((b)=>b.id);
	expect(ids).toEqual(expect.arrayContaining(['label:m', 'label:l', 'label:xl', 'label:xxl']));
	expect(lay.buttons.find((b)=>b.id === 'label:xl').active).toBe(true);
	expect(lay.labels.map((l)=>l.text)).toContain('名牌大小');
	const none = layoutPanel({ module: 'planetarium', tab: 'text', view });
	expect(none.buttons.some((b)=>b.id.startsWith('label:'))).toBe(false);
});
