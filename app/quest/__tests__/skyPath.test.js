// 行星走过的路:一段段顺逆怎么切、月份与转向的名牌怎么写、画在天上、时刻挪远了重画、收起就清干净。
import { setLang } from '../questI18n';
import { fromSpherical } from '../../components/planetarium/sky/vec';
import { createSkyPath, dayText, markText, pathRuns, placeNames, sepDeg, PATH_BODIES, PATH_TAGS } from '../xr/skyPath';
import { smallSky } from './helpers/smallSky';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

afterEach(()=>setLang('zh'));

// 一段顺、逆、顺的假路:赤经来回走,每两天一格
function track(body, jd){
	const rows = [];
	for(let i = -20; i <= 20; i += 1){ rows.push([jd + i * 2, 100 + i + (Math.abs(i) < 6 ? -2 * i : 0), 20 + i / 10, Math.abs(i) < 6 ? 1 : 0]); }
	return {
		body, jd, half: 40, rows,
		marks: [
			{ jd: jd - 12, kind: 'retrograde', ra: 106, decl: 19.4, date: '2027-01-10' },
			{ jd: jd - 3, kind: 'month', ra: 101, decl: 19.8, date: '2027-02-01' },
			{ jd: jd + 12, kind: 'direct', ra: 94, decl: 20.6, date: '2027-04-01' },
		],
	};
}
function setup(){
	const sky = smallSky();
	const base = sky.scn;
	const now = { get jd(){ return sky.scn.jd; }, set jd(v){ sky.scn = { ...sky.scn, jd: v }; } };
	now.jd = 2461440;
	const asked = [];
	const waiting = [];
	const ask = (p)=>{ asked.push(p); return new Promise((ok, bad)=>waiting.push({ ok: ()=>ok(track(p.body, p.jd)), bad })); };
	const changes = { n: 0 };
	const sp = createSkyPath(sky, { zone: ()=>'+08:00', ask, onChange: ()=>{ changes.n += 1; } });
	const frame = (dt = 0.02)=>sp.tick(dt);
	const settle = ()=>new Promise((r)=>setTimeout(r, 0));
	const lines = ()=>sky.mine()[0];
	return { sky, sp, frame, settle, asked, waiting, now, changes, lines, base };
}

test('一格格的位置切成同向的几段:相邻两段共用转向那一点,线不断', ()=>{
	const runs = pathRuns(track('Mars', 0).rows);
	expect(runs.map((r)=>r.retro)).toEqual([0, 1, 0]);
	expect(runs[0].rows[runs[0].rows.length - 1]).toBe(runs[1].rows[0]);
	expect(runs[1].rows[runs[1].rows.length - 1]).toBe(runs[2].rows[0]);
	// 开头那一格就是转向:单独一格不成段
	expect(pathRuns([[0, 1, 1, 0], [1, 2, 1, 1], [2, 1, 1, 1]]).map((r)=>r.rows.length)).toEqual([2, 2]);
	expect(pathRuns([[0, 1, 1, 0]])).toEqual([]);
});

test('名牌:月初写月份(一月带年),转向写日期;中英文', ()=>{
	const m = (kind, date)=>markText({ kind, date });
	expect([m('month', '2027-02-01'), m('month', '2027-01-01'), m('retrograde', '2027-01-10'), m('direct', '-0044-04-01')]).toEqual(['2月', '2027年1月', '1月10日 转逆行', '4月1日 转顺行']);
	expect([m('month', '-0043-01-01'), m('month', '0000-01-01'), m('month', '0008-01-01')]).toEqual(['前44年1月', '前1年1月', '8年1月']);
	setLang('en');
	expect([m('month', '2027-02-01'), m('month', '2027-01-01'), m('retrograde', '2027-01-10'), dayText('2027-12-31')]).toEqual(['Feb', 'Jan 2027', 'Jan 10 · retrograde', 'Dec 31']);
});

