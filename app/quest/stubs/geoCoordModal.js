// 顶替「经纬度查找」弹窗:桌面版那份嵌着在线地图,头显版不联网 —— 换成离线查城市 + 手写经纬度,版式同命盘面板。
// 交回的内容与桌面版一样:{ lat, lng, gpsLat, gpsLng, name, zone? },zone 只在手写过时区时才有(没有 = 由页面按地点与日期推);
// 多一项 autoZone:名单上写着的那个时区(边境上的城市页面自己按坐标推会落进邻国,见 questProfile 的 homeZone)。
import React, { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { XQButton } from '../../components/xq-ui';
import XQIcon from '../../components/xq-icons';
import { useEscapeClose } from '../../utils/useEscapeClose';
import { ZONE_RE, clockIn, noteSpot, searchPlaces, zoneForPlace } from '../questProfile';
import { L } from '../questI18n';

const SEARCH_WAIT_MS = 180;
const show = (v)=>(v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '' : `${Math.round(Number(v) * 10000) / 10000}`);
const readDegree = (text, most)=>{ const v = `${text}`.trim() === '' ? NaN : Number(text); return Number.isFinite(v) && Math.abs(v) <= most ? v : null; };
const dayOf = (date)=>{ const text = date && typeof date.format === 'function' ? date.format('YYYY-MM-DD') : date; return text ? `${text}`.slice(0, 10).replace(/\//g, '-') : clockIn('+00:00', new Date()).date; };
const latin = (s)=>(/^[\x20-\x7e]+$/.test(s || '') ? s : '');

function PlaceDialog({ lat, lng, date, onPick, onClose }){
	const [text, setText] = useState({ lat: show(lat), lon: show(lng) });
	const [name, setName] = useState('');
	const [zone, setZone] = useState(null);        // null = 按地点自动
	const [query, setQuery] = useState('');
	const [found, setFound] = useState(null);      // null = 还没查完
	const [tried, setTried] = useState(false);
	const close = useRef(null), day = dayOf(date);
	useEffect(()=>{ if(close.current){ close.current.focus(); } }, []);
	useEscapeClose(onClose);
	useEffect(()=>{
		const q = query.trim();
		setFound(null);
		if(!q){ return undefined; }
		let gone = false;
		const put = (list)=>{ if(!gone){ setFound(list); } };
		const t = setTimeout(()=>{ searchPlaces(q, { date: day, gone: ()=>gone }).then(put, ()=>put([])); }, SEARCH_WAIT_MS);
		return ()=>{ gone = true; clearTimeout(t); };
	}, [query, day]);

	const at = { lat: readDegree(text.lat, 90), lon: readDegree(text.lon, 180) }, badZone = zone !== null && !ZONE_RE.test(zone);
	const write = (patch)=>{ setText({ ...text, ...patch }); setName(''); };      // 手改过坐标:原来的地名不再对得上
	const take = (p)=>{ noteSpot(p); setText({ lat: show(p.gpsLat), lon: show(p.gpsLon) }); setName(L(p.name, p.en || p.name)); setQuery(''); };
	const done = ()=>{
		setTried(true);
		if(at.lat === null || at.lon === null || badZone){ return; }
		const same = text.lat === show(lat) && text.lon === show(lng), auto = name || same ? zoneForPlace({ name: name || ' ', gpsLat: at.lat, gpsLon: at.lon }, day) : '';      // 没改过坐标 = 还是正用着的那座城
		onPick({ lat: at.lat, lng: at.lon, gpsLat: at.lat, gpsLng: at.lon, name, ...(zone === null ? (auto ? { autoZone: auto } : {}) : { zone }) });
	};
	const degree = (key, label, hint, bad)=>(
		<label className="quest-field">
			<span className="quest-field-label">{label}</span>
			<input className="quest-input" type="text" inputMode="decimal" autoComplete="off" value={text[key]} onChange={(e)=>write({ [key]: e.target.value })} />
			{tried && at[key] === null ? <div className="quest-field-error" role="alert">{bad}</div> : <div className="quest-field-hint">{hint}</div>}
		</label>
	);
	return (
		<div className="quest-sheet-layer">
			<button type="button" className="quest-sheet-scrim" aria-label={L('关闭地点面板', 'Close place panel')} onClick={onClose} />
			<aside className="quest-sheet" role="dialog" aria-modal="true" aria-label={L('选地点', 'Choose a place')}>
				<header className="quest-sheet-head">
					<h2 className="quest-sheet-title">{L('选地点', 'Choose a place')}</h2>
					<XQButton ref={close} size="large" onClick={onClose}>{L('关闭', 'Close')}</XQButton>
				</header>
				<div className="quest-sheet-body">
					<section className="quest-sheet-section">
						<div className="quest-field">
							<span className="quest-field-label">{L('查城市', 'Search for a city')}</span>
							<input
								className="quest-input" type="search" value={query} autoComplete="off"
								placeholder={L('输入城市名查找,中文或英文都行', 'Search for a city, in English or Chinese')}
								aria-label={L('查找地点', 'Search places')} onChange={(e)=>setQuery(e.target.value)}
							/>
							{query.trim() && found ? (
								<ul className="quest-place-results" aria-label={L('地点候选', 'Place suggestions')}>
									{found.map((p)=>(
										<li key={`${p.gpsLat},${p.gpsLon},${p.name}`}>
											<button type="button" className="quest-place-option" onClick={()=>take(p)}>
												<span className="quest-place-option-name">{L(p.name, p.en || p.name)}</span>
												<span className="quest-place-option-region">{L([p.area ? p.area.zh : p.region, p.en].filter(Boolean).join(' · '), p.area ? p.area.en : latin(p.region))}</span>
												<span className="quest-place-option-zone">{p.zone || ''}</span>
											</button>
										</li>
									))}
									{found.length ? null : <li className="quest-place-empty">{L('内置城市库里没有找到,换个写法试试,或在下面直接写经纬度', 'No match in the built-in city list. Try another spelling, or enter the coordinates below.')}</li>}
								</ul>
							) : null}
						</div>
						{name ? <div className="quest-place-current"><XQIcon name="globe" /><span className="quest-place-name">{name}</span></div> : null}
						<div className="quest-field-row">
							{degree('lat', L('纬度', 'Latitude'), L('北纬为正,南纬为负', 'North is positive, south is negative'), L('写成 -90 到 90 之间的数', 'Enter a number from -90 to 90'))}
							{degree('lon', L('经度', 'Longitude'), L('东经为正,西经为负', 'East is positive, west is negative'), L('写成 -180 到 180 之间的数', 'Enter a number from -180 to 180'))}
						</div>
						<div className="quest-field">
							<span className="quest-field-label">{L('时区', 'Time zone')}</span>
							<div className="quest-zone-row">
								{zone === null ? null : <input className="quest-input quest-input-zone" type="text" value={zone} aria-label={L('时区', 'Time zone')} placeholder="+08:00" onChange={(e)=>setZone(e.target.value.trim())} />}
								<XQButton size="large" onClick={()=>setZone(zone === null ? '' : null)}>{zone === null ? L('手动填写', 'Enter manually') : L('改回按地点自动', 'Set from place')}</XQButton>
							</div>
							{tried && badZone ? <div className="quest-field-error" role="alert">{L('时区写成 +08:00 这样的形式', 'Enter the time zone like +08:00')}</div>
								: <div className="quest-field-hint">{zone === null ? L('按地点和日期自动推算,含夏令时', 'Set automatically from the place and date, including daylight saving time') : L('按你填写的时区计算', 'Uses the time zone you entered')}</div>}
						</div>
						<div className="quest-sheet-actions">
							<XQButton type="primary" size="large" onClick={done}>{L('用这里', 'Use this place')}</XQButton>
						</div>
					</section>
				</div>
			</aside>
		</div>
	);
}

export default function GeoCoordModal({ children, lat, lng, date, onOk }){
	const [open, setOpen] = useState(false);
	const opener = useRef(null);
	const start = (e)=>{ if(e){ e.preventDefault(); opener.current = e.currentTarget; } setOpen(true); };
	const close = ()=>{ setOpen(false); if(opener.current && opener.current.isConnected){ opener.current.focus(); } };
	if(!isValidElement(children)){ return children || null; }
	// 贴到应用根上:页面自己是一层叠放范围,留在里面会被别的板盖住
	const root = typeof document === 'undefined' ? null : (document.querySelector('.quest-app') || document.body);
	return (
		<>
			{cloneElement(children, { onClick: (e)=>{ if(children.props.onClick){ children.props.onClick(e); } start(e); } })}
			{open && root ? createPortal(<PlaceDialog lat={lat} lng={lng} date={date} onClose={close} onPick={(rec)=>{ close(); if(onOk){ onOk(rec); } }} />, root) : null}
		</>
	);
}
