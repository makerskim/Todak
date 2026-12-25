// 홈에서 누르는 동작: 시작·종료·한 번 기록, 값·글 창 열기, 알림의 [수정][취소].
// [취소]는 누르기 전 상태로: 만든 것은 deleteRecord, 끝낸 것은 updateRecord(id, {end:null}), 고친 것은 이전 값으로.
import * as sync from '../../sync.js';
import { toast } from '../../ui/toast.js';
import { hm, rangeText } from '../../time.js';
import { TOGETHER } from '../../stats.js';
import { wheelSheet, mlSheet, pooSheet, peeSheet } from './sheets.js';
import { FEEDS, autoSleepOn } from '../../autosleep.js';
import { mine, otherBaby, recById, liveOf, lastMl, hasMl, avg7, pooText } from './common.js';
import { openTemp } from './temp.js';
import { openWeight } from './weight.js';
import { openWrite } from './memo.js';
import { openRecordEdit, askClash } from '../record-edit.js';
import { itemOf } from './buttons.js';
import { openValue } from './value.js';
import { saved } from './more.js';

let rerender = () => {};
export function setRerender(fn) { rerender = fn; }

// 실수로 이어 누른 것: 시작·종료하고 2초 안에 같은 것을 또 누르면 무시(0초 기록, 끊긴 수면이 생기지 않게)
const QUICK = 2000;
const just = (t) => typeof t === 'number' && Math.abs(Date.now() - t) < QUICK;

const undo = (fn) => ({ label: '취소', fn });

const OPEN = { 체온: openTemp, 체중: openWeight, 특이사항: openWrite };

/** 버튼 하나를 누름. btn: buttons.js의 정의 */
export function tapItem(baby, btn) {
  const item = itemOf(btn);
  if (btn.kind === 'value' || btn.kind === 'memo') return btn.base ? OPEN[item]?.(baby) : btn.kind === 'value' ? openValue(baby, btn) : openWrite(baby, item);
  const now = Date.now();
  if (btn.kind === 'once' && !btn.base) { // 새 한 번 버튼: 바로 기록 + [취소]
    if (mine(baby.id).some((r) => r.item === item && just(r.start))) return;
    const rec = sync.addRecord({ babyId: baby.id, item, start: now });
    return saved(baby, rec, `${baby.name} ${item} 저장`, hm(now));
  }
  if (item === '소변') {
    // 방금 대변과 함께 저장된 소변이 있으면 새로 만들지 않고 그 소변의 양을 고침(기저귀 하나에 소변이 둘 생기지 않게)
    const near = mine(baby.id).filter((r) => now - r.start >= 0 && now - r.start <= TOGETHER);
    const poo = near.find((r) => r.item === '대변');
    const had = poo && near.find((r) => r.item === '소변' && Math.abs(r.start - poo.start) < 1000);
    const rec = had || sync.addRecord({ babyId: baby.id, item, start: now }), before = had ? had.poo : null;
    return peeSheet(baby, rec.start, (size) => {
      if (size) sync.updateRecord(rec.id, { poo: size });
      toast(`${baby.name} 소변 저장`, { sub: size ? `${hm(rec.start)} · ${pooText(size)}` : hm(rec.start), actions: [undo(() => { if (had) sync.updateRecord(rec.id, { poo: before }); else sync.deleteRecord(rec.id); toast(`${baby.name} 소변 취소`); })] });
    });
  }
  if (item === '대변') {
    // 대변을 누면 소변도 함께: 같은 시각으로 소변도 저장. 방금(5분 안) 적은 소변이 있으면 그것을 짝으로 봄
    const wet = mine(baby.id).some((r) => r.item === '소변' && now - r.start >= 0 && now - r.start <= TOGETHER);
    const rec = sync.addRecord({ babyId: baby.id, item, start: now });
    const pee = wet ? null : sync.addRecord({ babyId: baby.id, item: '소변', start: now });
    return pooSheet(baby, now, (poo, size) => {
      if (poo) sync.updateRecord(rec.id, { poo });
      const dry = pee && size === '없음';
      if (dry) sync.deleteRecord(pee.id); else if (pee && size) sync.updateRecord(pee.id, { poo: size });
      const both = pee && !dry, what = both ? '대변·소변' : '대변';
      toast(`${baby.name} ${what} 저장`, { sub: poo ? `${hm(now)} · ${pooText(poo)}` : hm(now), actions: [undo(() => { sync.deleteRecord(rec.id); if (both) sync.deleteRecord(pee.id); toast(`${baby.name} ${what} 취소`); })] });
    }, { pee: !!pee });
  }
  const open = liveOf(baby.id).find((r) => r.item === item);
  if (open) return stop(baby, open);
  if (mine(baby.id).some((r) => r.item === item && just(r.end))) return;
  // 한 아기는 한 번에 하나만: 수유 중에 다른 수유·수면을 누르면 앞의 수유를 먼저 끝냄(분유는 양을 물음)
  const feeding = FEEDS.includes(item) || item === '수면' ? liveOf(baby.id).filter((r) => FEEDS.includes(r.item)) : [];
  const milk = feeding.find((r) => r.item === '분유');
  if (milk) return feed(baby, milk, now, item);
  for (const f of feeding) sync.updateRecord(f.id, { end: Math.max(now, f.start) });
  const r = sync.toggle(baby.id, item);
  const ended = [...feeding, ...(r.ended || [])];
  toast(`${baby.name} ${item} 시작`, {
    sub: ended.length ? `${hm(r.rec.start)} · ${ended.map((e) => e.item).join(', ')} 종료` : hm(r.rec.start),
    actions: [undo(() => {
      if (r.created) sync.deleteRecord(r.rec.id);
      for (const e of ended) sync.updateRecord(e.id, { end: null });
      toast(`${baby.name} ${item} 취소`);
    })],
  });
}

