// 分截取的星历(app/quest/engine/ephemSlices.js)拿引擎包实跑:接起来的与一口气取的逐字节相同;切不准的不切、缺星的退回一口气。
// 顺带量各种请求占住引擎多久(头显约比 M 系列 Mac 慢四五倍;一次不要超过一秒半,排盘在等)。
//
// 用法:node slices.mjs <引擎目录>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const engineDir = path.resolve(process.argv[2]);
const here = path.dirname(fileURLToPath(import.meta.url));
// 前端源码按 ES 模块写、目录里没有 package.json:内容交给 import,不看文件名
const src = fs.readFileSync(path.join(here, '..', '..', 'app', 'quest', 'engine', 'ephemSlices.js'), 'utf8');
const { ephemSlices, joinEphem } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
const manifest = JSON.parse(fs.readFileSync(path.join(engineDir, 'manifest.json'), 'utf8'));
const { loadPyodide } = await import(pathToFileURL(path.join(engineDir, 'pyodide', 'pyodide.mjs')).href);
const { bootEngine, gunzip } = await import(pathToFileURL(path.join(engineDir, 'boot.mjs')).href);
const read = async (name)=>gunzip(fs.readFileSync(path.join(engineDir, name)));
const { engine, mode } = await bootEngine({ loadPyodide, indexURL: path.join(engineDir, 'pyodide') + '/', pack: await read(manifest.source), snapshot: new Uint8Array(await read(`${manifest.snapshot}.gz`)) });
if(mode !== 'snapshot'){ console.error('快照没铺成'); process.exit(1); }
const ask = (body, at = '/planetarium/ephem')=>JSON.parse(engine.call(at, JSON.stringify(body)));

const bad = [];
let seed = 20261222;
const rnd = ()=>{ seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; };
let cut = 0;
const starts = [2159400.5, 2298000.123456, 2451545, 2461396.4165];                    // 1200 年起头、改历前、常用
for(let i = 0; i < 12; i += 1){ starts.push(2160000 + rnd() * 653000); }
starts.forEach((from, i)=>{
	const [days, step] = [[2800, 2], [2800, 2], [2000, 2], [750, 1], [2790, 2], [400, 0.5]][i % 6];
	const body = { from, to: from + days, step }, parts = ephemSlices(body);
	if(!parts){ bad.push(`该切的没切:${JSON.stringify(body)}`); return; }
	const got = parts.map((p)=>ask(p)), whole = JSON.stringify(ask(body)), joined = JSON.stringify(joinEphem(got));
	if(whole !== joined){ bad.push(`接起来不同:${JSON.stringify(body)}`); }
	cut += parts.length;
});
// 前端认的两头(app/quest/engine/ephemEdge.js)与引擎真有的一致:从头一刻起十五颗都在(再早一点就缺),到末一刻为止也都在;伸出去几年就整段不给
{
	const edge = fs.readFileSync(path.join(here, '..', '..', 'app', 'quest', 'engine', 'ephemEdge.js'), 'utf8').match(/DATA_FROM = ([\d.]+), DATA_TO = ([\d.]+)/), [A, B] = edge.slice(1).map(Number);
	const whole = (d)=>!!d.pos && Array.from({ length: 15 }, (_, j)=>d.pos.startsWith('A', j * 64) && d.pos.substr(j * 64, 8) === 'AAAAAAAA').every((x)=>!x);
	const head = ask({ from: A, to: A + 400, step: 2 }), early = ask({ from: A - 0.1, to: A + 399.9, step: 2 }), tail = ask({ from: B - 400, to: B, step: 2 });
	if(!whole(head) || whole(early)){ bad.push(`星历的起点不是 ${A}`); }
	const last = (d)=>!!d.pos && Buffer.from(d.pos, 'base64').subarray(-720).every((b, i, a)=>i % 48 || !Number.isNaN(a.readDoubleLE(i)));
	if(!last(tail) || !last(ask({ from: 2816786, to: B, step: 0.25 }))){ bad.push(`到 ${B} 引擎就给不全了`); }
	if(ask({ from: B - 400, to: B + 1400, step: 2 }).pos){ bad.push('往后伸几年引擎也给:前端不必再截'); }
}
// 小行星星历有起讫:跨过那一天的一段不能接(一口气取时缺法不同),得认出来
{
	const from = 2157000, parts = ephemSlices({ from, to: from + 2800, step: 2 }), got = parts.map((p)=>ask(p));
	const whole = ask({ from, to: from + 2800, step: 2 });
	if(!whole.pos.startsWith('A', 10 * 64) || joinEphem(got) !== null){ bad.push('缺星的一段照样接了(或这一段其实不缺,用例要换日子)'); }
}

const median = (a)=>a.slice().sort((x, y)=>x - y)[Math.floor(a.length / 2)];
// 量 CPU 时间,不量挂钟:构建机上常有别的活在抢
const cpu = ()=>{ const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const time = (body, at)=>{ const ms = []; for(let i = 0; i < 7; i += 1){ const t = cpu(); engine.call(at, JSON.stringify(body)); ms.push(cpu() - t); } return median(ms); };
const at = 2461390.25, rows = [];
[['33 点', 8, 0.25], ['401 点', 400, 1], ['1401 点', 2800, 2]].forEach(([name, days, step])=>{
	const body = { from: at, to: at + days, step }, parts = ephemSlices(body);
	rows.push(`${name} ${time(body, '/planetarium/ephem').toFixed(0)}${parts ? `(分 ${parts.length} 截,每截 ${Math.max(...parts.map((p)=>time(p, '/planetarium/ephem'))).toFixed(0)})` : ''}`);
});
rows.push(`天象 400 天 ${time({ jd: at, lat: 39.9, lon: 116.4, days: 400 }, '/planetarium/events').toFixed(0)}`);
const place = { date: '2026/12/22', time: '22:00:00', ad: 1, zone: '+08:00', lat: '39n54', lon: '116e24', gpsLat: 39.9, gpsLon: 116.4, hsys: 1, zodiacal: 0, siderealAyanamsa: '', doubingSu28: 0, southchart: false, predictive: false, starLimit: 0, includeOverlays: true, includeTraditions: false };
rows.push(`宫头 ${time(place, '/planetarium/cusps').toFixed(1)}(走整份天象 ${time(place, '/planetarium/state').toFixed(1)})`);
bad.forEach((b)=>console.log(b));
console.log(`星历分截自检:${starts.length} 段切成 ${cut} 截,${bad.length ? `失败 ${bad.length} 处` : '与一口气取的逐字节相同'} · 占住引擎的毫秒数:${rows.join(' · ')}`);
process.exit(bad.length ? 1 : 0);
