// 설정의 창: 초대, 가족 권한, 내 이름, 밤잠, 확인. 저장은 모두 sheet().close(true)가 한 번만 true인 것을 따라 한 번만 처리(두 번 누름 막기).
import { h } from '../../ui/dom.js';
import { seg } from '../../ui/seg.js';
import { timeWheel } from '../../ui/wheel.js';
import { toast } from '../../ui/toast.js';
import { call, getEndpoint } from '../../api.js';
import * as store from '../../store.js';
import { sheet, button } from '../home/common.js';
import { qrSvg } from '../../ui/qr.js';
import * as auth from '../../auth.js';

const pad = (n) => String(n).padStart(2, '0');
export const ERR = {
  last_admin: '마지막 관리자', owner: '만든 사람은 늘 관리', forbidden: '권한 없음', network: '연결 필요', bad_name: '이름 확인 필요',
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
    // 권한마다 한 줄 설명(빈 자리 대신 무엇이 다른지)
    const ROLE_HINT = { 기록: '기록 · 수정 · 삭제 가능', 보기: '기록 보기만' };
    const hint = h('div', { class: 'rolehint', 'data-role-hint': '' }, ROLE_HINT[role.v]);
    body.replaceChildren(head('초대', '권한 선택'), segEl, hint, h('div', { class: 'msgline', role: 'alert' }),
      button('cta ink tap', '링크 만들기', make, { style: 'margin-top:20px' }));
    seg(segEl, ['기록', '보기'], role.v === '기록' ? 0 : 1, (i) => { role.v = ['기록', '보기'][i]; hint.textContent = ROLE_HINT[role.v]; });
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
      h('div', { class: 'inv-again' }, '참여한 가족은 새 기기에서도 이 링크로'),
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

/** 다른 기기에서 열기: 이 기록의 주소가 든 링크(QR + 공유·복사). 새 기기에서 열고 카카오로 시작하면 같은 사람으로 들어옴 */
export function openLinkSheet() {
  const url = auth.openLink();
  const canShare = typeof navigator.share === 'function';
  let sending = false;
  const share = async () => {
    if (sending) return; sending = true;
    try { await navigator.share({ title: '토닥', url }); } catch (e) { /* 공유 창을 닫음 */ }
    sending = false;
  };
  const copy = async () => { toast((await copyText(url)) ? '링크 복사' : '복사 안 됨'); };
  const s = sheet(null, h('div', { class: 'olink' }, head('QR로 열기', '다른 기기 카메라로 찍기 → 구글로 시작'),
    h('div', { class: 'qr', 'data-qr': '', html: qrSvg(url, { label: '다른 기기에서 열기 QR 코드' }) }),
    h('div', { class: 'inv-link num', 'data-open-link': '' }, url),
    h('div', { class: 'row2' },
      canShare ? button('cta ink tap', '공유', share) : null,
      button(canShare ? 'cta soft tap' : 'cta ink tap', '복사', copy))));
  if (!canShare) s.el.querySelector('.row2').classList.add('one');
  return s;
}

/** 권한 이름(보이는 글자): 저장 값 "관리자"는 화면에 "관리"로 */
export const roleLabel = (r) => (r === '관리자' ? '관리' : r);

/** 가족 한 명: 제목 "권한", [관리|기록|보기] → [확인]을 눌러야 바뀜. 아래 [확인](왼쪽)·[내보내기](오른쪽), 내 줄은 [확인]만. */
export function memberSheet(m, { self, onRemove }) {
  const ROLES = ['관리자', '기록', '보기'];
  const cur = ROLES.indexOf(m.role);
  let pick = cur, busy = false;
  const segEl = h('div', {});
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const ok = async () => {
    if (busy) return;
    if (pick === cur) { s.close(); return; }
    busy = true; slot.textContent = '';
    try {
      const r = await call('family.update', { id: m.id, role: ROLES[pick] });
      if (s.close(true)) applyMember(r.member);
    } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  const row = h('div', { class: 'row2' + (self ? ' one' : '') },
    button('cta ink tap', '확인', ok),
    self ? null : button('cta del tap', '내보내기', () => { if (s.close(true)) onRemove(); }));
  const s = sheet(null, h('div', { 'data-member-sheet': m.id }, head('권한'), segEl, slot, row));
  seg(segEl, ROLES.map(roleLabel), cur, (i) => { pick = i; slot.textContent = ''; });
  return s;
}

export function applyMember(member) {
  const i = store.state.family.findIndex((x) => x.id === member.id);
  store.state.family = i < 0 ? [...store.state.family, member] : store.state.family.map((x) => (x.id === member.id ? member : x));
  if (store.state.me && store.state.me.id === member.id) store.state.me = member;
  store.changed();
}

/** 아기와의 관계로 이름 고르기: 버튼 → 그 관계 그대로("엄마"). 없는 관계는 [기타]로 직접 */
export const RELATIONS = ['아빠', '엄마', '할머니', '할아버지', '외할머니', '외할아버지', '이모', '삼촌', '고모', '외삼촌', '도우미'];
export const relationName = (rel) => rel;
const relOf = (name) => RELATIONS.find((r) => name === r) || '';
// 이 휴대폰에 사람마다 저장: 이름을 골랐는지(bl.named.<id>), 고른 관계(bl.rel.<id>, 직접 입력이면 없음)
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* 저장 못 함 */ } };

