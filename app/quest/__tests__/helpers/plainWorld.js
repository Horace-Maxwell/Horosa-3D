// 不画图的一台「简洁」3D 星盘:桌面版的 Astro3D 是真的(网格、名牌、相位线、恒星都由它自己搭),只是没有画布上下文;命盘是引擎真算出来的
// (1990-03-13 12:30 北京、同一刻的悉尼,各带全部星体与北斗、北极、二十八宿、恒星;half / big = 容许度乘 0.5、2.5 的那两份相位表)。
// 用它的测试文件要先把 three 换成真的(见 plainStyle.test.js)。
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import Astro3D from '../../../components/astro3d/Astro3D';
import { ChartOptKey, STYLE_PLAIN, defaultChartOpt } from '../../../components/astro3d/astro3dMain/sceneConst';
import { CHART_DEFAULTOPTS, DEFAULT_OBJECTS } from '../../../constants/AstroConst';
import { pen } from './ballWorld';

export const CHARTS = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'plainCharts.json.gz'))).toString('utf8'));
/** 同一刻、换了容许度的那一份 */
export const withOrbs = (which)=>({ ...CHARTS.north, params: CHARTS[which].params, aspects: { normalAsp: CHARTS[which].normalAsp } });

// 画布记得写过哪些字、用的什么颜色:名牌上写的对不对就看它
export function writtenPens(){
	const real = document.createElement.bind(document);
	return jest.spyOn(document, 'createElement').mockImplementation((tag, ...a)=>{
		const el = real(tag, ...a);
		if(tag === 'canvas'){ const g = pen(), fill = g.fillText; el.words = []; g.fillText = (s, ...x)=>{ el.words.push(`${s}@${g.fillStyle}`); return fill(s, ...x); }; el.getContext = ()=>g; }
		return el;
	});
}

export const setup = ({ chart = CHARTS.north, planets = DEFAULT_OBJECTS, display = CHART_DEFAULTOPTS, height = 700 } = {})=>({ width: 1000, height, chartId: 'plain-box', chartObj: chart, fields: {}, chartDisp: display.slice(), planetDisp: new Set(planets), keyPlanets: null });
/** 搭好一台;opt = 改过的显示设置 */
export function plainEngine(THREE, { opt = {}, ...o } = {}){
	localStorage.setItem(ChartOptKey, JSON.stringify({ ...defaultChartOpt(STYLE_PLAIN), ...opt }));
	if(!document.getElementById('plain-box')){ const box = document.createElement('div'); box.id = 'plain-box'; document.body.appendChild(box); }
	const a = new Astro3D(setup(o));
	a.wake = jest.fn();
	a.initScene(); a.initCamera();
	a.renderer = { domElement: document.createElement('canvas'), render: jest.fn(), dispose(){}, setSize(){} };
	a.orbits = { autoRotate: a.chartOpt['摄像机旋转'], update(){} };
	a.initLight(); a.initMesh(); a.applyBackground();
	return a;
}

// 一台引擎此刻画着什么:逐样抄成文字,两台对着比。先后次序不算(补上去的排在后头)
const n = (x)=>`${Math.round(x * 1e4) / 1e4 + 0}`;
const at = (v)=>[v.x, v.y, v.z].map(n).join();
const words = (o)=>(o.material && o.material.map && o.material.map.image && o.material.map.image.words ? o.material.map.image.words.join('/') : '');
const ink = (o)=>(o.material && o.material.color ? `${o.material.color.getHexString()}~${n(o.material.opacity)}` : '');
const shape = (o)=>{ const g = o.geometry && o.geometry.attributes, p = g && (g.instanceStart || g.position); return p ? `${p.count}:${n(Array.from((p.data || p).array).reduce((s, x, i)=>s + x * ((i % 7) + 1), 0))}` : ''; };
export function picture(a){
	const each = (g)=>{ const out = []; if(g){ g.updateMatrixWorld(true); g.traverse((o)=>{ if(o !== g && !o.userData.questFat && (o.isMesh || o.isLine || o.isSprite) && o.name !== 'quest-stars'){ let on = true; for(let p = o; p && p !== g.parent; p = p.parent){ on = on && p.visible; } out.push([o.type, o.name, at(o.getWorldPosition(new o.position.constructor())), o.isSprite ? at(o.scale) : '', words(o), ink(o), shape(o), on ? '' : '藏'].join('|')); } }); } return out.sort(); };
	const map = (m)=>Array.from(m.entries()).map(([id, g])=>[id, each(g), g.visible]).sort((p, q)=>(p[0] < q[0] ? -1 : 1));
	return {
		planets: map(a.planetMap), near: map(a.planetEarthMap), aspects: a.aspectGroup.children.map((g)=>`${(g.userData.pair || []).slice().sort().join('-')} ${each(g).join(' ')}`).sort(),
		axes: each(a.axesGroup), wheel: each(a.wheelGroup), houses: each(a.houseGroup), real: each(a.realGroup), horizon: each(a.horizonGroup), earth: each(a.earthGroup), grid: a.skyGroup.children.filter((o)=>o.name === 'lonTicksMerged').map((o)=>`${ink(o)} ${shape(o)}`),
		stars: a.starGroups().map((g)=>[g.visible, ...each(g)]), handle: [a.doubingGroup.visible, ...each(a.doubingGroup).map((x)=>x.replace(/\|[^|]*\|[^|]*$/, ''))], frame: a.frame.quaternion.toArray().map(n).join(), back: a.chartOpt['星盘背景'],
	};
}
