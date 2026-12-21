// 통계 · 기간 선택 창(시안 ⑨ phone-range): 시작·끝 칸 두 개 + 달력. [적용]은 끝 < 시작이거나 366일 넘으면 꺼짐.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openSheet } from '../ui/sheet.js';
import { dayStart, kstParts } from '../time.js';
import { customError, MAX_CUSTOM_DAYS } from '../stats.js';

const DAY = 86400e3;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const label = (ms) => { const p = kstParts(ms); return `${p.m}월 ${p.d}일 ${WEEK[p.dow]}`; };
const dayMs = (y, m, d) => Date.UTC(y, m - 1, d) - 9 * 3600e3; // 한국 y-m-d 날의 0시
const monthKey = (ms) => { const p = kstParts(ms); return p.y * 12 + p.m - 1; };

/** openRange({from, to, today}, apply({from, to}), onCancel) — from·to 는 그날 0시(끝 날 포함). */
export function openRange({ from, to, today }, apply, onCancel) {
  let start = dayStart(from), end = dayStart(to), active = 'end', view = monthKey(end);
  const maxView = monthKey(today);
  const body = h('div', { class: 'rangesheet' });
  const m = openSheet(body, { onClose: onCancel });

  const msg = () => {
    const err = customError(start, end);
    if (err === 'order') return { bad: true, t: '끝 날짜가 시작보다 앞' };
    if (err === 'long') return { bad: true, t: `최대 ${MAX_CUSTOM_DAYS}일까지` };
    const n = Math.round((end - start) / DAY) + 1;
    return { bad: false, t: `${n}일 · 앞 ${n}일과 비교` };
  };

  function pick(day) {
    if (active === 'start') { start = day; active = 'end'; } else end = day;
    paint();
  }

  function paint() {
    const y = Math.floor(view / 12), mo = view % 12 + 1;
    const first = dayMs(y, mo, 1), lead = kstParts(first).dow;
    const nDays = Math.round((dayMs(mo === 12 ? y + 1 : y, mo === 12 ? 1 : mo + 1, 1) - first) / DAY);
    const ok = !customError(start, end);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h('div', { class: 'd' }));
    for (let d = 1; d <= nDays; d++) {
      const day = first + (d - 1) * DAY, future = day > today;
      const cls = ['d', ok && start !== end && day >= start && day <= end ? 'in' : '', day === start ? 's' : '', day === end ? 'e' : '', future ? 'fu' : '', day === today ? 'tdy' : '']
        .filter(Boolean).join(' ');
      cells.push(h('button', { type: 'button', class: cls, disabled: future, 'aria-label': `${mo}월 ${d}일`, 'aria-pressed': String(day === start || day === end), 'data-day': String(day), onclick: () => pick(day) }, h('span', {}, String(d))));
    }
    const s = msg();
    const apply1 = h('button', { type: 'button', class: 'cta tap' + (s.bad ? ' off' : ''), 'aria-disabled': String(s.bad), onclick: () => { if (s.bad) return; m.close(true); apply({ from: start, to: end }); } }, '적용');
    body.replaceChildren(
      h('div', { class: 'shh' }, h('div', {}, h('h4', {}, '기간 선택'), h('small', {}, '시작과 끝 날짜'))),
      h('div', { class: 'rng num' },
        h('button', { type: 'button', class: active === 'start' ? 'sel' : '', 'data-f': 'start', onclick: () => { active = 'start'; view = monthKey(start); paint(); } }, h('small', {}, '시작'), h('b', {}, label(start))),
        h('button', { type: 'button', class: active === 'end' ? 'sel' : '', 'data-f': 'end', onclick: () => { active = 'end'; view = monthKey(end); paint(); } }, h('small', {}, '끝'), h('b', {}, label(end)))),
      h('div', { class: 'mhead' },
        h('button', { type: 'button', class: 'ibtn', 'aria-label': '이전 달', html: icon('left'), onclick: () => { view--; paint(); } }),
        h('b', { class: 'num' }, `${y}년 ${mo}월`),
        h('button', { type: 'button', class: 'ibtn', 'aria-label': '다음 달', html: icon('right'), disabled: view >= maxView, onclick: () => { view++; paint(); } })),
      h('div', { class: 'cal num' }, WEEK.map((w) => h('div', { class: 'wd' }, w)), cells),
      h('div', { class: 'rsum num' + (s.bad ? ' bad' : ''), role: 'status' }, s.t),
      apply1);
  }
  paint();
  return m;
}
