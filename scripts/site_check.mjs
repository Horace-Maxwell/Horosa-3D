// 站点无头验收(不开任何可见窗口):首载 → 引擎就绪 → 三个模块逐个点开、等画布出图 → 命盘面板查地名并排盘 →
// 断网重载仍能打开并排盘。每步截图到输出目录,控制台错误全部收集,任何一步失败 exit 1。
// 用法:node site_check.mjs <playwright-core 目录> <chrome-headless-shell> <URL> <截图目录> [宽 高]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pwDir, exe, url, outDir, w = '2000', h = '1070'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
// 显卡:缺省用本机显卡;XR_SIM_GL=swiftshader 用软件渲染(很慢,机器忙时截一张图就要半分钟)
const GL = process.env.XR_SIM_GL === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ executablePath: exe, headless: true, args: GL });
const context = await browser.newContext({ viewport: { width: Number(w), height: Number(h) } });
const page = await context.newPage();
// 界面缺省英文;下面按中文按钮名找模块,先把界面语言存成中文(questI18n.js 的 LANG_KEY)
await page.addInitScript(()=>{ try{ localStorage.setItem('horosa.quest.lang.v1', 'zh'); }catch(e){} });
const errors = [];
page.on('console', (m)=>{ if(m.type() === 'error'){ errors.push(m.text().slice(0, 300)); } });
const fatal = [];      // 有一条就不算过:站外请求、没人接住的异常(断网那一步的控制台报错只列出来)
page.on('pageerror', (e)=>fatal.push(`pageerror: ${e.message.slice(0, 300)}`));
// 头显版承诺不联网:除本站以外的请求一条都不许有
const own = new URL(url).origin;
page.on('request', (r)=>{ if(/^(https?|wss?):/.test(r.url()) && new URL(r.url()).origin !== own){ fatal.push(`站外请求:${r.url().slice(0, 200)}`); } });
const report = { steps: [] };
const t0 = Date.now();
const step = async (name, fn)=>{
  const s = Date.now();
  try{
    const extra = await fn();
    report.steps.push({ name, ok: true, ms: Date.now() - s, ...(extra || {}) });
  }catch(e){
    report.steps.push({ name, ok: false, ms: Date.now() - s, error: e.message.slice(0, 400) });
    await page.screenshot({ path: path.join(outDir, `FAIL-${name}.png`) }).catch(()=>{});
    throw e;
  }
  await page.screenshot({ path: path.join(outDir, `${String(report.steps.length).padStart(2, '0')}-${name}.png`) });
};
const canvasPainted = async ()=>page.waitForFunction(()=>{
  const c = [...document.querySelectorAll('.quest-stage canvas')].find((x)=>x.width > 200 && x.height > 200);
  return !!c;
}, null, { timeout: 120000 });
// 画布在不等于画了东西:截下舞台正中那一块,数一数亮的像素
const litShare = async ()=>{
  const box = await page.locator('.quest-stage').first().boundingBox();
  const clip = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25, width: box.width * 0.4, height: box.height * 0.42 };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (b64)=>{
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    for(let i = 0; i < d.length; i += 4){ if(Math.max(d[i], d[i + 1], d[i + 2]) > 70){ n += 1; } }
    return n / (d.length / 4);
  }, png);
};
const drawn = async (what)=>{
  let share = 0;
  for(let i = 0; i < 20 && share < 0.0008; i += 1){ await page.waitForTimeout(500); share = await litShare(); }
  if(share < 0.0008){ throw new Error(`${what}:舞台正中一片黑(亮的像素 ${(share * 100).toFixed(3)}%)`); }
  return { lit: `${(share * 100).toFixed(2)}%` };
};
const openModule = async (label)=>{
  await page.getByRole('button', { name: label, exact: false }).first().click();
  await canvasPainted();
  await page.waitForTimeout(2500);
  return drawn(label);
};

let failed = false;
try{
  await step('boot', async ()=>{
    await page.goto(url);
    await page.waitForSelector('.quest-bar', { timeout: 60000 });
    await page.waitForFunction(()=>!document.querySelector('.quest-boot'), null, { timeout: 240000 });
    return { bootMs: Date.now() - t0 };
  });
  await step('planetarium', ()=>openModule('天文馆'));
  await step('chart3d', ()=>openModule('3D 星盘'));
  await step('pdsphere', ()=>openModule('主限法天球'));
  await step('profile-search', async ()=>{
    await page.locator('.quest-profile-chip').click();
    await page.waitForSelector('.quest-sheet');
    await page.getByPlaceholder('例如 本人 / 客户甲').fill('验收甲');
    await page.locator('input[type=date]').fill('1990-06-15');
    await page.locator('input[type=time]').fill('08:30:00');
    await page.getByLabel('查找地点').fill('上海');
    await page.waitForSelector('.quest-place-option', { timeout: 15000 });
    const zone = await page.locator('.quest-place-option-zone').first().innerText();
    await page.locator('.quest-place-option').first().click();
    return { firstZone: zone };
  });
  await step('profile-apply', async ()=>{
    await page.getByRole('button', { name: '排盘' }).click();
    await page.waitForSelector('.quest-sheet', { state: 'detached' });
    await page.waitForFunction(()=>document.querySelector('.quest-profile-chip-name')?.textContent === '验收甲');
    await canvasPainted();
    await page.waitForTimeout(3000);
    return { chip: await page.locator('.quest-profile-chip').innerText() };
  });
  await step('sw-ready', async ()=>{
    await page.waitForFunction(()=>navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 180000 }).catch(async ()=>{
      // 首次安装时页面不受控;等 SW 激活后刷新一次即受控
      await page.waitForFunction(async ()=>!!(await navigator.serviceWorker.getRegistration())?.active, null, { timeout: 180000 });
      await page.reload();
      await page.waitForFunction(()=>navigator.serviceWorker.controller, null, { timeout: 60000 });
    });
  });
  await step('offline-reload', async ()=>{
    await context.setOffline(true);
    const s = Date.now();
    await page.reload();
    await page.waitForSelector('.quest-bar', { timeout: 60000 });
    await page.waitForFunction(()=>!document.querySelector('.quest-boot'), null, { timeout: 240000 });
    await canvasPainted();
    await page.waitForTimeout(2500);
    return { offlineBootMs: Date.now() - s };
  });
}catch(e){
  failed = true;
  report.failure = `${(e && e.message) || e}`.slice(0, 600);
}
report.errors = errors;
report.fatal = fatal;
report.totalMs = Date.now() - t0;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await browser.close();
process.exit(failed || fatal.length ? 1 : 0);
