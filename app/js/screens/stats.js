// 통계(시안 ⑨): [그래프|목록], 기간, 아기, 카드 3장(수유·수면·기저귀). 계산은 stats-data.js(→ stats.js)가 렌더마다 한 번.
// 숫자가 세어 올라가는 것은 처음·바꿀 때만. 사본이 다시 와도 값이 같으면 다시 안 그림.
import { registerScreen, playScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { seg } from '../ui/seg.js';
import { durText } from '../time.js';
import { visibleBabies, babyVars } from './home/common.js';
import { PERIODS, PREV_LABEL, rangeLabel, vs, buildStats, dot } from './stats-data.js';
import { drawRings, countUp, stopCount } from './rings.js';
import { drawChart } from './chart.js';

let root = null, unsub = null, parts = null, onResize = null, rt = 0, queued = false;
let mode = 0, per = 1, filter = null, sig = '', charts = [];

const DASH = '–';
const dur = (m) => (m > 0 ? durText(m) : DASH);
const hmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const sign = (c) => (c.pct === null || c.pct === 0 ? '' : c.up ? '+' : '−');

// 카드 정의: 고리 숫자(값, 세어 올리는 모양, 단위), 추세선 눈금, 보조 줄
const CARDS = [
  { key: 'feed', ic: 'bottle', title: '하루 수유량', fmt: 'int', unit: 'ml', pick: (r) => r.feed.map((x) => x.dailyMl), tick: { unit: 1, minSpan: 100, f: (v) => `${Math.round(v)}ml` },
    minis: [
      ['수유 간격', (r, i) => dur(r.feed[i].gapMin)],
      ['1회 양', (r, i) => (r.feed[i].perFeedMl ? `${r.feed[i].perFeedMl}ml` : DASH)],
      ['하루 횟수', (r, i) => `${r.feed[i].perDay}회`],
      ['모유 시간', (r, i) => dur(r.feed[i].breastMinPerDay)],
    ] },
  { key: 'sleep', ic: 'moon', title: '하루 수면', fmt: 'dur', unit: '', pick: (r) => r.sleep.map((x) => x.dailyMin), tick: { unit: 60, minSpan: 120, f: (v) => (Math.round(v) % 60 === 0 ? `${Math.round(v) / 60}시간` : hmm(Math.round(v))) },
    minis: [
      ['밤 최장', (r, i) => dur(r.sleep[i].longestNightMin)],
      ['낮잠', (r, i) => `${r.sleep[i].napCount}회 · ${dur(r.sleep[i].napMin)}`],
    ] },
  { key: 'diaper', ic: 'drop', title: '하루 기저귀', fmt: 'dec', unit: '회', pick: (r) => r.diaper.map((x) => x.total), tick: { unit: 1, minSpan: 2, f: (v) => `${Math.round(v * 10) / 10}회` },
    minis: [
      ['소변', (r, i) => `${r.diaper[i].pee}회`],
      ['대변', (r, i) => `${r.diaper[i].poo}회`],
    ] },
];

const none = () => h('div', { class: 'none' }, '기록 없음');
const cnt = (v, fmt) => h('span', { class: 'cnt', 'data-count': String(v), 'data-fmt': fmt });

function ringValue(c, row, cur, prevVal) {
  const has = row.has[c.key];
  const ch = vs(cur, prevVal);
  const v = h('div', { class: 'v' });
  if (!has) { v.append(h('span', { class: 'nov' }, '기록 없음')); return { v, ratio: 0, ch }; }
  v.append(cnt(cur, c.fmt));
  if (c.unit) v.append(h('small', {}, c.unit));
  if (ch.pct !== null) v.append(h('em', { class: ch.up && ch.pct > 0 ? '' : 'dn' }, sign(ch), cnt(ch.pct, 'int'), '%'));
  return { v, ratio: prevVal ? cur / prevVal : cur > 0 ? 1 : 0, ch };
}

function trendSpec(c, model) {
  const { range } = model;
  return { unit: c.tick.unit, minSpan: c.tick.minSpan, tick: c.tick.f, names: model.rows.length > 1, startDay: model.chartStart, endDay: range.to - 86400e3 };
}

function cardEl(c, model, multi) {
  const { rows, range } = model;
  const el = h('div', { class: 'card', 'data-card': c.key });
  el.append(h('div', { class: 'ch' }, h('span', { html: icon(c.ic) }), c.title, h('small', { class: 'num' }, rangeLabel({ from: model.labelFrom, to: range.to }))));
  if (!rows.some((r) => r.has[c.key])) { el.append(none()); return el; }
  const rv = h('div', { class: 'rv num' });
  const items = [];
  rows.forEach((row) => {
    const [cur, prev] = c.pick(row);
    const { v, ratio } = ringValue({ ...c }, row, cur, prev);
    rv.append(h('div', { style: babyVars(row.baby), 'data-baby': row.baby.id }, h('div', { class: 'n' }, row.baby.name), v));
    items.push({ vars: babyVars(row.baby), ratio });
  });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'rings'); svg.setAttribute('viewBox', '0 0 128 128'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${c.title} 고리`);
  drawRings(svg, items);
  el.append(h('div', { class: 'ringrow' }, svg, rv));
  el.append(h('div', { class: 'sub2' }, '추세 · 7일 평균'));
  const ch = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ch.setAttribute('class', 'chart'); ch.setAttribute('width', '100%'); ch.setAttribute('role', 'img'); ch.setAttribute('aria-label', `${c.title} 추세선`);
  el.append(ch);
  charts.push({ svg: ch, series: rows.filter((r) => r.has[c.key]).map((r) => ({ id: r.baby.id, name: r.baby.name, vars: babyVars(r.baby), pts: r.trend[c.key] })), spec: trendSpec(c, model) });
  const prevLabel = PREV_LABEL[model.period];
  for (const [label, fn] of c.minis) {
    const side = h('b', {});
    rows.forEach((row) => {
      const has = row.has[c.key];
      const box = multi ? h('div', { class: 'pb', style: babyVars(row.baby) }) : side;
      if (multi) box.append(h('i', { 'aria-hidden': 'true' }), h('span', { class: 'nm' }, row.baby.name));
      box.append(has ? fn(row, 0) : DASH);
      if (has) box.append(h('em', {}, `${prevLabel} ${fn(row, 1)}`));
      if (multi) side.append(box);
    });
    el.append(h('div', { class: 'mini num' + (multi ? ' multi' : '') }, h('span', {}, label), side));
  }
  return el;
}

function tableEl(model, multi) {
  const { rows } = model;
  if (!rows.some((r) => r.has.feed || r.has.sleep || r.has.diaper)) return h('div', { class: 'card' }, none());
  const full = rows.length <= 2; // 3명 이상 비교는 수유만(폭 320에서 좌우 스크롤이 없도록)
  const cols = full ? [['feed', 'bottle', '수유'], ['sleep', 'moon', '수면'], ['diaper', 'drop', '기저귀']] : [['feed', 'bottle', '수유']];
  const th1 = [h('th', { rowspan: 2, scope: 'col', class: 'dc' }, '날짜')];
  const th2 = [];
  rows.forEach((row) => {
    th1.push(h('th', { colspan: cols.length, scope: 'colgroup', 'data-baby': row.baby.id, class: 'bg', style: babyVars(row.baby) }, h('i', { 'aria-hidden': 'true' }), row.baby.name));
    cols.forEach(([, ic, name], j) => th2.push(h('th', { scope: 'col', class: 'sc' + (j === 0 ? ' g' : ''), 'aria-label': name, title: name, html: icon(ic, 2) })));
  });
  const n = rows[0].days.length;
  const body = [];
  for (let i = 0; i < n; i++) {
    const tds = [];
    rows.forEach((row) => {
      const d = row.days[i];
      cols.forEach(([k], j) => {
        const t = k === 'feed' ? d.ml : k === 'sleep' ? d.sleep : d.diapers;
        tds.push(h('td', { class: 'num' + (j === 0 ? ' g' : '') }, d.pre ? DASH : k === 'sleep' ? hmm(t) : String(t)));
      });
    });
    body.push(h('tr', {}, h('th', { scope: 'row', class: 'dc num' }, dot(rows[0].days[i].day)), tds));
  }
  const legend = h('div', { class: 'sub2 lg' }, h('span', { html: icon('bottle', 2) + '수유 ml' }), full ? [h('span', { html: icon('moon', 2) + '수면 시:분' }), h('span', { html: icon('drop', 2) + '기저귀 회' })] : null);
  return h('div', { class: 'card tcard' }, legend, h('table', { class: 'stbl' }, h('thead', {}, h('tr', {}, th1), h('tr', {}, th2)), h('tbody', {}, body)));
}

function nightOf() {
  const s = store.state.settings || {};
  return s.nightStart && s.nightEnd ? { from: s.nightStart, to: s.nightEnd } : undefined;
}

function build() {
  const title = h('h3', {}, '통계');
  const segEl = h('div', { class: 'sm' });
  const sg = seg(segEl, ['그래프', '목록'], mode, (i) => { mode = i; render(true); });
  const perEl = h('div', { class: 'filt per' });
  const bbEl = h('div', { class: 'filt bb' });
  const body = h('div', { class: 'sbody' });
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'top' }, title, segEl), perEl, bbEl, body));
  parts = { sg, perEl, bbEl, body };
}

function chips(babies) {
  parts.perEl.replaceChildren(...PERIODS.map(([k, label], i) => h('button', { type: 'button', class: 'tap' + (per === i ? ' sel' : ''), 'aria-pressed': String(per === i), onclick: () => { per = i; render(true); } }, label)));
  if (filter && !babies.some((b) => b.id === filter)) filter = null;
  parts.bbEl.hidden = babies.length < 2;
  parts.bbEl.replaceChildren(
    h('button', { type: 'button', class: 'tap' + (filter === null ? ' sel' : ''), 'aria-pressed': String(filter === null), onclick: () => { filter = null; render(true); } }, '비교'),
    ...babies.map((b) => h('button', { type: 'button', class: 'tap' + (filter === b.id ? ' sel' : ''), 'aria-pressed': String(filter === b.id), onclick: () => { filter = b.id; render(true); } }, h('i', { style: babyVars(b) + ';background:var(--c)' }), b.name)));
}

function render(force = false) {
  queued = false;
  if (!root || !parts) return;
  const now = Date.now();
  const babies = visibleBabies();
  if (filter && !babies.some((b) => b.id === filter)) filter = null;
  const shown = babies.filter((b) => !filter || b.id === filter);
  const records = store.list();
  let maxUp = 0;
  for (const r of records) if ((r.updated || 0) > maxUp) maxUp = r.updated || 0;
  const night = nightOf();
  const key = [mode, per, filter, records.length, maxUp, JSON.stringify(night), Math.floor(now / 86400e3), innerWidth, shown.map((b) => [b.id, b.name, b.color].join()).join('|')].join('#');
  if (!force && key === sig) return;
  const animate = force || sig === '';
  sig = key;
  parts.sg.set(mode);
  chips(babies);
  charts = [];
  const { body } = parts;
  if (!shown.length) { body.replaceChildren(h('div', { class: 'card' }, none())); return; }
  const model = { ...buildStats({ records, babies: shown, period: PERIODS[per][0], now, night }), period: PERIODS[per][0] };
  if (mode === 0) body.replaceChildren(...CARDS.map((c) => cardEl(c, model, shown.length > 1)));
  else body.replaceChildren(tableEl(model, shown.length > 1));
  for (const c of charts) drawChart(c.svg, c.series, c.spec, c.svg.getBoundingClientRect().width);
  countUp(body, animate);
  if (animate) playScreen();
}

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => render());
}

registerScreen('stats', {
  mount(el) {
    root = el; sig = '';
    build();
    unsub = store.subscribe(schedule);
    onResize = () => { clearTimeout(rt); rt = setTimeout(() => render(), 150); };
    window.addEventListener('resize', onResize);
    render(true);
  },
  unmount() {
    unsub?.(); unsub = null;
    window.removeEventListener('resize', onResize);
    clearTimeout(rt); stopCount();
    root = null; parts = null; charts = [];
  },
});
