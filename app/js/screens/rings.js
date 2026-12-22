// 통계: 애플 워치식 고리와 숫자 세어 올리기. 시안 rings() 를 옮김: 한 바퀴 = 지난 같은 기간 평균, 넘친 만큼 진한 색으로 한 번 더.
const C = 64;
const pt = (r, f) => { const a = f * 2 * Math.PI; return [C + r * Math.sin(a), C - r * Math.cos(a)]; };

/** items: [{vars, ratio}] 바깥 고리부터. vars = 아기 색(--c --tint --cink)을 정하는 style 글자 */
export function drawRings(svg, items) {
  const n = items.length;
  const step = n <= 2 ? 18 : n === 3 ? 16 : 13, sw = n <= 3 ? 14 : 11;
  const id = 'cap' + Math.random().toString(36).slice(2, 7);
  let s = `<defs><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="1.4" flood-opacity=".4"/></filter></defs>`;
  items.forEach(({ vars, ratio }, i) => {
    const r = 56 - i * step, d = i * 0.15;
    s += `<g style="${vars}"><circle class="trk" cx="${C}" cy="${C}" r="${r}" fill="none" stroke="var(--tint)" stroke-width="${sw}"/>`;
    const f = Math.min(ratio, 1);
    if (f >= 0.9999) s += `<circle class="dr tr" pathLength="1" style="--d:${d}s" transform="rotate(-90 ${C} ${C})" cx="${C}" cy="${C}" r="${r}" fill="none" stroke="var(--c)" stroke-width="${sw}"/>`;
    else if (f > 0.004) {
      const [x0, y0] = pt(r, 0), [x1, y1] = pt(r, f);
      s += `<path class="dr tr" pathLength="1" style="--d:${d}s" d="M${x0} ${y0}A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="var(--c)" stroke-width="${sw}" stroke-linecap="round"/>`;
    }
    const e = Math.min(ratio - 1, 1);
    if (e > 0.004) {
      const [x0, y0] = pt(r, 0);
      const arc = e >= 0.9999
        ? `M${x0} ${y0}A${r} ${r} 0 1 1 ${x0} ${(C + r).toFixed(1)}A${r} ${r} 0 1 1 ${x0} ${y0}`
        : (() => { const [x1, y1] = pt(r, e); return `M${x0} ${y0}A${r} ${r} 0 ${e > 0.5 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; })();
      s += `<path class="dr ov" pathLength="1" style="--d:${1 + d}s" d="${arc}" fill="none" stroke="var(--cink)" stroke-width="${sw}" stroke-linecap="round" filter="url(#${id})"/>`;
    }
    s += '</g>';
  });
  svg.innerHTML = s;
}

// ── 숫자 세어 올리기 ──
const r1 = (x) => Math.round(x * 10) / 10;
const durHtml = (m) => {
  m = Math.round(m);
  if (m <= 0) return '–';
  const h = Math.floor(m / 60), mm = m % 60;
  return (h ? `${h}<small>시간</small>` : '') + (mm || !h ? `${h ? ' ' : ''}${mm}<small>분</small>` : '');
};
export const FMT = { int: (v) => String(Math.round(v)), dec: (v) => String(r1(v)), dur: durHtml };
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let raf = 0;
/** root 안의 [data-count] 를 0에서 최종값까지 1초에 세어 올림. animate 가 거짓이거나 동작 줄이기면 바로 최종값. 다 세면 done() (시험이 상태로 기다림). 계산은 하지 않고 글자만 바꿈. */
export function countUp(root, animate, done) {
  cancelAnimationFrame(raf);
  const els = [...root.querySelectorAll('[data-count]')].map((el) => ({ el, to: Number(el.dataset.count), f: FMT[el.dataset.fmt || 'int'] }));
  const put = (v) => els.forEach((x) => { x.el.innerHTML = x.f(v === 1 ? x.to : x.to * v); });
  if (!animate || reducedMotion()) { put(1); done?.(); return; }
  put(0);
  let t0 = null;
  const step = (t) => {
    if (t0 === null) t0 = t;
    const p = Math.min(1, (t - t0) / 1000);
    put(p === 1 ? 1 : 1 - (1 - p) ** 3);
    if (p < 1) raf = requestAnimationFrame(step); else done?.();
  };
  raf = requestAnimationFrame(step);
}
export const stopCount = () => cancelAnimationFrame(raf);
