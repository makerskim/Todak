// 통계: 한 화면에 한 항목. 오른쪽 위 항목 버튼(수유량·수면·기저귀·체온·체중, 새 버튼 기록이 있으면 그 외)으로 바꿈. 그 아래 기간(1주~1년·기간)과 아기.
// 휴대폰은 [그래프|목록] 중 하나, 태블릿은 둘을 나란히(세로는 위아래). 계산은 stats-data.js(→ stats.js)가 렌더마다 한 번. 새 카드(예: 그 외)는 CARDS 에 한 줄 더하면 됨.
// 숫자가 세어 올라가는 것은 처음·바꿀 때만. 사본이 다시 와도 값이 같으면 다시 안 그림.
import { registerScreen, playScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { seg } from '../ui/seg.js';
import { durText, md, dayStart, hhmmOf } from '../time.js';
import { visibleBabies, babyVars } from './home/common.js';
import { PERIODS, rangeLabel, compareLabel, vs, buildStats, isWeekly } from './stats-data.js';
import { drawRings, countUp, stopCount } from './rings.js';
import { drawChart } from './chart.js';
import { openRange } from './stats-range.js';
import { customButtons } from './home/buttons.js';

const DAY = 86400e3;
const KEY = 'bl.statsPeriod';
let root = null, unsub = null, parts = null, onResize = null, rt = 0, queued = false;
let mode = 0, cat = loadCat(), filter = null, sig = '', charts = [];
let { per, custom } = loadPeriod();

function loadPeriod() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    const i = v && PERIODS.findIndex(([k]) => k === v.p);
    if (i >= 0) {
      const ok = typeof v.from === 'number' && typeof v.to === 'number' && v.from <= v.to;
      if (v.p !== 'custom' || ok) return { per: i, custom: ok ? { from: v.from, to: v.to } : null };
    }
  } catch { /* 없거나 깨졌으면 기본값 */ }
  return { per: 1, custom: null };
}
function savePeriod() {
  try { localStorage.setItem(KEY, JSON.stringify({ p: PERIODS[per][0], ...(custom || {}) })); } catch { /* 저장 못 해도 이번엔 그대로 */ }
}

const CAT_KEY = 'bl.statsItem';
function loadCat() { try { return localStorage.getItem(CAT_KEY) || 'feed'; } catch { return 'feed'; } }
function setCat(k) { cat = k; try { localStorage.setItem(CAT_KEY, k); } catch { /* 이번엔 그대로 */ } render(true); }
const wideQ = window.matchMedia('(min-width:768px)'); // 태블릿

const DASH = '–';
const TOGETHER = '소변·대변을 함께 갈면 기저귀 1회';
const dur = (m) => (m > 0 ? durText(m) : DASH);
const hmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const sign = (c) => (c.pct === null || c.pct === 0 ? '' : c.up ? '+' : '−');
const cnt = (v, fmt) => h('span', { class: 'cnt', 'data-count': String(v), 'data-fmt': fmt });
const none = () => h('div', { class: 'none' }, '기록 없음');
const times = (n) => `${n}회`;
const kg = (v) => `${v.toFixed(2)}kg`;
const gram = (g) => `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g)}g`;
const deg = (v) => `${v.toFixed(1)}도`;

// 그래프 카드의 표(줄 = 1회 평균·횟수·간격…, 칸 = 아기). 값이 없으면 null
const LINES = {
  feed: [['1회 평균', (x) => (x.perFeedMl ? `${x.perFeedMl}ml` : null)], ['하루 횟수', (x) => times(x.perDay)], ['평균 간격', (x) => (x.gapMin ? dur(x.gapMin) : null)], ['전체', (x) => `${x.mlTotal.toLocaleString('ko-KR')}ml`]],
  sleep: [['1회 평균', (x) => (x.perSleepMin ? dur(x.perSleepMin) : null)], ['하루 횟수', (x) => times(x.perDay)], ['밤잠 최장', (x) => (x.nightMaxMin ? dur(x.nightMaxMin) : null)], ['전체', (x) => `${Math.round(x.totalMin / 60)}시간`]],
};

