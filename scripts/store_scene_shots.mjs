// 商店截图(场景版):只留 3D 画布、铺满 2560×1440,不带网页侧栏 —— 商店要「体验里的真实画面」。
// 与 store_shots.mjs 同一套示例命盘与渲染;头显自带截图只有 1440×1440,放大会糊,所以在电脑上用同一引擎直出。
// 输出 01–05 五张;make_store_art.py 把不是 16:9 的补黑边、统一成 24 位 PNG 放进 screenshots/(商店上传用这五张)。
// 用法:node store_scene_shots.mjs <playwright-core 目录> <chrome-headless-shell> <URL> <输出目录>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pwDir, exe, url, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e)=>errors.push(e.message.slice(0, 300)));

const SAMPLE = { name: '示例', date: '2024-04-08', time: '21:30:00', place: '北京' };
const painted = ()=>page.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((c)=>c.width > 200 && c.height > 200), null, { timeout: 120000 });
const open = async (label)=>{
  await page.locator('.quest-bar').getByRole('button', { name: label }).first().click();
  await painted();
  await page.waitForTimeout(3000);
};
// 铺满(天文馆,Babylon):把可见画布钉成全视口,再让引擎按新尺寸重画到 2560×1440
const full = async (on)=>{
  const info = await page.evaluate((on)=>{
    const cv = on ? [...document.querySelectorAll('.quest-stage canvas')].find((c)=>c.width > 200 && c.offsetParent !== null) : document.querySelector('canvas[data-scene-shot]');
    if(!cv) return { found: false };
    if(on){
      cv.dataset.sceneShot = cv.getAttribute('style') || '';
      cv.setAttribute('style', 'position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:2147483000!important;max-width:none!important;max-height:none!important');
    }else{
      cv.setAttribute('style', cv.dataset.sceneShot); delete cv.dataset.sceneShot;
    }
    window.dispatchEvent(new Event('resize'));
    (window.BABYLON?.EngineStore?.Instances || []).forEach((e)=>e.resize());
    return { found: true, on };
  }, on);
  await page.waitForTimeout(2500);

};
// 其余模块:只截 3D 画布那一块(黑底),由 make_store_shots 补黑边到 16:9
const canvasShot = async (name)=>{
  const cv = page.locator('.quest-stage canvas').filter({ visible: true });
  let best = null;
  for(const h of await cv.elementHandles()){ const b = await h.boundingBox(); if(b && (!best || b.width * b.height > best.width * best.height)) best = b; }
  await page.screenshot({ path: path.join(outDir, `${name}.png`), clip: best });
};
const drag = async (dx, dy)=>{
  await page.mouse.move(640, 360);
  await page.mouse.down();
  for(let i = 1; i <= 20; i++) await page.mouse.move(640 + dx * i / 20, 360 + dy * i / 20);
  await page.mouse.up();
  await page.waitForTimeout(1500);
};
const shot = (name)=>page.screenshot({ path: path.join(outDir, `${name}.png`) });

await page.goto(url);
await page.waitForSelector('.quest-bar', { timeout: 60000 });
await page.waitForFunction(()=>!document.querySelector('.quest-boot'), null, { timeout: 240000 });
await page.locator('.quest-profile-chip').click();
await page.waitForSelector('.quest-sheet');
await page.locator('.quest-sheet input[type=text]').first().fill(SAMPLE.name);
await page.locator('input[type=date]').fill(SAMPLE.date);
await page.locator('input[type=time]').fill(SAMPLE.time);
await page.getByPlaceholder(/城市|city/i).fill(SAMPLE.place);
await page.waitForSelector('.quest-place-option', { timeout: 15000 });
await page.locator('.quest-place-option').first().click();
await page.getByRole('button', { name: /^(排盘|Cast chart)$/ }).click();
await page.waitForSelector('.quest-sheet', { state: 'detached', timeout: 15000 }).catch(()=>{});

const btn = (name)=>page.getByRole('button', { name, exact: true }).first();
const pressed = (name)=>btn(name).evaluate((b)=>b.getAttribute('aria-pressed') === 'true' || /active|on|selected|checked/.test(b.className));
const layer = async (name, on)=>{ if(await pressed(name) !== on){ await btn(name).click(); await page.waitForTimeout(2500); } };

await open(/天文馆|Planetarium/);
const starLink = page.locator('[data-mag-limit-hint] button');
if(await starLink.count()){ await starLink.first().click(); await page.waitForTimeout(4000); }
await page.waitForTimeout(5000);
await page.evaluate(()=>{
  const r = [...document.querySelectorAll('.quest-stage input[type=range]')][0];
  if(!r) return;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(r, String(Math.min(Number(r.max) || 6.5, 6)));
  r.dispatchEvent(new Event('input', { bubbles: true }));
  r.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(5000);
await layer('星座连线', true);
await layer('星名', true);
await full(true);
const zoom = async (ticks)=>{ await page.mouse.move(640, 360); for(let i = 0; i < Math.abs(ticks); i++){ await page.mouse.wheel(0, Math.sign(ticks) * 120); await page.waitForTimeout(120); } await page.waitForTimeout(1500); };
// 机位(拖动像素):地面先略抬头让山脊压在下方,再转到南方黄道一侧
const V = { sky1: { drag: [[0, -90]] }, sky2: { drag: [[700, 0]] }, ...JSON.parse(process.env.SCENE_VIEWS || '{}') };
const look = async (v)=>{ if(!v) return; if(v.zoom) await zoom(v.zoom); for(const [dx, dy] of v.drag || []) await drag(dx, dy); };
await look(V.sky1); await shot('01-sky');
await look(V.sky2); await shot('02-sky');
await full(false);
await btn('天球外观').click(); await page.waitForTimeout(5000);
await full(true); await look(V.sphere); await shot('03-sphere');
await full(false);
await btn('地表观测').click(); await page.waitForTimeout(1500);
await open(/3D chart|3D 星盘/); await look(V.chart); await canvasShot('04-chart3d');
await open(/Primary directions|主限法天球/); await full(true); await look(V.pd); await shot('05-pdsphere'); await full(false);
fs.writeFileSync(path.join(outDir, 'errors.json'), JSON.stringify(errors, null, 2));
console.log(JSON.stringify({ out: outDir, errors: errors.length }));
await browser.close();
