// 头显版「命盘」面板:存过的命盘 + 编辑当前这一盘(日期 / 时间 / 地点 / 时区)。
// 头显里用手柄射线或手势点,控件一律大块;地名全程离线查内置城市库。
import React, { useEffect, useRef, useState } from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import { XQButton, XQPopconfirm } from '../components/xq-ui';
import XQIcon from '../components/xq-icons';
import {
	QUEST_YEAR_MIN, QUEST_YEAR_MAX, validateProfile, normalizeTime, deviceNowProfile,
	searchPlaces, zoneForPlace, profileSummary,
} from './questProfile';
import { newProfileId } from './questStore';

function FieldError({ text }){
	return text ? <div className="quest-field-error" role="alert">{text}</div> : null;
}

export default function ProfilePanel({ open, profile, profiles, onApply, onDelete, onClose }){
	const [draft, setDraft] = useState(profile);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState([]);
	const [searching, setSearching] = useState(false);
	const [touched, setTouched] = useState(false);
	const searchSeq = useRef(0);
	const closeRef = useRef(null);

	// 打开的那一刻(关 → 开)才重置草稿并把焦点放到「关闭」;开着时外面的命盘变了(如「此刻」异步定位到城市),
	// 用户还没动过就跟着换,动过就不碰 —— 免得正填着的内容被冲掉、焦点被拽走
	const profileRef = useRef(profile);
	profileRef.current = profile;
	const editedRef = useRef(false);   // 这次打开后用户改过任何一项(update 里置位)
	useEffect(()=>{
		if(open){
			editedRef.current = false;
			setDraft(profileRef.current);
			setQuery('');
			setResults([]);
			setTouched(false);
			if(closeRef.current){ closeRef.current.focus(); }
		}
	}, [open]);
	useEffect(()=>{
		if(open && !editedRef.current){
			setDraft(profile);
		}
	}, [profile]);   // eslint-disable-line react-hooks/exhaustive-deps

	useEffect(()=>{
		const q = query.trim();
		if(!q){
			setResults([]);
			setSearching(false);
			return undefined;
		}
		const seq = ++searchSeq.current;
		setSearching(true);
		const t = setTimeout(()=>{
			searchPlaces(q, { date: draft.date }).then((list)=>{
				if(seq === searchSeq.current){
					setResults(list);
					setSearching(false);
				}
			}).catch(()=>{
				if(seq === searchSeq.current){
					setResults([]);
					setSearching(false);
				}
			});
		}, 180);
		return ()=>clearTimeout(t);
	}, [query, draft.date]);

	useEffect(()=>{
		if(!open){
			return undefined;
		}
		const onKey = (e)=>{ if(e.key === 'Escape'){ onClose(); } };
		window.addEventListener('keydown', onKey);
		return ()=>window.removeEventListener('keydown', onKey);
	}, [open, onClose]);

	if(!open){
		return null;
	}

	const { errors } = validateProfile(draft);
	const showErr = (k)=>(touched ? errors[k] : null);
	const update = (patch)=>{ editedRef.current = true; setDraft((d)=>{
		const next = { ...d, ...patch };
		// 日期变了、时区按地点自动:重新推该日期的时区(夏令时随日期变)
		if(next.zoneAuto !== false && next.place && (patch.date || patch.place)){
			const z = zoneForPlace(next.place, next.date);
			if(z){ next.zone = z; }
		}
		return next;
	}); };

	const pickPlace = (place)=>{
		update({ place, zoneAuto: true });
		setQuery('');
		setResults([]);
	};

	const apply = (asNew)=>{
		setTouched(true);
		const fixed = { ...draft, time: normalizeTime(draft.time) };
		if(!validateProfile(fixed).ok){
			return;
		}
		const id = asNew || !fixed.id || fixed.id === 'now' ? newProfileId() : fixed.id;
		onApply({ ...fixed, id, name: (fixed.name || '').trim() || '未命名' }, { save: true });
	};

	return (
		<div className="quest-sheet-layer">
			<button type="button" className="quest-sheet-scrim" aria-label="关闭命盘面板" onClick={onClose} />
			<aside className="quest-sheet" role="dialog" aria-modal="true" aria-label="命盘">
				<header className="quest-sheet-head">
					<h2 className="quest-sheet-title">命盘</h2>
					<XQButton ref={closeRef} size="large" onClick={onClose}>关闭</XQButton>
				</header>

				<div className="quest-sheet-body">
					<section className="quest-sheet-section">
						<div className="quest-sheet-section-head">
							<h3 className="quest-sheet-subtitle">编辑这一盘</h3>
							<XQButton size="large" iconName="clock" onClick={()=>{ editedRef.current = true; deviceNowProfile().then((p)=>{ setDraft((d)=>({ ...p, id: d.id, name: d.name })); setTouched(false); }); }}>
								换成此刻
							</XQButton>
						</div>

						<label className="quest-field">
							<span className="quest-field-label">名称</span>
							<input
								className="quest-input" type="text" value={draft.name || ''} maxLength={40}
								placeholder="例如 本人 / 客户甲"
								onChange={(e)=>update({ name: e.target.value })}
							/>
						</label>

						<div className="quest-field-row">
							<label className="quest-field">
								<span className="quest-field-label">日期</span>
								<input
									className="quest-input" type="date" value={draft.date || ''}
									min={`${QUEST_YEAR_MIN}-01-01`} max={`${QUEST_YEAR_MAX}-12-31`}
									onChange={(e)=>update({ date: e.target.value })}
								/>
								<FieldError text={showErr('date')} />
							</label>
							<label className="quest-field">
								<span className="quest-field-label">时间</span>
								<input
									className="quest-input" type="time" step="1" value={draft.time || ''}
									onChange={(e)=>update({ time: e.target.value })}
								/>
								<FieldError text={showErr('time')} />
							</label>
						</div>

						<div className="quest-field">
							<span className="quest-field-label">地点</span>
							<div className="quest-place-current">
								<XQIcon name="globe" />
								<span className="quest-place-name">{draft.place ? (draft.place.name || '自选坐标') : '未选'}</span>
								{draft.place ? <span className="quest-place-coord">{draft.place.lat} {draft.place.lon}</span> : null}
							</div>
							<input
								className="quest-input" type="search" value={query}
								placeholder="输入城市名查找,中文或英文都行"
								aria-label="查找地点"
								onChange={(e)=>setQuery(e.target.value)}
							/>
							<FieldError text={showErr('place')} />
							{query.trim() ? (
								<ul className="quest-place-results" aria-label="地点候选">
									{results.map((r)=>(
										<li key={`${r.gpsLat},${r.gpsLon},${r.name}`}>
											<button type="button" className="quest-place-option" onClick={()=>pickPlace(r)}>
												<span className="quest-place-option-name">{r.name}</span>
												<span className="quest-place-option-region">{[r.region, r.en].filter(Boolean).join(' · ')}</span>
												<span className="quest-place-option-zone">{r.zone || ''}</span>
											</button>
										</li>
									))}
									{!searching && results.length === 0 ? <li className="quest-place-empty">内置城市库里没有找到,换个写法试试(例如省名 + 城市名)</li> : null}
								</ul>
							) : null}
						</div>

						<div className="quest-field">
							<span className="quest-field-label">时区</span>
							<div className="quest-zone-row">
								<input
									className="quest-input quest-input-zone" type="text" value={draft.zone || ''}
									disabled={draft.zoneAuto !== false}
									aria-label="时区"
									onChange={(e)=>update({ zone: e.target.value.trim() })}
								/>
								<XQButton
									size="large"
									onClick={()=>{
										if(draft.zoneAuto === false){
											update({ zoneAuto: true, place: draft.place });
										}else{
											update({ zoneAuto: false });
										}
									}}
								>
									{draft.zoneAuto === false ? '改回按地点自动' : '手动填写'}
								</XQButton>
							</div>
							<div className="quest-field-hint">
								{draft.zoneAuto === false ? '按你填写的时区计算' : '按地点和日期自动推算,含夏令时'}
							</div>
							<FieldError text={showErr('zone')} />
						</div>

						<div className="quest-sheet-actions">
							<XQButton type="primary" size="large" onClick={()=>apply(false)}>排盘</XQButton>
							{draft.id && draft.id !== 'now' ? (
								<XQButton size="large" onClick={()=>apply(true)}>另存为新命盘</XQButton>
							) : null}
						</div>
					</section>

					<section className="quest-sheet-section">
						<h3 className="quest-sheet-subtitle">存过的命盘</h3>
						{profiles.length === 0 ? (
							<div className="quest-empty">排过的盘会自动存在这台头显上,下次直接点开</div>
						) : (
							<ul className="quest-profile-list">
								{profiles.map((p)=>(
									<li key={p.id} className={`quest-profile-item${p.id === profile.id ? ' is-current' : ''}`}>
										<button type="button" className="quest-profile-open" onClick={()=>onApply(p, { save: false })}>
											<span className="quest-profile-name">{p.name}</span>
											<span className="quest-profile-summary">{profileSummary(p)}</span>
										</button>
										<XQPopconfirm
											title={`删除「${p.name}」?`}
											description="只删这台头显上存的这一条,删了找不回"
											okText="删除" cancelText="留着"
											onConfirm={()=>onDelete(p.id)}
										>
											<XQButton size="large" iconName="delete" aria-label={`删除 ${p.name}`} />
										</XQPopconfirm>
									</li>
								))}
							</ul>
						)}
					</section>
				</div>
			</aside>
		</div>
	);
}
