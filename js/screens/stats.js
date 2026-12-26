// 통계: 한 화면에 한 항목. 항목 버튼(수유량·수면·기저귀·체온·체중, 새 버튼 기록이 있으면 그 외)으로 바꿈. 그 옆(아래)에 기간(1주~1년·기간).
// 위에 숫자 판, 아래에 꺾은선 그래프(제목·날짜·아기 고르기도 그래프 칸 안). 계산은 stats-data.js(→ stats.js)가 렌더마다 한 번. 새 카드(예: 그 외)는 CARDS 에 한 줄 더하면 됨.
// 숫자가 세어 올라가는 것은 처음·바꿀 때만. 사본이 다시 와도 값이 같으면 다시 안 그림.
import { registerScreen, playScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { seg } from '../ui/seg.js';
import { durText, md, dayStart, hhmmOf } from '../time.js';
import { visibleBabies, babyVars } from './home/common.js';
import { PERIODS, rangeLabel, compareLabel, vs, buildStats, barUnit, dot } from './stats-data.js';
import { countUp, stopCount } from './count-up.js';
import { drawLines } from './chart.js';
import { openRange } from './stats-range.js';
import { customButtons } from './home/buttons.js';

const DAY = 86400e3;
const KEY = 'bl.statsPeriod';
let root = null, unsub = null, parts = null, onResize = null, rt = 0, queued = false;
let cat = loadCat(), filter = null, sig = '', charts = [];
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
const dur = (m) => (m > 0 ? durText(m) : DASH);
const hmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const sign = (c) => (c.pct === null || c.pct === 0 ? '' : c.up ? '+' : '−');
const cnt = (v, fmt) => h('span', { class: 'cnt', 'data-count': String(v), 'data-fmt': fmt });
const none = () => h('div', { class: 'none' }, '기록 없음');
const times = (n) => `${n}회`;
const kg = (v) => `${v.toFixed(2)}kg`;
const gram = (g) => `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g)}g`;
const deg = (v) => `${v.toFixed(1)}도`;

// 항목 정의. head = 큰 숫자(아기마다), rows = 그 아래 줄 [이름, 값, 작은 글]. 값이 없으면 null. -1 = 모두 없으면 줄을 뺌
const avg = (r, sum) => Math.round(r.diaper[0][sum] / r.diaper[0].days);
const CARDS = [
  { key: 'feed', ic: 'bottle', title: '수유량', chart: '수유량', cap: '하루 평균', fmt: 'int', unit: 'ml', pick: (r) => r.feed.map((x) => x.dailyMl), tick: { unit: 1, minSpan: 100, f: (v) => `${Math.round(v)}ml`, s: (v) => `${Math.round(v)}` },
    rows: [
      ['하루 최대', (r) => `${r.feed[0].maxMl}ml`],
      ['1회 평균', (r) => (r.feed[0].perFeedMl ? `${r.feed[0].perFeedMl}ml` : null)],
      ['하루 횟수', (r) => times(r.feed[0].perDay)],
      ['평균 간격', (r) => (r.feed[0].gapMin ? dur(r.feed[0].gapMin) : null)],
      ['모유 시간', (r) => (r.feed[0].breastMinPerDay ? dur(r.feed[0].breastMinPerDay) : null), null, -1],
      ['기간 전체', (r) => `${r.feed[0].mlTotal.toLocaleString('ko-KR')}ml`],
    ] },
  { key: 'sleep', ic: 'moon', title: '수면', chart: '수면 시간', cap: '하루 평균', fmt: 'dur', unit: '', pick: (r) => r.sleep.map((x) => x.dailyMin), tick: { unit: 60, minSpan: 120, f: (v) => (Math.round(v) % 60 === 0 ? `${Math.round(v) / 60}시간` : hmm(Math.round(v))), s: (v) => hmm(Math.round(v)) },
    rows: [
      ['하루 최대', (r) => dur(r.sleep[0].maxMin)],
      ['1회 평균', (r) => (r.sleep[0].perSleepMin ? dur(r.sleep[0].perSleepMin) : null)],
      ['하루 횟수', (r) => times(r.sleep[0].perDay)],
      ['밤잠 최장', (r) => (r.sleep[0].nightMaxMin ? dur(r.sleep[0].nightMaxMin) : null)],
      ['낮잠 횟수', (r) => times(r.sleep[0].napCount)],
      ['기간 전체', (r) => `${Math.round(r.sleep[0].totalMin / 60)}시간`],
    ] },
  { key: 'diaper', ic: 'diaper', title: '기저귀', chart: '기저귀 횟수', cap: '하루 평균', fmt: 'int', unit: '회', pick: (r) => r.diaper.map((x) => x.diapersSum / x.days), tick: { unit: 1, minSpan: 3, f: (v) => `${Math.round(v * 10) / 10}회`, s: (v) => `${Math.round(v * 10) / 10}` },
    rows: [
      ['소변 하루', (r) => times(avg(r, 'peeSum'))],
      ['대변 하루', (r) => times(avg(r, 'pooSum'))],
      ['하루 최대', (r) => times(r.diaper[0].diapersMax)],
      ['평균 간격', (r) => (r.diaper[0].gapMin ? dur(r.diaper[0].gapMin) : null)],
      ['기간 전체', (r) => times(r.diaper[0].diapersSum), (r) => `소변 ${r.diaper[0].peeSum} · 대변 ${r.diaper[0].pooSum}`],
    ] },
  { key: 'temp', ic: 'temp', title: '체온', cap: '최고', chart: '하루 최고 체온', tick: { unit: 0.5, minSpan: 2, line: 38, f: (v) => v.toFixed(1) },
    big: (r) => ({ text: r.temp.max.toFixed(1), unit: '도', hot: r.temp.max >= 38 }),
    rows: [
      ['최고 잰 날', (r) => md(r.temp.maxAt)],
      ['최저', (r) => deg(r.temp.min)],
      ['마지막', (r) => deg(r.temp.last)],
      ['38도 이상', (r) => (r.temp.fever ? `${r.temp.fever}번` : '없음')],
    ] },
  { key: 'weight', ic: 'scale', title: '체중', cap: '마지막', chart: '체중', tick: { unit: 0.5, minSpan: 1, f: (v) => `${v.toFixed(1)}kg`, s: (v) => v.toFixed(2) },
    big: (r) => ({ text: r.weight.last.toFixed(2), unit: 'kg' }),
    rows: [
      ['처음', (r) => kg(r.weight.first)],
      ['늘어난 양', (r) => gram(r.weight.gain)],
      ['하루 평균', (r) => (r.weight.perDay === null ? null : gram(r.weight.perDay))],
    ] },
];

const svgEl = (cls, label) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label);
  return s;
};

