// 오늘 · 그래프(시안 ⑥): 24시간 시계(바깥 = 순서 1번 아기, 안쪽으로 쌓음), 범례, 합계 표. 시안의 dial() 그대로.
// 수면은 아기 색 막대, 수유는 점. 자정을 넘는 수면은 dialArcs가 날짜별로 잘라 줌.
import { h } from '../ui/dom.js';
import { hm, md, dateTitle, dayStart, durText } from '../time.js';
import { dialArcs, daySummary } from '../stats.js';
import { icon } from '../ui/icons.js';
import { babyVars } from './home/common.js';

const FONT = 'font-family="Pretendard, sans-serif"';
const C = 150, R0 = 116;

const pt = (r, t) => { const a = t / 24 * 2 * Math.PI; return [C + r * Math.sin(a), C - r * Math.cos(a)]; };
const arc = (r, a, b) => {
  const [x0, y0] = pt(r, a), [x1, y1] = pt(r, b);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${b - a > 12 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
};

/** 고리 간격과 굵기: 둘이면 시안 그대로(24, 18), 더 많으면 안쪽으로 촘촘히 */
function geometry(n) {
  const step = n > 1 ? Math.min(24, 64 / (n - 1)) : 24;
  return { step, sw: Math.min(18, step - 3) };
}

/** svg(#dial)에 시계를 그림. babies: 보이는 아기(순서대로), records: 지운 것 뺀 기록, day: 그 날 0시, now */
export function drawDial(svg, { babies, records, day, now }) {
  const { step, sw } = geometry(babies.length);
  const isToday = dayStart(now) === day, nowH = (now - day) / 3600e3;
  let s = '';
  for (let hh = 0; hh < 24; hh++) {
    if (hh % 6 === 0) continue;
    const [x0, y0] = pt(138, hh), [x1, y1] = pt(134, hh);
    s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="var(--faint)" stroke-width="1.5" stroke-linecap="round"/>`;
  }
  for (const l of [0, 6, 12, 18]) { const [x, y] = pt(138, l); s += `<text ${FONT} x="${x}" y="${y + 5}" font-size="15" font-weight="600" fill="var(--sub)" text-anchor="middle">${l}</text>`; }
  babies.forEach((b, i) => {
    const r = R0 - step * i, { sleep, feeds } = dialArcs(records, b.id, day, now), id = b.id;
    s += `<g style="${babyVars(b)}"><circle class="trk" data-baby="${id}" cx="${C}" cy="${C}" r="${r}" fill="none" stroke="var(--tint)" stroke-width="${sw}"/>`;
    for (const [a, z] of sleep) {
      let pa = a + .12, pz = Math.min(z, 23.99) - .12;
      if (pz <= pa) { const m = (a + Math.min(z, 23.99)) / 2; pa = m - .03; pz = m + .03; }
      s += `<path class="dr" data-baby="${id}" data-a="${a}" data-b="${z}" pathLength="1" style="--d:${(a / 24 * .8 + i * .1).toFixed(2)}s" d="${arc(r, pa, pz)}" fill="none" stroke="var(--c)" stroke-width="${sw}" stroke-linecap="round"/>`;
    }
    for (const t of feeds) {
      const [x, y] = pt(r, t);
      s += `<circle class="pp" data-baby="${id}" style="--d:${(.6 + t / 24 * .6).toFixed(2)}s" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>`;
    }
    s += '</g>';
  });
  const outer = R0 + sw / 2 + 2, inner = R0 - step * (babies.length - 1) - sw / 2 - 2;
  if (isToday) {
    // 아직 오지 않은 시간은 흐리게
    if (nowH < 23.9) s += `<path d="${arc((outer + inner) / 2, nowH + .05, 23.99)}" fill="none" stroke="var(--card)" stroke-opacity=".6" stroke-width="${outer - inner}"/>`;
    const [hx, hy] = pt(outer + 2, nowH), [ix, iy] = pt(Math.max(inner - 2, 30), nowH);
    s += `<line x1="${ix}" y1="${iy}" x2="${hx}" y2="${hy}" stroke="var(--now)" stroke-width="2.5" stroke-linecap="round"/><circle cx="${hx}" cy="${hy}" r="4" fill="var(--now)"/>`;
  }
  const big = isToday ? hm(now) : md(day), sub = isToday ? '지금' : dateTitle(day).split(' ')[2];
  s += `<text ${FONT} x="${C}" y="${C + 2}" font-size="30" font-weight="700" fill="var(--ink)" text-anchor="middle" letter-spacing="-0.6">${big}</text><text ${FONT} x="${C}" y="${C + 24}" font-size="15" font-weight="600" fill="var(--sub)" text-anchor="middle">${sub}</text>`;
  svg.innerHTML = s;
}

/** 범례: 아기마다 색 점 + 이름, 수면 막대, 수유 점 */
export const legend = (babies) => h('div', { class: 'legend' },
  babies.map((b) => h('span', { style: babyVars(b) }, h('i', { style: 'background:var(--c)' }), b.name)),
  h('span', {}, h('i', { class: 'bar' }), '수면'),
  h('span', {}, h('i', { class: 'dot' }), '수유'));

export const sleepText = (min) => (min ? durText(min) : '0분');

// 합계 표 줄: [이름, 아이콘, 전체, 아래 작은 글들]
const ROWS = [
  ['수유', 'bottle', (x) => `${x.feedMl}ml`, (x) => [x.perFeedMl === null ? null : `1회 평균 ${x.perFeedMl}ml`]],
  ['수면', 'moon', (x) => sleepText(x.sleepMin), (x) => [x.perSleepMin === null ? null : `1회 평균 ${durText(x.perSleepMin)}`]],
  ['기저귀', 'diaper', (x) => `${x.diapers}회`, (x) => [x.diaperGapMin === null ? null : `평균 간격 ${durText(x.diaperGapMin)}`, [h('i', {}, `소변 ${x.pee}`), ' ', h('i', {}, `· 대변 ${x.poo}`)]]],
];

/** 합계 표: 아기마다 한 칸에 전체(크게)와 1회 평균(작게). 줄을 누르면 onPick(항목): 목록이 그 항목만 보임. picked = 지금 고른 항목 */
export function summary(babies, records, day, now, picked, onPick) {
  const sums = babies.map((b) => daySummary(records, b.id, day, now));
  return h('div', { class: 'sum num' + (babies.length > 2 ? ' many' : ''), style: `--n:${babies.length}` },
    h('div', { class: 'r h' }, h('span', {}, ''), babies.map((b) => h('b', { style: babyVars(b), title: b.name }, b.name))),
    ROWS.map(([label, ic, big, small]) => h('button', { type: 'button', class: 'r tap' + (picked === label ? ' on' : ''), 'data-sum': label, 'aria-pressed': String(picked === label), 'aria-label': `${label}만 보기`, onclick: () => onPick(label) },
      h('span', { class: 'lb' }, h('i', { html: icon(ic, 1.9) }), label),
      sums.map((x, i) => h('span', { class: 'cell', style: babyVars(babies[i]) }, h('b', {}, big(x)), small(x).map((t) => (t ? h('small', {}, t) : null)))))));
}
