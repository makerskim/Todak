// 아기 추가·수정(시안 ②): 사진(빈 그림 + 카메라), 이름, 성별, 생일(날짜·시각), 색 5개, 시리 예시.
// 생일은 휴대폰 기본 날짜·시각 입력(<input type=date|time>)을 쓴다: 연·월·일을 고르는 바퀴가 따로 없고(시간 바퀴는 시·분뿐),
// 휴대폰이 익숙한 모양으로 열어 주며 직접 입력도 되기 때문. 모양만 시안 줄에 맞춤.
import { registerScreen, showTab } from '../shell.js';
import * as store from '../store.js';
import { call } from '../api.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { dPlus, milestones, kstParts } from '../time.js';
import { resizePhoto } from '../photo.js';
import { babyVars, photoUrl } from './home/common.js';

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
    const ms = birthMs(dateIn.value, timeIn.value);
    const n = ms === null ? 0 : dPlus(ms, Date.now());
    dEl.textContent = ms === null ? 'D+' : n < 1 ? '출생 전' : `D+${n}`;
    const [a, b] = ms === null || n < 1 ? ['', ''] : milestones(ms, Date.now());
    m1.textContent = a; m2.textContent = b;
  };

  const nameIn = h('input', { class: 'vin strong', type: 'text', maxlength: '20', 'aria-label': '이름', placeholder: '이름', value: f.name, autocomplete: 'off', enterkeyhint: 'done' });
  const say = h('span', { class: 'q', 'data-say': '' });
  const paintSay = () => { say.textContent = `"${nameIn.value.trim() || '이름'} 분유"`; };
  nameIn.addEventListener('input', () => { f.name = nameIn.value; paintSay(); paintSave(); });

  const sexBtns = ['남아', '여아'].map((s) => h('button', { type: 'button', class: s === f.sex ? 'sel' : '', 'aria-pressed': String(s === f.sex), onclick: () => { f.sex = s; paintSex(); } }, s));
  const paintSex = () => sexBtns.forEach((b) => { b.classList.toggle('sel', b.textContent === f.sex); b.setAttribute('aria-pressed', String(b.textContent === f.sex)); });

  const dateIn = h('input', { class: 'vin num', type: 'date', 'aria-label': '생일 날짜', value: dateOf(f.birth), required: '' });
  const timeIn = h('input', { class: 'vin num', type: 'time', 'aria-label': '생일 시각', value: timeOf(f.birth), required: '' });
  const onBirth = () => { paintAge(); paintSave(); };
  dateIn.addEventListener('input', onBirth); timeIn.addEventListener('input', onBirth);

  const swBtns = COLORS.map((c) => h('button', { type: 'button', 'aria-label': `색 ${c}`, 'data-color': c, onclick: () => { f.color = c; paintColors(); paintVars(); } }, h('i', { style: `--s:${c}` })));
  const paintColors = () => swBtns.forEach((b) => { const on = b.dataset.color.toUpperCase() === String(f.color).toUpperCase(); b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });

  const errLine = h('div', { class: 'msgline', role: 'alert' });
  const msg = (t) => { errLine.textContent = t; };
  const valid = () => nameIn.value.trim().length > 0 && birthMs(dateIn.value, timeIn.value) !== null;
  const paintSave = () => { saveBtn.classList.toggle('off', !valid()); saveBtn.setAttribute('aria-disabled', String(!valid())); };

  async function persist(extra = {}) {
    if (busy || saveOk) return; // 두 번 누름 막기
    busy = true; msg('');
    const baby = { ...(old ? { id: old.id, order: old.order } : {}), name: nameIn.value.trim(), sex: f.sex, birth: birthMs(dateIn.value, timeIn.value), color: f.color, hidden: old ? old.hidden : false, ...extra };
    try {
      const r = await call('baby.save', { baby, ...(f.photo ? { photo: f.photo } : {}) });
      saveOk = true;
      const list = store.state.babies;
      store.state.babies = list.some((b) => b.id === r.baby.id) ? list.map((b) => (b.id === r.baby.id ? r.baby : b)) : [...list, r.baby];
      store.changed();
      showTab(first ? 'home' : 'settings');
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
      h('div', { class: 'row dt' }, '생일', dateIn, timeIn)),
    h('div', { class: 'gl' }, '색'),
    h('div', { class: 'list' }, h('div', { class: 'row sws' }, '표시 색', h('div', { class: 'sw', role: 'group', 'aria-label': '표시 색' }, swBtns))),
    h('div', { class: 'gl' }, '시리'),
    h('div', { class: 'list' }, h('div', { class: 'row say' }, h('span', { class: 'ri', html: icon('mic') }), say, h('span', { class: 'v' }, '이름 + 항목'))),
    errLine,
    ...(old ? [h('button', { type: 'button', class: 'cta soft tap', 'data-hide': '', onclick: () => persist({ hidden: !old.hidden }) }, old.hidden ? '다시 보이기' : '숨기기')] : []));

  el.append(page);
  paintVars(); paintSex(); paintColors(); paintSay(); paintAge(); paintSave(); paintPhoto();
}

registerScreen('baby-edit', { mount, unmount() {} });