// 카드 한 장의 정의. kind 'ring' = 링 + 추세선, 'value' = 큰 숫자 + 추세선. rows = 목록 표 줄(값이 없으면 null).
const CARDS = [
  { key: 'feed', kind: 'ring', ic: 'bottle', title: '수유량', cap: '하루 평균', fmt: 'int', unit: 'ml', lines: LINES.feed, pick: (r) => r.feed.map((x) => x.dailyMl), tick: { unit: 1, minSpan: 100, f: (v) => `${Math.round(v)}ml` },
    rows: [
      ['하루 평균', (r) => `${r.feed[0].dailyMl}ml`, 0],
      ['하루 최대', (r) => `${r.feed[0].maxMl}ml`],
      ['1회 평균', (r) => (r.feed[0].perFeedMl ? `${r.feed[0].perFeedMl}ml` : null)],
      ['하루 횟수', (r) => times(r.feed[0].perDay)],
      ['전체', (r) => `${r.feed[0].mlTotal.toLocaleString('ko-KR')}ml`],
      ['평균 간격', (r) => (r.feed[0].gapMin ? dur(r.feed[0].gapMin) : null)],
      ['모유 시간', (r) => (r.feed[0].breastMinPerDay ? dur(r.feed[0].breastMinPerDay) : null), -1],
    ] },
  { key: 'sleep', kind: 'ring', ic: 'moon', title: '수면', cap: '하루 평균', fmt: 'dur', unit: '', lines: LINES.sleep, pick: (r) => r.sleep.map((x) => x.dailyMin), tick: { unit: 60, minSpan: 120, f: (v) => (Math.round(v) % 60 === 0 ? `${Math.round(v) / 60}시간` : hmm(Math.round(v))) },
    rows: [
      ['하루 평균', (r) => dur(r.sleep[0].dailyMin), 0],
      ['하루 최대', (r) => dur(r.sleep[0].maxMin)],
      ['1회 평균', (r) => (r.sleep[0].perSleepMin ? dur(r.sleep[0].perSleepMin) : null)],
      ['하루 횟수', (r) => times(r.sleep[0].perDay)],
      ['전체', (r) => `${Math.round(r.sleep[0].totalMin / 60)}시간`],
      ['밤잠 최장', (r) => (r.sleep[0].nightMaxMin ? dur(r.sleep[0].nightMaxMin) : null)],
      ['낮잠 하루', (r) => times(r.sleep[0].napCount)],
    ] },
  // 기저귀 = 소변 + 대변 한 장: 큰 숫자는 기저귀 하루 평균(정수), 아래 표에 기저귀·소변·대변 평균과 전체, 추세선은 기저귀만
  { key: 'diaper', kind: 'ring', ic: 'diaper', title: '기저귀', cap: '하루 평균', fmt: 'int', unit: '회', pick: (r) => r.diaper.map((x) => x.diapersSum / x.days), tick: { unit: 1, minSpan: 2, f: (v) => `${Math.round(v * 10) / 10}회` },
    parts: [['기저귀', 'diapers', 'diapersSum'], ['소변', 'pee', 'peeSum'], ['대변', 'poo', 'pooSum']],
    rows: [
      ['기저귀 전체', (r) => times(r.diaper[0].diapersSum)], ['기저귀 하루', (r) => times(Math.round(r.diaper[0].diapersSum / r.diaper[0].days)), 0],
      ['소변 전체', (r) => times(r.diaper[0].peeSum)], ['소변 하루', (r) => times(Math.round(r.diaper[0].peeSum / r.diaper[0].days))],
      ['대변 전체', (r) => times(r.diaper[0].pooSum)], ['대변 하루', (r) => times(Math.round(r.diaper[0].pooSum / r.diaper[0].days))],
      ['하루 최대', (r) => times(r.diaper[0].diapersMax)],
      ['평균 간격', (r) => (r.diaper[0].gapMin ? dur(r.diaper[0].gapMin) : null)],
    ] },
  { key: 'temp', kind: 'value', ic: 'temp', title: '체온', cap: '기간 최고', chartCap: '날마다 가장 높은 체온', tick: { unit: 0.5, minSpan: 2, line: 38, f: (v) => v.toFixed(1) },
    big: (r) => ({ text: r.temp.max.toFixed(1), unit: '도', hot: r.temp.max >= 38 }),
    sub: (r) => [`${md(r.temp.maxAt)} · 38.0 넘음 ${r.temp.fever ? r.temp.fever + '번' : '없음'}`],
    rows: [
      ['최고', (r) => ({ t: deg(r.temp.max), hot: r.temp.max >= 38 })],
      ['최저', (r) => deg(r.temp.min)],
      ['마지막', (r) => deg(r.temp.last)],
      ['38.0 넘음', (r) => `${r.temp.fever}번`],
    ] },
  { key: 'weight', kind: 'value', ic: 'scale', title: '체중', cap: '마지막', chartCap: '기록한 날', tick: { unit: 0.5, minSpan: 1, f: (v) => `${v.toFixed(1)}kg` },
    big: (r) => ({ text: r.weight.last.toFixed(2), unit: 'kg' }),
    sub: (r) => [h('em', { class: r.weight.gain > 0 ? '' : 'dn' }, gram(r.weight.gain)), r.weight.perDay === null ? '' : ` · 하루 ${gram(r.weight.perDay).replace('+', '')}`],
    rows: [
      ['처음', (r) => kg(r.weight.first)],
      ['마지막', (r) => kg(r.weight.last)],
      ['늘어난 양', (r) => ({ t: gram(r.weight.gain), up: r.weight.gain > 0 })],
      ['하루 평균', (r) => (r.weight.perDay === null ? null : `${gram(r.weight.perDay)}`.replace(/^\+/, ''))],
    ] },
];

