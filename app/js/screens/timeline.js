// 오늘 · 목록(9판): 최근이 위, 한 줄 = 이름 · 항목(아이콘) · 시작 · 종료 · 내용(칸 너비 고정이라 줄마다 같은 자리).
// 밀면 [수정][삭제], 누르면 수정 창. 자정을 넘는 기록은 양쪽 날에 같은 진짜 시각으로 나온다.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { swipeRow } from '../ui/swipe.js';
import { hm, durText } from '../time.js';
import { TOGETHER } from '../stats.js';
import { isTimedItem, unitOf, buttonOf } from './home/buttons.js';
import { babyVars, pooText } from './home/common.js';

const MIN = 60e3, DAY = 24 * 3600e3;
export const ICON = { 수유: 'bottle', 기저귀: 'diaper', 분유: 'bottle', 모유: 'breast', 수면: 'moon', 소변: 'drop', 대변: 'poo', 유축수유: 'bottle', 유축: 'breast', 체온: 'temp', 체중: 'scale', 키: 'ruler', 키몸무게: 'scale', 약: 'pill', 특이사항: 'note' };

/** 그 날(day 0시~24시)에 걸치는 기록, 시작이 늦은 것부터 */
export function dayRecords(records, ids, day, now) {
  const end = day + DAY;
  return records.filter((r) => {
    if (!ids.has(r.babyId)) return false;
    if (!isTimed(r)) return r.start >= day && r.start < end;
    const e = r.end ?? Math.max(now, r.start);
    return r.start >= day ? r.start < end : e > day;
  }).sort((a, b) => b.start - a.start || (b.end ?? Infinity) - (a.end ?? Infinity));
}

// 시간이 걸리는 기록: 기본 세 항목·새 시간 버튼(진행 중 포함), 또는 종료가 있는 것
const isTimed = (r) => isTimedItem(r.item) || r.end != null;
export const ICON_OF = (item) => ICON[item] || buttonOf(item)?.icon || 'note';

/** 종료 칸 글자와 내용 칸. 내용 kind: live(진행 중) · hot(38.0도 이상) · txt(글) · none(–) · 기본 */
export function rowCols(r, now) {
  const timed = isTimed(r);
  const start = hm(r.start);
  const end = timed && r.end !== null ? hm(r.end) : '';
  const out = { start, end, text: '', kind: '' };
  const v = Number(r.value), hasV = r.value !== null && r.value !== undefined && r.value !== '' && Number.isFinite(v);
  if (timed) {
    if (r.end === null) { out.text = '진행 중'; out.kind = 'live'; }
    else if (typeof r.ml === 'number') out.text = `${r.ml}ml`;
    else out.text = durText((r.end - r.start) / MIN);
    return out;
  }
  if (typeof r.ml === 'number') out.text = `${r.ml}ml`;
  else if ((r.item === '대변' || r.item === '소변') && r.poo) out.text = pooText(r.poo);
  else if (r.item === '체온' && hasV) { const t = Number(v.toFixed(1)); out.text = `${t.toFixed(1)}도`; if (t >= 38) out.kind = 'hot'; }
  else if (r.item === '체중' && hasV) out.text = `${v.toFixed(2)}kg`;
  else if (r.item === '키몸무게' && hasV) { const cm = /(\d+(?:\.\d+)?)\s*cm/.exec(r.memo || ''); out.text = `${v}kg` + (cm ? ` · ${cm[1]}cm` : ''); }
  else if (r.item === '키' && hasV) out.text = `${v}cm`;
  else if (hasV) out.text = `${v}${unitOf(r.item)}`; // 새 숫자 버튼의 기록
  else if (r.memo) { out.text = r.memo; out.kind = 'txt'; }
  else { out.text = '–'; out.kind = 'none'; }
  return out;
}

