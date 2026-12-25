// 홈의 창: 시간 바퀴, 양 창(젖병 + 눈금), 대변 창. 모양과 움직임은 시안 ③④⑤ 그대로.
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { timeWheel } from '../../ui/wheel.js';
import { mlRuler } from '../../ui/ruler.js';
import { hm, durText, kstParts, dayStart } from '../../time.js';
import { validRange, wheelToMs } from '../../rules.js';
import { head, sheet, button, DAY, MIN, SIZES } from './common.js';

const H = 3600e3;

/**
 * 시간 바퀴 창. which '시작': other(지금·종료)보다 늦으면 "<otherLabel>보다 늦음".
 * free: 길이 제한(16시간) 없음, 시작만 other보다 늦지 않으면 됨(한 번 항목의 시각).
 * limit {ms, label}: 고른 시각이 ms보다 늦으면 "<label>보다 늦음"(지난 기록 종료가 지금을 넘지 못하게).
 * which '종료': other(시작)보다 이르면 다음 날로 보고 16시간이 넘으면 "<otherLabel>보다 이름". 틀리면 [저장] 꺼짐.
 */
export function wheelSheet(baby, { item, which, t, other, otherLabel, limit, free, onSave, onClose }) {
  const p0 = kstParts(t);
  const tv = h('span', { class: 'big tv' }, hm(t));
  const dv = h('span', { class: 'dv' });
  const dlt = h('span', { class: 'dlt' }, `${item} `, dv);
  const save = button('cta tap', '저장', () => go());
  const wheelEl = h('div', { class: 'wheel num' });
  let ms = t;
  const pick = (hh, mm) => {
    if (hh === p0.hh && mm === p0.mm) return t; // 그대로면 초까지 그대로
    if (which === '시작') { let c = dayStart(other) + hh * H + mm * MIN; if (c > other) c -= DAY; return c; }
    return wheelToMs(other, hh, mm, { after: other });
  };
  const paint = (hh, mm) => {
    ms = pick(hh, mm);
    tv.textContent = hm(ms);
    const [a, b] = which === '시작' ? [ms, other] : [other, ms];
    const over = !!limit && ms > limit.ms;
    const rangeOk = free ? b >= a : validRange(a, b);
    const bad = !rangeOk || over;
    dv.textContent = bad ? (!rangeOk ? (which === '시작' ? `${otherLabel}보다 늦음` : `${otherLabel}보다 이름`) : `${limit.label}보다 늦음`) : (free ? `${durText((b - a) / MIN)} 전` : durText((b - a) / MIN));
    dlt.classList.toggle('bad', bad);
    save.classList.toggle('off', bad);
    save.setAttribute('aria-disabled', bad ? 'true' : 'false');
  };
  const content = h('div', {}, head(baby, `${baby.name} ${item} ${which}`, `기록 ${hm(t)}`),
    h('div', { class: 'trow num' }, tv, dlt), wheelEl, save);
  const s = sheet(baby, content, { onClose });
  timeWheel(wheelEl, { hh: p0.hh, mm: p0.mm, onChange: paint });
  paint(p0.hh, p0.mm);
  function go() {
    if (save.classList.contains('off')) return;
    if (!s.close(true)) return;
    onSave(ms);
  }
  return s;
}