function ringValue(c, row, cur, prevVal) {
  const has = row.has[c.key];
  const ch = vs(cur, prevVal);
  const v = h('div', { class: 'v md' });
  if (!has) { v.append(h('span', { class: 'nov' }, '기록 없음')); return { v, ratio: 0 }; }
  v.append(cnt(cur, c.fmt));
  if (c.unit) v.append(h('small', {}, c.unit));
  if (ch.pct !== null && ch.pct > 0) v.append(h('em', { class: ch.up ? '' : 'dn' }, sign(ch), cnt(ch.pct, 'int'), '%'));
  return { v, ratio: prevVal ? cur / prevVal : cur > 0 ? 1 : 0 };
}

const svgEl = (cls, label) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label);
  return s;
};

function chartOf(c, model, shown, el, cap) {
  const ch = svgEl('chart', `${c.title} 추세선`); ch.setAttribute('width', '100%');
  el.append(h('div', { class: 'cap' }, cap), ch);
  // 축은 첫 기록 날부터(앱을 쓰기 전의 빈 날로 선이 오른쪽에 몰리지 않게)
  const days = shown.flatMap((r) => r.trend[c.key].map((p) => p.day));
  const startDay = days.length ? Math.max(model.chartStart, Math.min(...days)) : model.chartStart;
  return charts[charts.push({ svg: ch, series: shown.map((r) => ({ id: r.baby.id, name: r.baby.name, vars: babyVars(r.baby), pts: r.trend[c.key] })), spec: { unit: c.tick.unit, minSpan: c.tick.minSpan, line: c.tick.line, tick: c.tick.f, names: model.rows.length > 1, startDay, endDay: model.range.to - DAY } }) - 1];
}

