// 통계: 숫자 세어 올리기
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
