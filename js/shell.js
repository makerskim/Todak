// 앱 껍데기: 로그인 전에는 로그인 화면, 로그인 후에는 아래 탭 4개. 화면은 registerScreen으로 꽂는다.
import { getKey } from './api.js';
import * as store from './store.js';
import { h } from './ui/dom.js';
import { icon, appIcon } from './ui/icons.js';
import { startBack, syncBack } from './back.js';

const TABS = [['home', '홈', 'home'], ['today', '오늘', 'today'], ['stats', '통계', 'stats'], ['settings', '설정', 'gear']];
const screens = new Map();
let active = 'home';
let shown = null; // {name, def, params} def = 붙일 때 쓴 정의(없으면 null)
const VIEW_TITLES = { setup: '새 기록', invite: '초대', 'baby-edit': '아기 추가' };
const BARE_VIEWS = ['setup', 'invite']; // 탭 막대 없는 화면(로그인 전)
let playTimer;

/** registerScreen('home', {mount(el), unmount?()}) — 이름: login, home, today, stats, settings. */
export function registerScreen(name, def) {
  screens.set(name, def);
  if (shown && shown.name === name) render(name, shown.params); // 이미 빈 자리가 떠 있으면 바로 갈아 끼움
}

/** 화면 등장 움직임(#screen.play)을 처음부터 다시 */
export function playScreen() {
  const root = document.getElementById('screen');
  clearTimeout(playTimer);
  root.classList.remove('play'); void root.offsetWidth; root.classList.add('play');
  playTimer = setTimeout(() => root.classList.remove('play'), 1800);
}


function drawTabs() {
  const nav = document.getElementById('tabbar');
  nav.replaceChildren(...TABS.map(([name, label, ic]) => h('button', {
    type: 'button', 'data-tab': name, 'aria-current': name === active ? 'page' : null,
    html: icon(ic, name === active ? 2.2 : 1.7) + label, onclick: () => showTab(name),
  })));
}

function render(name, params = {}) {
  const root = document.getElementById('screen');
  if (shown) { try { shown.def?.unmount?.(); } catch (e) { console.error(e); } }
  // 로그인 상태에서 저장된 기록을 아직 읽는 중이면(시작 직후 몇 ms) 빈 자리만 두고, 다 읽은 뒤 그림.
  // 그 전에 누르면 빈 목록으로 판단해 진행 중인 수면을 "시작"으로 잘못 보낼 수 있음.
  if (getKey() && !store.isLoaded()) {
    const wait = h('div', { class: 'view', 'data-loading': '' });
    root.replaceChildren(wait);
    shown = { name, def: null, params, wait: true };
    store.whenLoaded().then(() => { if (shown && shown.wait && root.firstChild === wait) render(name, params); });
    return;
  }
  const el = h('div', { class: 'view', 'data-view': name });
  root.replaceChildren(el);
  const def = screens.get(name);
  shown = { name, def: def || null, params };
  if (def) def.mount(el, params);
  else if (name === 'login') el.append(loginPlaceholder());
  else el.append(h('div', { class: 'pg empty', 'data-empty': '' }, h('div', { class: 'top' }, h('h3', {}, (TABS.find((t) => t[0] === name) || [])[1] || VIEW_TITLES[name] || ''))));
  playScreen();
  syncBack();
}

// Task 10이 진짜 로그인 화면으로 바꿈
function loginPlaceholder() {
  return h('div', { class: 'login', 'data-empty': '' }, h('div', { style: 'flex:1' }), h('div', { class: 'hero', html: appIcon() }), h('h3', {}, '토닥'), h('p', {}, '내 아이의 하루를 한곳에'), h('div', { style: 'flex:1' }));
}

export function showTab(name) {
  if (!getKey()) return start();
  active = name;
  drawTabs();
  render(name);
  window.scrollTo(0, 0);
}

/** 탭이 아닌 화면(setup, invite, baby-edit ...)을 붙임. setup·invite는 탭 막대를 숨김. 등록 안 된 화면은 이름표만 있는 빈 화면. */
export function showView(name, params = {}) {
  if (TABS.some((t) => t[0] === name)) return showTab(name);
  const loggedIn = !!getKey();
  const bare = BARE_VIEWS.includes(name) || !loggedIn;
  document.body.classList.toggle('lgn', bare);
  document.body.classList.toggle('has-tabs', !bare);
  const nav = document.getElementById('tabbar');
  nav.hidden = bare;
  if (!bare) drawTabs();
  render(name, params);
  window.scrollTo(0, 0);
}

// 뒤로가기의 겹: 홈이 아닌 탭 하나, 탭 안에서 연 화면 하나. 로그인 전에는 새 기록 화면만
const inView = () => !!shown && !TABS.some((t) => t[0] === shown.name);
const back = {
  depth: () => (getKey() ? (active === 'home' ? 0 : 1) + (inView() ? 1 : 0) : shown?.name === 'setup' ? 1 : 0),
  pop: () => (getKey() ? showTab(inView() ? active : 'home') : showView('login')),
  home: () => !!getKey(),
};

/** 처음 시작하거나, 로그인 직후 다시 불러서 화면을 정함. 주소 뒤 연결 정보(#)는 건드리지 않음. */
export function start() {
  const loggedIn = !!getKey();
  document.body.classList.toggle('lgn', !loggedIn);
  document.body.classList.toggle('has-tabs', loggedIn);
  const nav = document.getElementById('tabbar');
  nav.hidden = !loggedIn;
  if (loggedIn) { drawTabs(); render(active); } else { active = 'home'; nav.replaceChildren(); render('login'); }
  startBack(back);
}