function graphCard(c, model) {
  const { rows } = model;
  const el = h('div', { class: 'card', 'data-card': c.key });
  el.append(h('div', { class: 'ch' }, h('span', { class: 'ci', html: icon(c.ic) }), c.title, h('small', {}, c.cap)));
  const shown = rows.filter((r) => r.has[c.key]);
  if (!shown.length) { el.append(none()); return el; }
  if (c.kind === 'value') {
    const two = h('div', { class: 'two num' });
    rows.forEach((row) => {
      const cell = h('div', { style: babyVars(row.baby), 'data-baby': row.baby.id }, h('div', { class: 'n' }, row.baby.name));
      if (!row.has[c.key]) cell.append(h('div', { class: 'nov' }, '기록 없음'));
      else {
        const b = c.big(row);
        cell.append(h('div', { class: 'v' + (b.hot ? ' hot' : '') }, b.text, h('small', {}, b.unit)), h('div', { class: 's' }, ...c.sub(row)));
      }
      two.append(cell);
    });
    el.append(two);
    chartOf(c, model, shown, el, c.chartCap);
    return el;
  }
  const rv = h('div', { class: 'rv num' });
  const items = [];
  rows.forEach((row) => {
    const [cur, prev] = c.pick(row);
    const { v, ratio } = ringValue(c, row, cur, prev);
    rv.append(h('div', { style: babyVars(row.baby), 'data-baby': row.baby.id }, h('div', { class: 'n' }, row.baby.name), v));
    items.push({ vars: babyVars(row.baby), ratio });
  });
  const svg = svgEl('rings', `${c.title} 고리`); svg.setAttribute('viewBox', '0 0 128 128');
  drawRings(svg, items);
  el.append(h('div', { class: 'ringrow sm' }, svg, rv));
  // 나눠 보기 표: 줄 = 기저귀·소변·대변, 칸 = 아기마다 전체(굵게)와 하루 평균(정수, 작게)
  const tbl = h('div', { class: 'tbl num parts' + (rows.length > 2 ? ' many' : ''), style: `--cols:${rows.length}` });
  if (rows.length > 1) tbl.append(h('div', { class: 'r h' }, h('span'), rows.map((r) => h('b', { style: babyVars(r.baby), class: 'bn', 'data-baby': r.baby.id }, r.baby.name))));
  for (const [label, fn] of c.lines || []) {
    tbl.append(h('div', { class: 'r', 'data-part': label }, h('span', {}, label), rows.map((row) => {
      const v = row.has[c.key] ? fn(row[c.key][0]) : null;
      return h('b', { class: v ? '' : 'dash' }, v || DASH);
    })));
  }
  for (const [label, , sum] of c.parts || []) {
    tbl.append(h('div', { class: 'r', 'data-part': label }, h('span', {}, label), rows.map((row) => (row.has[c.key]
      ? h('b', {}, `전체 ${row.diaper[0][sum]}회`, h('small', {}, `하루 약 ${Math.round(row.diaper[0][sum] / row.diaper[0].days)}회`))
      : h('b', { class: 'dash' }, DASH)))));
  }
  if (c.parts) tbl.append(h('div', { class: 'r', 'data-part': '평균 간격' }, h('span', {}, '평균 간격'), rows.map((row) => { const m = row.has[c.key] && row.diaper[0].gapMin; return h('b', { class: m ? '' : 'dash' }, m ? dur(m) : DASH); })));
  el.append(tbl);
  if (c.parts) el.append(h('div', { class: 'pnote' }, TOGETHER));
  // 추세선은 기저귀(소변+대변)만 대표로
  chartOf(c, model, shown, el, isWeekly(model.range) ? '추세 · 주 평균' : '추세 · 7일 평균');
  return el;
}

