// 기록 수정(시안 ⑧)·지난 기록 추가·삭제 확인. openRecordEdit(rec) = 수정, openRecordEdit(null, {babyId, day}) = 지난 기록 추가.
// 시작·종료는 홈의 시간 바퀴 창, 양은 홈의 양 창을 그대로 씀. 저장·삭제는 sheet()의 한 번만 닫힘 확인(두 번 누름 막기)을 거친다.
import * as sync from '../sync.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { hm, md, durText, rangeText, dayStart, kstParts, dayLabel } from '../time.js';
import { pickWheel } from '../ui/wheel.js';
import { validRange, clash } from '../rules.js';
import { FEEDS, autoSleepOn } from '../autosleep.js';
import { diaperMate, nearDiaper, pairedPee } from '../stats.js';
import { isTimedItem, customButtons, unitOf } from './home/buttons.js';
import { wheelSheet, mlSheet, COLORS, KINDS } from './home/sheets.js';
import { ICON } from './timeline.js';
import { head, sheet, button, babyVars, visibleBabies, lastMl, SIZES } from './home/common.js';

const MIN = 60e3, H = 3600e3, DAY = 24 * H;
const BASE_ITEMS = ['분유', '모유', '수면', '소변', '대변', '유축수유', '유축', '체온', '체중', '키', '약', '메모', '특이사항'];
/** 고를 수 있는 항목: 기본 + 켜진 새 버튼(설정 순서) */
export const ITEMS = () => [...BASE_ITEMS, ...customButtons().filter((b) => b.on).map((b) => b.name)];
const VALUED0 = ['체온', '체중', '키', '키몸무게']; // 값 칸이 있는 항목(키몸무게는 예전 기록 수정용)
const isCustomValue = (item) => customButtons().some((b) => b.kind === 'value' && b.name === item);
const valued = (item) => VALUED0.includes(item) || isCustomValue(item);
const UNIT0 = { 체온: '도', 체중: 'kg', 키: 'cm', 키몸무게: 'kg' };
const unitText = (item) => UNIT0[item] ?? unitOf(item);
const ML = ['분유', '유축수유', '유축'];
const NEED_MEMO = ['약', '메모', '특이사항'];
const MEMO_LABEL = { 약: '약 이름' };

let addedHook = null;
/** 추가가 끝나면 부를 함수(오늘 화면이 그 기록의 날짜로 넘어감). 해제는 null */
export function setAddedHook(fn) { addedHook = typeof fn === 'function' ? fn : null; }

