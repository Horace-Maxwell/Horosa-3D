// 顶替「化成盘」菜单:天文馆里列头显版的两个命盘模块(见 projection.js);3D 星盘页上也有这颗钮,那里没有别的盘可化,不出。
import React, { cloneElement, useContext } from 'react';
import { XQDropdown } from '../../components/xq-ui';
import XQIcon from '../../components/xq-icons';
import { QuestDesk } from '../questDesk';
import { L } from '../questI18n';
import { FLAT_CHARTS } from './projection';

export function FlattenMenu({ onPick, placement = 'topLeft', children }){
	const { module } = useContext(QuestDesk);
	if(module !== 'planetarium'){ return null; }
	// 桌面版的钮写「化成盘 / 投影成平面盘」,这里起的是立体的两种,换成合用的字
	const button = cloneElement(children, { title: L('用此刻这片天的时间和地点起一盘', 'Cast a chart for the time and place of this sky') }, <XQIcon name="newChart" />, <span>{L('起盘', 'Cast chart')}</span>);
	return (
		<XQDropdown trigger={['click']} placement={placement} autoFocus overlayClassName="quest-menu" menu={{ items: FLAT_CHARTS.map((c)=>({ key: c.key, label: c.label })), onClick: ({ key })=>onPick(key) }}>
			{button}
		</XQDropdown>
	);
}
