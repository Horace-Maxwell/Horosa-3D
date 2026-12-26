// 界面简繁 · 头显版护栏(与主仓 utils/__tests__/scriptModeCanvasHosts.test.js 同一条规矩,只扫头显版自己的文件):
// canvas 上画的字是绘制那一刻定下的,切换简繁后不重画就停在旧写法。
// 凡在 canvas 上画字的头显版文件:自己经 watchChartScript 订阅重画,或在下表登记宿主 —— 宿主必须订阅并调用重画入口。
const fs = require('fs');
const path = require('path');

const QUEST = path.resolve(__dirname, '..');
const CANVAS_TEXT_RE = /\.(fillText|strokeText)\s*\(|echarts\.init\s*\(/;
const SUBSCRIBE_RE = /\bwatchChartScript\s*\(/;

// 画字的库文件 → [宿主文件, 宿主订阅里必须做的重画动作]
const LIBS = {
	'xr/xrPanel.js': [['xr/threeXR.js', /ctl\.dirty\.panel = true/]],
	// 全息名牌 / 信息卡:宿主订阅后让查看状态机按新写法重拼(名牌、卡片随之重画)
	'xr/holo.js': [['xr/threeXR.js', /ins\.relabel\(\)/]],
	// 天上的名牌、浑天仪的字、主限天球的「正在播」:会话订阅后叫各自的 repaintLabels(它们自己逐帧比语言,这里再催一次)
	'xr/sky/SkyLabels.js': [['xr/threeXR.js', /target\.repaintLabels\(\)/]],
	'xr/skyball/letters.js': [['xr/threeXR.js', /target\.repaintLabels\(\)/]],
	'xr/skyball/clockPlate.js': [['xr/threeXR.js', /target\.repaintLabels\(\)/]],      // 浑天仪的时刻牌:随 repaintLabels 一起重写
	// 平面盘:总控自己订阅,换了写法就把画好的作废、正看着的重画一张(过场里的字只有符号)
	...Object.fromEntries(['actors', 'board', 'domPaint', 'guolaoBoard', 'wheelIndia'].map((f)=>[`xr/flat/${f}.js`, [['xr/flat/stage.js', /watchChartScript\(reword\)/]]])),
	'xr/pdRig.js': [['xr/threeXR.js', /target\.repaintLabels\(\)/]],
};

function walk(dir, out){
	fs.readdirSync(dir).forEach((f)=>{
		const p = path.join(dir, f);
		if(fs.statSync(p).isDirectory()){
			if(f !== '__tests__'){ walk(p, out); }
		}else if(/\.(js|jsx)$/.test(f)){
			out.push(p);
		}
	});
	return out;
}
const read = (rel)=>fs.readFileSync(path.join(QUEST, rel), 'utf8');
const stripComments = (code)=>code.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((ln)=>ln.replace(/(^|[^:'"`\\])\/\/.*$/, '$1')).join('\n');

describe('头显版 canvas 上画字的地方切换简繁后都会重画', ()=>{
	const drawers = walk(QUEST, [])
		.map((f)=>path.relative(QUEST, f).split(path.sep).join('/'))
		.filter((rel)=>CANVAS_TEXT_RE.test(stripComments(read(rel))));

	it('扫到了已知的画字文件(防正则静默失效)', ()=>{
		expect(drawers).toEqual(expect.arrayContaining(Object.keys(LIBS)));
	});

	it('每个画字文件:自己订阅,或登记了宿主且宿主订阅并调重画入口', ()=>{
		const bad = [];
		drawers.forEach((rel)=>{
			if(SUBSCRIBE_RE.test(read(rel))){ return; }
			const hosts = LIBS[rel];
			if(!hosts){ bad.push(`${rel}:没订阅也没登记宿主`); return; }
			hosts.forEach(([host, entry])=>{
				const code = read(host);
				if(!SUBSCRIBE_RE.test(code)){ bad.push(`${host}:没经 watchChartScript 订阅`); }
				if(!entry.test(code)){ bad.push(`${host}:订阅里没调 ${entry}`); }
			});
		});
		expect(bad).toEqual([]);
	});
});
