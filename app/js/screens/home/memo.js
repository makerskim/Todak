// 특이사항: 아기 카드 아래 줄, 글 쓰는 창, 병원용 모아보기(날짜별·최근 순, [공유]). 시안의 특이사항 부분 그대로.
import * as sync from '../../sync.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { hm, md, relDay } from '../../time.js';
import { head, sheet, button, mine } from './common.js';

const ITEM = '특이사항';
const notes = (babyId) => mine(babyId).filter((r) => r.item === ITEM).sort((a, b) => b.start - a.start);
const short = (t) => (t.length > 12 ? t.slice(0, 12) + '…' : t);

/** 카드 아래 줄. 보기 권한이면 누를 수 없는 줄. */
export function memoRow(baby, now, editable) {
  const x = notes(baby.id)[0];
  const parts = [h('span', { class: 'mi', html: icon('note') }), h('b', {}, '특이사항'),
    h('span', { class: 'ml2 num' }, x ? `${relDay(x.start, now)} ${hm(x.start)} · ${x.memo}` : '없음')];
  if (!editable) return h('div', { class: 'memo ro', 'data-memo': '' }, parts);
  return h('button', { type: 'button', class: 'memo tap', 'data-memo': '', onclick: () => openWrite(baby) }, parts, h('span', { class: 'mc', html: icon('chev') }));
}

/** 태블릿 버튼(특이사항): 가장 최근 글의 시각과 첫 부분 한 줄 */
export function memoButton(baby, now, editable) {
  const x = notes(baby.id)[0];
  const kids = [h('span', { class: 'ti', html: icon('note') }), h('b', {}, '특이사항'), h('span', { class: 'tv num' }, ...(x ? [`${relDay(x.start, now)} ${hm(x.start)}`, h('span', { class: 'tx' }, ` · ${x.memo}`)] : ['기록 없음']))];
  return editable ? h('button', { type: 'button', class: 'tb2 tap', 'data-tbtn': 'memo', onclick: () => openWrite(baby) }, kids) : h('div', { class: 'tb2 ro', 'data-tbtn': 'memo' }, kids);
}

export function openWrite(baby) {
  const now = Date.now();
  const ta = h('textarea', { class: 'memo-in', rows: '5', placeholder: '예: 밤에 기침 3번, 열 37.5도', 'aria-label': '특이사항' });
  const save = button('cta tap off', '저장', () => {
    const memo = ta.value.trim();
    if (!memo) return;
    if (!s.close(true)) return;
    const rec = sync.addRecord({ babyId: baby.id, item: ITEM, start: now, memo });
    toast(`${baby.name} 특이사항 저장`, { sub: `${hm(now)} · ${short(memo)}`, actions: [{ label: '취소', fn: () => { sync.deleteRecord(rec.id); toast(`${baby.name} 특이사항 취소`); } }] });
  });
  ta.addEventListener('input', () => save.classList.toggle('off', !ta.value.trim()));
  const s = sheet(baby, h('div', {}, head(baby, `${baby.name} 특이사항`, `${md(now)} ${hm(now)}`), ta,
    h('div', { class: 'row2' }, button('cta soft tap', '모아보기', () => { if (s.close(true)) setTimeout(() => openAll(baby), 200); }), save)));
}

export function openAll(baby) {
  const L = notes(baby.id);
  const groups = new Map();
  for (const x of L) { const d = md(x.start); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(x); }
  const list = h('div', { class: 'nlist' }, L.length
    ? [...groups].flatMap(([d, xs]) => [h('div', { class: 'nd' }, d), ...xs.map((x) => h('div', { class: 'ni' }, h('span', { class: 't num' }, hm(x.start)), h('p', {}, x.memo)))])
    : h('div', { class: 'ne' }, '기록 없음'));
  const share = () => {
    const text = `${baby.name} 특이사항\n` + L.map((x) => `${md(x.start)} ${hm(x.start)} ${x.memo}`).join('\n');
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else navigator.clipboard?.writeText(text).catch(() => {});
    toast(`${baby.name} 특이사항 공유`, { sub: `${L.length}건` });
  };
  const s = sheet(baby, h('div', {}, head(baby, `${baby.name} 특이사항 모아보기`, `${L.length}건 · 최근 순`), list,
    h('div', { class: 'row2' }, button('cta soft tap', '추가', () => { if (s.close(true)) setTimeout(() => openWrite(baby), 200); }), button('cta tap', '공유', share))));
}
