// 아주 작은 DOM 도우미. 화면 부품이 함께 쓴다.

/** h('div', {class:'a', onclick:fn, style:{...}|'...', dataset:{}, html:'<b>'}, ...자식) -> Element */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else for (const [p, x] of Object.entries(v)) (p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x)); }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => { if (Array.isArray(c)) c.forEach(add); else if (c != null && c !== false) el.append(c instanceof Node ? c : String(c)); };
  children.forEach(add);
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

/** 화면에 붙어 높이가 생길 때까지 기다렸다가 fn을 한 번 부른다(붙기 전에 만든 바퀴·눈금의 처음 위치용). */
export function whenLaid(el, fn) {
  let n = 0;
  const tick = () => { if (el.isConnected && el.clientHeight > 0) fn(); else if (++n < 120) requestAnimationFrame(tick); };
  tick();
}

/** 마우스로 끌어 세로 목록을 움직임(손가락은 기본 스크롤). step 단위로 맞춰 멈춤. */
export function dragScroll(el, step) {
  let y0 = null, st = 0;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') return; y0 = e.clientY; st = el.scrollTop; el.setPointerCapture(e.pointerId); el.style.scrollSnapType = 'none'; });
  el.addEventListener('pointermove', (e) => { if (y0 !== null) el.scrollTop = st - (e.clientY - y0); });
  const end = () => { if (y0 === null) return; y0 = null; el.style.scrollSnapType = ''; el.scrollTo({ top: Math.round(el.scrollTop / step) * step, behavior: 'smooth' }); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
