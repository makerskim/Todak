// 체중: 버튼 → 세로 눈금 창 → 저장. 항목 '체중', value = kg 숫자(소수 둘째 자리). 단위 [kg | g]는 기기에 기억.
// 눈금은 10g 단위 정수(100~2000 = 1.00~20.00kg)로 다룸(소수 오차 없음).
import * as sync from '../../sync.js';
import { h } from '../../ui/dom.js';
import { mlRuler } from '../../ui/ruler.js';
import { seg } from '../../ui/seg.js';
import { hm, md } from '../../time.js';
import { mine, head, sheet, button } from './common.js';
import { saved } from './more.js';

export const WT = { min: 100, max: 2000, def: 350 };
const KEY = 'bl.wunit';
const UNITS = ['kg', 'g'];

export const getUnit = () => { try { return localStorage.getItem(KEY) === 'g' ? 'g' : 'kg'; } catch { return 'kg'; } };
const setUnit = (u) => { try { localStorage.setItem(KEY, u); } catch { /* 저장 못 해도 이번 창에서는 바뀜 */ } };

/** 가장 최근 체중 기록(예전 키몸무게의 몸무게도 지난번으로 침) */
export const lastWeight = (babyId) => mine(babyId)
  .filter((r) => (r.item === '체중' || r.item === '키몸무게') && r.value !== null && r.value !== '' && Number.isFinite(Number(r.value)))
  .sort((a, b) => b.start - a.start)[0] || null;

const clamp = (v) => Math.max(WT.min, Math.min(WT.max, v));
/** 10g 단위 → 글자 */
export const show = (v, unit) => (unit === 'kg' ? (v / 100).toFixed(2) : String(v * 10));
const full = (v, unit) => show(v, unit) + unit;

/** 알림 글: 하준 체중 5.24kg 저장 / 5240g */
export const weightTitle = (baby, kg, unit) => `${baby.name} 체중 ${unit === 'kg' ? kg.toFixed(2) : Math.round(kg * 1000)}${unit} 저장`;

export function openWeight(baby) {
  const now = Date.now();
  const x = lastWeight(baby.id);
  const last = x ? clamp(Math.round(Number(x.value) * 100)) : null;
  let unit = getUnit();
  let cur = last ?? WT.def;
  const mv = h('span', { class: 'mv' });
  const mu = h('small', { class: 'mu' });
  const kv = last === null ? null : h('div', { class: 'kv num' },
    h('span', {}, '지난번'), h('b', { class: 'lw' }),
    h('span', {}, '늘어남'), h('b', {}, h('em', { class: 'dw' })),
    h('span', {}, '기록'), h('b', {}, md(x.start)));
  const rulerEl = h('div', {});
  const unitEl = h('div', { class: 'unit ws', role: 'group', 'aria-label': '단위' });
  const paint = () => {
    mv.textContent = show(cur, unit); mu.textContent = unit;
    if (!kv) return;
    kv.querySelector('.lw').textContent = full(last, unit);
    const d = (cur - last) * 10;
    kv.querySelector('.dw').textContent = `${d >= 0 ? '+' : ''}${d}g`;
  };
  const build = () => mlRuler(rulerEl, { value: cur, min: WT.min, max: WT.max, step: 1, label: 10, fmt: (v) => (unit === 'kg' ? (v / 100).toFixed(1) : String(v * 10)), onChange: (v) => { cur = v; paint(); } });
  let r;
  const shh = head(baby, `${baby.name} 체중`, `오늘 ${hm(now)}`);
  shh.append(unitEl);
  const content = h('div', { class: 'wt' }, shh,
    h('div', { class: 'feed temp' }, h('div', {}, h('div', { class: 'ml num' }, mv, mu), kv), rulerEl),
    button('cta tap', '저장', () => {
      const v = r.get();
      if (!s.close(true)) return;
      const kg = Number((v / 100).toFixed(2));
      saved(baby, sync.addRecord({ babyId: baby.id, item: '체중', start: now, value: kg }), weightTitle(baby, kg, unit), hm(now));
    }));
  const s = sheet(baby, content);
  seg(unitEl, UNITS, UNITS.indexOf(unit), (i) => { cur = r.get(); unit = UNITS[i]; setUnit(unit); r = build(); paint(); });
  r = build();
  paint();
  return s;
}
