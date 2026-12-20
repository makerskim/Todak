// 앱 껍데기: 로그인 전에는 로그인 화면, 로그인 후에는 아래 탭 4개. 화면은 registerScreen으로 꽂는다.
import { getKey } from './api.js';
import { h } from './ui/dom.js';
import { icon, appIcon } from './ui/icons.js';

const TABS = [['home', '홈', 'home'], ['today', '오늘', 'today'], ['stats', '통계', 'stats'], ['settings', '설정', 'gear']];
const screens = new Map();
let active = 'home';
let shown = null; // {name, def} def = 붙일 때 쓴 정의(없으면 null)
let playTimer;

/** registerScreen('home', {mount(el), unmount?()}) — 이름: login, home, today, stats, settings. */
export function registerScreen(name, def) {
  screens.set(name, def);
  if (shown && shown.name === name) render(name); // 이미 빈 자리가 떠 있으면 바로 갈아 끼움
}

/** 화면 등장 움직임(#screen.play)을 처음부터 다시 */
export function playScreen() {
  const root = document.getElementById('screen');
  clearTimeout(playTimer);
  root.classList.remove('play'); void root.offsetWidth; root.classList.add('play');
  playTimer = setTimeout(() => root.classList.remove('play'), 1800);
}

export const currentView = () => shown && shown.name;

function drawTabs() {
  const nav = document.getElementById('tabbar');
  nav.replaceChildren(...TABS.map(([name, label, ic]) => h('button', {
    type: 'button', 'data-tab': name, 'aria-current': name === active ? 'page' : null,
    html: icon(ic, name === active ? 2.2 : 1.7) + label, onclick: () => showTab(name),
  })));
}

function render(name) {
  const root = document.getElementById('screen');
  if (shown) { try { shown.def?.unmount?.(); } catch (e) { console.error(e); } }
  const el = h('div', { class: 'view', 'data-view': name });
  root.replaceChildren(el);
  const def = screens.get(name);
  shown = { name, def: def || null };
  if (def) def.mount(el);
  else if (name === 'login') el.append(loginPlaceholder());
  else el.append(h('div', { class: 'pg empty', 'data-empty': '' }, h('div', { class: 'top' }, h('h3', {}, (TABS.find((t) => t[0] === name) || [])[1] || ''))));
  playScreen();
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

/** 처음 시작하거나, 로그인 직후 다시 불러서 화면을 정함. 주소 뒤 연결 정보(#)는 건드리지 않음. */
export function start() {
  const loggedIn = !!getKey();
  document.body.classList.toggle('lgn', !loggedIn);
  document.body.classList.toggle('has-tabs', loggedIn);
  const nav = document.getElementById('tabbar');
  nav.hidden = !loggedIn;
  if (loggedIn) { drawTabs(); render(active); } else { nav.replaceChildren(); render('login'); }
}