/** 줄 하나. on: {open(rec), del(rec)}, 없으면(보기 권한) 누르거나 밀 수 없음 */
export function timelineRow(r, baby, i, now, on, gap, bare) {
  const c = rowCols(r, now);
  const fg = h('div', { class: 'fg c5', style: babyVars(baby) },
    h('span', { class: 'nm', title: baby.name }, baby.name),
    h('span', { class: 'itm' }, h('span', { class: 'ic', html: icon(ICON_OF(r.item)) }), h('span', { class: 'in' }, r.item)),
    h('span', { class: 'tt s' }, c.start),
    h('span', { class: 'tt e' + (c.end ? '' : ' no') }, c.end || '–'),
    h('span', { class: 'ct' + (c.kind ? ' ' + c.kind : '') }, c.kind === 'live' ? h('i') : null, gap !== undefined && c.kind === 'none' ? null : c.text, gap !== undefined ? h('small', { class: 'gp' + (c.kind === 'none' ? ' big' : '') }, (c.kind === 'none' && bare ? '' : '간격 ') + durText(gap / MIN)) : null));
  const el = h('div', { class: 'it', 'data-id': r.id, style: `animation-delay:${(Math.min(i, 12) * .04).toFixed(2)}s` }, fg);
  if (!on) return { el, swipe: null };
  fg.setAttribute('role', 'button'); fg.tabIndex = 0;
  const sw = swipeRow(el, { actions: [{ label: '수정', cls: 'e', fn: () => on.open(r) }, { label: '삭제', cls: 'd', fn: () => on.del(r) }] });
  fg.addEventListener('click', () => { if (el.classList.contains('swiped')) sw.close(); else on.open(r); });
  fg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.open(r); } });
  return { el, swipe: sw };
}

/** 열 이름 줄(줄과 같은 칸 나눔) */
/** 항목 하나만 볼 때 적힌 내용이 하나도 없으면(소변 등) 내용 칸을 간격 칸으로 */
export const gapOnly = (recs, now) => recs.length > 0 && recs.every((r) => rowCols(r, now).kind === 'none');

export const listHead = (last = '내용') => h('div', { class: 'lh5 c5', 'aria-hidden': 'true' }, ['이름', '항목', '시작', '종료', last].map((t) => h('span', {}, t)));

/** 목록 전체 */
export function timeline(recs, babyOf, now, on, swiped, gaps) {
  const bare = !!gaps && gapOnly(recs, now);
  const box = h('div', { class: 'tl num' });
  if (!recs.length) box.append(h('div', { class: 'ne' }, '기록 없음'));
  recs.forEach((r, i) => {
    const { el, swipe } = timelineRow(r, babyOf(r.babyId), i, now, on, gaps?.get(r.id), bare);
    box.append(el);
    if (swipe && swiped === r.id) swipe.open();
  });
  return box;
}

// 한꺼번에 보는 묶음(합계 표의 줄). 같은 이름의 새 버튼이 있으면 그 버튼이 먼저
const GROUPS = { 수유: ['분유', '모유', '유축수유'], 기저귀: ['소변', '대변'] };
export const itemsOf = (item) => (!buttonOf(item) && GROUPS[item]) || [item];
export const groupNames = Object.keys(GROUPS);

/** 고른 항목만 볼 때: 기록마다 같은 아기의 바로 앞 기록 시작부터 이 기록 시작까지(ms). 앞 기록이 없거나 3일 넘게 비면 없음. 기저귀는 함께 간 소변·대변이 한 번(out.joined = 앞엣것에 합쳐진 기록) */
export function itemGaps(records, item) {
  const out = new Map(), last = new Map(), names = itemsOf(item), diaper = item === '기저귀' && names.length > 1;
  out.joined = new Set();
  for (const r of records.filter((x) => !x.deleted && names.includes(x.item)).sort((a, b) => a.start - b.start)) {
    const p = last.get(r.babyId);
    if (diaper && p !== undefined && r.start - p <= TOGETHER) { out.joined.add(r.id); continue; }
    if (p !== undefined && r.start - p <= 3 * DAY) out.set(r.id, r.start - p);
    last.set(r.babyId, r.start);
  }
  return out;
}

/** 그 날 그 항목: 횟수, 평균·최대 간격(ms, 없으면 null), 마지막 시작 */
export function itemDay(records, babyId, item, day, gaps) {
  const names = itemsOf(item);
  const rs = records.filter((r) => !r.deleted && r.babyId === babyId && names.includes(r.item) && !gaps.joined?.has(r.id) && r.start >= day && r.start < day + DAY);
  const g = rs.map((r) => gaps.get(r.id)).filter((x) => x !== undefined);
  return { n: rs.length, avg: g.length ? g.reduce((a, b) => a + b, 0) / g.length : null, max: g.length ? Math.max(...g) : null, last: rs.length ? Math.max(...rs.map((r) => r.start)) : null };
}
