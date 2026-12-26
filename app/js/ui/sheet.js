// 아래에서 올라오는 시트. 배경을 누르거나 손잡이를 아래로 끌거나 기기의 뒤로가기로 닫힘. 움직임은 시안의 sheetUp/sheetDown.
import { h } from './dom.js';
import { hideToast } from './toast.js';
import { layer } from '../back.js';

/** openSheet(내용, {onClose}) -> {el, close(saved?)}. close(true)는 저장 후 닫기라 onClose를 부르지 않음. */
export function openSheet(contentEl, { onClose } = {}) {
  hideToast();
  const scrim = h('div', { class: 'scrim' });
  const el = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'grab' }), contentEl);
  document.body.append(scrim, el);
  let done = false;
  const close = (saved = false) => {
    if (done) return; done = true;
    left();
    document.removeEventListener('keydown', onKey);
    scrim.classList.add('closing'); el.classList.add('closing');
    setTimeout(() => { scrim.remove(); el.remove(); }, 360);
    if (!saved && onClose) onClose();
  };
  const left = layer(() => close());
  const onKey = (e) => { if (e.key === 'Escape' && el.isConnected) close(); };
  document.addEventListener('keydown', onKey);
  scrim.addEventListener('click', () => close());

  // 아래로 끌기: 손잡이와 머리 쪽에서 시작(안쪽 바퀴·눈금·글 상자는 제외). 80px 넘게 끌거나 빠르게 놓으면 닫힘.
  let y0 = null, t0 = 0, dy = 0, cap = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.col, .rs, textarea, input, .nlist, button, .cta, .chip, .chips')) return;
    y0 = e.clientY; t0 = e.timeStamp; dy = 0; cap = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.clientY - y0);
    if (dy < 6 && !cap) return;
    if (!cap) { cap = true; el.setPointerCapture(e.pointerId); }
    el.style.animation = 'none'; el.style.transform = `translateY(${dy}px)`;
  });
  const release = (e) => {
    if (y0 === null) return;
    if (!cap) { y0 = null; return; }
    const fast = dy / Math.max(1, e.timeStamp - t0) > 0.6; y0 = null;
    el.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)';
    if (dy > 80 || (fast && dy > 20)) { el.style.transform = 'translateY(105%)'; close(); }
    else el.style.transform = '';
  };
  el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
  return { el, close };
}