/**
 * 수유(start–end)가 끝나면(설정에서 켰을 때) 그 아기 수면을 끝난 시각부터 이어 감.
 * 이미 자는 중이면 수유 시간은 수면에서 뺌: 수유 전부터 잤으면 수유 시작에 끝내고 새로 시작, 수유 중에 켠 수면은 시작을 수유 끝으로.
 * 돌려줌: text = 알림에 붙일 글, undo = [취소] 때 수면도 누르기 전으로.
 */
function autoSleep(baby, item, start, end) {
  const none = { text: '', undo: () => {} };
  if (!FEEDS.includes(item) || !autoSleepOn()) return none;
  const at = Math.min(end, Date.now());
  const cur = liveOf(baby.id).find((r) => r.item === '수면');
  if (cur && cur.start >= at) return none;
  if (cur && cur.start >= start) {
    sync.updateRecord(cur.id, { start: at });
    return { text: ' · 수면 시작', undo: () => sync.updateRecord(cur.id, { start: cur.start }) };
  }
  if (cur) sync.updateRecord(cur.id, { end: start });
  const next = sync.addRecord({ babyId: baby.id, item: '수면', start: at });
  return { text: ' · 수면 시작', undo: () => { sync.deleteRecord(next.id); if (cur) sync.updateRecord(cur.id, { end: null }); } };
}

/** [종료] / 다시 누름 */
export const stop = (baby, rec) => { if (!just(rec.start)) finish(baby, rec, Date.now()); };

/** 종료 시각을 정해 끝냄. 분유는 양 창을 거쳐서. */
export function finish(baby, rec, end) {
  if (rec.item === '분유') return feed(baby, rec, end);
  const prev = { end: rec.end };
  sync.updateRecord(rec.id, { end });
  const zz = autoSleep(baby, rec.item, rec.start, end);
  toast(`${baby.name} ${rec.item} 저장`, {
    sub: rangeText(rec.start, end) + zz.text,
    actions: [{ label: '수정', fn: () => editEnd(baby, rec.id) }, undo(() => { zz.undo(); sync.updateRecord(rec.id, prev); toast(`${baby.name} ${rec.item} 취소`); })],
  });
}