test('名牌错开:转向的日期都写,互不压着;圈里写不下的月份只留点', ()=>{
	// 海王星那样只有三度宽的圈:两次转向 + 十二个月份
	const months = Array.from({ length: 12 }, (_, i)=>({ kind: 'month', ra: 2 + 1.5 * Math.cos(i), decl: -0.5 + 0.6 * Math.cos(i) }));
	const tight = [...months, { kind: 'retrograde', ra: 3.5, decl: 0.1 }, { kind: 'direct', ra: 0.5, decl: -1.1 }];
	const at = placeNames(tight);
	expect(at[12] && at[13]).toBeTruthy();
	const put = at.filter(Boolean);
	for(let i = 0; i < put.length; i += 1){ for(let j = i + 1; j < put.length; j += 1){ expect(sepDeg(put[i], put[j])).toBeGreaterThanOrEqual(put[i].half + put[j].half); } }
	expect(put.length).toBeLessThan(14);
	// 走得快的一段(一个月十五度):每个月份都写得下
	expect(placeNames(Array.from({ length: 8 }, (_, i)=>({ kind: 'month', ra: 100 + i * 15, decl: 10 }))).every(Boolean)).toBe(true);
	// 行星正好在转向点边上:日期让开它和它的名字
	const self = { ra: 100.5, decl: 9.5, half: 1.3 };
	const [turn] = placeNames([{ kind: 'retrograde', ra: 100, decl: 10 }], [self]);
	expect(sepDeg(turn, self)).toBeGreaterThanOrEqual(turn.half + self.half);
	// 两次转向贴在一起、哪儿都放不下时也照写
	expect(placeNames(Array.from({ length: 9 }, ()=>({ kind: 'direct', ra: 10, decl: 0 }))).every(Boolean)).toBe(true);
});

test('画:线与点各一次画完,逆行另一种颜色,每个标记一个点,放得下的写名牌;路穿过行星此刻的位置', async ()=>{
	const s = setup();
	expect(s.sp.toggle('Mars')).toBe('Mars');
	s.frame();
	expect(s.asked).toEqual([{ body: 'Mars', jd: 2461440, zone: '+08:00' }]);
	s.frame();
	expect(s.asked.length).toBe(1);     // 等着的时候不重复问
	expect(s.sky.mine().length).toBe(0);
	s.waiting[0].ok();
	await s.settle();
	s.frame();
	expect(s.sp.drawn).toBe(true);
	expect(s.sky.drawing().length).toBe(2);
	const g = s.lines().geometry;
	const inks = new Set();
	for(let i = 0; i < g.instanceCount; i += 1){ if(g.attributes.a_look.getX(i) > 1.1){ inks.add(Array.from(g.attributes.a_ink.array.slice(i * 4, i * 4 + 3)).join()); } }
	expect(inks.size).toBe(2);
	// 每一格位置都在线上:头一段的头 = 第一格,方向是 J2000 单位向量
	const rows = track('Mars', 2461440).rows;
	fromSpherical(rows[0][1], rows[0][2]).forEach((x, k)=>expect(g.attributes.a_a.array[k]).toBeCloseTo(x, 6));
	expect(s.sky.mine()[1].geometry.instanceCount).toBe(3);
	expect(s.sp.next(2461440)).toBe('4月1日 转顺行');
	const at = rows[20];
	s.sky.scn = { ...s.sky.scn, bodies: { ...s.sky.scn.bodies, Mars: { ...s.sky.scn.bodies.Mars, seen: s.sky.seenOfJ2000(fromSpherical(at[1], at[2])) } } };
	expect(s.sp.check()).toMatchObject({ body: 'Mars', drawn: true, marks: 3, names: 3 });
	expect(s.sp.check().gap).toBeLessThan(0.01);
	s.sky.blocked = false;
	s.sp.repaint();
	expect(s.sky.tagged[PATH_TAGS].map((x)=>x.text).sort()).toEqual(['1月10日 转逆行', '2月', '4月1日 转顺行']);
});

test('不每帧重传:天在转、播放着,只有流光的钟在走', async ()=>{
	const s = setup();
	s.sp.toggle('Mars');
	s.frame(); s.waiting[0].ok(); await s.settle(); s.frame();
	const { a_a, a_ink } = s.lines().geometry.attributes;
	const flow = s.lines().material.uniforms.u_flow.value;
	const was = [a_a.version, a_ink.version];
	const at = flow.x;
	for(let k = 0; k < 50; k += 1){ s.now.jd += 0.01; s.frame(); }
	expect([a_a.version, a_ink.version]).toEqual(was);
	expect(flow.x).not.toBe(at);
});

