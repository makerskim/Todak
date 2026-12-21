// 홈 공통: 아기 색, 사진, 시트 머리, 기록 찾기·글자.
import * as store from '../../store.js';
import { call } from '../../api.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { hm, rangeText } from '../../time.js';
import { TIMED } from '../../rules.js';

export const MIN = 60e3, DAY = 24 * 3600e3;
export const FEEDS = ['분유', '모유', '유축수유'];
const NOT_RECENT = ['특이사항', '메모'];

// 시안의 아기 색 두 벌(--b1, --b2). 다른 색은 같은 모양으로 섞어 만듦.
const SETS = { '#3366E6': 'b1', '#E86A32': 'b2' };
export function babyVars(b) {
  const k = SETS[String(b.color || '').toUpperCase()];
  if (k) return `--c:var(--${k});--cs:var(--${k}-solid);--tint:var(--${k}-tint);--cink:var(--${k}-ink);--cs-fg:#fff`;
  const c = b.color || '#6B707A';
  return `--c:${c};--cs:${c};--tint:color-mix(in srgb,${c} 12%,var(--card));--cink:color-mix(in srgb,${c} 80%,var(--ink));--cs-fg:#fff`;
}

/** 보이는 아기(숨김 제외, 순서대로) */
export const visibleBabies = () => store.state.babies.filter((b) => !b.hidden).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const canEdit = () => !store.state.me || store.state.me.role !== '보기';
export const otherBaby = (baby) => { const v = visibleBabies(); return v.length === 2 ? v.find((b) => b.id !== baby.id) : null; };
export const recById = (id) => store.list().find((r) => r.id === id) || null;

// 사진: photo API로 받아 메모리에 둠. 받은 뒤 onLoad(다시 그리기).
const photos = new Map(); // photoId -> url | null(받는 중·실패)
export function photoUrl(baby, onLoad) {
  if (!baby.photoId) return null;
  if (photos.has(baby.photoId)) return photos.get(baby.photoId);
  photos.set(baby.photoId, null);
  call('photo', { photoId: baby.photoId })
    .then((r) => { photos.set(baby.photoId, 'data:image/jpeg;base64,' + r.data); onLoad?.(); })
    .catch(() => { setTimeout(() => photos.delete(baby.photoId), 60000); });
  return null;
}

export function ava(baby, onLoad) {
  const url = photoUrl(baby, onLoad);
  return h('span', { class: 'ava' }, url
    ? h('span', { class: 'phimg', role: 'img', 'aria-label': `${baby.name} 사진`, style: { backgroundImage: `url("${url}")` } })
    : h('span', { class: 'ph0', role: 'img', 'aria-label': `${baby.name} 사진 없음`, style: 'background:var(--tint);color:var(--cink)', html: icon('image', 1.8) }));
}

/** 시트 머리: 사진 + 제목 + 작은 글 */
export const head = (baby, title, sub) => h('div', { class: 'shh' }, ava(baby), h('div', {}, h('h4', {}, title), h('small', { class: 'num' }, sub)));

/** 아기 색을 입힌 시트 */
let onClosed = () => {};
/** 창이 닫힐 때마다(저장·취소 모두) 부를 함수: 홈이 미뤄 둔 다시 그리기 */
export function setOnSheetClosed(fn) { onClosed = fn; }
export function sheet(baby, content, opts = {}) {
  // 한 번만 닫힘: 두 번째 close(true)는 false를 돌려주므로 저장 처리는 처음 한 번만(두 번 누름 막기)
  let shut = false;
  const closed = () => queueMicrotask(() => onClosed());
  const s = openSheet(content, { ...opts, onClose: () => { if (shut) return; shut = true; opts.onClose?.(); closed(); } });
  if (baby) s.el.setAttribute('style', babyVars(baby)); // 설정의 창은 아기 없이(잉크색)
  const close = s.close;
  s.close = (saved) => { if (shut) return false; shut = true; close(saved); closed(); return true; };
  return s;
}
export const sheetOpen = () => !!document.querySelector('.sheet:not(.closing)');

export const button = (cls, label, onclick, attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);

// 기록 찾기
export const mine = (babyId) => store.list().filter((r) => r.babyId === babyId);
export const liveOf = (babyId) => mine(babyId).filter((r) => r.end === null && TIMED.includes(r.item)).sort((a, b) => a.start - b.start);
const when = (r) => r.end ?? r.start;
export const latest = (babyId, items) => mine(babyId).filter((r) => (items ? items.includes(r.item) : !NOT_RECENT.includes(r.item)) && !(TIMED.includes(r.item) && r.end === null))
  .sort((a, b) => when(b) - when(a))[0] || null;

/** 그 항목의 지난번 양(없으면 120) */
export function lastMl(babyId, item) {
  const r = mine(babyId).filter((x) => x.item === item && typeof x.ml === 'number').sort((a, b) => b.start - a.start)[0];
  return r ? r.ml : 120;
}
export const hasMl = (babyId, item) => mine(babyId).some((x) => x.item === item && typeof x.ml === 'number');
export function avg7(babyId, item, now) {
  const xs = mine(babyId).filter((x) => x.item === item && typeof x.ml === 'number' && x.start >= now - 7 * DAY);
  return xs.length ? Math.round(xs.reduce((s, x) => s + x.ml, 0) / xs.length) : null;
}

export const pooText = (poo) => String(poo || '').split('/').filter(Boolean).join(' · ');

/** 기록 한 줄 글자: [큰 글, 작은 글] (최근 기록 칸) */
export function recText(r) {
  let main = r.item;
  if (typeof r.ml === 'number') main += ` ${r.ml}ml`;
  else if (r.item === '대변' && r.poo) main += ` ${pooText(r.poo)}`;
  else if (r.item === '체온' && typeof r.value === 'number') main += ` ${r.value}도`;
  return [main, r.end ? rangeText(r.start, r.end) : hm(r.start)];
}