/** 분유 종료: 양 창. 저장 없이 닫으면 진행 중 그대로(기록 안 바뀜). next: 저장한 뒤 이어서 시작할 항목 */
function feed(baby, rec, end, next = null) {
  const subOf = () => rangeText(start, end) + (next ? ` · 다음 ${next}` : '');
  let start = rec.start;
  const prev = { start: rec.start, end: rec.end, ml: rec.ml };
  const last = lastMl(baby.id, '분유');
  const kv = [];
  if (hasMl(baby.id, '분유')) kv.push(['지난번', `${last}ml`]);
  const avg = avg7(baby.id, '분유', end);
  if (avg !== null) kv.push(['7일 평균', `${avg}ml`]);
  hideLive(rec.id);
  const m = mlSheet(baby, {
    title: `${baby.name} 분유`, sub: subOf(), value: last, kv,
    time: {
      text: `${hm(start)} – ${hm(end)}`,
      onClick: () => wheelSheet(baby, { item: '분유', which: '시작', t: start, other: end, otherLabel: '종료', onSave: (ms) => {
        start = ms; m.setSub(subOf()); m.setTime(`${hm(start)} – ${hm(end)}`);
      } }),
    },
    onClose: () => rerender(),
    onSave: (ml) => {
      sync.updateRecord(rec.id, { start, end, ml });
      const mv = sync.sleepAfterEdit({ ...rec, ...prev }, { ...rec, start, end: null }); // 저장 전에 시작을 고쳤으면 앞 수면의 끝도
      const zz = !next || (next === '수면' && autoSleepOn()) ? autoSleep(baby, '분유', start, end) : startNext(baby, next);
      const o = otherBaby(baby);
      const sub = rangeText(start, end) + zz.text;
      const actions = [];
      if (o) actions.push({ label: `${o.name}도 ${ml}ml`, fn: () => {
        const same = { babyId: o.id, item: '분유', start, end, ml };
        askClash(o, same, () => {
          const a = sync.addRecord(same);
          const oz = autoSleep(o, '분유', start, end);
          toast(`${o.name} 분유 ${ml}ml 저장`, { sub: rangeText(start, end) + oz.text, actions: [undo(() => { oz.undo(); sync.deleteRecord(a.id); toast(`${o.name} 분유 취소`); })] });
        });
      } });
      else actions.push({ label: '수정', fn: () => editEnd(baby, rec.id) });
      actions.push(undo(() => { zz.undo(); mv?.undo(); sync.updateRecord(rec.id, prev); toast(`${baby.name} 분유 취소`); }));
      toast(`${baby.name} 분유 ${ml}ml 저장`, { sub, actions });
    },
  });
}

// 분유 양을 저장한 뒤 누르려던 것을 시작
function startNext(baby, item) {
  const r = sync.toggle(baby.id, item);
  return { text: ` · ${item} 시작`, undo: () => { if (r.created) sync.deleteRecord(r.rec.id); for (const e of r.ended || []) sync.updateRecord(e.id, { end: null }); } };
}

// 창이 떠 있는 동안 그 기록은 끝난 모습으로(시안: 진행 중 칸이 빠지고 버튼 색이 꺼짐)
function hideLive(id) {
  const row = document.querySelector(`.now[data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  const card = row.closest('.baby');
  const item = row.dataset.item;
  row.remove();
  card.querySelectorAll('.acts8 .a8').forEach((a) => { if (a.dataset.item === item) a.classList.remove('on'); });
  if (!card.querySelector('.now[data-id]')) card.classList.remove('live');
}

/** 최근 기록 칸 [수정]: 기록 수정 창(시간·양·내용) */
export const editRecord = (rec) => openRecordEdit(rec);

/** 알림 [수정]: 끝난 기록의 종료 시간 */
export function editEnd(baby, id) {
  const rec = recById(id);
  if (!rec || rec.end === null) return;
  wheelSheet(baby, { item: rec.item, which: '종료', t: rec.end, other: rec.start, otherLabel: '시작', onSave: (ms) => {
    const old = { ...rec };
    sync.updateRecord(id, { end: ms });
    const zz = sync.sleepAfterEdit(old, { ...old, end: ms }); // 이어진 수면의 시작도
    toast(`${baby.name} ${rec.item} 수정`, { sub: rangeText(old.start, ms) + (zz ? zz.text : '') });
  } });
}
