// 화면 모드: 'auto'(기기 설정 따름) · 'light'(화이트) · 'dark'(블랙). 이 기기에만 저장(bl.theme).
const KEY = 'bl.theme';
export const THEMES = ['auto', 'light', 'dark'];
export function getTheme() {
  try { const v = localStorage.getItem(KEY); return THEMES.includes(v) ? v : 'auto'; } catch (e) { return 'auto'; }
}
export function applyTheme(t = getTheme()) {
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  // 상태 표시줄 색도 맞춤
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
    if (t === 'auto') { m.setAttribute('content', m.media.includes('dark') ? '#111215' : '#F4F5F7'); return; }
    m.setAttribute('content', dark ? '#111215' : '#F4F5F7');
  });
}
export function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch (e) { /* 저장 못 함 */ }
  applyTheme(t);
}
