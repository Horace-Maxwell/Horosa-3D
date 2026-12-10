// 关于与许可:版本、隐私要点、许可与第三方组件。本应用含 AGPL-3.0 代码(星阙本身与瑞士星历表),
// 按 AGPL 第 5 条须在界面上给出相应的法律声明与获取源代码的途径;完整许可文本随站点放在 licenses/ 下。
import React, { useEffect, useRef } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton } from '../components/xq-ui';
import ExternalLink from '../components/common/ExternalLink';
// 发行配置单一出处是头显版仓库的 config/quest_release.json;构建时由 scripts/horosa_src.sh 复制到这里
import RELEASE from './quest_release.json';

// 站点里的独立页面(许可全文等)按当前页地址拼成完整地址,经外链统一出口在新标签页打开(不把应用页面本身导航走)
export function sitePage(rel){
	try{
		return new URL(rel, window.location.href).href;
	}catch(e){
		return rel;
	}
}

export const THIRD_PARTY = [
	{ name: '瑞士星历表(Swiss Ephemeris)', holder: 'Astrodienst AG', license: 'AGPL-3.0' },
	{ name: 'pyswisseph', holder: 'Stanislas Marquis', license: 'AGPL-3.0' },
	{ name: 'flatlib', holder: 'João Ventura 等', license: 'MIT' },
	{ name: 'Pyodide', holder: 'Pyodide 贡献者', license: 'MPL-2.0' },
	{ name: 'three.js', holder: 'three.js 作者', license: 'MIT' },
	{ name: 'Babylon.js', holder: 'Microsoft 等', license: 'Apache-2.0' },
	{ name: 'React', holder: 'Meta Platforms', license: 'MIT' },
	{ name: 'Ant Design', holder: 'Ant UED', license: 'MIT' },
	{ name: 'd3-celestial 星座数据', holder: 'Olaf Frohn', license: 'BSD-3-Clause' },
	{ name: '耶鲁亮星星表整理数据', holder: 'Bretton Wade', license: 'MIT' },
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
			<button type="button" className="quest-sheet-scrim" aria-label="关闭「关于」" onClick={onClose} />
			<aside className="quest-sheet" role="dialog" aria-modal="true" aria-label="关于与许可">
				<header className="quest-sheet-head">
					<h2 className="quest-sheet-title">关于与许可</h2>
					<XQButton ref={closeRef} size="large" onClick={onClose}>关闭</XQButton>
				</header>
				<div className="quest-sheet-body">
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">{RELEASE.appName}</h3>
						<p className="quest-about-line">版本 {RELEASE.version}{version ? `(内容 ${version})` : ''}</p>
						<p className="quest-about-line">全部计算都在这台头显上完成,不联网、不上传任何数据。命盘只存在这台头显上,在「命盘」里可逐条删除;卸载应用即全部清除。</p>
						{RELEASE.supportEmail ? <p className="quest-about-line">联系：{RELEASE.supportEmail}</p> : null}
					</section>
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">许可</h3>
						<p className="quest-about-line">本应用按 GNU Affero 通用公共许可证第 3 版(AGPL-3.0)发布,不提供任何担保。你可以依照该许可证再发布、修改本应用。</p>
						{RELEASE.sourceUrl ? <p className="quest-about-line">完整源代码：{RELEASE.sourceUrl}</p> : null}
						<p className="quest-about-line">
							<ExternalLink className="quest-about-link" href={sitePage('licenses/LICENSE.html')}>许可证全文</ExternalLink>
							<ExternalLink className="quest-about-link" href={sitePage('licenses/THIRD_PARTY_NOTICES.html')}>第三方声明全文</ExternalLink>
						</p>
					</section>
					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">第三方组件</h3>
						<ul className="quest-about-list">
							{THIRD_PARTY.map((t)=>(
								<li key={t.name}><span>{t.name}</span><span className="quest-about-meta">{t.holder} · {t.license}</span></li>
							))}
						</ul>
					</section>
				</div>
			</aside>
		</div>
	);
}
