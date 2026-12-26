// 「进入天球」入口:头显上用网页打开(或自动进入没被允许)时盖在平面画面上;选一个模块,扳机点一下就站进天球里。
// 进去以后要改什么都在视线下方的「菜单」面板里,这里把这件事先说清楚。
import React, { useEffect, useRef } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton } from '../components/xq-ui';
import XQIcon from '../components/xq-icons';
import { MODULES } from './questModules';
import { L } from './questI18n';

// 各模块一句话说明:渲染时按当前界面语言取
const BLURB = {
	planetarium: ()=>L('站在地面上看真实的星空：日月行星、二十八宿、星座', 'Stand on the ground under the real sky: Sun, Moon, planets, lunar mansions and constellations'),
	chart3d: ()=>L('站在命盘的正中，黄道十二宫与诸曜环绕四周', 'Stand at the center of the chart, with the twelve signs and the planets all around you'),
	pdsphere: ()=>L('站在天球球心，看主限法的方向弧在天上走', 'Stand at the center of the celestial sphere and watch primary direction arcs move across the sky'),
};

// 「进入天球」还不能点时也占着同样大的地方。以前一能点就从 118 宽涨到 260(大小只写给能点的样子),把右边「先在平面里看看」推开一百多像素:
// 正好那一刻按下去的人,按下时是它、松手时是「进入天球」,这一下谁也没点着
const GO_SIZE = { minWidth: 260, height: 64, fontSize: 'var(--horosa-fs-title)' };

export default function XrEntry({ module, onPick, ready, status, onEnter, onDismiss }){
	const cardRef = useRef(null);
	// 焦点:打开时放在选中的模块上(「进入天球」此刻多半还不能点,焦点放不上去);关掉时还给打开前的那个控件
	useEffect(()=>{
		const before = typeof document !== 'undefined' ? document.activeElement : null;
		const card = cardRef.current;
		const target = card && card.querySelector('[role=radio][aria-checked=true]');
		if(target){ target.focus(); }
		return ()=>{
			if(before && before !== document.body && typeof before.focus === 'function' && document.contains(before)){
				before.focus();
			}
		};
	}, []);
	// 单选组的方向键:左右 / 上下换选中的模块(焦点跟着走),与系统单选按钮同样的用法
	const onRadioKey = (e)=>{
		const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
		if(!keys[e.key]){
			return;
		}
		e.preventDefault();
		const i = MODULES.findIndex((m)=>m.key === module);
		const next = MODULES[(Math.max(0, i) + keys[e.key] + MODULES.length) % MODULES.length];
		onPick(next.key);
		const el = cardRef.current && cardRef.current.querySelector(`[data-module="${next.key}"]`);
		if(el){ el.focus(); }
	};
	useEffect(()=>{
		const onKey = (e)=>{
			if(e.key === 'Escape'){
				onDismiss();
				return;
			}
			// Tab 只在入口里转圈(盖着的平面画面这时不该拿到焦点)
			const card = cardRef.current;
			if(e.key !== 'Tab' || !card){
				return;
			}
			const items = Array.from(card.querySelectorAll('button:not([disabled]):not([tabindex="-1"])'));
			if(!items.length){
				return;
			}
			const first = items[0];
			const last = items[items.length - 1];
			const inside = card.contains(document.activeElement);
			if(e.shiftKey && (!inside || document.activeElement === first)){
				e.preventDefault();
				last.focus();
			}else if(!e.shiftKey && (!inside || document.activeElement === last)){
				e.preventDefault();
				first.focus();
			}
		};
		window.addEventListener('keydown', onKey);
		return ()=>window.removeEventListener('keydown', onKey);
	}, [onDismiss]);
	return (
		<div className="quest-entry" role="dialog" aria-modal="true" aria-labelledby="quest-entry-title" ref={cardRef}>
			<div className="quest-entry-card">
				<h2 id="quest-entry-title" className="quest-entry-title">{L('站进天球里', 'Step into the sky')}</h2>
				<p className="quest-entry-lead">{L('选一个，点「进入天球」。进去以后用手柄指着一颗星，扣一下扳机看它的全部数据，按握把把它摘到手上，连扣两下把它锁在视野正中；A / X 键换「站在里面 / 从外面看」。低头点视线下方的「菜单」（或按 B / Y）就能调时间、换命盘、开关图层、换语言；用手时食指与拇指一捏就是点。要出来，在菜单的「更多」页点「退出沉浸」两下。', 'Pick one and select Enter VR. Inside, point a controller at a star and pull the trigger to see everything about it; squeeze the grip to hold it in your hand, or pull the trigger twice to lock it in the center of your view. A / X switches between standing inside and looking from outside. Look down and tap Menu (or press B / Y) to change the time, switch charts, toggle layers or change the language; with hands, pinch your index finger and thumb to tap. To leave, open Menu, then More, and tap Exit VR twice.')}</p>
				<div className="quest-entry-modules" role="radiogroup" aria-label={L('模块', 'Modules')} onKeyDown={onRadioKey}>
					{MODULES.map((m)=>(
						<button
							key={m.key} type="button" role="radio" aria-checked={m.key === module}
							tabIndex={m.key === module ? 0 : -1} data-module={m.key}
							className={`quest-entry-module${m.key === module ? ' is-active' : ''}`}
							onClick={()=>onPick(m.key)}
						>
							<XQIcon name={m.icon} />
							<span className="quest-entry-module-name">{m.label}</span>
							<span className="quest-entry-module-blurb">{BLURB[m.key] ? BLURB[m.key]() : ''}</span>
						</button>
					))}
				</div>
				<div className="quest-entry-actions">
					<XQButton size="large" type="primary" iconName="sphere3d" disabled={!ready} onClick={onEnter} className="quest-entry-go" style={GO_SIZE}>
						{L('进入天球', 'Enter VR')}
					</XQButton>
					<XQButton size="large" onClick={onDismiss}>{L('先在平面里看看', 'Stay in 2D for now')}</XQButton>
				</div>
				<p className="quest-entry-status" aria-live="polite">{ready ? '' : status}</p>
			</div>
		</div>
	);
}
