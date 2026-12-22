// 태블릿 홈(9판 14.1·14.3, 시안 design/9판.html): 아기마다 큰 칸 — 프로필, 큰 진행 중·최근 기록 칸, 오늘 합계, 정사각 타일 8개(마지막 기록 한 줄 포함).
// 배치 숫자는 layout.js가 정하고, 여기서는 그 숫자로 DOM을 만든다. 눌렀을 때 동작은 휴대폰 카드와 같은 on.*.
import * as store from '../../store.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { hm, clock, dPlus, milestone, durText, relDay, md, ago, dayStart } from '../../time.js';
import { daySummary } from '../../stats.js';
import { babyVars, ava, liveOf, doneText, pooText, button, MIN } from './common.js';
import { homeButtons, itemOf, isTimedItem } from './buttons.js';
import { plan, sizes, tsize } from './layout.js';

const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
/** 지난 시간 또는 어제·날짜: 오늘이면 "1시간 전", 아니면 "어제" "12월 18일" */
const whenText = (ms, now) => (relDay(ms, now) === '오늘' ? (now - ms < MIN ? '방금' : ago(now - ms)) : relDay(ms, now) === '어제' ? '어제' : md(ms));
/** 시각 표시: 오늘이면 "19:30", 아니면 "어제 21:40" "12월 18일" */
const stamp = (ms, now, withTime = true) => { const d = relDay(ms, now); return d === '오늘' ? hm(ms) : d === '어제' ? (withTime ? `어제 ${hm(ms)}` : '어제') : md(ms); };

/** 타일 하나의 안쪽 글: {on, v: 굵은 글, w: 작은 글, hot, txt} (기록이 없으면 w만 "기록 없음") */
export function tileInfo(btn, mine, now) {
  const rs = mine.filter((r) => r.item === itemOf(btn));
  const none = { v: '', w: '기록 없음' };
  if (btn.kind === 'time') {
    const run = rs.filter((r) => r.end === null).sort((a, b) => b.start - a.start)[0];
    if (run) return { on: true, v: '진행 중', w: `${hm(run.start)} 시작` };
    const r = rs.sort((a, b) => b.end - a.end)[0];
    if (!r) return none;
    return { v: typeof r.ml === 'number' ? `${r.ml}ml` : durText((r.end - r.start) / MIN), w: whenText(r.end, now) };
  }
  const r = rs.sort((a, b) => b.start - a.start)[0];
  if (!r) return none;
  if (btn.id === '소변' || (!btn.base && btn.kind === 'once')) {
    const n = rs.filter((x) => relDay(x.start, now) === '오늘').length;
    return { v: `오늘 ${n}회`, w: whenText(r.start, now) };
  }
  if (btn.id === '대변') return { v: r.poo ? pooText(r.poo) : '', w: whenText(r.start, now) };
  if (btn.kind === 'value') {
    const v = num(r.value);
    if (btn.id === '체온' && v !== null) return { v: `${v.toFixed(1)}도`, w: stamp(r.start, now, true), hot: Number(v.toFixed(1)) >= 38 };
    if (btn.id === '체중' && v !== null) return { v: `${v.toFixed(2)}kg`, w: stamp(r.start, now, false) };
    return { v: v !== null ? `${v}${btn.unit || ''}` : '', w: stamp(r.start, now) };
  }
  if (btn.kind === 'memo') return { v: r.memo || '', w: stamp(r.start, now), txt: true };
  return { v: '', w: whenText(r.start, now) };
}

function tile(baby, btn, mine, ctx, S) {
  const { now, editable, on } = ctx;
  const t = tileInfo(btn, mine, now);
  let { v, w } = t;
  if (S.sz === 'XS') { // 한 줄만: 체온·체중은 값, 진행 중은 "진행 중", 나머지는 언제
    if (t.on) w = '';
    else if (btn.kind === 'value') w = '';
    else v = '';
  }
  return h('button', { type: 'button', class: 'tl8 tap' + (t.on ? ' on' : ''), 'data-item': itemOf(btn), disabled: !editable, onclick: () => on.tap(baby, btn) },
    h('span', { class: 'ab', html: icon(btn.icon) }), h('b', {}, btn.name),
    h('span', { class: 'v' + (t.txt && v ? ' txt' : '') + (t.hot ? ' hot' : '') }, v), h('span', { class: 'w' }, w));
}

