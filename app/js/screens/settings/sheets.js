// 설정의 창: 초대, 가족 권한, 내 이름, 밤잠, 확인. 저장은 모두 sheet().close(true)가 한 번만 true인 것을 따라 한 번만 처리(두 번 누름 막기).
import { h } from '../../ui/dom.js';
import { seg } from '../../ui/seg.js';
import { timeWheel } from '../../ui/wheel.js';
import { toast } from '../../ui/toast.js';
import { call, getEndpoint } from '../../api.js';
import * as store from '../../store.js';
import { sheet, button } from '../home/common.js';

const pad = (n) => String(n).padStart(2, '0');
export const ERR = {
  last_admin: '마지막 관리자', forbidden: '권한 없음', network: '연결 필요', bad_name: '이름 확인 필요',
  busy: '잠시 뒤 다시', not_found: '찾을 수 없음', bad_key: '다시 로그인',
};
export const errText = (e) => ERR[e && e.err] || '오류';

const head = (title, sub) => h('div', {}, h('h4', { style: 'font-size:20px;font-weight:700;line-height:1.25' }, title), sub ? h('small', { class: 'num', style: 'display:block;font-size:13px;color:var(--sub);font-weight:500;margin-top:2px' }, sub) : null);

/** 한 번 묻기: [확인(ok)] [취소]. 확인은 한 번만 */
export function confirmSheet({ title, sub, ok, danger = true, onOk }) {
  const s = sheet(null, h('div', {}, head(title, sub),
    h('div', { class: 'row2' },
      button('cta soft tap', '취소', () => s.close()),
      button('cta tap ' + (danger ? 'dng' : 'ink'), ok, () => { if (s.close(true)) onOk(); }))));
  return s;
}

/** 초대 링크: 주소 뒤 #s=시트주소&i=코드 */
export function inviteLink(code) {
  return location.origin + location.pathname + '#s=' + encodeURIComponent(getEndpoint()) + '&i=' + code;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 아래로 */ }
  try {
    const ta = h('textarea', { style: 'position:fixed;opacity:0', readonly: '' });
    ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    return ok;
  } catch (e) { return false; }
}

/** 초대 창: 권한(기록·보기) 고르고 만들기 → 링크와 7일 뒤 만료 → 공유(없으면 복사) */
export function inviteSheet() {
  const role = { v: '기록' };
  const body = h('div', {});
  const s = sheet(null, body);
  let busy = false;
  const pickStep = () => {
    const segEl = h('div', {});
    body.replaceChildren(head('초대', '권한 선택'), segEl, h('div', { class: 'msgline', role: 'alert' }),
      button('cta ink tap', '링크 만들기', make, { style: 'margin-top:20px' }));
    seg(segEl, ['기록', '보기'], role.v === '기록' ? 0 : 1, (i) => { role.v = ['기록', '보기'][i]; });
  };
  async function make() {
    if (busy) return; busy = true;
    try {
      const r = await call('invite.create', { role: role.v });
      shareStep(inviteLink(r.code), r.expires);
    } catch (e) { body.querySelector('.msgline').textContent = errText(e); }
    busy = false;
  }
  function shareStep(url) {
    const canShare = typeof navigator.share === 'function';
    const text = `토닥 초대 · ${role.v}`;
    let sending = false;
    body.replaceChildren(head('초대', `${role.v} 권한`),
      h('div', { class: 'inv-link num', 'data-invite-link': '' }, url),
      h('div', { class: 'inv-exp' }, '7일 뒤 만료'),
      button('cta ink tap', canShare ? '공유' : '복사', async () => {
        if (sending) return; sending = true;
        try {
          if (canShare) await navigator.share({ title: '토닥', text, url });
          else if (await copyText(url)) toast('링크 복사');
          else toast('복사 안 됨');
        } catch (e) { /* 공유 창을 닫음 */ }
        sending = false;
      }),
      ...(canShare ? [button('cta soft tap', '복사', async () => { toast((await copyText(url)) ? '링크 복사' : '복사 안 됨'); })] : []));
  }
  pickStep();
  return s;
}

