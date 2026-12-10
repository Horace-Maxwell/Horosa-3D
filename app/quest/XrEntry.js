// 「进入天球」入口:头显上用网页打开(或自动进入没被允许)时盖在平面画面上;选一个模块,扳机点一下就站进天球里。
// 进去以后调整都在视线下方的「调整」面板里,这里把这件事先说清楚。
import React, { useEffect, useRef } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton } from '../components/xq-ui';
import XQIcon from '../components/xq-icons';
import { MODULES } from './questModules';

const BLURB = {
	planetarium: '站在地面上看真实的星空：日月行星、二十八宿、星座',
	chart3d: '站在命盘的正中，黄道十二宫与诸曜环绕四周',
	pdsphere: '站在天球球心，看主限法的方向弧在天上走',
};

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
				<h2 id="quest-entry-title" className="quest-entry-title">站进天球里</h2>
				<p className="quest-entry-lead">选一个，点「进入天球」。进去以后低头点视线下方的「调整」，就能调时间、换命盘、开关图层；手柄也可按 B / Y 键，用手时食指与拇指一捏就是点。要出来，点面板右上方的「退出沉浸」两下。</p>
				<div className="quest-entry-modules" role="radiogroup" aria-label="模块" onKeyDown={onRadioKey}>
					{MODULES.map((m)=>(
						<button
							key={m.key} type="button" role="radio" aria-checked={m.key === module}
							tabIndex={m.key === module ? 0 : -1} data-module={m.key}
							className={`quest-entry-module${m.key === module ? ' is-active' : ''}`}
							onClick={()=>onPick(m.key)}
						>
							<XQIcon name={m.icon} />
							<span className="quest-entry-module-name">{m.label}</span>
							<span className="quest-entry-module-blurb">{BLURB[m.key]}</span>
						</button>
					))}
				</div>
				<div className="quest-entry-actions">
					<XQButton size="large" type="primary" iconName="sphere3d" disabled={!ready} onClick={onEnter} className="quest-entry-go">
						进入天球
					</XQButton>
					<XQButton size="large" onClick={onDismiss}>先在平面里看看</XQButton>
				</div>
				<p className="quest-entry-status" aria-live="polite">{ready ? '' : status}</p>
			</div>
		</div>
	);
}
