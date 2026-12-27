// 통계: 큰 숫자 세어 올리기
const MS = 700;
const html = {
  int: (v) => [[Math.round(v), '']],
  dur: (m) => { m = Math.round(m); const h = Math.floor(m / 60), mm = m % 60; return [...(h ? [[h, '시간']] : []), ...(mm || !h ? [[mm, '분']] : [])]; },
};
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let raf = 0;
const last = new Map(); // 자리(data-key)마다 마지막에 보인 값
/** 다음 세어 올리기를 0부터(통계를 새로 열 때) */
export const resetCount = () => last.clear();

/** root 안의 [data-count] 를 앞에 보인 값(없으면 0)에서 최종값까지 세어 올림. 값이 그대로면 안 움직임.
 *  시간은 "시간"과 "분"을 따로 세어 둘 다 한 방향으로만 감. 숫자 자리는 처음부터 최종 폭이라 옆으로 안 밀림. 다 세면 done(). */
export function countUp(root, animate, done) {
  cancelAnimationFrame(raf);
  const go = animate && !reducedMotion(), moves = [];
  for (const el of root.querySelectorAll('[data-count]')) {
    const to = Number(el.dataset.count), fmt = el.dataset.fmt || 'int', key = el.dataset.key || '', from = last.get(key);
    last.set(key, to);
    if (fmt === 'dur' && to <= 0) { el.textContent = '–'; continue; }
    const old = from === undefined ? [] : html[fmt](from);
    el.replaceChildren(...html[fmt](to).flatMap(([n, unit], i) => {
      const s = document.createElement('span'), a = go ? (unit ? old.find((x) => x[1] === unit)?.[0] : old[0]?.[0]) ?? 0 : n;
      s.className = 'dg'; s.textContent = n;
      if (a !== n) moves.push({ s, a, n });
      const u = unit && Object.assign(document.createElement('small'), { textContent: unit });
      return [i ? ' ' : '', s, u || ''];
    }));
  }
  if (!moves.length) { done?.(); return; }
  const w = moves.map((m) => m.s.getBoundingClientRect().width); // 모두 잰 뒤에 바꿈
  moves.forEach((m, i) => { m.s.style.minWidth = `${w[i]}px`; m.s.textContent = m.a; });
  let t0 = null;
  const step = (t) => {
    if (t0 === null) t0 = t;
    const p = Math.min(1, (t - t0) / MS), e = 1 - (1 - p) ** 3;
    for (const m of moves) m.s.textContent = Math.round(m.a + (m.n - m.a) * e);
    if (p < 1) raf = requestAnimationFrame(step); else done?.();
  };
  raf = requestAnimationFrame(step);
}
export const stopCount = () => cancelAnimationFrame(raf);
