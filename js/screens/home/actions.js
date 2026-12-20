// 홈에서 누르는 동작: 시작·종료·한 번 기록, 알림의 [수정][취소], 아직 진행 중?.
// [취소]는 누르기 전 상태로: 만든 것은 deleteRecord, 끝낸 것은 updateRecord(id, {end:null}), 고친 것은 이전 값으로.
import * as sync from '../../sync.js';
import { toast } from '../../ui/toast.js';
import { hm, rangeText } from '../../time.js';
import { wheelSheet, mlSheet, pooSheet } from './sheets.js';
import { otherBaby, recById, liveOf, lastMl, hasMl, avg7, pooText } from './common.js';

let rerender = () => {};
export function setRerender(fn) { rerender = fn; }

const undo = (fn) => ({ label: '취소', fn });

/** 버튼 5개 중 하나를 누름 */
export function tapItem(baby, item) {
  const now = Date.now();
  if (item === '소변') {
    const rec = sync.addRecord({ babyId: baby.id, item, start: now });
    return toast(`${baby.name} 소변 저장`, { sub: hm(now), actions: [undo(() => { sync.deleteRecord(rec.id); toast(`${baby.name} 소변 취소`); })] });
  }
  if (item === '대변') {
    const rec = sync.addRecord({ babyId: baby.id, item, start: now });
    return pooSheet(baby, now, (poo) => {
      if (poo) sync.updateRecord(rec.id, { poo });
      toast(`${baby.name} 대변 저장`, { sub: poo ? `${hm(now)} · ${pooText(poo)}` : hm(now), actions: [undo(() => { sync.deleteRecord(rec.id); toast(`${baby.name} 대변 취소`); })] });
    });
  }
  const open = liveOf(baby.id).find((r) => r.item === item);
  if (open) return stop(baby, open);
  const r = sync.toggle(baby.id, item);
  const ended = r.ended || [];
  toast(`${baby.name} ${item} 시작`, {
    sub: ended.length ? `${hm(r.rec.start)} · ${ended.map((e) => e.item).join(', ')} 종료` : hm(r.rec.start),
    actions: [undo(() => {
      if (r.created) sync.deleteRecord(r.rec.id);
      for (const e of ended) sync.updateRecord(e.id, { end: null });
      toast(`${baby.name} ${item} 취소`);
    })],
  });
}

/** [종료] / 다시 누름 / [지금 종료] */
export const stop = (baby, rec) => finish(baby, rec, Date.now());

/** 종료 시각을 정해 끝냄. 분유는 양 창을 거쳐서. */
export function finish(baby, rec, end) {
  if (rec.item === '분유') return feed(baby, rec, end);
  const prev = { end: rec.end };
  sync.updateRecord(rec.id, { end });
  toast(`${baby.name} ${rec.item} 저장`, {
    sub: rangeText(rec.start, end),
    actions: [{ label: '수정', fn: () => editEnd(baby, rec.id) }, undo(() => { sync.updateRecord(rec.id, prev); toast(`${baby.name} ${rec.item} 취소`); })],
  });
}

/** 분유 종료: 양 창. 저장 없이 닫으면 진행 중 그대로(기록 안 바뀜). */
function feed(baby, rec, end) {
  let start = rec.start;
  const prev = { start: rec.start, end: rec.end, ml: rec.ml };
  const last = lastMl(baby.id, '분유');
  const kv = [];
  if (hasMl(baby.id, '분유')) kv.push(['지난번', `${last}ml`]);
  const avg = avg7(baby.id, '분유', end);
  if (avg !== null) kv.push(['7일 평균', `${avg}ml`]);
  hideLive(rec.id);
  const m = mlSheet(baby, {
    title: `${baby.name} 분유`, sub: rangeText(start, end), value: last, kv,
    time: {
      text: `${hm(start)} – ${hm(end)}`,
      onClick: () => wheelSheet(baby, { item: '분유', which: '시작', t: start, other: end, otherLabel: '종료', onSave: (ms) => {
        start = ms; m.setSub(rangeText(start, end)); m.setTime(`${hm(start)} – ${hm(end)}`);
      } }),
    },
    onClose: () => rerender(),
    onSave: (ml) => {
      sync.updateRecord(rec.id, { start, end, ml });
      const o = otherBaby(baby);
      const sub = rangeText(start, end);
      const actions = [];
      if (o) actions.push({ label: `${o.name}도 ${ml}ml`, fn: () => {
        const a = sync.addRecord({ babyId: o.id, item: '분유', start, end, ml });
        toast(`${o.name} 분유 ${ml}ml 저장`, { sub, actions: [undo(() => { sync.deleteRecord(a.id); toast(`${o.name} 분유 취소`); })] });
      } });
      else actions.push({ label: '수정', fn: () => editEnd(baby, rec.id) });
      actions.push(undo(() => { sync.updateRecord(rec.id, prev); toast(`${baby.name} 분유 취소`); }));
      toast(`${baby.name} 분유 ${ml}ml 저장`, { sub, actions });
    },
  });
}

// 창이 떠 있는 동안 그 기록은 끝난 모습으로(시안: 진행 중 칸이 빠지고 버튼 색이 꺼짐)
function hideLive(id) {
  const row = document.querySelector(`.now[data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  const card = row.closest('.baby');
  const item = row.dataset.item;
  row.remove();
  card.querySelectorAll('.acts5 .a').forEach((a) => { if (a.dataset.item === item) a.classList.remove('on'); });
  if (!card.querySelector('.now[data-id]')) card.classList.remove('live');
}

/** 진행 중 칸 [수정]: 시작 시간 */
export function editStart(baby, rec) {
  const prev = rec.start;
  wheelSheet(baby, { item: rec.item, which: '시작', t: rec.start, other: Date.now(), otherLabel: '지금', onSave: (ms) => {
    if (ms === prev) return;
    sync.updateRecord(rec.id, { start: ms });
    toast(`${baby.name} ${rec.item} ${hm(ms)} 시작`, { actions: [undo(() => { sync.updateRecord(rec.id, { start: prev }); toast(`${baby.name} 수정 취소`); })] });
  } });
}

/** 알림 [수정]: 끝난 기록의 종료 시간 */
export function editEnd(baby, id) {
  const rec = recById(id);
  if (!rec || rec.end === null) return;
  wheelSheet(baby, { item: rec.item, which: '종료', t: rec.end, other: rec.start, otherLabel: '시작', onSave: (ms) => {
    sync.updateRecord(id, { end: ms });
    toast(`${baby.name} ${rec.item} 수정`, { sub: rangeText(rec.start, ms) });
  } });
}

/** 아직 진행 중? → [종료 시간 선택] */
export function pickEnd(baby, rec) {
  wheelSheet(baby, { item: rec.item, which: '종료', t: Date.now(), other: rec.start, otherLabel: '시작', onSave: (ms) => finish(baby, rec, ms) });
}