function totals(baby, recs, now, mode = '') {
  return null; // 오늘 합계는 홈에서 뺌(오늘 탭에 있음)
  const s = daySummary(recs, baby.id, dayStart(now), now);
  const rows = [['수유', String(s.feedMl), 'ml'], ['수면', s.sleepMin ? durText(s.sleepMin) : '0분', ''], ['기저귀', String(s.diapers), '회']];
  return h('div', { class: 'sm3 ' + mode }, rows.map(([a, b, u]) => h('div', {}, h('small', {}, `오늘 ${a}`), h('b', { class: 'num' }, b, u ? h('em', {}, u) : null))));
}

function profile(baby, ctx, S, o = {}) {
  const { now, editable, on, onLoad } = ctx;
  const ms = milestone(baby.birth, now);
  const cel = ms === '오늘 백일' || ms === '오늘 돌';
  return h('div', { class: 'pf' + (o.big ? ' big' : ''), style: o.h ? `height:${o.h}px` : null },
    ava(baby, onLoad),
    h('div', {}, h('div', { class: 'bn' }, baby.name),
      h('div', { class: 'bsub' }, h('b', { class: 'num' }, `D+${dPlus(baby.birth, now)}`), o.short ? null : h('span', { class: 'num' + (cel ? ' cel' : '') }, ms))),
    editable && !o.noMore ? h('button', { type: 'button', class: 'ibtn tap', 'aria-label': '더보기', html: icon('more'), onclick: () => on.more(baby) }) : null);
}

/** 진행 중 항목 하나. hero: 가운데 정렬 큰 칸 / inline: 한 줄(왼쪽 글, 오른쪽 버튼) */
function liveItem(baby, r, hero, ctx, S, L) {
  const { now, editable, on } = ctx;
  const lh = h('div', { class: 'lh' }, h('i'), r.item, h('span', { class: 'num' }, `${hm(r.start)} 시작`));
  const tm = h('div', { class: 'tm num', 'data-start': String(r.start) }, clock(now - r.start));
  const btn = button('btn solid tap', '종료', () => on.stop(baby, r), { disabled: !editable });
  return hero
    ? h('div', { class: 'lv lvh', 'data-id': r.id, 'data-item': r.item }, lh, tm, h('div', { class: 'bt' }, btn))
    : h('div', { class: 'lv inline' + (S.compact ? ' cp' : ''), 'data-id': r.id, 'data-item': r.item }, h('div', { class: 'l' }, lh, tm), btn);
}

/** 진행 중이 없을 때: 가장 최근 기록 + [수정] (없으면 "기록 없음") */
function doneItem(baby, r, hero, ctx, S, L) {
  const { now, editable, on } = ctx;
  if (!r) {
    const idle = h('div', { class: 'tm idle' }, '기록 없음');
    return h('div', { class: 'lv done ' + (hero ? 'lvh' : 'inline') }, hero ? idle : h('div', { class: 'l' }, idle));
  }
  const t = doneText(r, now);
  const m = /^(\d+)ml$/.exec(t.main);
  const short = S.perH < 230;
  const side = t.small;
  const range = h('span', { class: 'num' }, t.since + (side && (hero ? short : L.sw >= 200 && !m) ? ` · ${side}` : ''));
  const lh = h('div', { class: 'lh' }, r.item, range);
  const tm = h('div', { class: 'tm num' + (t.hot ? ' hot' : '') + (t.text ? ' txt' : '') }, m ? m[1] : t.main, m ? h('small', {}, 'ml') : null);
  const btn = button('btn ghost tap', '수정', () => on.edit(baby, r), { disabled: !editable });
  const sub = side && hero && !short ? h('div', { class: 'sub num' }, side) : null;
  return hero
    ? h('div', { class: 'lv lvh done', 'data-id': r.id, 'data-item': r.item }, lh, tm, sub, h('div', { class: 'bt' }, btn))
    : h('div', { class: 'lv inline done' + (S.compact ? ' cp' : ''), 'data-id': r.id, 'data-item': r.item }, h('div', { class: 'l' }, lh, tm), btn);
}

function liveBlock(baby, live, last, ctx, S, L) {
  const hero = S.hero;
  return h('div', { class: 'lvw', style: `--lvg:${S.gap}px` },
    live.length ? live.map((r) => liveItem(baby, r, hero, ctx, S, L)) : doneItem(baby, last, hero, ctx, S, L));
}

const latestDone = (mine) => mine.filter((r) => !(r.end === null && isTimedItem(r.item)))
  .sort((a, b) => (b.end ?? b.start) - (a.end ?? a.start))[0] || null;

