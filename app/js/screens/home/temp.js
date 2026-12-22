// 체온: 홈 버튼에서 여는 눈금 창. 저장 모양: 항목 '체온', value = °C 숫자(소수 한 자리).
import * as sync from '../../sync.js';
import { hm } from '../../time.js';
import { mine } from './common.js';
import { tempSheet, TEMP } from './sheets.js';
import { saved } from './more.js';

export const FEVER = 38.0;
/** 가장 최근 체온 기록(며칠 전이어도) */
export const lastTemp = (babyId) => mine(babyId).filter((r) => r.item === '체온' && Number.isFinite(Number(r.value)))
  .sort((a, b) => b.start - a.start)[0] || null;

export function openTemp(baby) {
  const now = Date.now();
  const x = lastTemp(baby.id);
  tempSheet(baby, {
    value: x ? Number(x.value) : TEMP.def / 10, sub: hm(now),
    onSave: (value) => saved(baby, sync.addRecord({ babyId: baby.id, item: '체온', start: now, value }), `${baby.name} 체온 ${value.toFixed(1)}도 저장`, hm(now)),
  });
}
