// 商店截图(无头,不开可见窗口):固定示例命盘(不用「此刻」,每次截出来一样),2560×1440(1280×720 视口 × 2 倍像素)。
// 天文馆打开恒星层(桌面版默认关,截图时开着更能看出是星空);开发者读数头显版本就不显示。
// 用法:node store_shots.mjs <playwright-core 目录> <chrome-headless-shell> <URL> <输出目录>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pwDir, exe, url, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e)=>errors.push(e.message.slice(0, 300)));

const SAMPLE = { name: '示例', date: '2024-04-08', time: '21:30:00', place: '北京' };
const painted = ()=>page.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((c)=>c.width > 200 && c.height > 200), null, { timeout: 120000 });
const open = async (label)=>{
  await page.getByRole('button', { name: label, exact: false }).first().click();
  await painted();
  await page.waitForTimeout(3000);
};
const shot = (name)=>page.screenshot({ path: path.join(outDir, `${name}.png`) });

await page.goto(url);
await page.waitForSelector('.quest-bar', { timeout: 60000 });
await page.waitForFunction(()=>!document.querySelector('.quest-boot'), null, { timeout: 240000 });

// 换成示例命盘
await page.locator('.quest-profile-chip').click();
await page.waitForSelector('.quest-sheet');
await page.getByPlaceholder('例如 本人 / 客户甲').fill(SAMPLE.name);
await page.locator('input[type=date]').fill(SAMPLE.date);
await page.locator('input[type=time]').fill(SAMPLE.time);
await page.getByLabel('查找地点').fill(SAMPLE.place);
await page.waitForSelector('.quest-place-option', { timeout: 15000 });
await page.locator('.quest-place-option').first().click();
await shot('05-profile');
await page.getByRole('button', { name: '排盘', exact: true }).click();
await page.waitForSelector('.quest-sheet', { state: 'detached', timeout: 15000 }).catch(()=>{});

await open('天文馆');
const starLink = page.locator('[data-mag-limit-hint] button');
if(await starLink.count()){
  await starLink.first().click();
  await page.waitForTimeout(4000);
}
await shot('01-planetarium');
await page.getByRole('button', { name: '天球外观', exact: true }).click();
await page.waitForTimeout(4000);
await shot('04-planetarium-sphere');
await page.getByRole('button', { name: '地表观测', exact: true }).click();
await open('3D 星盘');
await shot('02-chart3d');
await open('主限法天球');
await shot('03-pdsphere');

// 「关于与许可」面板(核对用,不上传商店)
await page.getByRole('button', { name: '关于与许可' }).click();
await page.waitForSelector('.quest-about-list');
await shot('06-about');
await page.keyboard.press('Escape');

fs.writeFileSync(path.join(outDir, 'errors.json'), JSON.stringify(errors, null, 2));
console.log(JSON.stringify({ out: outDir, errors: errors.length }));
await browser.close();
