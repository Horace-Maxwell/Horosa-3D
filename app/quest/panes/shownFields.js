// 交给桌面版页面看的那份排盘字段:地名按界面语言写(命盘里中文名、英文名都存着)。只改写法,不改盘;页面把整份字段交回来时 profileFromFields 认得出还是那座城
import { useMemo } from 'react';
import { getLang } from '../questI18n';
import { placeName } from '../questProfile';

export function useShownFields(fields, profile){
	const lang = getLang();
	return useMemo(()=>{
		const place = profile && profile.place, pos = fields && fields.pos;
		return place && pos && pos.value && pos.value === place.name ? { ...fields, pos: { ...pos, value: placeName(place) } } : fields;
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fields, profile, lang]);
}
