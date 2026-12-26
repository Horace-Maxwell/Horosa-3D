// 关于与许可:版本、隐私要点、许可与第三方组件。本应用含 AGPL-3.0 代码(星阙本身与瑞士星历表),
// 按 AGPL 第 5 条须在界面上给出相应的法律声明与获取源代码的途径;完整许可文本随站点放在 licenses/ 下。
import React, { useEffect, useRef, useState } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton } from '../components/xq-ui';
import ExternalLink from '../components/common/ExternalLink';
// 发行配置单一出处是头显版仓库的 config/quest_release.json;构建时由 scripts/horosa_src.sh 复制到这里
import RELEASE from './quest_release.json';
import { L } from './questI18n';
import { offlineText } from './questPwa';
import { eraseAll, whenErased } from './eraseAll';

// 站点里的独立页面(许可全文等)按当前页地址拼成完整地址,经外链统一出口在新标签页打开(不把应用页面本身导航走)
export function sitePage(rel){
	try{
		return new URL(rel, window.location.href).href;
	}catch(e){
		return rel;
	}
}

// key 是固定的识别名(测试与列表 key 用它);name / holder 是取值器,按当前界面语言给
const tp = (key, zhName, enName, zhHolder, enHolder, license, enLicense = license)=>({
	key,
	get name(){ return L(zhName, enName); },
	get holder(){ return L(zhHolder, enHolder); },
	get license(){ return L(license, enLicense); },
});
export const THIRD_PARTY = [
	tp('Swiss Ephemeris', '瑞士星历表(Swiss Ephemeris)', 'Swiss Ephemeris', 'Astrodienst AG', 'Astrodienst AG', 'AGPL-3.0'),
	tp('pyswisseph', 'pyswisseph', 'pyswisseph', 'Stanislas Marquis', 'Stanislas Marquis', 'AGPL-3.0'),
	tp('flatlib', 'flatlib', 'flatlib', 'João Ventura 等', 'João Ventura et al.', 'MIT'),
	tp('Pyodide', 'Pyodide', 'Pyodide', 'Pyodide 贡献者', 'Pyodide contributors', 'MPL-2.0'),
	tp('Python', 'Python(含标准库)', 'Python and its standard library', 'Python 软件基金会', 'Python Software Foundation', 'PSF-2.0'),
	tp('Python packages', 'jsonpickle、python-dateutil、six', 'jsonpickle, python-dateutil, six', '各自的作者', 'their authors', 'BSD-3-Clause / Apache-2.0 / MIT'),
	tp('three.js', 'three.js', 'three.js', 'three.js 作者', 'three.js authors', 'MIT'),
	tp('React', 'React', 'React', 'Meta Platforms', 'Meta Platforms', 'MIT'),
	tp('Ant Design', 'Ant Design', 'Ant Design', 'Ant UED', 'Ant UED', 'MIT'),
	tp('Stellarium', '星表、星名与星空图片(Stellarium)', 'Star catalogs, names and sky pictures (Stellarium)', 'Stellarium 贡献者', 'Stellarium contributors', 'GPL-2.0-or-later'),
	tp('Moira', '七政神煞、化曜规则表(Moira)', 'Qi Zheng rule tables (Moira)', 'At Home Projects', 'At Home Projects', 'GPL-2.0-or-later'),
	tp('Milky Way panorama', '银河全景图', 'All-Sky Milky Way Panorama', 'Axel Mellinger', 'Axel Mellinger', '署名使用', 'With attribution'),
	tp('Surface maps', '日月行星表面图', 'Sun, Moon and planet maps', 'Ruslan Kabatsayev、Oleg Pluton、James Hastings-Trew、David Seal 等', 'Ruslan Kabatsayev, Oleg Pluton, James Hastings-Trew, David Seal et al.', 'CC BY(-SA) 4.0'),
	tp('Constellation pictures', '星座图画', 'Constellation pictures', 'Johan Meuris', 'Johan Meuris', 'Free Art License 1.3'),
	tp('d3-celestial', 'd3-celestial 星座数据', 'd3-celestial constellation data', 'Olaf Frohn', 'Olaf Frohn', 'BSD-3-Clause'),
	tp('Yale Bright Star', '耶鲁亮星星表整理数据', 'Yale Bright Star Catalog (processed data)', 'Bretton Wade', 'Bretton Wade', 'MIT'),
	tp('GeoNames', 'GeoNames 城市数据', 'GeoNames city data', 'GeoNames', 'GeoNames', 'CC BY 4.0'),
];

