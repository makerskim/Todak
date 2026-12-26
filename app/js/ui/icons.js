// 시안(design/시안.src.html)의 아이콘 그대로: 선 아이콘 P, 앱 아이콘, 가게 로고.
const P={
bell:'<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
zz:'<path d="M4 6h6l-6 7h6M13 11h7l-7 8h7"/>',
sun:'<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
fam:'<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c.5-3.6 2.8-5.5 6-5.5s5.5 1.9 6 5.5"/><path d="M16 5.6a3.2 3.2 0 0 1 0 5.9M18 14.5c1.7.8 2.7 2.5 3 5"/>',
invite:'<circle cx="10" cy="8.5" r="3.3"/><path d="M4 19.5c.5-3.6 2.8-5.5 6-5.5 1.3 0 2.5.3 3.5.9M18 14v6M15 17h6"/>',
tick:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
bottle:'<path d="M9 2.5h6M10 2.5v2.3c0 .5-.2 1-.5 1.4L8 8.3c-.3.4-.5.9-.5 1.4V19a2.5 2.5 0 0 0 2.5 2.5h4a2.5 2.5 0 0 0 2.5-2.5V9.7c0-.5-.2-1-.5-1.4l-1.5-2.1c-.3-.4-.5-.9-.5-1.4V2.5"/><path d="M7.5 12.5h3M7.5 15.5h2"/>',
breast:'<circle cx="8.5" cy="10" r="3.2"/><path d="M3.5 21c.6-3.3 2.4-5.2 5-5.2"/><path d="M13.5 4.5c3.8.5 6.5 3.6 6.5 7.6 0 4.6-3.3 8.3-7.3 8.9"/><circle cx="13.6" cy="12.6" r=".9" fill="currentColor"/>',
temp:'<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0Z"/><path d="M12 9v7"/>',
moon:'<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
drop:'<path d="M12 21.5a6.5 6.5 0 0 0 6.5-6.5c0-4.2-6.5-12-6.5-12S5.5 10.8 5.5 15a6.5 6.5 0 0 0 6.5 6.5Z"/>',
poo:'<path d="M5.5 20h13a2.7 2.7 0 0 0 .6-5.3A3.2 3.2 0 0 0 16 10.5h-.6A3 3 0 0 0 12.5 6 2.4 2.4 0 0 1 10 3.5c-.5 1.6-1 2.6-2.6 3.4A3.2 3.2 0 0 0 7.5 13 2.7 2.7 0 0 0 5.5 20Z"/>',
scale:'<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M8 10.5a5.5 5.5 0 0 1 8 0"/><path d="m12 12.5 1.6-2.2"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
more:'<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>',
sync:'<path d="M20 11a8 8 0 0 0-14.3-4.6L4 8.5"/><path d="M4 3.5v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.6l1.7-2.1"/><path d="M20 20.5v-5h-5"/>',
link:'<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
mic:'<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M18.5 11a6.5 6.5 0 0 1-13 0M12 17.5v4"/>',
image:'<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m20.5 15.5-4.5-4.5-8.5 8.5"/>',
camera:'<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z"/><circle cx="12" cy="12.8" r="3.3"/>',
chev:'<path d="m9.5 6 6 6-6 6"/>',note:'<rect x="5" y="3.5" width="14" height="17" rx="3"/><path d="M9 9h6M9 13h6M9 17h3"/>',left:'<path d="m14.5 6-6 6 6 6"/>',right:'<path d="m9.5 6 6 6-6 6"/>',
home:'<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"/>',
today:'<rect x="4" y="4" width="16" height="16.5" rx="3"/><path d="M4 9h16M8.5 2.5v3M15.5 2.5v3"/>',
stats:'<path d="M5 20v-7M12 20V5M19 20v-10"/>',
gear:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
handle:'<path d="M6 9h12M6 15h12"/>',
qr:'<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.5"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.5"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.5"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 20.5h1M20.5 14v1"/>',
phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.5 18.5h3"/>',
user:'<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6"/>',
logout:'<path d="M14 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h7"/><path d="M11 12h9.5M17 8.5l3.5 3.5-3.5 3.5"/>',
swap:'<path d="M4.5 8.5h14M15 5l3.5 3.5L15 12"/><path d="M19.5 15.5h-14M9 12l-3.5 3.5L9 19"/>',
ruler:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M7 7h4M7 11h2.5M7 15h4M7 19h2.5"/>',
// 새 버튼 아이콘 12개(9판 시안, 설계 14.6) — CUSTOM_ICONS 순서
blocks:'<rect x="3.5" y="12.5" width="8" height="8" rx="2"/><rect x="12.5" y="12.5" width="8" height="8" rx="2"/><rect x="8" y="3.5" width="8" height="8" rx="2"/>',
bath:'<path d="M3.5 12h17v2a5.5 5.5 0 0 1-5.5 5.5H9A5.5 5.5 0 0 1 3.5 14Z"/><path d="M6.5 12V6.2a2.2 2.2 0 0 1 4.2-.9"/><path d="M7.5 19.5 6.5 21.5M16.5 19.5l1 2"/>',
stroller:'<path d="M12 3.5a8 8 0 0 1 8 8h-8Z"/><path d="M3 6h2.5l1.8 5.5H20a6 6 0 0 1-6 6h-3a5 5 0 0 1-4.3-2.4"/><circle cx="8.5" cy="20" r="1.5"/><circle cx="16.5" cy="20" r="1.5"/>',
pill:'<rect x="2.8" y="8.5" width="18.4" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="m9.5 9.5 5 5"/>',
bowl:'<path d="M3.5 11.5h17a8.5 8 0 0 1-17 0Z"/><path d="M9 19.5h6"/><path d="M14.5 3.5 12 11.5"/>',
diaper:'<path d="M3.5 6.5h17V11a8.5 8.5 0 0 1-17 0Z"/><path d="M3.8 10.5a4.5 4.5 0 0 1 4.7 4.5M20.2 10.5a4.5 4.5 0 0 0-4.7 4.5"/>',
book:'<path d="M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z"/><path d="M12 6.5V20"/>',
music:'<path d="M9 17.5V5.5l11-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/>',
star:'<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z"/>',
heart:'<path d="M12 20s-8-4.7-8-10.3A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.4C20 15.3 12 20 12 20Z"/>',
hand:'<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.5v-6a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10.5v-4a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.3a6 6 0 0 1-4.8-2.4l-2.4-3.2a1.5 1.5 0 0 1 2.3-1.9L8 16"/>',
bottle2:'<path d="M10.5 2.5h3l.6 3h-4.2Z"/><rect x="7.5" y="5.5" width="9" height="16" rx="3"/><path d="M7.5 10h9M10.5 13.5h3M10.5 16.5h3"/>'
};

