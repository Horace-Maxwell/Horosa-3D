// 某个时区的钟面文字('YYYY-MM-DD HH:mm:ss')→ 天文馆认的时刻对象(儒略日已算好)
import DateTime from '../components/comp/DateTime';

export function clockTime(text, zone){
	const dt = new DateTime();
	dt.setZone(zone);
	const t = dt.parse(text, 'YYYY-MM-DD HH:mm:ss');
	if(t && typeof t.calcJdn === 'function'){
		t.calcJdn();
	}
	return t;
}