export default function AboutPanel({ onClose, version }){
	const closeRef = useRef(null);
	useEffect(()=>{
		if(closeRef.current){ closeRef.current.focus(); }
		const onKey = (e)=>{ if(e.key === 'Escape'){ onClose(); } };
		window.addEventListener('keydown', onKey);
		return ()=>window.removeEventListener('keydown', onKey);
	}, [onClose]);

	// 点两下才清;清完重新载入,眼前就是全新的
	const [sure, setSure] = useState(false);
	const wipe = ()=>{ if(!sure){ setSure(true); }else if(eraseAll()){ whenErased().then(()=>window.location.reload()); } };

	return (
		<div className="quest-sheet-layer">
			<button type="button" className="quest-sheet-scrim" aria-label={L('关闭「关于」', 'Close About')} onClick={onClose} />
			<aside className="quest-sheet" role="dialog" aria-modal="true" aria-label={L('关于与许可', 'About and licenses')}>
				<header className="quest-sheet-head">
					<h2 className="quest-sheet-title">{L('关于与许可', 'About and licenses')}</h2>
					<XQButton ref={closeRef} size="large" onClick={onClose}>{L('关闭', 'Close')}</XQButton>
				</header>
				<div className="quest-sheet-body">
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">{L(RELEASE.appName, RELEASE.appNameEn || RELEASE.appName)}</h3>
						<p className="quest-about-line">{L(`版本 ${RELEASE.version}`, `Version ${RELEASE.version}`)}{version ? L(`(内容 ${version})`, ` (content ${version})`) : ''}</p>
						<p className="quest-about-line">{L('全部计算都在这台头显上完成,不上传任何数据。联网只用来从发布网站下载应用本身:首次打开先下要用的,其余星空图片随后几分钟在后台下完,之后断网也能完整使用。命盘与设置只存在这台头显上:命盘在「命盘」里可逐条删除,点下面的按钮就全部清掉。', 'All calculations run on this headset and no data is uploaded. The app goes online only to download its own files: what it needs right away at first launch, then more sky pictures in the background over the next few minutes. After that it works fully offline. Charts and settings are stored only on this headset. Delete charts one by one under Chart, or use the button below to erase everything.')}</p>
						{offlineText() ? <p className="quest-about-line">{offlineText()}</p> : null}
						<p className="quest-about-line"><XQButton onClick={wipe}>{sure ? L('再点一下:全部清掉', 'Tap again to erase everything') : L('清除我的资料', 'Erase my data')}</XQButton></p>
						{RELEASE.supportEmail ? <p className="quest-about-line">{L('联系：', 'Contact: ')}{RELEASE.supportEmail}</p> : null}
					</section>
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">{L('许可', 'License')}</h3>
						<p className="quest-about-line">{L('本应用按 GNU Affero 通用公共许可证第 3 版(AGPL-3.0)发布,不提供任何担保。你可以依照该许可证再发布、修改本应用。', 'This app is released under the GNU Affero General Public License, version 3 (AGPL-3.0), without any warranty. You may redistribute and modify it under the terms of that license.')}</p>
						{RELEASE.sourceUrl ? <p className="quest-about-line">{L('完整源代码：', 'Complete source code: ')}{RELEASE.sourceUrl}</p> : null}
						<p className="quest-about-line">
							<ExternalLink className="quest-about-link" href={sitePage('licenses/LICENSE.html')}>{L('许可证全文', 'Full license text')}</ExternalLink>
							<ExternalLink className="quest-about-link" href={sitePage('licenses/THIRD_PARTY_NOTICES.html')}>{L('第三方声明全文', 'Third-party notices')}</ExternalLink>
						</p>
					</section>
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">{L('第三方组件', 'Third-party components')}</h3>
						<p className="quest-about-line">{L('主要的几样如下;全部组件、作者与许可全文见「第三方声明全文」。', 'The main ones are listed here. Every component, with its authors and full license text, is in “Third-party notices”.')}</p>
						<ul className="quest-about-list">
							{THIRD_PARTY.map((t)=>(
								<li key={t.key}><span>{t.name}</span><span className="quest-about-meta">{t.holder} · {t.license}</span></li>
							))}
						</ul>
					</section>
				</div>
			</aside>
		</div>
	);
}