/** 이름 창(가운데 뜨는 창): 관계 버튼 12개(3칸 × 4줄, 같은 크기, 마지막 [기타]) + 보일 이름 미리 보기, [기타]면 글 칸 + [나중에|취소][저장] */
export function nameSheet(cur, { first = false } = {}) {
  const me = store.state.me;
  const inp = h('input', { class: 'inp', type: 'text', maxlength: '20', 'aria-label': '내 이름', value: cur, autocomplete: 'off', enterkeyhint: 'done' });
  const slot = h('div', { class: 'msgline', role: 'alert' });
  let busy = false, rel = relOf(cur);
  let other = !rel && !!cur; // [기타]: 글 칸에 직접 씀
  const chips = [...RELATIONS, '기타'].map((r) => h('button', { type: 'button', class: 'tap', 'data-rel': r, onclick: () => pick(r) }, r));
  const prev = h('div', { class: 'nprev', 'aria-live': 'polite' });
  const field = h('div', { class: 'nfield' }, inp);
  const paint = () => {
    chips.forEach((c) => { const on = c.dataset.rel === '기타' ? other : c.dataset.rel === rel; c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); });
    field.hidden = !other;
    prev.hidden = other || !inp.value;
    prev.replaceChildren(h('small', {}, '가족에게 보일 이름'), h('b', {}, inp.value));
  };
  function pick(r) {
    if (r === '기타') { other = true; rel = ''; inp.value = ''; paint(); inp.focus(); } else { other = false; rel = r; inp.value = relationName(r); paint(); }
    slot.textContent = '';
  }
  inp.addEventListener('input', () => { rel = relOf(inp.value.trim()); paint(); });
  const save = async () => {
    const name = inp.value.trim();
    if (!name) { slot.textContent = ERR.bad_name; return; }
    if (busy) return; busy = true;
    try {
      const r = await call('me.rename', { name });
      if (s.close(true)) {
        if (me) { lsSet('bl.named.' + me.id, '1'); lsSet('bl.rel.' + me.id, rel && name === relationName(rel) ? rel : null); }
        applyMember(r.me);
      }
    } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  const s = sheet(null, h('div', { class: 'namesh' }, head(first ? '가족에게 보일 이름' : '내 이름', '아기와의 관계'),
    h('div', { class: 'relgrid', role: 'group', 'aria-label': '관계' }, chips), prev, field, slot,
    h('div', { class: 'row2' }, button('cta soft tap', first ? '나중에' : '취소', () => s.close()), button('cta ink tap', '저장', save))));
  s.el.classList.add('dlg', 'namedlg');
  paint();
  return s;
}

/** 로그인 직후(모든 길): 이 사람이 이 휴대폰에서 아직 이름을 고르지 않았으면 이름 창. [나중에]면 다음 로그인 때 다시 */
export function askName() {
  const me = store.state.me;
  if (!me || lsGet('bl.named.' + me.id)) return null;
  // 이미 관계 이름(아빠·엄마·할머니…)으로 정해 둔 사람은 다시 묻지 않음(다른 기기·홈 화면 앱·다시 로그인)
  if (RELATIONS.includes(me.name)) { lsSet('bl.named.' + me.id, '1'); return null; }
  return nameSheet(me.name || '', { first: true });
}
auth.onLoggedIn(() => { setTimeout(askName, 0); });

/** 아기를 추가·수정한 뒤: 관계 칩으로 고른 이름이면 "하준·서아 아빠"로 맞춤(직접 입력한 이름은 그대로) */
export async function syncRelationName() {
  const me = store.state.me;
  const rel = me && lsGet('bl.rel.' + me.id);
  if (!rel) return;
  const name = relationName(rel);
  if (name === me.name) return;
  try { applyMember((await call('me.rename', { name })).me); } catch (e) { /* 다음에 다시 */ }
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
  const s = sheet(null, h('div', {}, head('밤잠 시간', '이 시간에 시작한 수면 = 밤잠, 나머지 = 낮잠 (통계에서 나눠 보여줌)'), segEl, wheelEl, slot,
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