// 숫자 판: 아기마다 아기 색 띠 하나. --r(항목 차례)과 --c(아기 차례)로 자리를 정해, 세로 화면은 띠가 기둥이고 태블릿 가로는 띠가 줄(fit.css). 맨 위가 큰 숫자(평균·최고·마지막)와 지난 기간 대비
function board(c, model, cmp) {
  const { rows } = model, el = h('div', { class: 'card board num' + (rows.length > 2 ? ' many' : ''), 'data-card': c.key, style: `--n:${rows.length}` });
  rows.forEach((r, i) => el.append(h('i', { class: 'band', style: `${babyVars(r.baby)};--c:${i + 2}` })));
  el.append(h('div', { class: 'bl bh', style: '--r:1;--c:1' }, c.cap, c.pick && cmp ? h('small', { class: 'pc' }, cmp) : null), ...rows.map((r, i) => {
    const cell = h('div', { class: 'bh', style: `${babyVars(r.baby)};--r:1;--c:${i + 2}`, 'data-baby': r.baby.id }, h('span', { class: 'bn' }, r.baby.name));
    if (!r.has[c.key]) return cell.append(h('span', { class: 'nov' }, '기록 없음')), cell;
    const v = h('b', { class: 'big' });
    if (c.big) { const b = c.big(r); v.append(b.text, h('small', {}, b.unit)); if (b.hot) v.classList.add('hot'); cell.append(v); return cell; }
    const [cur, prev] = c.pick(r), ch = vs(cur, prev);
    v.append(cnt(cur, c.fmt), c.unit ? h('small', {}, c.unit) : '');
    cell.append(v);
    if (ch.pct !== null && ch.pct > 0) cell.append(h('em', { class: ch.up ? '' : 'dn' }, `${sign(ch)}${ch.pct}%`));
    return cell;
  }));
  let line = 1;
  for (const [label, fn, small, flag] of c.rows) {
    const vals = rows.map((r) => (r.has[c.key] ? fn(r) : null));
    if (flag === -1 && vals.every((x) => !x)) continue;
    line++;
    el.append(h('div', { class: 'bl', style: `--r:${line};--c:1` }, label), ...vals.map((v, i) => h('div', { class: 'bv' + (v ? '' : ' dash'), style: `--r:${line};--c:${i + 2}` }, h('b', {}, v || DASH), v && small ? h('small', {}, small(rows[i])) : null)));
  }
  el.style.setProperty('--k', line - 1);
  return el;
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const chartTitle = (c, unit) => (c.big ? c.chart : unit === 'day' ? `하루 ${c.chart}` : `${unit === 'week' ? '주' : '달'}별 하루 평균 ${c.chart}`);
let dayPick = null; // 그래프에서 고른 날. 없으면 마지막 날

// 그래프 칸 머리: 제목과 기간, 오른쪽에 아기 고르기
const headOf = (title) => h('div', { class: 'gh' }, h('div', { class: 'gt' }, h('b', {}, title), parts.pline), parts.bbEl);

// 그래프: 날마다의 값을 꺾은선으로. 누르거나 끌면 위에 그 날의 값
function graph(c, model) {
  const shown = model.rows.filter((r) => r.has[c.key]), unit = c.big ? 'day' : barUnit(model.range);
  const head = headOf(chartTitle(c, unit));
  if (!shown.length) return h('div', { class: 'card graph', 'data-card': c.key }, head, none());
  const read = h('div', { class: 'read num' }), svg = svgEl('chart', `${c.title} 그래프`);
  svg.setAttribute('width', '100%');
  const el = h('div', { class: 'card graph', 'data-card': c.key }, head, read, svg);
  // 오늘은 아직 안 끝나 뚝 떨어져 보이므로 날마다의 선은 어제까지(오늘 기록뿐이면 오늘)
  const full = (pts) => { const p = pts.filter((x) => x.day < today()); return unit === 'day' && p.length ? p : pts; };
  const series = shown.map((r) => ({ id: r.baby.id, vars: babyVars(r.baby), pts: c.big ? r.trend[c.key] : full(r.bars[c.key]) }));
  const days = [...new Set(series.flatMap((s) => s.pts.map((p) => p.day)))].sort((a, b) => a - b), last = days.length - 1;
  const spec = { unit: c.tick.unit, minSpan: c.tick.minSpan, line: c.tick.line, tick: c.tick.f, short: c.tick.s || c.tick.f, label: (d) => (unit === 'month' ? `${Number(dot(d).slice(0, 2))}월` : dot(d)) };
  let size = [0, 0];
  const show = (day) => {
    const at = days.includes(day) ? day : days[last];
    const name = unit === 'day' ? `${dot(at)} ${WD[new Date(at + 9 * 3600e3).getUTCDay()]}` : unit === 'week' ? `${dot(at)}부터 한 주` : `${Number(dot(at).slice(0, 2))}월`;
    read.replaceChildren(h('b', {}, name), ...shown.map((r, i) => {
      const p = series[i].pts.find((x) => x.day === at);
      return h('span', { style: babyVars(r.baby) }, h('i'), r.baby.name, h('b', {}, p ? (c.fmt === 'dur' ? dur(Math.round(p.value)) : c.key === 'temp' ? deg(p.value) : c.key === 'weight' ? kg(p.value) : c.tick.f(p.value)) : DASH));
    }));
    drawLines(svg, series, spec, ...size, at);
  };
  const touch = (e) => { const b = svg.getBoundingClientRect(), d = svg._at((e.clientX - b.left) * size[0] / b.width); if (d !== dayPick) { dayPick = d; show(d); } };
  svg.addEventListener('pointerdown', (e) => { touch(e); svg.addEventListener('pointermove', touch); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) svg.addEventListener(t, () => svg.removeEventListener('pointermove', touch));
  charts.push({ svg, draw: (w, hh) => { size = [w, hh]; show(dayPick); } });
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
  const perEl = h('div', { class: 'six soft' });
  const sg2 = seg(perEl, PERIODS.map(([, l]) => l), per, (i) => {
    if (i === PERIODS.length - 1) { const prev = per; per = i; openPicker(prev); return; }
    per = i; savePeriod(); render(true);
  }, { again: true });
  sg2.items[PERIODS.length - 1].innerHTML = icon('today', 2) + '기간';
  sg2.items[PERIODS.length - 1].setAttribute('aria-label', '기간 선택');
  const pline = h('div', { class: 'pline num' });
  const bbEl = h('div', { class: 'filt bb' });
  const body = h('div', { class: 'sbody' });
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'sbar' }, cats, perEl), body));
  parts = { cats, sg2, pline, bbEl, body };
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
  const key = [cat, wideQ.matches, innerHeight, per, JSON.stringify(custom), filter, records.length, maxUp, JSON.stringify(night), Math.floor(now / DAY), innerWidth, JSON.stringify(store.state.settings?.buttons ?? null), shown.map((b) => [b.id, b.name, b.color, b.birth].join()).join('|')].join('#');
  if (!force && key === sig) return;
  const animate = force || sig === '';
  sig = key;
  parts.sg2.set(per);
  chips(babies);
  charts = [];
  const { body } = parts;
  if (!shown.length) { drawCats(cat, false); parts.pline.replaceChildren(); body.replaceChildren(h('div', { class: 'card' }, none())); return; }
  const others = customButtons();
  const model = buildStats({ records, babies: shown, period, custom, now, night, customs: others.map((b) => b.name) });
  parts.pline.replaceChildren(h('b', { class: 'pr' }, rangeLabel({ from: model.labelFrom, to: model.range.to }), h('small', {}, `${Math.round((model.range.to - dayStart(model.labelFrom)) / DAY)}일`)),
    ...(model.firstDay > model.labelFrom ? [h('span', { class: 'fd' }, `${md(model.firstDay)}부터 기록`)] : []));
  const cmp = model.firstDay > model.labelFrom ? null : compareLabel(period, model.range);
  const used = others.filter((b) => model.rows.some((r) => r.custom[b.name].count));
  const now1 = CARDS.find((c) => c.key === cat) || (cat === 'other' && used.length ? null : CARDS[0]); // null = 그 외
  drawCats(now1 ? now1.key : 'other', used.length > 0);
  body.dataset.show = now1 ? now1.key : 'other';
  body.replaceChildren(...(!now1 ? [h('div', { class: 'card ghead2' }, headOf('그 외')), ...used.map((b) => otherCard(b, model))] : [model.rows.some((r) => r.has[now1.key]) ? board(now1, model, cmp) : null, graph(now1, model)].filter(Boolean)));
  const boxes = charts.map((c) => c.svg.getBoundingClientRect()); // 모두 잰 뒤에 그림
  charts.forEach((c, i) => c.draw(boxes[i].width, boxes[i].height));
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