/** 설정에서 새 버튼에 고를 수 있는 아이콘(시안 순서) */
export const CUSTOM_ICONS = ['blocks', 'bath', 'stroller', 'pill', 'bowl', 'diaper', 'book', 'music', 'star', 'heart', 'hand', 'bottle2'];

const stroke = (n, w) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

/** 선 아이콘 svg 글자. w는 선 굵기(탭바에서 지금 탭은 2.2). */
export function icon(name, w = 1.8) {
  if (!(name in P)) throw new Error('없는 아이콘: ' + name);
  return stroke(name, w);
}
export const iconNames = Object.keys(P);

const X = {
 app:(()=>{const c=24,pt=(r,f)=>{const a=f*2*Math.PI;return (c+r*Math.sin(a)).toFixed(2)+' '+(c-r*Math.cos(a)).toFixed(2)};const arc=(r,a,b,col,w,d)=>`<path class="dr" pathLength="1" style="--d:${d}s" d="M${pt(r,a)}A${r} ${r} 0 ${b-a>.5?1:0} 1 ${pt(r,b)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;return `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="#EBF0FD" stroke-width="6"/><circle cx="24" cy="24" r="11" fill="none" stroke="#FDF0E9" stroke-width="6"/>${arc(19,.02,.3,'#3366E6',6,.1)}${arc(19,.42,.66,'#3366E6',6,.25)}${arc(19,.78,.92,'#3366E6',6,.4)}${arc(11,.08,.4,'#E86A32',6,.2)}${arc(11,.55,.85,'#E86A32',6,.35)}<circle class="pp" style="--d:.7s" cx="24" cy="24" r="2.6" fill="#191B20"/></svg>`})(),
 kakao:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#000" d="M12 4C7 4 3 7.1 3 11c0 2.5 1.7 4.7 4.2 6l-.9 3.4c-.1.3.3.6.5.4l4-2.7c.4 0 .8.1 1.2.1 5 0 9-3.1 9-7s-4-7.2-9-7.2Z"/></svg>',
 google:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.6a4.8 4.8 0 0 1-2.1 3.1v2.6h3.4c2-1.8 3.1-4.5 3.1-7.5Z"/><path fill="#34A853" d="M12 22.5c2.8 0 5.2-.9 6.9-2.5l-3.4-2.6c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.7v2.7a10.5 10.5 0 0 0 9.3 5.7Z"/><path fill="#FBBC05" d="M6.2 14.1a6.3 6.3 0 0 1 0-4V7.4H2.7a10.5 10.5 0 0 0 0 9.4l3.5-2.7Z"/><path fill="#EA4335" d="M12 5.7c1.5 0 2.9.5 4 1.6l3-3A10.5 10.5 0 0 0 2.7 7.4l3.5 2.7C7 7.5 9.3 5.7 12 5.7Z"/></svg>',
 drive:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0F9D58" d="M8 3 1 15l3.5 6 7-12Z"/><path fill="#FFBA00" d="M8 3h8l7 12h-7.6Z"/><path fill="#2684FC" d="M4.5 21h15l3.5-6H8.1Z"/></svg>',
 sheet:'<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="#0F9D58" d="M14 2H6.5A1.5 1.5 0 0 0 5 3.5v17A1.5 1.5 0 0 0 6.5 22h11a1.5 1.5 0 0 0 1.5-1.5V7Z"/><path fill="#87CEAC" d="M14 2v5h5Z"/><path fill="#fff" d="M8 11h8v7H8Zm1 1v1.5h2.5V12Zm3.5 0v1.5H15V12ZM9 14.5V17h2.5v-2.5Zm3.5 0V17H15v-2.5Z"/></svg>'
};

/** 토닥 앱 아이콘(고리 두 겹) svg 글자. */
export const appIcon = () => X.app;
/** 카카오·구글·드라이브·시트 로고 svg 글자. */
export const brand = (name) => X[name];