// 목록: 줄 = 항목, 열 = 아기. 첫 줄 ('하루 평균')만 지난 기간과 견준 % 가 붙음(rows 의 3번째 값 0). -1 은 모든 아기가 0·없음이면 줄 자체를 뺌.
function listCard(c, model) {
  const { rows } = model;
  const el = h('div', { class: 'card lst', 'data-card': c.key });
  el.append(h('div', { class: 'ch' }, h('span', { class: 'ci', html: icon(c.ic) }), c.title));
  if (!rows.some((r) => r.has[c.key])) { el.append(none()); return el; }
  const tbl = h('div', { class: 'tbl num' + (rows.length > 2 ? ' many' : ''), style: `--cols:${rows.length}` });
  tbl.append(h('div', { class: 'r h' }, h('span'), rows.map((r) => h('b', { style: babyVars(r.baby), class: 'bn', 'data-baby': r.baby.id }, r.baby.name))));
  for (const [label, fn, flag] of c.rows) {
    const cells = rows.map((row) => {
      if (!row.has[c.key]) return null;
      const v = fn(row);
      return v === null ? null : typeof v === 'string' ? { t: v } : v;
    });
    if (flag === -1 && cells.every((x) => !x)) continue;
    const tds = cells.map((cell, i) => {
      if (!cell) return h('b', { class: 'dash' }, DASH);
      const b = h('b', { class: cell.hot ? 'hot' : cell.up ? 'upc' : '' }, cell.t);
      if (flag === 0 && c.pick) {
        const [cur, prev] = c.pick(rows[i]), ch = vs(cur, prev);
        if (ch.pct !== null && ch.pct > 0) b.append(h('em', { class: ch.up ? '' : 'dn' }, `${sign(ch)}${ch.pct}%`));
      }
      return b;
    });
    tbl.append(h('div', { class: 'r' }, h('span', {}, label), tds));
  }
  el.append(tbl);
  if (c.parts) el.append(h('div', { class: 'pnote' }, TOGETHER));
  return el;
}

// 그 외: 새 버튼마다 한 장(기간 안 기록이 있는 버튼만). 그래프·목록 모두 숫자 표.
function otherCard(btn, model) {
  const { rows } = model;
  const el = h('div', { class: 'card lst', 'data-card': 'c:' + btn.name });
  el.append(h('div', { class: 'ch' }, h('span', { class: 'ci', html: icon(btn.icon) }), `그 외 · ${btn.name}`));
  const tbl = h('div', { class: 'tbl num' + (rows.length > 2 ? ' many' : ''), style: `--cols:${rows.length}` });
  tbl.append(h('div', { class: 'r h' }, h('span'), rows.map((r) => h('b', { style: babyVars(r.baby), class: 'bn', 'data-baby': r.baby.id }, r.baby.name))));
  const lines = [['횟수', (c) => times(c.count)], ['하루 횟수', (c) => (c.perDay ? times(c.perDay) : '<0.1회')]];
  if (btn.kind === 'time') lines.push(['총 시간', (c) => dur(c.totalMin)]);
  for (const [label, fn] of lines) {
    tbl.append(h('div', { class: 'r' }, h('span', {}, label), rows.map((row) => {
      const c = row.custom[btn.name];
      return c && c.count ? h('b', {}, fn(c)) : h('b', { class: 'dash' }, DASH);
    })));
  }
  el.append(tbl);
  return el;
}

function nightOf() {
  const s = store.state.settings || {};
  return s.nightStart && s.nightEnd ? { from: hhmmOf(s.nightStart, '19:00'), to: hhmmOf(s.nightEnd, '07:00') } : undefined;
}

const today = () => dayStart(Date.now());
const defaultCustom = () => ({ from: today() - 29 * DAY, to: today() });

function openPicker(prevPer) {
  const c = custom || defaultCustom();
  openRange({ from: c.from, to: c.to, today: today() },
    (r) => { custom = r; per = PERIODS.length - 1; savePeriod(); render(true); },
    () => { per = prevPer; parts?.sg2.set(per); }); // 적용 없이 닫으면 원래 기간으로
}

