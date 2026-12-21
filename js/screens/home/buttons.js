// 홈 버튼 정의(9판 14.1·14.6): 한 곳에 둠. 설정의 "버튼"(store.state.settings.buttons)을 읽고, 없으면 기본 8개.
// kind: time(시작/종료) · once(누르면 바로 기록) · value(눈금 창) · memo(글 창). 새 버튼의 기록 항목 = 버튼 이름.
import * as store from '../../store.js';
import { TIMED } from '../../rules.js';
import { iconNames } from '../../ui/icons.js';

export const BUTTONS = [
  { id: '분유', name: '분유', icon: 'bottle', kind: 'time' },
  { id: '모유', name: '모유', icon: 'breast', kind: 'time' },
  { id: '수면', name: '수면', icon: 'moon', kind: 'time' },
  { id: '소변', name: '소변', icon: 'drop', kind: 'once' },
  { id: '대변', name: '대변', icon: 'poo', kind: 'once' },
  { id: '체온', name: '체온', icon: 'temp', kind: 'value' },
  { id: '체중', name: '체중', icon: 'scale', kind: 'value' },
  { id: '특이사항', name: '특이사항', icon: 'note', kind: 'memo' },
].map((b) => ({ ...b, on: true, base: true }));

export const NAME_MAX = 6;
export const MAX_BUTTONS = 24;
/** 새 버튼 이름으로 못 쓰는 말: 기본 버튼과 더보기 항목(기록 항목이 섞이지 않게) */
export const RESERVED = [...BUTTONS.map((b) => b.id), '유축수유', '유축', '약', '키', '메모', '키몸무게'];
const KINDS = ['time', 'once', 'value', 'memo'];

/**
 * 설정 값 → 전체 버튼 목록(꺼진 것 포함, 순서대로). 틀린 줄은 버리고, 빠진 기본 버튼은 뒤에 붙임.
 * 기본 버튼은 늘 기본 이름·아이콘·종류(켜기/끄기만 설정을 따름). 새 버튼은 id = 저장된 id, 기록 항목 = name.
 */
export function parseButtons(raw) {
  if (!Array.isArray(raw)) return BUTTONS.map((b) => ({ ...b }));
  const out = [], seen = new Set();
  for (const x of raw) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || seen.has(x.id)) continue;
    const base = BUTTONS.find((b) => b.id === x.id);
    if (base) { out.push({ ...base, on: x.on !== false }); seen.add(x.id); continue; }
    const name = typeof x.name === 'string' ? x.name.trim() : '';
    if (!name || !KINDS.includes(x.kind) || RESERVED.includes(name) || out.some((b) => b.name === name)) continue;
    // 모르는 아이콘(새 판의 아이콘·손으로 고친 시트)은 별로: 그리다 멈추지 않게
    const b = { id: x.id, name, icon: iconNames.includes(x.icon) ? x.icon : 'star', kind: x.kind, on: x.on !== false };
    if (x.kind === 'value') { b.unit = String(x.unit || ''); b.step = Number(x.step) > 0 ? Number(x.step) : 1; }
    out.push(b); seen.add(x.id);
  }
  for (const b of BUTTONS) if (!seen.has(b.id)) out.push({ ...b });
  return out;
}

// 같은 설정 값이면 다시 풀지 않음(기록마다 부르는 isTimedItem 때문)
let memo = { raw: undefined, list: null };
/** 전체 버튼(꺼진 것 포함, 설정 순서) */
export function allButtons() {
  const raw = store.state.settings?.buttons;
  if (!memo.list || memo.raw !== raw) memo = { raw, list: parseButtons(raw) };
  return memo.list.map((b) => ({ ...b }));
}
/** 지금 홈에 보일 버튼(켜진 것, 순서대로) */
export const homeButtons = () => allButtons().filter((b) => b.on);
/** 기본 버튼 id 또는 새 버튼 이름(= 기록 항목)으로 찾음 */
export const buttonOf = (key) => allButtons().find((b) => b.id === key || b.name === key) || null;
/** 설정에서 더한 버튼(꺼진 것 포함) */
export const customButtons = () => allButtons().filter((b) => !b.base);
/** 새 시간 버튼의 기록인지(꺼진 버튼이어도: 진행 중인 것을 끝낼 수 있게) */
export function isCustomTimed(item) {
  allButtons();
  return memo.list.some((b) => !b.base && b.kind === 'time' && b.name === item);
}
/** 시작/종료가 있는 항목: 분유·모유·수면 + 새 시간 버튼 */
export const isTimedItem = (item) => TIMED.includes(item) || isCustomTimed(item);
/** 새 숫자 버튼의 단위(없으면 '') */
export const unitOf = (item) => { allButtons(); const b = memo.list.find((x) => !x.base && x.name === item); return (b && b.unit) || ''; };
/** 기록 항목 = 버튼 이름. 기본 버튼은 id와 같음 */
export const itemOf = (b) => (b.base ? b.id : b.name);
