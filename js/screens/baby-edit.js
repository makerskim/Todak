// 아기 추가·수정(시안 ②): 사진(빈 그림 + 카메라), 이름, 성별, 생일(날짜·시각), 색 5개, 시리 예시.
// 생일은 휴대폰 기본 입력 대신 앱의 줄 두 개(생일 · 태어난 시각)를 누르면 아래에서 바퀴 창이 올라온다(연·월·일, 시:분).
import { registerScreen, showTab } from '../shell.js';
import * as store from '../store.js';
import { call } from '../api.js';
import { h } from '../ui/dom.js';
import { pickWheel, timeWheel } from '../ui/wheel.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { dPlus, milestones, kstParts } from '../time.js';
import { resizePhoto } from '../photo.js';
import { babyVars, photoUrl, sheet, button } from './home/common.js';
import { syncRelationName } from './settings/sheets.js';

export const COLORS = ['#3366E6', '#E86A32', '#1F9D6B', '#C2458A', '#8A6A3D'];
const OFF = 9 * 3600e3;
const pad = (n) => String(n).padStart(2, '0');
const ERRS = { bad_name: '이름 확인 필요', bad_birth: '생일 확인 필요', photo_too_big: '사진이 큼', bad_photo: '사진 확인 필요', network: '연결 필요', forbidden: '권한 없음', busy: '잠시 뒤 다시' };

const dateOf = (ms) => { const p = kstParts(ms); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };
const timeOf = (ms) => { const p = kstParts(ms); return `${pad(p.hh)}:${pad(p.mm)}`; };
/** "2026-11-02" + "10:14"(한국 시각) → 밀리초. 모양이 틀리면 null */
export function birthMs(date, time) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || ''), t = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!d || !t) return null;
  return Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]) - OFF;
}
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const ymd = (date) => date.split('-').map(Number);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** "2026-11-01" → "2026년 11월 1일 (일)" */
export function dateText(date) { const [y, m, d] = ymd(date); return `${y}년 ${m}월 ${d}일 (${WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`; }
/** "07:22" → "오전 7:22", "00:05" → "오전 12:05", "13:00" → "오후 1:00" */
export function timeText(time) { const [a, b] = time.split(':').map(Number); return `${a < 12 ? '오전' : '오후'} ${a % 12 || 12}:${pad(b)}`; }

/** 생일 날짜 창: 연·월·일 바퀴. onPick("2026-11-01") */
function dateSheet(vars, date, onPick) {
  const [y0, m0, d0] = ymd(date);
  const now = kstParts(Date.now()).y;
  const years = []; for (let y = Math.min(now - 6, y0); y <= Math.max(now + 1, y0); y++) years.push(y);
  const days = (y, m) => Array.from({ length: daysIn(y, m) }, (_, i) => `${i + 1}일`);
  let cur = [y0, m0, d0];
  const val = h('small', { class: 'num', 'data-pick-value': '' }, dateText(date));
  const wheelEl = h('div', { class: 'wheel d3 num' });
  const str = () => `${cur[0]}-${pad(cur[1])}-${pad(cur[2])}`;
  const w = pickWheel(wheelEl, {
    cols: [
      { cls: 'y', label: '연', items: years.map((y) => `${y}년`), i: years.indexOf(y0) },
      { cls: 'mo', label: '월', items: Array.from({ length: 12 }, (_, i) => `${i + 1}월`), i: m0 - 1, loop: true },
      { cls: 'd', label: '일', items: days(y0, m0), i: d0 - 1, loop: true },
    ],
    onChange: ([a, b, c]) => {
      const y = years[a], m = b + 1;
      if (y !== cur[0] || m !== cur[1]) { const n = daysIn(y, m); w.setItems(2, days(y, m)); c = Math.min(c, n - 1); }
      cur = [y, m, c + 1];
      val.textContent = dateText(str());
    },
  });
  const s = sheet(null, h('div', { class: 'bpick' }, h('div', { class: 'bph' }, h('h4', {}, '생일'), val), wheelEl,
    button('cta tap', '확인', () => { if (s.close(true)) onPick(str()); })));
  s.el.setAttribute('style', vars);
  return s;
}