function build() {
  const cats = h('div', { class: 'cats', role: 'group', 'aria-label': '항목' });
  const segEl = h('div', { class: 'sm' });
  const sg = seg(segEl, ['그래프', '목록'], mode, (i) => { mode = i; render(true); });
  const perEl = h('div', { class: 'six' });
  const sg2 = seg(perEl, PERIODS.map(([, l]) => l), per, (i) => {
    if (i === PERIODS.length - 1) { const prev = per; per = i; openPicker(prev); return; }
    per = i; savePeriod(); render(true);
  }, { again: true });
  sg2.items[PERIODS.length - 1].innerHTML = icon('today', 2) + '기간';
  sg2.items[PERIODS.length - 1].setAttribute('aria-label', '기간 선택');
  const pline = h('div', { class: 'pline num' });
  const bbEl = h('div', { class: 'filt bb' });
  const body = h('div', { class: 'sbody' });
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'top' }, h('h3', {}, '통계'), cats), h('div', { class: 'sbar' }, perEl, h('div', { class: 'prow' }, pline, segEl), bbEl), body));
  parts = { cats, segEl, sg, sg2, pline, bbEl, body };
}

// 항목 버튼: 아이콘 + 이름. 고른 것만 진하게
function drawCats(cur, other) {
  const list = [...CARDS.map((c) => [c.key, c.ic, c.title]), ...(other ? [['other', 'blocks', '그 외']] : [])];
  parts.cats.style.setProperty('--n', list.length);
  parts.cats.replaceChildren(...list.map(([k, ic, name]) => h('button', { type: 'button', class: 'cat tap' + (k === cur ? ' sel' : ''), 'data-cat': k, 'aria-pressed': String(k === cur), onclick: () => { if (k !== cur) setCat(k); } }, h('i', { html: icon(ic, 1.9) }), name)));
}

function chips(babies) {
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
  const period = PERIODS[per][0];
  if (period === 'custom' && !custom) custom = defaultCustom();
  const key = [mode, cat, wideQ.matches, innerHeight, per, JSON.stringify(custom), filter, records.length, maxUp, JSON.stringify(night), Math.floor(now / DAY), innerWidth, JSON.stringify(store.state.settings?.buttons ?? null), shown.map((b) => [b.id, b.name, b.color, b.birth].join()).join('|')].join('#');
  if (!force && key === sig) return;
  const animate = force || sig === '';
  sig = key;
  parts.sg.set(mode);
  parts.sg2.set(per);
  chips(babies);
  charts = [];
  const { body } = parts;
  if (!shown.length) { drawCats(cat, false); parts.pline.replaceChildren(); body.replaceChildren(h('div', { class: 'card' }, none())); return; }
  const others = customButtons();
  const model = buildStats({ records, babies: shown, period, custom, now, night, customs: others.map((b) => b.name) });
  parts.pline.replaceChildren(h('b', { class: 'pr' }, rangeLabel({ from: model.labelFrom, to: model.range.to }), h('small', {}, `${Math.round((model.range.to - dayStart(model.labelFrom)) / DAY)}일`)),
    h('span', { class: 'pc' }, model.firstDay > model.labelFrom ? `${md(model.firstDay)}부터 기록` : compareLabel(period, model.range)));
  const used = others.filter((b) => model.rows.some((r) => r.custom[b.name].count));
  const now1 = CARDS.find((c) => c.key === cat) || (cat === 'other' && used.length ? null : CARDS[0]); // null = 그 외
  drawCats(now1 ? now1.key : 'other', used.length > 0);
  parts.segEl.hidden = !now1 || wideQ.matches; // 태블릿과 그 외는 고를 것이 없음
  body.dataset.show = now1 ? now1.key : 'other';
  body.replaceChildren(...(!now1 ? used.map((b) => otherCard(b, model)) : wideQ.matches ? [graphCard(now1, model), listCard(now1, model)] : [mode === 0 ? graphCard(now1, model) : listCard(now1, model)]));
  const boxes = charts.map((c) => c.svg.getBoundingClientRect()); // 모두 잰 뒤에 그림
  charts.forEach((c, i) => drawChart(c.svg, c.series, c.spec, boxes[i].width, boxes[i].height));
  body.dataset.ready = '0'; // 값 세어 올리기가 끝나면 1(시험이 기다리는 신호)
  countUp(body, animate, () => { body.dataset.ready = '1'; });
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
