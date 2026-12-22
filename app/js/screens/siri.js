// 시리 화면: [열쇠 만들기] → 열쇠와 시트 주소를 단축어에 붙여넣도록 [복사] 두 개, [안내 보기].
import { registerScreen, showTab } from '../shell.js';
import * as store from '../store.js';
import { call, getEndpoint } from '../api.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { copyText, confirmSheet, errText } from './settings/sheets.js';

let made = null; // {who, key}: 이 앱을 연 동안 만든 열쇠(저장하지 않음, 사람이 바뀌면 버림)

function mount(el) {
  const who = store.state.me && store.state.me.id;
  const body = h('div', {});
  let busy = false;
  const hasKey = () => !!(made && made.who === who) || !!(store.state.me && store.state.me.hasSiriKey);

  async function create() {
    if (busy) return; busy = true;
    try {
      const r = await call('siri.key');
      made = { who, key: r.siriKey };
      if (store.state.me) store.state.me = { ...store.state.me, hasSiriKey: true };
      draw();
    } catch (e) { toast(errText(e)); }
    busy = false;
  }
  const press = () => {
    if (!hasKey()) return create(); // 이미 열쇠가 있으면(예전에 만들었거나 이번에 만듦) 꼭 묻기
    confirmSheet({ title: '새 열쇠?', sub: '예전 단축어는 멈춤', ok: '만들기', danger: false, onOk: create });
  };
  const row = (label, value) => h('div', { class: 'krow', 'data-key-row': label },
    h('div', { class: 'kt' }, h('small', {}, label), h('b', { class: 'num' }, value)),
    h('button', { type: 'button', class: 'pill tap', onclick: async () => { toast((await copyText(value)) ? '복사' : '복사 안 됨'); } }, '복사'));

  function draw() {
    const k = made && made.who === who ? made.key : null;
    body.replaceChildren(
      ...(k ? [h('div', { class: 'list', 'data-keys': '' }, row('열쇠', k), row('시트 주소', getEndpoint()))] : []),
      h('button', { type: 'button', class: 'cta ink mk2 tap', onclick: press }, hasKey() ? '새 열쇠 만들기' : '열쇠 만들기'),
      h('a', { class: 'cta soft tap', href: 'guide/siri.html', target: '_blank', rel: 'noopener' }, '안내 보기'));
  }

  el.append(h('div', { class: 'pg' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '시리'))),
    body));
  draw();
}

registerScreen('siri', { mount });
