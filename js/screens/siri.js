// 시리 화면: 주소 하나 만들고, 단축어 앱에 붙여넣을 이름을 차례로 [복사]. 단축어 하나("토닥")로 모든 아기·항목.
import { registerScreen, showTab } from '../shell.js';
import * as store from '../store.js';
import { call, getEndpoint } from '../api.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { copyText, confirmSheet, errText } from './settings/sheets.js';

// 단축어 앱을 오가는 동안 토닥이 꺼져도 주소가 남게 이 휴대폰에 기억(로그아웃하면 지움)
const KEY = 'bl.siri';
const ASK = '뭐라고 기록할까요?';
let made = null; // {who, key}
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const save = (v) => { made = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 이번 동안만 */ } };
/** 단축어에 넣는 주소: 끝에 말한 것이 붙음 */
export const siriUrl = (endpoint, key) => `${endpoint}?siri=${key}&say=`;

function mount(el) {
  const who = store.state.me && store.state.me.id;
  const body = h('div', { class: 'siri' });
  let busy = false;
  const mine = () => { const m = made || load(); return m && m.who === who && typeof m.key === 'string' ? m.key : null; };
  const hasKey = () => !!mine() || !!(store.state.me && store.state.me.hasSiriKey);

  async function create() {
    if (busy) return; busy = true;
    try {
      const r = await call('siri.key');
      save({ who, key: r.siriKey });
      if (store.state.me) store.state.me = { ...store.state.me, hasSiriKey: true };
      draw();
    } catch (e) { toast(errText(e)); }
    busy = false;
  }
  const press = () => {
    if (!hasKey()) return create();
    confirmSheet({ title: '새 주소?', sub: '예전 단축어는 멈춤', ok: '만들기', danger: false, onOk: create });
  };
  const copy = (value, label = '복사') => h('button', { type: 'button', class: 'pill tap', onclick: async () => { toast((await copyText(value)) ? '복사' : '복사 안 됨'); } }, label);
  const step = (n, name, note, extra) => h('div', { class: 'krow st', 'data-step': name },
    h('i', { class: 'no num' }, n),
    h('div', { class: 'kt' }, h('b', {}, name), note ? h('small', {}, note) : null, extra || null),
    copy(name));

  function draw() {
    const k = mine(), url = k ? siriUrl(getEndpoint(), k) : null;
    const guide = h('a', { class: 'cta soft tap', href: 'guide/siri.html', target: '_blank', rel: 'noopener' }, '그림 보기');
    const make = h('button', { type: 'button', class: k ? 'cta soft tap' : 'cta ink mk2 tap', onclick: press }, hasKey() ? '새 주소 만들기' : '주소 만들기');
    if (!k) { body.replaceChildren(h('p', { class: 'say' }, '"시리야, 토닥" → "시영 분유 70"', h('small', {}, '단축어 하나로 모두 기록 · 아이폰 전용'), h('small', {}, '"시영"은 가명 · 우리 아이 이름으로 말하기')), make, guide); return; }
    body.replaceChildren(
      h('p', { class: 'say' }, '"시리야, 토닥" → "시영 분유 70"', h('small', {}, '아래 이름 다섯 개를 차례로 붙여넣기'), h('small', {}, '"시영"은 가명 · 우리 아이 이름으로 말하기')),
      h('a', { class: 'cta ink tap', href: 'shortcuts://create-shortcut' }, '새 단축어 열기'),
      h('p', { class: 'how' }, '검색 칸에 이름을 붙여넣고, 나온 같은 이름을 누르기'),
      h('div', { class: 'list', 'data-steps': '' },
        step('1', '입력 요청', '질문 칸에 붙여넣기 · 안 해도 됨',
          h('div', { class: 'addr' }, h('b', {}, ASK), copy(ASK, '질문 복사'))),
        step('2', 'URL 인코딩'),
        step('3', '텍스트', '빈칸에 주소 붙여넣기 → 바로 뒤에 키보드 위 "URL 인코딩" 글자 누르기',
          h('div', { class: 'addr', 'data-key-row': '주소' }, h('b', { class: 'num' }, url), copy(url, '주소 복사'))),
        step('4', 'URL 내용 가져오기'),
        step('5', '텍스트 말하기'),
        step('6', '토닥', '맨 위 이름을 눌러 이 이름으로 바꾸기')),
      h('p', { class: 'how' }, '잘못 넣었으면 "삭제해 줘" 또는 "시영 분유 삭제해 줘"'),
      h('p', { class: 'how' }, '주소는 비밀번호와 같음 · 남에게 보내지 않기'),
      guide, make);
  }

  el.append(h('div', { class: 'pg' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '시리'))),
    body));
  draw();
}

registerScreen('siri', { mount });
