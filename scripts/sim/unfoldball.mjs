// 化成平面盘(3D 星盘):捧在面前、站在球心,都化得成、回得去。中英文都能跑
import { flatHands } from './lib/flat.mjs';

export default async (k)=>{
	const { page, check, must, snap, frames, enter, leave, rest, panelTap, panel, has, openPanel } = k;
	const { flat, landed, off, shut, front, button, star, card } = flatHands(k);

	await enter('3D 星盘');
	await front(); await frames(20);
	await check('3D 星盘:菜单上「化成平面盘」,落成占星盘;回得去', async ()=>{
		await openPanel(); must(await has('flat:open'), `首页上只有 ${(await panel()).buttons.map((b)=>b.id)}`); await snap('unfold-ball-menu');
		await panelTap('flat:open'); await rest(); await front();
		for(let i = 0; i < 9; i += 1){ await snap(`unfold-ball-${i}`); await page.waitForTimeout(220); }
		await landed('astro'); await frames(10); await snap('unfold-ball-astro');
		await star('Sun'); await frames(10); must(await card(), '点不开太阳');
		await button('flat:back'); await rest(); await off(); await frames(10); await snap('unfold-ball-back');
		return await flat();
	});
	await check('站在球心化成盘,再回来', async ()=>{
		await panelTap('view:inside'); await shut(); await rest(); await frames(30);
		await panelTap('flat:open'); await rest(); await front(); for(let i = 0; i < 9; i += 1){ await snap(`unfold-inside-${i}`); await page.waitForTimeout(320); }
		await landed('astro'); await frames(10); await snap('unfold-inside-astro'); await button('flat:back'); await rest(); await off(); return true;
	});
	await leave();
};