/** 가족 한 명: 권한 고르기 [관리자|기록|보기] + [내보내기](내 줄은 없음). 고르면 바로 저장. */
export function memberSheet(m, { self, onRemove }) {
  const ROLES = ['관리자', '기록', '보기'];
  let cur = ROLES.indexOf(m.role), busy = false;
  const segEl = h('div', {});
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const s = sheet(null, h('div', {}, head(m.name, '권한'), segEl, slot,
    self ? null : button('cta del tap', '내보내기', () => { if (s.close(true)) onRemove(); }, { style: 'margin-top:12px' })));
  const ctl = seg(segEl, ROLES, cur, async (i) => {
    if (busy) return; busy = true; slot.textContent = '';
    try {
      const r = await call('family.update', { id: m.id, role: ROLES[i] });
      if (s.close(true)) applyMember(r.member);
    } catch (e) { ctl.set(cur); slot.textContent = errText(e); }
    busy = false;
  });
  return s;
}

export function applyMember(member) {
  const i = store.state.family.findIndex((x) => x.id === member.id);
  store.state.family = i < 0 ? [...store.state.family, member] : store.state.family.map((x) => (x.id === member.id ? member : x));
  if (store.state.me && store.state.me.id === member.id) store.state.me = member;
  store.changed();
}

/** 내 이름 창 */
export function nameSheet(cur) {
  const inp = h('input', { class: 'inp', type: 'text', maxlength: '20', 'aria-label': '내 이름', value: cur, autocomplete: 'off' });
  const slot = h('div', { class: 'msgline', role: 'alert' });
  let busy = false;
  const save = async () => {
    const name = inp.value.trim();
    if (!name) { slot.textContent = ERR.bad_name; return; }
    if (busy) return; busy = true;
    try {
      const r = await call('me.rename', { name });
      if (s.close(true)) applyMember(r.me);
    } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const s = sheet(null, h('div', {}, head('내 이름'), inp, slot, button('cta ink tap', '저장', save, { style: 'margin-top:12px' })));
  setTimeout(() => inp.focus(), 50);
  return s;
}

const hhmm = (v) => { const [a, b] = String(v).split(':').map(Number); return { hh: a || 0, mm: b || 0 }; };

/** 밤잠 창: 시작·끝을 번갈아 하나의 시간 바퀴로 고름 */
export function nightSheet({ start, end }) {
  const val = { s: start, e: end };
  let which = 's', busy = false;
  const segEl = h('div', { class: 'nightsel' });
  const wheelEl = h('div', { class: 'wheel num' });
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const labels = () => [`시작 ${val.s}`, `끝 ${val.e}`];
  const paint = () => { [...segEl.children].forEach((b, i) => { b.textContent = labels()[i]; }); };
  const s = sheet(null, h('div', {}, head('밤잠', '시작 시각이 이 안이면 밤잠'), segEl, wheelEl, slot,
    button('cta ink tap', '저장', async () => {
      if (busy) return; busy = true;
      try {
        const r = await call('settings.save', { settings: { nightStart: val.s, nightEnd: val.e } });
        if (s.close(true)) { store.state.settings = r.settings; store.changed(); }
      } catch (e) { slot.textContent = errText(e); }
      busy = false;
    }, { style: 'margin-top:8px' })));
  const sg = seg(segEl, labels(), 0, (i) => {
    which = i === 0 ? 's' : 'e';
    const t = hhmm(val[which]);
    wheel.set(t.hh, t.mm);
  });
  const t0 = hhmm(val.s);
  const wheel = timeWheel(wheelEl, { hh: t0.hh, mm: t0.mm, onChange: (hh, mm) => { val[which] = `${pad(hh)}:${pad(mm)}`; paint(); } });
  void sg;
  return s;
}
