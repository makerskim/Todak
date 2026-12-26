// 화면이 확대되지 않게(아이폰·아이패드는 touch-action 만으로 다 막히지 않음).
// 빠르게 두 번 누르면 두 번째는 기본 동작(확대)을 막고 누르기만 직접 보냄. 두 손가락 벌리기도 막음. 글을 쓰는 칸은 그대로 둠.
const GAP = 400, NEAR = 40, STILL = 10;
let last = null, from = null;

const editable = (el) => !!el.closest?.('input, textarea, select, [contenteditable]');

document.addEventListener('touchstart', (e) => {
  from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true, capture: true });

document.addEventListener('touchend', (e) => {
  const t = e.changedTouches[0], a = from;
  from = null;
  if (!t || !a || e.touches.length || Math.hypot(t.clientX - a.x, t.clientY - a.y) > STILL) { last = null; return; } // 밀기·여러 손가락
  const now = e.timeStamp, twice = last && now - last.t < GAP && Math.hypot(t.clientX - last.x, t.clientY - last.y) < NEAR;
  last = { t: now, x: t.clientX, y: t.clientY };
  if (!twice || e.defaultPrevented || !e.cancelable || editable(e.target)) return;
  e.preventDefault();
  // 막으면 브라우저가 누르기를 만들지 않으므로 그 자리의 것을 직접 누름
  const el = document.elementFromPoint(t.clientX, t.clientY);
  if (el && !el.closest(':disabled')) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY, detail: 1 }));
}, { passive: false });

for (const type of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(type, (e) => { if (!editable(e.target)) e.preventDefault(); }, { passive: false });