// 젖병 그림(시안 bottle/setBottle)
let clipN = 0;
function bottle(ml) {
  const top = 40, bot = 202, maxml = 240, y = (v) => bot - (Math.min(v, maxml) / maxml) * (bot - top);
  const id = 'btc' + ++clipN;
  const body = 'M16 40 Q16 30 26 26 L58 26 Q68 30 68 40 L68 192 Q68 204 56 204 L28 204 Q16 204 16 192 Z';
  let s = `<defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs><rect x="28" y="4" width="28" height="12" rx="6" fill="var(--well)"/><rect x="24" y="14" width="36" height="13" rx="4" fill="var(--line)"/>`;
  s += `<g clip-path="url(#${id})"><rect class="milk" x="14" y="${y(ml)}" width="58" height="${bot - y(ml) + 6}" fill="var(--tint)" style="transition:y .25s ease,height .25s ease"/><rect class="lvl" x="14" y="${y(ml) - 1.5}" width="58" height="3" fill="var(--c)" style="transition:y .25s ease"/></g><path d="${body}" fill="none" stroke="var(--ink)" stroke-width="1.8"/>`;
  for (let v = 40; v <= 200; v += 40) { const yy = y(v); s += `<line x1="16" x2="26" y1="${yy}" y2="${yy}" stroke="var(--ink)" stroke-width="1.5"/>`; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'bt2'); svg.setAttribute('viewBox', '12 0 60 214'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = s;
  const set = (v) => {
    svg.querySelector('.milk').setAttribute('y', y(v)); svg.querySelector('.milk').setAttribute('height', bot - y(v) + 6);
    svg.querySelector('.lvl').setAttribute('y', y(v) - 1.5);
  };
  return { svg, set };
}

/**
 * 양 창: 젖병 + 큰 숫자 + 세로 눈금(1ml). kv: [[이름, 값]], time: {text, onClick}이면 시간 줄.
 * → {setSub(글), setTime(글)}
 */
export function mlSheet(baby, { title, sub, value, kv = [], time, onSave, onClose }) {
  const bt = bottle(value);
  const mv = h('span', { class: 'mv' }, String(value));
  const rulerEl = h('div', {});
  const small = h('small', { class: 'num' }, sub);
  const shh = head(baby, title, '');
  shh.querySelector('small').replaceWith(small);
  const timeB = time ? h('b', { class: 'chev', html: time.text + icon('chev') }) : null;
  const content = h('div', {}, shh,
    h('div', { class: 'feed' }, bt.svg,
      h('div', {}, h('div', { class: 'ml num' }, mv, h('small', {}, 'ml')),
        kv.length ? h('div', { class: 'kv num' }, kv.flatMap(([k, v]) => [h('span', {}, k), h('b', {}, v)])) : null),
      rulerEl),
    time ? h('div', { class: 'fields num', style: 'margin-top:0' }, h('button', { type: 'button', class: 'f tap', onclick: time.onClick }, '시간', timeB)) : null,
    button('cta tap', '저장', () => { if (s.close(true)) onSave(r.get()); }));
  const s = sheet(baby, content, { onClose });
  const r = mlRuler(rulerEl, { value, onChange: (v) => { mv.textContent = v; bt.set(v); } });
  return {
    close: s.close,
    setSub: (x) => { small.textContent = x; },
    setTime: (x) => { if (timeB) timeB.innerHTML = x + icon('chev'); },
  };
}

/**
 * 숫자 눈금 창(체온·새 숫자 버튼): 큰 숫자 + 단위 + 세로 눈금. 눈금 값은 정수 칸(0..n)으로 다루고 show/val로 바꿈(소수 오차 없음).
 * {title, sub, tick, min, max, label, show(tick)→글, fmt(tick)→눈금 숫자, unit, val(tick)→저장 값, hot(tick)?, onSave(값)}
 */
export function rulerSheet(baby, { title, sub, tick, min, max, label, show, fmt, unit, val, hot, onSave, onClose }) {
  const t0 = Math.max(min, Math.min(max, tick));
  const mv = h('span', { class: 'mv' }, show(t0));
  const big = h('div', { class: 'ml num tv2' }, mv, h('small', {}, unit));
  const rulerEl = h('div', {});
  const content = h('div', {}, head(baby, title, sub),
    h('div', { class: 'feed temp' }, h('div', {}, big), rulerEl),
    button('cta tap', '저장', () => { if (s.close(true)) onSave(val(r.get())); }));
  const s = sheet(baby, content, { onClose });
  const warn = (v) => { if (hot) big.classList.toggle('hot', hot(v)); };
  const r = mlRuler(rulerEl, { value: t0, min, max, step: 1, label, fmt, onChange: (v) => { mv.textContent = show(v); warn(v); } });
  warn(t0);
  return s;
}

/** 체온 창: 0.1°, 34.0~42.0(10배 한 정수 칸). onSave(°C 숫자) */
export const TEMP = { min: 340, max: 420, def: 365 };
export function tempSheet(baby, { value, sub, onSave, onClose }) {
  return rulerSheet(baby, {
    title: `${baby.name} 체온`, sub, tick: Math.round(value * 10), min: TEMP.min, max: TEMP.max, label: 10, unit: '°C',
    show: (v) => (v / 10).toFixed(1), fmt: (v) => String(v / 10), val: (v) => Number((v / 10).toFixed(1)), hot: (v) => v >= 380, onSave, onClose,
  });
}

export const COLORS = [['노랑', '#E2B13C'], ['초록', '#6E9B3A'], ['갈색', '#8A5A2B'], ['검정', '#2B2B2B'], ['빨강', '#C8423B']];
export const KINDS = ['묽음', '보통', '단단'];

/** 대변 창: 양·색·묽기(하나씩, 다시 누르면 해제). pee면 함께 눈 소변 줄도. onDone("중/노랑/보통" | "", 소변 양 | "" | "없음") — 닫거나 [건너뛰기]는 "" */
export function pooSheet(baby, start, onDone, { pee = false } = {}) {
  const group = (items) => {
    const g = h('div', { class: 'chips' });
    for (const [t, c] of items) {
      const b = h('button', { type: 'button', class: 'tap', 'aria-pressed': 'false', onclick: () => {
        const on = b.classList.contains('sel');
        g.querySelectorAll('button').forEach((x) => { x.classList.remove('sel'); x.setAttribute('aria-pressed', 'false'); });
        if (!on) { b.classList.add('sel'); b.setAttribute('aria-pressed', 'true'); }
      } }, c ? h('i', { style: { background: c } }) : null, t);
      g.append(b);
    }
    return g;
  };
  const gs = group(SIZES.map((k) => [k])), gc = group(COLORS), gk = group(KINDS.map((k) => [k])), gp = pee ? group([...SIZES, '없음'].map((k) => [k])) : null;
  const picked = (g) => g.querySelector('.sel')?.textContent || '';
  const content = h('div', {}, head(baby, `${baby.name} 대변`, hm(start)),
    h('div', { class: 'sl' }, pee ? '대변 양' : '양'), gs, h('div', { class: 'sl' }, '색'), gc, h('div', { class: 'sl' }, '묽기'), gk,
    gp ? h('div', { class: 'sl' }, '소변 양 · 함께 저장') : null, gp,
    h('div', { class: 'row2' }, button('cta soft tap', '건너뛰기', () => { if (s.close(true)) onDone('', ''); }),
      button('cta tap', '저장', () => { if (s.close(true)) onDone([picked(gs), picked(gc), picked(gk)].filter(Boolean).join('/'), gp ? picked(gp) : ''); })));
  const s = sheet(baby, content, { onClose: () => onDone('', '') });
  return s;
}

/** 소변 창: 양 [소][중][대] 중 하나를 누르면 바로 저장. 닫거나 [건너뛰기]는 양 없이. onDone("중" | "") */
export function peeSheet(baby, start, onDone) {
  let done = false;
  const fin = (v) => { if (done) return; done = true; onDone(v); };
  const content = h('div', {}, head(baby, `${baby.name} 소변`, hm(start)),
    h('div', { class: 'sl' }, '양'),
    h('div', { class: 'sizes' }, SIZES.map((z) => h('button', { type: 'button', class: 'tap', 'data-size': z, onclick: () => { if (s.close(true)) fin(z); } }, z))),
    button('cta soft tap', '건너뛰기', () => { if (s.close(true)) fin(''); }));
  const s = sheet(baby, content, { onClose: () => fin('') });
  return s;
}
