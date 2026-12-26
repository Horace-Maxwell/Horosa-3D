// 顶替天文馆左上角的「这是谁的天空」:桌面版那份读全站数据仓库里的命盘与事盘,头显版没有这两样 —— 换成头显上存过的命盘。
import React, { useContext, useState } from 'react';
import { XQDropdown } from '../../components/xq-ui';
import XQIcon from '../../components/xq-icons';
import { userNameClass } from '../../utils/uiEnglish';
import { profileDisplayName, profileSummary } from '../questProfile';
import { QuestDesk } from '../questDesk';
import { L } from '../questI18n';

export const SUBJECT_MAX = 6;   // 菜单里最多列几张,其余在命盘面板里
const nameClass = (p)=>(p && p.id !== 'now' && p.name ? userNameClass(p.name) : null) || undefined;

export function SkySubject(){
	const { profile, profiles, pick, manage } = useContext(QuestDesk);
	const [open, setOpen] = useState(false);
	const others = profiles.filter((p)=>!profile || p.id !== profile.id).slice(0, SUBJECT_MAX);
	const items = [
		...others.map((p)=>({ key: `p|${p.id}`, label: <span className="quest-menu-row"><span className={`quest-menu-name ${nameClass(p) || ''}`}>{profileDisplayName(p)}</span><span className="quest-menu-meta">{profileSummary(p)}</span></span> })),
		...(others.length ? [{ type: 'divider', key: 'd' }] : []),
		{ key: 'all', label: L('全部命盘…', 'All charts…') },
	];
	const choose = ({ key })=>{
		setOpen(false);
		const hit = others.find((p)=>key === `p|${p.id}`);
		if(hit){ pick(hit); } else { manage(); }
	};
	return (
		<XQDropdown trigger={['click']} autoFocus overlayClassName="quest-menu" open={open} onOpenChange={setOpen} menu={{ items, onClick: choose }}>
			<button type="button" className="sky-link sky-whose" aria-haspopup="menu" aria-expanded={open} title={L('换一张命盘，看那时的天空', 'Switch to another chart and see its sky')}>
				<b className={nameClass(profile)}>{profileDisplayName(profile)}</b>
				<XQIcon name="chevronDown" />
			</button>
		</XQDropdown>
	);
}