function card(baby, recs, ctx, S, L) {
  const mine = recs.filter((r) => r.babyId === baby.id);
  const live = liveOf(baby.id);
  const tiles = h('div', { class: 'tiles' + (L.shape === 'strip' && L.showSum ? ' fill' : '') }, homeButtons().map((b) => tile(baby, b, mine, ctx, S)));
  const last = latestDone(mine);
  const lv = () => liveBlock(baby, live, last, ctx, S, L);
  let inner;
  if (L.shape === 'stack') inner = h('div', { class: 'cin' }, profile(baby, ctx, S, S.bigProf ? { big: true, h: L.prof } : { h: L.prof }), L.showSum ? totals(baby, recs, ctx.now, L.n === 1 ? 'tall' : '') : null, lv(), tiles);
  else if (L.shape === 'strip') {
    inner = h('div', { class: 'cin' }, h('div', { class: 'strip', style: `height:${L.liveH}px;flex:none` },
      profile(baby, ctx, S, { noMore: true, short: L.sw < 300 }), lv(),
      ctx.editable ? h('button', { type: 'button', class: 'ibtn more tap', 'aria-label': '더보기', html: icon('more'), onclick: () => ctx.on.more(baby) }) : null),
      L.showSum ? totals(baby, recs, ctx.now) : null, tiles);
  } else if (L.shape === 'side' && L.leftMode === 'wide') {
    inner = h('div', { class: 'cin side' }, h('div', { class: 'colL', style: '--sw:240px' }, profile(baby, ctx, S), totals(baby, recs, ctx.now, 'rows')), h('div', { class: 'colM' }, lv()), tiles);
  } else if (L.shape === 'side') {
    inner = h('div', { class: 'cin side' }, h('div', { class: 'colL' }, profile(baby, ctx, S, { short: L.sw < 300 }), lv()),
      h('div', { class: 'colR' }, L.sumPos === 'right' ? totals(baby, recs, ctx.now) : null, tiles));
  } else {
    inner = h('div', { class: 'cin side' }, h('div', { class: 'colL' }, profile(baby, ctx, S, { big: true, h: L.prof }), totals(baby, recs, ctx.now, 'rows')),
      h('div', { class: 'colR' }, lv(), tiles));
  }
  return h('div', { class: 'tcard' + (live.length ? ' live' : ''), 'data-baby': baby.id, style: babyVars(baby) }, inner);
}

/** 태블릿 홈 화면 한 벌(날짜 줄 + 카드 격자). ctx: {now, editable, on, onLoad, title} */
export function tabletHome(babies, ctx, W, H) {
  const recs = store.list();
  const k = Math.max(1, ...babies.map((b) => liveOf(b.id).length));
  const tr = Math.max(1, Math.ceil(homeButtons().length / 4)); // 타일 줄 수(한 줄 4개)
  const L = plan(babies.length, W, H, { k, tr, tab: document.getElementById('tabbar')?.offsetHeight || 64 });
  const S = sizes(L);
  S.sz = tsize(L.t);
  const sz = (px) => `${px}px`;
  const vars = `--op:${sz(L.op)};--ob:${sz(L.ob)};--cg:${sz(L.cg)};--cp:${sz(L.cp)};--ig:${sz(L.ig)};--g:${sz(L.g)};--t:${sz(L.t)};--cw:${sz(L.cwid)};--sw:${sz(L.sw)};--iz:${sz(S.iz)};--lz:${sz(S.lz)};--vz:${sz(S.vz)};--wz:${sz(S.wz)};--ig2:${sz(S.ig2)};--vg:${sz(S.vg)};--tp:${sz(S.tp)};--tr:${sz(S.tr)};--tz:${sz(S.tz)};--pz:${sz(S.pz)};--nz:${sz(S.nz)};--sh:${sz(L.sumH)};--hg:${sz(S.hg)}`;
  const rowsCss = L.scroll || L.fixedH ? `repeat(${L.rows},${L.ch}px)` : `repeat(${L.rows},minmax(0,1fr))`;
  // 넓은 화면: 격자 폭은 칸 안 내용에 맞추고(usedW) 가운데, 높이를 줄인 칸(fixedH)은 위아래 가운데
  return h('div', { class: 'pg tpg' + (S.lvs ? ' lvs' : '') + (S.cmpct ? ' cmpct' : '') + (L.scroll ? ' scrolls' : ''), 'data-shape': L.shape, style: vars + `;max-width:${L.usedW + L.op * 2}px;margin-inline:auto` + (L.scroll ? '' : `;height:${H - L.tab}px`) },
    h('div', { class: 'ttop' }, h('b', {}, ctx.title)),
    h('div', { class: 'tgrid', style: `grid-template-columns:repeat(${L.cols},minmax(0,1fr));grid-template-rows:${rowsCss}` + (L.fixedH ? ';align-content:start' : '') }, babies.map((b) => card(b, recs, ctx, S, L))));
}