const stub = { id: '', name: '', color: '#6B707A' };
export const babyById = (id) => store.state.babies.find((b) => b.id === id) || stub;
const num = (t) => { const s = String(t ?? '').trim().replace(',', '.'); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
const valOf = (item, t) => { const n = num(t); return item === '체중' && n !== null && Number.isFinite(n) ? Number(n.toFixed(2)) : n; };
const inRange = (x, lo, hi) => x !== null && Number.isFinite(x) && x >= lo && x <= hi;
const pooParts = (poo) => { const p = String(poo || '').split('/'); return { size: p.find((x) => SIZES.includes(x)) || '', color: p.find((x) => COLORS.some((c) => c[0] === x)) || '', kind: p.find((x) => KINDS.includes(x)) || '' }; };

/** 같은 때에 이미 있는 수유·수면이면 한 번 묻고, 아니면 바로 onOk. fits: 겹친 수면은 저절로 맞춰지니 안 물음 */
export function askClash(baby, next, onOk, fits = false) {
  const r = clash(store.list(), next, FEEDS, fits);
  if (!r) return onOk();
  if (document.querySelector('.sheet.dlg:not(.closing)')) return;
  const when = r.end === null ? `${hm(r.start)} · 진행 중` : rangeText(r.start, r.end);
  const s = sheet(baby, h('div', { class: 'dlgin', 'data-clash': '' },
    h('div', { class: 'di', html: icon(ICON[r.item] || 'note') }),
    h('h4', {}, `같은 시간에 ${r.item} 있음`),
    h('p', { class: 'num' }, `${baby.name} ${when}` + (typeof r.ml === 'number' ? ` · ${r.ml}ml` : '')),
    h('div', { class: 'row2' },
      button('cta soft tap', '취소', () => { s.close(); }),
      button('cta tap', '그래도 저장', () => { if (s.close(true)) onOk(); }))));
  s.el.classList.add('dlg');
}

/** 지울지 한 번 더 묻기. parent: 같이 닫을 수정 창. 지운 뒤 알림 [취소]로 되살림. */
export function confirmDelete(rec, parent) {
  const baby = babyById(rec.babyId);
  const when = rec.end != null ? rangeText(rec.start, rec.end) : hm(rec.start);
  const mateOf = (r) => (r.item === '대변' ? diaperMate(store.list(), r) : null); // 대변을 지우면 함께 저장된 소변도
  const what = mateOf(rec) ? '대변·소변' : rec.item;
  const s = sheet(baby, h('div', { class: 'dlgin' },
    h('div', { class: 'di', html: icon(ICON[rec.item] || customButtons().find((b) => b.name === rec.item)?.icon || 'note') }),
    h('h4', {}, `${baby.name} ${what} ${hm(rec.start)} 삭제?`),
    h('p', { class: 'num' }, when),
    h('div', { class: 'row2' },
      button('cta soft tap', '취소', () => { s.close(); }),
      button('cta dng tap', '삭제', () => {
        if (!s.close(true)) return;
        parent?.close(true);
        const cur = { ...(store.state.records.get(rec.id) || rec) }; // 창이 떠 있는 동안 바뀌었을 수 있음
        const pee = mateOf(cur), gone = pee ? '대변·소변' : rec.item;
        sync.deleteRecord(rec.id);
        if (pee) sync.deleteRecord(pee.id);
        const zz = sync.sleepAfterDelete(cur);
        toast(`${baby.name} ${gone} 삭제`, { sub: hm(rec.start) + (zz ? zz.text : ''), actions: [{ label: '취소', fn: () => { zz?.undo(); sync.restoreRecord(rec.id); if (pee) sync.restoreRecord(pee.id); toast(`${baby.name} ${gone} 삭제 취소`); } }] });
      }))));
  s.el.classList.add('dlg');
  return s;
}

export function openRecordEdit(rec, { babyId, day } = {}) {
  const add = !rec;
  const t0 = Date.now();
  const babies = visibleBabies();
  let d;
  if (rec) d = { babyId: rec.babyId, item: rec.item, start: rec.start, end: rec.end, ml: rec.ml, poo: rec.poo || '', vtext: rec.value == null ? '' : String(rec.value), memo: rec.memo || '' };
  else {
    let start = Math.floor((t0 - H) / MIN) * MIN;
    if (day && day !== dayStart(t0)) start = day + (start - dayStart(start)); // 다른 날을 보다가 눌렀으면 그 날의 같은 시각
    d = { babyId: babyId || babies[0]?.id, item: '분유', start, end: start + 15 * MIN, ml: null, poo: '', vtext: '', memo: '' };
  }
  const timed = () => isTimedItem(d.item);
  const baby = () => babyById(d.babyId);
  const mlNow = () => d.ml ?? (add ? lastMl(d.babyId, d.item) : null);

  // 저장할 수 있나
  const check = () => {
    const t = Date.now();
    if (!d.babyId || d.start > t) return false;
    if (timed() && d.end !== null && !(validRange(d.start, d.end) && d.end <= t)) return false;
    if (d.item === '체온' && !inRange(num(d.vtext), 30, 45)) return false;
    if (d.item === '체중' && !inRange(num(d.vtext), 1, 20)) return false;
    if (d.item === '키' && !inRange(num(d.vtext), 20, 150)) return false;
    if (isCustomValue(d.item) && !inRange(num(d.vtext), 0, 1e6)) return false;
    if (d.item === '키몸무게') {
      const v = num(d.vtext);
      if (Number.isNaN(v) || (v !== null && !inRange(v, 0.5, 30)) || (v === null && !d.memo.trim())) return false;
    }
    if (NEED_MEMO.includes(d.item) && !d.memo.trim()) return false;
    return true;
  };

  const headBox = h('div', {});
  const body = h('div', {});
  const cta = button('cta tap', '저장', () => save());
  const s = sheet(baby(), h('div', { class: 'redit' }, headBox, body,
    h('div', { class: 'foot' + (add ? '' : ' row2') }, add ? null : button('cta del tap', '삭제', () => confirmDelete(rec, s)), cta)));
  const refreshCta = () => { const bad = !check(); cta.classList.toggle('off', bad); cta.setAttribute('aria-disabled', bad ? 'true' : 'false'); };

  // 이 창이 맨 위일 때만 안쪽 창을 엶: 닫히는 중이거나 이미 다른 창(메모 등)이 떠 있으면 두 번 뜨지 않게
  const onTop = () => !s.el.classList.contains('closing') && [...document.querySelectorAll('.sheet:not(.closing)')].pop() === s.el;
  const row = (label, text, onclick, { dim } = {}) => (onclick
    ? h('button', { type: 'button', class: 'f tap', onclick: (e) => { if (onTop()) onclick(e); } }, label, h('b', { class: 'chev' + (dim ? ' dim' : ''), html: '' }, h('span', { class: 'bv' }, text), h('span', { html: icon('chev') })))
    : h('div', { class: 'f' }, label, h('b', {}, text)));

  const pickStart = () => {
    const t = Date.now();
    const useEnd = timed() && d.end !== null;
    // 한 번 항목: 그 날의 끝(오늘이면 지금)을 기준으로 삼아 고른 날짜가 그대로 유지됨, 길이 제한 없음
    const other = useEnd ? d.end : (dayStart(d.start) !== dayStart(t) ? dayStart(d.start) + DAY - 1 : t);
    wheelSheet(baby(), { item: d.item, which: '시작', t: d.start, other, otherLabel: useEnd ? '종료' : '지금', free: !timed(), onSave: (ms) => { d.start = ms; paint(); } });
  };
  const pickEnd = () => {
    const t = Date.now();
    wheelSheet(baby(), { item: d.item, which: '종료', t: d.end ?? Math.max(t, d.start), other: d.start, otherLabel: '시작', limit: { ms: t, label: '지금' }, onSave: (ms) => { d.end = ms; paint(); } });
  };
  const pickMl = () => mlSheet(baby(), { title: `${baby().name} ${d.item}`, sub: '양', value: mlNow() ?? lastMl(d.babyId, d.item), onSave: (ml) => { d.ml = ml; paint(); } });
  const pickMemo = () => {
    const label = MEMO_LABEL[d.item] || '메모';
    const ta = h('textarea', { class: 'memo-in', rows: '4', 'aria-label': label, placeholder: label }, '');
    ta.value = d.memo;
    const ok = () => !NEED_MEMO.includes(d.item) || !!ta.value.trim();
    const sv = button('cta tap' + (ok() ? '' : ' off'), '저장', () => { if (!ok() || !m.close(true)) return; d.memo = ta.value.trim(); paint(); });
    ta.addEventListener('input', () => sv.classList.toggle('off', !ok()));
    const m = sheet(baby(), h('div', {}, head(baby(), `${baby().name} ${d.item} ${label}`, hm(d.start)), ta, sv));
  };

  const chipsBaby = () => h('div', { class: 'chips who' }, babies.map((b) => h('button', {
    type: 'button', class: 'tap' + (b.id === d.babyId ? ' sel' : ''), 'aria-pressed': String(b.id === d.babyId), style: babyVars(b),
    onclick: () => { if (d.babyId === b.id) return; d.babyId = b.id; if (add) d.ml = null; paint(); },
  }, h('i', { style: 'background:var(--c)' }), b.name)));
  const chipsItem = () => h('div', { class: 'chips item' }, ITEMS().map((it) => h('button', {
    type: 'button', class: 'tap' + (it === d.item ? ' sel' : ''), 'aria-pressed': String(it === d.item),
    onclick: () => {
      if (it === d.item) return;
      d.item = it; d.ml = null; d.poo = ''; d.pee = ''; d.vtext = '';
      d.end = isTimedItem(it) ? Math.min(d.start + 15 * MIN, Math.max(Date.now(), d.start)) : null;
      paint();
    },
  }, it)));
  // 지난 대변을 넣으면 소변도 함께. 15분 안에 적은 소변이 이미 있으면 대변만
  const withPee = () => add && d.item === '대변' && !nearDiaper(store.list(), d.babyId, '소변', d.start).length;
  const pooChips = () => {
    const p = pooParts(d.poo);
    const group = (items, key) => h('div', { class: 'chips' }, items.map(([name, color]) => h('button', {
      type: 'button', class: 'tap' + (p[key] === name ? ' sel' : ''), 'aria-pressed': String(p[key] === name),
      onclick: () => { const q = { ...p, [key]: p[key] === name ? '' : name }; d.poo = [q.size, q.color, q.kind].filter(Boolean).join('/'); paint(); },
    }, color ? h('i', { style: { background: color } }) : null, name)));
    const both = withPee();
    const sizes = [h('div', { class: 'sl' }, both ? '대변 양' : '양'), group(SIZES.map((k) => [k]), 'size')];
    if (d.item === '소변') return sizes;
    return [...sizes, h('div', { class: 'sl' }, '색'), group(COLORS, 'color'), h('div', { class: 'sl' }, '묽기'), group(KINDS.map((k) => [k]), 'kind'),
      ...(both ? [h('div', { class: 'sl' }, '소변 양 · 함께 저장'), h('div', { class: 'chips' }, SIZES.map((k) => h('button', {
        type: 'button', class: 'tap' + (d.pee === k ? ' sel' : ''), 'aria-pressed': String(d.pee === k), onclick: () => { d.pee = d.pee === k ? '' : k; paint(); },
      }, k)))] : [])];
  };
  const valueRow = () => {
    const [label, unit, ph] = { 체온: ['체온', '도', '36.5'], 체중: ['체중', 'kg', '4.2'], 키: ['키', 'cm', '52'], 키몸무게: ['몸무게', 'kg', '4.2'] }[d.item] || ['값', unitOf(d.item), ''];
    const inp = h('input', { class: 'vin num', type: 'text', inputmode: 'decimal', 'aria-label': label, placeholder: ph, autocomplete: 'off', value: d.vtext });
    inp.addEventListener('input', () => { d.vtext = inp.value; refreshCta(); });
    return h('label', { class: 'f' }, label, h('b', {}, inp, h('span', { class: 'u' }, unit)));
  };
  // 날짜: 월·일 바퀴(생일 고르기처럼, 끝에서 처음으로 이어짐). 연도는 앞으로의 날짜가 안 되게 알아서
  const pickDate = () => {
    const p0 = kstParts(d.start), t = Date.now();
    const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
    const base = dayStart(d.start), yearOf = (m, dd) => [p0.y - 1, p0.y, p0.y + 1].reduce((a, y) => (Math.abs(dayOf(y, m, dd) - base) < Math.abs(dayOf(a, m, dd) - base) ? y : a), p0.y); // 기록 날짜에 가장 가까운 해
    const dayOf = (y, m, dd) => dayStart(Date.UTC(y, m - 1, Math.min(dd, daysIn(y, m)), 12) - 9 * 3600e3);
    const days = (y, m) => Array.from({ length: daysIn(y, m) }, (_, i) => `${i + 1}일`);
    let cur = [p0.m, p0.d];
    const target = () => dayOf(yearOf(cur[0], cur[1]), cur[0], cur[1]);
    const val = h('small', { class: 'num', 'data-pick-value': '' });
    const ok = button('cta tap', '확인', () => {
      if (ok.classList.contains('off')) return;
      const diff = target() - dayStart(d.start);
      if (!m.close(true)) return;
      d.start += diff; if (d.end !== null) d.end += diff; paint();
    });
    const show = () => {
      const tg = target(), late = (d.end ?? d.start) - dayStart(d.start) + tg > t;
      val.textContent = dayLabel(tg + 12 * 3600e3);
      ok.classList.toggle('off', late); ok.setAttribute('aria-disabled', late ? 'true' : 'false');
    };
    const wheelEl = h('div', { class: 'wheel d2 num' });
    const w = pickWheel(wheelEl, {
      cols: [
        { cls: 'mo', label: '월', items: Array.from({ length: 12 }, (_, i) => `${i + 1}월`), i: p0.m - 1, loop: true },
        { cls: 'd', label: '일', items: days(p0.y, p0.m), i: p0.d - 1, loop: true },
      ],
      onChange: ([a, b]) => {
        const mo = a + 1;
        if (mo !== cur[0]) { const y = yearOf(mo, 1), n = daysIn(y, mo); w.setItems(1, days(y, mo)); b = Math.min(b, n - 1); }
        cur = [mo, b + 1]; show();
      },
    });
    const m = sheet(baby(), h('div', { class: 'bpick' }, h('div', { class: 'bph' }, h('h4', {}, '날짜'), val), wheelEl, ok));
    show();
  };

  function paint() {
    const b = baby();
    s.el.setAttribute('style', babyVars(b));
    const sub = timed() ? (d.end === null ? `${hm(d.start)} 시작` : `${hm(d.start)} – ${hm(d.end)}`) : hm(d.start);
    headBox.replaceChildren(head(b, add ? '지난 기록 추가' : `${b.name} ${d.item}`, add ? `${md(d.start)} ${sub}` : sub));
    const fields = [];
    fields.push(row('날짜', md(d.start), pickDate)); // 이미 저장한 기록도 날짜를 바꿀 수 있음
    fields.push(row(timed() ? '시작' : '시각', hm(d.start), pickStart));
    if (timed()) {
      fields.push(row('종료', d.end === null ? '진행 중' : hm(d.end), pickEnd));
      fields.push(row('걸린 시간', d.end === null ? '진행 중' : (validRange(d.start, d.end) ? durText((d.end - d.start) / MIN) : '시간 확인'), null));
    }
    if (ML.includes(d.item)) fields.push(row('양', mlNow() === null ? '없음' : `${mlNow()}ml`, pickMl, { dim: mlNow() === null }));
    if (valued(d.item)) fields.push(valueRow());
    fields.push(row(MEMO_LABEL[d.item] || '메모', d.memo ? d.memo : '없음', pickMemo, { dim: !d.memo }));
    fields.push(row('기록', add ? (store.state.me?.name || '') : (rec.by || ''), null));
    body.replaceChildren(...[
      babies.length > 1 ? chipsBaby() : null, add ? chipsItem() : null, // 잘못 고른 아기는 고쳐서 바로 옮김
      d.item === '대변' || d.item === '소변' ? pooChips() : null,
      h('div', { class: 'fields num' }, fields)].flat().filter(Boolean));
    refreshCta();
  }

  function patchOf() {
    const p = {};
    if (d.babyId !== rec.babyId) p.babyId = d.babyId;
    if (d.start !== rec.start) p.start = d.start;
    if (timed() && d.end !== rec.end) p.end = d.end;
    if (ML.includes(d.item) && d.ml !== null && d.ml !== rec.ml) p.ml = d.ml;
    if ((d.item === '대변' || d.item === '소변') && d.poo !== (rec.poo || '')) p.poo = d.poo || null;
    if (valued(d.item) && valOf(d.item, d.vtext) !== (rec.value ?? null)) p.value = valOf(d.item, d.vtext);
    if (d.memo !== (rec.memo || '')) p.memo = d.memo;
    return p;
  }

  function save() {
    if (cta.classList.contains('off')) return;
    if (add) return create();
    const patch = patchOf();
    if (!Object.keys(patch).length) { s.close(true); return; }
    const go = () => {
    if (!s.close(true)) return;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, rec[k] ?? null]));
    const b = baby();
    const old = { ...rec };
    // 함께 저장된 대변·소변은 시각과 아기를 같이 옮김
    const mate = 'start' in patch || 'babyId' in patch ? diaperMate(store.list(), old) : null, was = mate && { start: mate.start, babyId: mate.babyId };
    sync.updateRecord(rec.id, patch);
    if (mate) sync.updateRecord(mate.id, { start: patch.start ?? mate.start, babyId: patch.babyId ?? mate.babyId });
    const what = mate ? '대변·소변' : rec.item;
    const zz = sync.sleepAfterEdit(old, { ...old, ...patch }); // 수유 뒤 수면이 켜져 있으면 앞뒤 수면·수유도
    const at = patch.start ?? rec.start, en = 'end' in patch ? patch.end : rec.end;
    toast(`${b.name} ${what} 수정`, {
      sub: (isTimedItem(rec.item) && en !== null ? rangeText(at, en) : hm(at)) + (zz ? zz.text : ''),
      actions: [{ label: '취소', fn: () => { zz?.undo(); sync.updateRecord(rec.id, before); if (mate) sync.updateRecord(mate.id, was); toast(`${b.name} ${what} 수정 취소`); } }],
    });
    };
    // 시간이나 아기를 바꿔 다른 기록과 겹치면 한 번 물음. 수면은 자동으로 맞춰 줄 때 묻지 않음
    const moved = 'start' in patch || 'end' in patch || 'babyId' in patch;
    if (!moved) return go();
    askClash(baby(), { ...rec, ...patch }, go, rec.item === '수면' && autoSleepOn() && !('babyId' in patch));
  }

  function create() {
    askClash(baby(), { id: '', babyId: d.babyId, item: d.item, start: d.start, end: timed() ? d.end : null }, put);
  }

  function put() {
    if (!s.close(true)) return;
    const b = baby(), t = Date.now(), at = () => (dayStart(d.start) === dayStart(t) ? hm(d.start) : `${md(d.start)} ${hm(d.start)}`);
    // 대변과 함께 저장된 소변이 있으면 새로 만들지 않고 그 소변을 고침
    const had = d.item === '소변' ? pairedPee(store.list(), d.babyId, d.start) : null;
    if (had) {
      const p = { ...(d.poo ? { poo: d.poo } : {}), ...(d.memo ? { memo: d.memo } : {}) }, was = { poo: had.poo ?? null, memo: had.memo || '' };
      if (Object.keys(p).length) sync.updateRecord(had.id, p);
      toast(`${b.name} 소변 저장`, { sub: at(), actions: [{ label: '취소', fn: () => { sync.updateRecord(had.id, was); toast(`${b.name} 소변 취소`); } }] });
      return addedHook?.(had);
    }
    const both = withPee();
    const r = { id: crypto.randomUUID(), babyId: d.babyId, item: d.item, start: d.start, by: store.state.me?.name || '' };
    if (timed()) r.end = d.end;
    if (ML.includes(d.item)) r.ml = mlNow();
    if ((d.item === '대변' || d.item === '소변') && d.poo) r.poo = d.poo;
    const v = valOf(d.item, d.vtext);
    if (valued(d.item) && v !== null) r.value = v;
    if (d.memo) r.memo = d.memo;
    const full = sync.addRecord(r);
    const pee = both ? sync.addRecord({ babyId: d.babyId, item: '소변', start: d.start, poo: d.pee || null }) : null;
    const what = pee ? '대변·소변' : d.item;
    const zz = sync.sleepAfterPast(r.babyId, r.item, r.start, r.end); // 겹친 수면은 나누고, 마지막 수유면 그 끝부터 수면
    const title = `${b.name} ${what}` + (typeof r.ml === 'number' ? ` ${r.ml}ml` : '') + (valued(d.item) && 'value' in r ? ` ${r.value}${unitText(d.item)}` : '') + ' 저장';
    const when = timed() && r.end !== null ? rangeText(r.start, r.end) : hm(r.start);
    toast(title, { sub: (dayStart(r.start) === dayStart(t) ? when : `${md(r.start)} ${when}`) + (zz ? zz.text : ''), actions: [{ label: '취소', fn: () => { zz?.undo(); sync.deleteRecord(full.id); if (pee) sync.deleteRecord(pee.id); toast(`${b.name} ${what} 취소`); } }] });
    addedHook?.(full);
  }

  paint();
  return s;
}
