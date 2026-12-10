// 关于与许可:版本、隐私要点、许可与第三方组件。本应用含 AGPL-3.0 代码(星阙本身与瑞士星历表),
// 按 AGPL 第 5 条须在界面上给出相应的法律声明与获取源代码的途径;完整许可文本随站点放在 licenses/ 下。
import React, { useEffect, useRef } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton } from '../components/xq-ui';
import ExternalLink from '../components/common/ExternalLink';
// 发行配置单一出处是头显版仓库的 config/quest_release.json;构建时由 scripts/horosa_src.sh 复制到这里
import RELEASE from './quest_release.json';
import { L } from './questI18n';

// 站点里的独立页面(许可全文等)按当前页地址拼成完整地址,经外链统一出口在新标签页打开(不把应用页面本身导航走)
export function sitePage(rel){
	try{
		return new URL(rel, window.location.href).href;
	}catch(e){
		return rel;
	}
}

// key 是固定的识别名(测试与列表 key 用它);name / holder 是取值器,按当前界面语言给
const tp = (key, zhName, enName, zhHolder, enHolder, license)=>({
	key,
	get name(){ return L(zhName, enName); },
	get holder(){ return L(zhHolder, enHolder); },
	license,
});
export const THIRD_PARTY = [
	tp('Swiss Ephemeris', '瑞士星历表(Swiss Ephemeris)', 'Swiss Ephemeris', 'Astrodienst AG', 'Astrodienst AG', 'AGPL-3.0'),
	tp('pyswisseph', 'pyswisseph', 'pyswisseph', 'Stanislas Marquis', 'Stanislas Marquis', 'AGPL-3.0'),
	tp('flatlib', 'flatlib', 'flatlib', 'João Ventura 等', 'João Ventura et al.', 'MIT'),
	tp('Pyodide', 'Pyodide', 'Pyodide', 'Pyodide 贡献者', 'Pyodide contributors', 'MPL-2.0'),
	tp('three.js', 'three.js', 'three.js', 'three.js 作者', 'three.js authors', 'MIT'),
	tp('Babylon.js', 'Babylon.js', 'Babylon.js', 'Microsoft 等', 'Microsoft et al.', 'Apache-2.0'),
	tp('React', 'React', 'React', 'Meta Platforms', 'Meta Platforms', 'MIT'),
	tp('Ant Design', 'Ant Design', 'Ant Design', 'Ant UED', 'Ant UED', 'MIT'),
	tp('d3-celestial', 'd3-celestial 星座数据', 'd3-celestial constellation data', 'Olaf Frohn', 'Olaf Frohn', 'BSD-3-Clause'),
	tp('Yale Bright Star', '耶鲁亮星星表整理数据', 'Yale Bright Star Catalog (processed data)', 'Bretton Wade', 'Bretton Wade', 'MIT'),
];

export default function AboutPanel({ onClose, version }){
	const closeRef = useRef(null);
	useEffect(()=>{
		if(closeRef.current){ closeRef.current.focus(); }
		const onKey = (e)=>{ if(e.key === 'Escape'){ onClose(); } };
		window.addEventListener('keydown', onKey);
		return ()=>window.removeEventListener('keydown', onKey);
	}, [onClose]);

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
						<p className="quest-about-line">{L('全部计算都在这台头显上完成,不联网、不上传任何数据。命盘只存在这台头显上,在「命盘」里可逐条删除;卸载应用即全部清除。', 'All calculations run on this headset. Nothing goes online and no data is uploaded. Charts are stored only on this headset; you can delete them one by one under Chart, and uninstalling the app removes them all.')}</p>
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
