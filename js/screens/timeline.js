// 오늘 · 목록(시안 ⑦): 최근이 위, 아기 색 줄 + 이름표 + 항목 아이콘 + 작은 `시작 – 종료` + 양·길이.
// 밀면 [수정][삭제], 누르면 수정 창. 자정을 넘는 기록은 양쪽 날에 같은 진짜 시각으로 나온다.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { swipeRow } from '../ui/swipe.js';
import { hm, durText, rangeText } from '../time.js';
import { TIMED } from '../rules.js';
import { babyVars, pooText } from './home/common.js';

const MIN = 60e3, DAY = 24 * 3600e3;
const ICON = { 분유: 'bottle', 모유: 'breast', 수면: 'moon', 소변: 'drop', 대변: 'poo', 유축수유: 'bottle', 유축: 'breast', 체온: 'temp', 체중: 'scale', 키: 'scale', 키몸무게: 'scale', 특이사항: 'note' };

/** 그 날(day 0시~24시)에 걸치는 기록, 시작이 늦은 것부터 */
export function dayRecords(records, ids, day, now) {
  const end = day + DAY;
  return records.filter((r) => {
    if (!ids.has(r.babyId)) return false;
    if (!TIMED.includes(r.item)) return r.start >= day && r.start < end;
    const e = r.end ?? Math.max(now, r.start);
    return r.start >= day ? r.start < end : e > day;
  }).sort((a, b) => b.start - a.start || (b.end ?? Infinity) - (a.end ?? Infinity));
}

/** 줄의 글자: {small: 작은 글, v: 큰 글(오른쪽), u: 단위} */
export function rowText(r, now) {
  if (TIMED.includes(r.item)) {
    if (r.end === null) return { small: `${hm(r.start)} 시작`, v: durText(Math.max(0, now - r.start) / MIN), u: '' };
    if (typeof r.ml === 'number') return { small: rangeText(r.start, r.end), v: String(r.ml), u: 'ml' };
    return { small: `${hm(r.start)} – ${hm(r.end)}`, v: durText((r.end - r.start) / MIN), u: '' };
  }
  if (typeof r.ml === 'number') return { small: r.memo || '', v: String(r.ml), u: 'ml' };
  if (r.item === '대변') return { small: r.memo || '', v: pooText(r.poo), u: '' };
  if (r.item === '체온' && typeof r.value === 'number') return { small: r.memo || '', v: String(r.value), u: '도' };
  if ((r.item === '체중' || r.item === '키몸무게') && typeof r.value === 'number') return { small: r.memo || '', v: String(r.value), u: 'kg' };
  if (r.item === '키' && typeof r.value === 'number') return { small: r.memo || '', v: String(r.value), u: 'cm' };
  return { small: r.memo || '', v: '', u: '' };
}

/** 줄 하나. on: {open(rec), del(rec)}, 없으면(보기 권한) 누르거나 밀 수 없음 */
export function timelineRow(r, baby, i, now, on) {
  const t = rowText(r, now);
  const fg = h('div', { class: 'fg', style: babyVars(baby) },
    h('span', { class: 't' }, hm(r.start)),
    h('span', { class: 'ic', html: icon(ICON[r.item] || 'note') }),
    h('span', { class: 'w' }, h('b', {}, h('span', { class: 'nt' }, baby.name), h('span', { class: 'nm' }, r.item)), t.small ? h('small', {}, t.small) : null),
    h('span', { class: 'v' }, t.v, t.u ? h('small', {}, t.u) : null));
  const el = h('div', { class: 'it', 'data-id': r.id, style: `animation-delay:${(Math.min(i, 12) * .05).toFixed(2)}s` }, fg);
  if (!on) return { el, swipe: null };
  fg.setAttribute('role', 'button'); fg.tabIndex = 0;
  const sw = swipeRow(el, { actions: [{ label: '수정', cls: 'e', fn: () => on.open(r) }, { label: '삭제', cls: 'd', fn: () => on.del(r) }] });
  fg.addEventListener('click', () => { if (el.classList.contains('swiped')) sw.close(); else on.open(r); });
  fg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.open(r); } });
  return { el, swipe: sw };
}

/** 목록 전체 */
export function timeline(recs, babyOf, now, on, swiped) {
  const box = h('div', { class: 'tl num' });
  if (!recs.length) box.append(h('div', { class: 'ne' }, '기록 없음'));
  recs.forEach((r, i) => {
    const { el, swipe } = timelineRow(r, babyOf(r.babyId), i, now, on);
    box.append(el);
    if (swipe && swiped === r.id) swipe.open();
  });
  return box;
}
