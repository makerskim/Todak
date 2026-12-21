// 체온: 아기 카드의 줄(특이사항 줄 바로 위)과 눈금 창. 저장 모양: 항목 '체온', value = °C 숫자(소수 한 자리).
import * as sync from '../../sync.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { hm, relDay } from '../../time.js';
import { mine } from './common.js';
import { tempSheet, TEMP } from './sheets.js';
import { saved } from './more.js';

export const FEVER = 38.0;
/** 가장 최근 체온 기록(며칠 전이어도) */
export const lastTemp = (babyId) => mine(babyId).filter((r) => r.item === '체온' && Number.isFinite(Number(r.value)))
  .sort((a, b) => b.start - a.start)[0] || null;

/** 카드 줄. 보기 권한이면 누를 수 없는 줄. 38.0도 이상이면 값이 경고 색. */
export function tempRow(baby, now, editable) {
  const x = lastTemp(baby.id);
  const v = x ? Number(x.value) : null;
  const val = h('span', { class: 'ml2 num' + (v !== null && v >= FEVER ? ' hot' : '') }, x ? `${relDay(x.start, now)} ${hm(x.start)} · ${v.toFixed(1)}도` : '기록 없음');
  const parts = [h('span', { class: 'mi', html: icon('temp') }), h('b', {}, '체온'), val];
  if (!editable) return h('div', { class: 'memo ro', 'data-temp': '' }, parts);
  return h('button', { type: 'button', class: 'memo tap', 'data-temp': '', onclick: () => openTemp(baby) }, parts, h('span', { class: 'mc', html: icon('chev') }));
}

export function openTemp(baby) {
  const now = Date.now();
  const x = lastTemp(baby.id);
  tempSheet(baby, {
    value: x ? Number(x.value) : TEMP.def / 10, sub: hm(now),
    onSave: (value) => saved(baby, sync.addRecord({ babyId: baby.id, item: '체온', start: now, value }), `${baby.name} 체온 ${value.toFixed(1)}도 저장`, hm(now)),
  });
}

/** 태블릿 버튼(체온). 폰은 줄(tempRow)을 쓰고 이 버튼은 태블릿 배치에서만 보임. 보기 권한이면 누를 수 없음. */
export function tempButton(baby, now, editable) {
  const x = lastTemp(baby.id);
  const v = x ? Number(x.value) : null;
  const val = h('span', { class: 'tv num' + (v !== null && v >= FEVER ? ' hot' : '') }, x ? `${relDay(x.start, now)} ${hm(x.start)} · ${v.toFixed(1)}도` : '기록 없음');
  const kids = [h('span', { class: 'ti', html: icon('temp') }), h('b', {}, '체온'), val];
  return editable ? h('button', { type: 'button', class: 'tb2 tap', 'data-tbtn': 'temp', onclick: () => openTemp(baby) }, kids) : h('div', { class: 'tb2 ro', 'data-tbtn': 'temp' }, kids);
}
