// 새 숫자 버튼(설계 14.6): 누르면 눈금 창(단위·간격은 버튼 설정), 저장하면 항목 = 버튼 이름, value = 숫자.
// 눈금은 간격의 배수 칸(0..500칸)으로 다룸. 처음 값은 지난번, 없으면 10칸.
import * as sync from '../../sync.js';
import { hm } from '../../time.js';
import { mine } from './common.js';
import { rulerSheet } from './sheets.js';
import { saved } from './more.js';

export const TICKS = 500;
const dec = (step) => (String(step).split('.')[1] || '').length;

export function openValue(baby, btn) {
  const now = Date.now();
  const item = btn.name, step = btn.step || 1, d = dec(step), unit = btn.unit || '';
  const last = mine(baby.id).filter((r) => r.item === item && Number.isFinite(Number(r.value)) && r.value !== null && r.value !== '')
    .sort((a, b) => b.start - a.start)[0];
  const val = (t) => Number((t * step).toFixed(d));
  const show = (t) => (t * step).toFixed(d);
  rulerSheet(baby, {
    title: `${baby.name} ${item}`, sub: hm(now), tick: last ? Math.round(Number(last.value) / step) : 10, min: 0, max: TICKS, label: 10, unit,
    show, fmt: show, val,
    onSave: (value) => saved(baby, sync.addRecord({ babyId: baby.id, item, start: now, value }), `${baby.name} ${item} ${show(Math.round(value / step))}${unit} 저장`, hm(now)),
  });
}