/** 태어난 시각 창: 시:분 바퀴. onPick("07:22") */
function timeSheet(vars, time, onPick) {
  const [a, b] = time.split(':').map(Number);
  let cur = time;
  const val = h('small', { class: 'num', 'data-pick-value': '' }, timeText(time));
  const wheelEl = h('div', { class: 'wheel num' });
  timeWheel(wheelEl, { hh: a, mm: b, onChange: (hh, mm) => { cur = `${pad(hh)}:${pad(mm)}`; val.textContent = timeText(cur); } });
  const s = sheet(null, h('div', { class: 'bpick' }, h('div', { class: 'bph' }, h('h4', {}, '태어난 시각'), val), wheelEl,
    button('cta tap', '확인', () => { if (s.close(true)) onPick(cur); })));
  s.el.setAttribute('style', vars);
  return s;
}

// 다음 안 쓴 색
const nextColor = () => { const used = store.state.babies.map((b) => String(b.color).toUpperCase()); return COLORS.find((c) => !used.includes(c)) || COLORS[store.state.babies.length % COLORS.length]; };

function mount(el, params = {}) {
  const old = params.baby ? store.state.babies.find((b) => b.id === params.baby.id) || params.baby : null;
  const first = !old && store.state.babies.length === 0; // 처음 시작에서 옴
  const now = Date.now();
  const f = { name: old ? old.name : '', sex: old ? old.sex : '남아', birth: old ? old.birth : Math.floor(now / 60e3) * 60e3, color: old ? old.color : nextColor(), photo: null, preview: null };
  let busy = false, saveOk = false;

  const page = h('div', { class: 'pg' });
  const paintVars = () => page.setAttribute('style', babyVars({ color: f.color }));

  const title = old ? '아기 수정' : '아기 추가';
  const saveBtn = h('button', { type: 'button', class: 'pill solid', onclick: () => save() }, '저장');
  const back = (!first) ? h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }) : null;

  // 사진: 빈 그림 + 카메라 버튼
  const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': '사진 고르기', 'data-photo-input': '' });
  const ring = h('button', { type: 'button', class: 'ring empty', 'aria-label': '사진 고르기', html: icon('image', 1.8), onclick: () => file.click() });
  const cam = h('button', { type: 'button', class: 'cam', 'aria-label': '사진 찍기', html: icon('camera', 1.8), onclick: () => file.click() });
  const paintPhoto = () => {
    const url = f.preview || (old ? photoUrl(old, paintPhoto) : null);
    if (url) { ring.classList.remove('empty'); ring.replaceChildren(h('span', { class: 'phimg', role: 'img', 'aria-label': '사진', style: { backgroundImage: `url("${url}")` } })); }
    else { ring.classList.add('empty'); ring.innerHTML = icon('image', 1.8); }
  };
  file.addEventListener('change', async () => {
    const x = file.files && file.files[0];
    if (!x) return;
    try {
      const r = await resizePhoto(x);
      if (f.preview) URL.revokeObjectURL(f.preview);
      f.photo = r.b64; f.preview = URL.createObjectURL(r.blob);
      paintPhoto();
      msg('');
    } catch (e) { msg(ERRS[e.message] || '사진 확인 필요'); }
    file.value = '';
  });

  // 살아 있는 D+n, 백일·돌까지
  const dEl = h('div', { class: 'D num', 'data-d': '' });
  const m1 = h('span', { 'data-ms': '100' }), m2 = h('span', { 'data-ms': 'dol' });
  const paintAge = () => {
    const ms = birthMs(bd.date, bd.time);
    const n = ms === null ? 0 : dPlus(ms, Date.now());
    dEl.textContent = ms === null ? 'D+' : n < 1 ? '출생 전' : `D+${n}`;
    const [a, b] = ms === null || n < 1 ? ['', ''] : milestones(ms, Date.now());
    m1.textContent = a; m2.textContent = b;
  };

  const nameIn = h('input', { class: 'vin strong', type: 'text', maxlength: '20', 'aria-label': '이름', placeholder: '예: 하준', value: f.name, autocomplete: 'off', enterkeyhint: 'done' });
  const say = h('span', { class: 'q', 'data-say': '' });
  const paintSay = () => { say.textContent = `"${nameIn.value.trim() || '이름'} 분유"`; };
  nameIn.addEventListener('input', () => { f.name = nameIn.value; paintSay(); paintSave(); });

  const sexBtns = ['남아', '여아'].map((s) => h('button', { type: 'button', class: s === f.sex ? 'sel' : '', 'aria-pressed': String(s === f.sex), onclick: () => { f.sex = s; paintSex(); } }, s));
  const paintSex = () => sexBtns.forEach((b) => { b.classList.toggle('sel', b.textContent === f.sex); b.setAttribute('aria-pressed', String(b.textContent === f.sex)); });

  // 생일: 줄을 누르면 바퀴 창
  const bd = { date: dateOf(f.birth), time: timeOf(f.birth) };
  const dateV = h('span', { class: 'bv' }), timeV = h('span', { class: 'bv' });
  const pickRow = (key, label, valEl, open) => h('button', { type: 'button', class: 'row pick', 'data-birth': key, onclick: open },
    h('span', { class: 'nm' }, label), h('span', { class: 'v strong num' }, valEl, h('span', { html: icon('chev') })));
  const onBirth = () => { dateV.textContent = dateText(bd.date); timeV.textContent = timeText(bd.time); paintAge(); paintSave(); };
  const dateRow = pickRow('date', '생일', dateV, () => dateSheet(babyVars({ color: f.color }), bd.date, (v) => { bd.date = v; onBirth(); }));
  const timeRow = pickRow('time', '태어난 시각', timeV, () => timeSheet(babyVars({ color: f.color }), bd.time, (v) => { bd.time = v; onBirth(); }));

  const swBtns = COLORS.map((c) => h('button', { type: 'button', 'aria-label': `색 ${c}`, 'data-color': c, onclick: () => { f.color = c; paintColors(); paintVars(); } }, h('i', { style: `--s:${c}` })));
  const paintColors = () => swBtns.forEach((b) => { const on = b.dataset.color.toUpperCase() === String(f.color).toUpperCase(); b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });

  const errLine = h('div', { class: 'msgline', role: 'alert' });
  const msg = (t) => { errLine.textContent = t; };
  const valid = () => nameIn.value.trim().length > 0 && birthMs(bd.date, bd.time) !== null;
  const paintSave = () => { saveBtn.classList.toggle('off', !valid()); saveBtn.setAttribute('aria-disabled', String(!valid())); };

  async function persist(extra = {}) {
    if (busy || saveOk) return; // 두 번 누름 막기
    busy = true; msg('');
    const baby = { ...(old ? { id: old.id, order: old.order } : {}), name: nameIn.value.trim(), sex: f.sex, birth: birthMs(bd.date, bd.time), color: f.color, hidden: old ? old.hidden : false, ...extra };
    try {
      const r = await call('baby.save', { baby, ...(f.photo ? { photo: f.photo } : {}) });
      saveOk = true;
      const list = store.state.babies;
      store.state.babies = list.some((b) => b.id === r.baby.id) ? list.map((b) => (b.id === r.baby.id ? r.baby : b)) : [...list, r.baby];
      store.changed();
      showTab(first ? 'home' : 'settings');
      syncRelationName(); // 관계로 고른 이름이면 아기 이름에 맞춰 "하준·서아 아빠"로
    } catch (e) { msg(ERRS[e.err || e.message] || '오류'); busy = false; toast(ERRS[e.err || e.message] || '오류'); }
  }
  function save() { if (valid()) persist(); }

  page.append(
    h('div', { class: 'top' }, h('div', { class: 'tt' }, back, h('h3', {}, title)), saveBtn),
    h('div', { class: 'ph' }, h('div', { class: 'big' }, ring, cam, file), h('div', {}, dEl, h('div', { class: 'Ds num' }, m1, m2))),
    h('div', { class: 'gl' }, '정보'),
    h('div', { class: 'list' },
      h('label', { class: 'row' }, '이름', nameIn),
      h('div', { class: 'row' }, '성별', h('div', { class: 'sex', role: 'group', 'aria-label': '성별' }, sexBtns)),
      dateRow, timeRow),
    h('div', { class: 'gl' }, '색'),
    h('div', { class: 'list' }, h('div', { class: 'row sws' }, '표시 색', h('div', { class: 'sw', role: 'group', 'aria-label': '표시 색' }, swBtns))),
    h('div', { class: 'gl' }, '시리'),
    h('div', { class: 'list' }, h('div', { class: 'row say' }, h('span', { class: 'ri', html: icon('mic') }), say, h('span', { class: 'v' }, '이름 + 항목'))),
    errLine,
    ...(old ? [h('button', { type: 'button', class: 'cta soft tap', 'data-hide': '', onclick: () => persist({ hidden: !old.hidden }) }, old.hidden ? '다시 보이기' : '숨기기')] : []));

  el.append(page);
  paintVars(); paintSex(); paintColors(); paintSay(); onBirth(); paintPhoto();
}

registerScreen('baby-edit', { mount, unmount() {} });
