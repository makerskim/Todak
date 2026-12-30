// 홈 공통: 아기 색, 사진, 시트 머리, 기록 찾기·글자.
import { resizePhoto } from '../../photo.js';
import { toast } from '../../ui/toast.js';
import * as store from '../../store.js';
import { call } from '../../api.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { layer } from '../../back.js';
import { FEEDS } from '../../autosleep.js';
import { hm, durText, relDay, ago } from '../../time.js';
import { isTimedItem, unitOf } from './buttons.js';

export const MIN = 60e3, DAY = 24 * 3600e3;

// 아기 색 다섯 벌(tokens.css --b1~--b5: 밝은·어두운 모드별 진한 바탕·연한 바탕·글자색). 모르는 색은 같은 모양으로 섞어 만듦.
const SETS = { '#3366E6': 'b1', '#E86A32': 'b2', '#1F9D6B': 'b3', '#C2458A': 'b4', '#8A6A3D': 'b5' };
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

/** 홈 카드 사진 + 오른쪽 아래 카메라 단추: 누르면 사진을 골라 바로 바꿈(보기 권한은 단추 없음) */
export function photoAva(baby, onLoad, editable) {
  const pic = ava(baby, onLoad);
  if (!editable) return pic;
  const file = h('input', { type: 'file', accept: 'image/*', hidden: '', 'aria-label': `${baby.name} 사진 고르기`, 'data-photo-input': baby.id });
  const cam = h('button', { type: 'button', class: 'pcam tap', 'aria-label': `${baby.name} 사진 변경`, 'data-photo-change': baby.id, html: icon('camera', 2), onclick: () => file.click() });
  file.addEventListener('change', async () => {
    const x = file.files && file.files[0];
    file.value = '';
    if (!x) return;
    cam.classList.add('busy');
    try {
      const r = await resizePhoto(x);
      const res = await call('baby.save', { baby: { ...baby }, photo: r.b64 });
      if (res.baby.photoId) photos.set(res.baby.photoId, 'data:image/jpeg;base64,' + r.b64);
      store.state.babies = store.state.babies.map((b) => (b.id === res.baby.id ? res.baby : b));
      store.changed();
      toast('사진 변경됨');
    } catch (e) {
      const m = e.err || e.message;
      toast(m === 'photo_too_big' ? '사진이 큼' : m === 'network' ? '연결 필요' : m === 'forbidden' ? '권한 없음' : '사진 확인 필요');
    }
    cam.classList.remove('busy');
  });
  return h('span', { class: 'pwrap' }, pic, cam, file);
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
/** 이 창을 닫고 다음 창을 엶. 열리기 전 잠깐 사이에 뒤로가기를 누르면 열지 않고, 다른 창을 이미 열었으면 겹쳐 열지 않음 */
export function swap(s, open) {
  if (!s.close(true)) return;
  const t = setTimeout(() => { left(); if (!sheetOpen()) open(); }, 200);
  const left = layer(() => clearTimeout(t));
}

export const button = (cls, label, onclick, attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);

// 기록 찾기
export const mine = (babyId) => store.list().filter((r) => r.babyId === babyId);
export const liveOf = (babyId) => mine(babyId).filter((r) => r.end === null && isTimedItem(r.item)).sort((a, b) => a.start - b.start);
const when = (r) => r.end ?? r.start;
/** "얼마 전"을 세는 때: 수유는 시작부터(수유 간격과 같게), 수면 등 나머지 시간 기록은 끝부터 */
export const agoFrom = (r) => (FEEDS.includes(r.item) ? r.start : when(r));
/** 그 아기의 가장 최근 기록(항목 무엇이든, 진행 중인 것은 뺌) */
export const latest = (babyId) => mine(babyId).filter((r) => !(isTimedItem(r.item) && r.end === null))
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

// 소변·대변 상태("중/노랑/보통"): 항목마다 가운뎃점. 양만 있으면 무엇인지 알 수 있게 "양 · 중"
export const SIZES = ['소', '중', '대'];
export const pooText = (poo) => { const p = String(poo || '').split('/').filter(Boolean); return (p.length === 1 && SIZES.includes(p[0]) ? ['양', ...p] : p).join(' · '); };

/**
 * 최근 기록 칸 글자: {since: 항목 옆 작은 글, main: 큰 글, small: 큰 글 옆 작은 글, hot}
 * 끝난 시간 기록 "20:25 – 20:50" "120ml" "25분" / 한 번 기록은 시각과 값(체온 37.8도·체중 5.24kg·글)
 */
/**
 * 최근 기록 칸 두 줄: 1줄 항목 + 값(가장 중요), 2줄 언제(시각 · 얼마 전).
 * 반환 {value, hot, text, when}. 값이 없는 기록(소변 등)은 value ''.
 */
export function doneLines(r, now) {
  const day = relDay(r.start, now);
  const pre = day === '오늘' ? '' : day + ' ';
  const agoOf = (t) => (now - t < MIN ? '방금' : ago(now - t));
  if (isTimedItem(r.item) && r.end !== null) {
    const dur = durText((r.end - r.start) / MIN);
    return { value: typeof r.ml === 'number' ? `${r.ml}ml · ${dur}` : dur, when: `${pre}${hm(r.start)} – ${hm(r.end)} (${agoOf(agoFrom(r))})` };
  }
  const t = doneText(r, now);
  const when = `${pre}${hm(r.start)} (${agoOf(r.start)})`;
  if (t.text) return { value: t.main, text: true, when };
  if (!t.small) return { value: '', when }; // 값 없는 기록: 항목만
  return { value: t.main, hot: !!t.hot, when };
}

export function doneText(r, now) {
  if (isTimedItem(r.item) && r.end !== null) {
    const day = relDay(r.start, now);
    const since = `${day === '오늘' ? '' : day + ' '}${hm(r.start)} – ${hm(r.end)}`, dur = durText((r.end - r.start) / MIN);
    return typeof r.ml === 'number' ? { since, main: `${r.ml}ml`, small: dur } : { since, main: dur, small: '' };
  }
  const day = relDay(r.start, now);
  const since = day === '오늘' ? hm(r.start) : `${day} ${hm(r.start)}`;
  const v = Number(r.value);
  const num = r.value !== null && r.value !== undefined && r.value !== '' && Number.isFinite(v);
  const a = now - r.start < MIN ? '방금' : ago(now - r.start);
  if (typeof r.ml === 'number') return { since, main: `${r.ml}ml`, small: a };
  if (r.item === '체온' && num) return { since, main: `${v.toFixed(1)}도`, small: a, hot: Number(v.toFixed(1)) >= 38 };
  if (r.item === '체중' && num) return { since, main: `${v.toFixed(2)}kg`, small: a };
  if (r.item === '키몸무게' && num) return { since, main: `${v}kg`, small: a };
  if (r.item === '키' && num) return { since, main: `${v}cm`, small: a };
  if ((r.item === '대변' || r.item === '소변') && r.poo) return { since, main: pooText(r.poo), small: a };
  if (num) { const u = unitOf(r.item); return { since, main: `${v}${u}`, small: a }; } // 새 숫자 버튼
  if (r.memo) return { since, main: r.memo, small: '', text: true };
  return { since, main: a, small: '' };
}