test('走进星空时路跟着淡出去,回来再淡入', async ()=>{
	const s = setup();
	s.sp.toggle('Mars');
	s.frame(); s.waiting[0].ok(); await s.settle(); s.frame();
	const fade = ()=>s.lines().material.uniforms.u_fade.value;
	expect(fade()).toBe(1);
	s.sky.deep = { active: true, amount: 0.05, now: 0 }; s.frame();
	expect(fade()).toBeCloseTo(0.6, 6);
	s.sky.deep.amount = 1; s.frame();
	expect(s.sky.drawing().length).toBe(0);
	s.sky.deep = { active: true, amount: 0, now: 50000 }; s.frame();      // 只拨了年代:行星不在那儿
	expect(s.sky.drawing().length).toBe(0);
	s.sky.deep.active = false; s.frame();
	expect(fade()).toBe(1);
	expect(s.sky.drawing().length).toBe(2);
});

test('名字叫地面挡住就先不写;地面变透明、转到地平线上再写', async ()=>{
	const s = setup();
	s.sp.toggle('Mars');
	s.frame(); s.waiting[0].ok(); await s.settle(); s.frame();
	s.sky.hidden = ()=>true;
	for(let k = 0; k < 40; k += 1){ s.frame(); }
	expect(s.sky.tagged[PATH_TAGS]).toBeUndefined();
	expect(s.sp.check()).toMatchObject({ names: 3, shown: 0 });
	s.sky.hidden = ()=>false;
	for(let k = 0; k < 40; k += 1){ s.frame(); }
	expect(s.sky.tagged[PATH_TAGS].length).toBe(3);
});

test('时刻挪出中间一半:以新时刻重算重画,只留一份', async ()=>{
	const s = setup();
	s.sp.toggle('Mars');
	s.frame(); s.waiting[0].ok(); await s.settle(); s.frame();
	const n = s.lines().geometry.instanceCount;
	s.now.jd += 19;
	s.frame();
	expect(s.asked.length).toBe(1);
	s.now.jd += 2;
	s.frame();
	expect(s.asked.length).toBe(2);
	expect(s.sp.drawn).toBe(true);        // 新的没到之前旧的照样在
	s.waiting[1].ok(); await s.settle(); s.frame();
	expect(s.sky.mine().length).toBe(2);
	expect(s.lines().geometry.instanceCount).toBe(n);
});

test('再点一次收起:线、点、名牌都不留;换一颗只留新的;晚到的旧回话不算', async ()=>{
	const s = setup();
	s.sp.toggle('Mars');
	s.frame();
	s.sp.toggle('Jupiter');
	s.frame();
	s.waiting[0].ok();
	await s.settle();
	s.frame();
	expect(s.sp.drawn).toBe(false);
	s.waiting[1].ok(); await s.settle(); s.frame();
	expect(s.sp.check().body).toBe('Jupiter');
	expect(s.sp.toggle('Jupiter')).toBe(null);
	expect(s.sky.drawing().length).toBe(0);
	expect(s.sky.tagged).toEqual({});
	s.sp.dispose();
	expect(s.sky.mine().length).toBe(0);
});

test('没算出来:说一声,不每帧重问;再点两次重来。不在单子上的不画', async ()=>{
	const s = setup();
	expect(PATH_BODIES).not.toContain('Sun');
	expect(s.sp.toggle('Sun')).toBe(null);
	s.sp.toggle('Mars');
	s.frame(); s.waiting[0].bad(new Error('x')); await s.settle(); s.frame(); s.frame();
	expect(s.sp.failed).toBe(true);
	expect(s.asked.length).toBe(1);
	s.sp.toggle('Mars'); s.sp.toggle('Mars'); s.frame();
	expect(s.sp.failed).toBe(false);
	expect(s.asked.length).toBe(2);
	s.sp.dispose();
	s.frame();
	expect(s.asked.length).toBe(2);
});
