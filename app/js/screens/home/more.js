// 더보기(카드 머리의 … 버튼): 유축수유·유축(ml 눈금), 체온, 약, 키몸무게, 메모. 지난 기록 추가는 setMoreExtras로 붙음(Task 12).
// 저장 모양: 체온 value(°C) / 약 memo(이름) / 키몸무게 value(몸무게 kg) + memo "키 52cm" / 유축수유·유축 ml / 메모 memo.
import * as sync from '../../sync.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { hm } from '../../time.js';
import { mlSheet } from './sheets.js';
import { head, sheet, button, lastMl } from './common.js';

let extras = null;
/** Task 12: setMoreExtras((baby) => [{label:'지난 기록 추가', run(){...}}]) — 더보기 창 끝에 줄을 더함 */
export function setMoreExtras(fn) { extras = typeof fn === 'function' ? fn : null; }

const ITEMS = ['유축수유', '유축', '체온', '약', '키몸무게', '메모'];

export function openMore(baby) {
  const now = Date.now();
  const more = extras ? (extras(baby) || []) : [];
  const row = (label, fn) => h('button', { type: 'button', class: 'f tap', onclick: () => { if (s.close(true)) setTimeout(fn, 200); } }, h('b', {}, label), h('span', { class: 'mc', html: icon('chev') }));
  const s = sheet(baby, h('div', { class: 'more' }, head(baby, `${baby.name} 더보기`, hm(now)),
    h('div', { class: 'fields' }, ITEMS.map((it) => row(it, () => OPEN[it](baby))), more.map((x) => row(x.label, () => x.run(baby))))));
}

const saved = (baby, rec, title, sub) => toast(title, { sub, actions: [{ label: '취소', fn: () => { sync.deleteRecord(rec.id); toast(`${title.replace(/ 저장$/, '')} 취소`); } }] });

function mlItem(baby, item) {
  const now = Date.now();
  const who = item === '유축' ? '' : `${baby.name} `;
  mlSheet(baby, { title: `${who}${item}`, sub: item === '유축' ? `엄마 · ${hm(now)}` : hm(now), value: lastMl(baby.id, item), onSave: (ml) => {
    const rec = sync.addRecord({ babyId: baby.id, item, start: now, ml });
    saved(baby, rec, `${who}${item} ${ml}ml 저장`, hm(now));
  } });
}

const num = (v) => { const s = String(v).trim().replace(',', '.'); return s === '' ? null : Number(s); };
const inRange = (x, lo, hi) => x !== null && Number.isFinite(x) && x >= lo && x <= hi;

/** 입력 창: fields [{label, placeholder, mode}] check(values) → 저장 가능?, save(values) */
function formSheet(baby, item, fields, check, save) {
  const now = Date.now();
  const inputs = fields.map((f) => f.area
    ? h('textarea', { class: 'memo-in', rows: '5', 'aria-label': f.label, placeholder: f.placeholder || '' })
    : h('input', { class: 'inp', type: 'text', inputmode: f.mode || 'text', 'aria-label': f.label, placeholder: f.placeholder || '', autocomplete: 'off' }));
  const vals = () => inputs.map((i) => i.value);
  const cta = button('cta tap off', '저장', () => { if (!check(vals()) || !s.close(true)) return; save(vals(), now); });
  const upd = () => cta.classList.toggle('off', !check(vals()));
  inputs.forEach((i) => i.addEventListener('input', upd));
  const body = fields.map((f, i) => (f.area ? inputs[i] : h('label', { class: 'fld' }, h('span', {}, f.label), inputs[i])));
  const s = sheet(baby, h('div', { class: 'form' }, head(baby, `${baby.name} ${item}`, hm(now)), h('div', { class: 'fl2' }, body), cta));
}

const OPEN = {
  '유축수유': (b) => mlItem(b, '유축수유'),
  '유축': (b) => mlItem(b, '유축'),
  '체온': (b) => formSheet(b, '체온', [{ label: '체온', placeholder: '36.5', mode: 'decimal' }],
    ([t]) => inRange(num(t), 30, 45),
    ([t], now) => { const value = num(t); saved(b, sync.addRecord({ babyId: b.id, item: '체온', start: now, value }), `${b.name} 체온 ${value}도 저장`, hm(now)); }),
  '약': (b) => formSheet(b, '약', [{ label: '약 이름', placeholder: '예: 해열제' }],
    ([n]) => !!n.trim(),
    ([n], now) => { const memo = n.trim(); saved(b, sync.addRecord({ babyId: b.id, item: '약', start: now, memo }), `${b.name} 약 저장`, `${hm(now)} · ${memo}`); }),
  '키몸무게': (b) => formSheet(b, '키몸무게', [{ label: '몸무게', placeholder: 'kg', mode: 'decimal' }, { label: '키', placeholder: 'cm', mode: 'decimal' }],
    ([w, t]) => { const W = num(w), T = num(t); return (W !== null || T !== null) && (W === null || inRange(W, 0.5, 30)) && (T === null || inRange(T, 20, 150)); },
    ([w, t], now) => {
      const W = num(w), T = num(t);
      const rec = sync.addRecord({ babyId: b.id, item: '키몸무게', start: now, value: W, memo: T === null ? '' : `키 ${T}cm` });
      saved(b, rec, `${b.name} 키몸무게 저장`, [hm(now), W !== null ? `${W}kg` : null, T !== null ? `${T}cm` : null].filter(Boolean).join(' · '));
    }),
  '메모': (b) => formSheet(b, '메모', [{ label: '메모', area: true }],
    ([m]) => !!m.trim(),
    ([m], now) => { const memo = m.trim(); saved(b, sync.addRecord({ babyId: b.id, item: '메모', start: now, memo }), `${b.name} 메모 저장`, `${hm(now)} · ${memo.length > 12 ? memo.slice(0, 12) + '…' : memo}`); }),
};
