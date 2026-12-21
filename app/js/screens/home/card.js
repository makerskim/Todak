// 아기 카드(시안 ③): 머리(사진·이름·D+일), 진행 중 줄(여럿 가능) 또는 최근 기록, 버튼 5개, 체온 줄, 특이사항 줄.
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { hm, clock, dPlus, milestone, ago } from '../../time.js';
import { overdue, OVERDUE_MIN } from '../../rules.js';
import { babyVars, ava, liveOf, latest, recText, FEEDS, button, MIN } from './common.js';
import { memoRow, memoButton } from './memo.js';
import { tempRow, tempButton } from './temp.js';

/** 태블릿(폭 768 이상)인지. 태블릿에서만 체온·특이사항 버튼을 만든다(폰 DOM은 그대로). */
export const wideQ = window.matchMedia('(min-width:768px)');
const ACTS = [['분유', 'bottle'], ['모유', 'breast'], ['수면', 'moon'], ['소변', 'drop'], ['대변', 'poo']];

/** 몇 번째 기준 시간을 넘었는지(아직 진행 중? [계속]은 다음 배수까지 숨김) */
export const overdueStep = (rec, now) => Math.floor((now - rec.start) / (OVERDUE_MIN[rec.item] * MIN));

/**
 * ctx: {now, editable, dismissed: Map(id → step), onLoad, on: {tap, more, stop, edit, pickEnd, keep}}
 */
export function babyCard(baby, ctx) {
  const { now, editable, on } = ctx;
  const live = liveOf(baby.id);
  const ms = milestone(baby.birth, now);
  const cel = ms === '오늘 백일' || ms === '오늘 돌';
  const card = h('div', { class: 'baby' + (live.length ? ' live' : ''), 'data-baby': baby.id, style: babyVars(baby) },
    h('div', { class: 'bh' }, ava(baby, ctx.onLoad),
      h('div', {}, h('div', { class: 'bn' }, baby.name),
        h('div', { class: 'bsub' }, h('b', { class: 'num' }, `D+${dPlus(baby.birth, now)}`), h('span', { class: 'num' + (cel ? ' cel' : '') }, ms))),
      editable ? h('button', { type: 'button', class: 'ibtn tap', 'aria-label': '더보기', html: icon('more'), onclick: () => on.more(baby) }) : null),
    // 진행 중 줄(여럿 가능)은 한 덩어리로: 태블릿에서 칸마다 줄 높이를 맞추기 위함
    h('div', { class: 'lives' }, live.length ? live.map((r) => liveRow(baby, r, ctx)) : idleRow(baby, now)),
    editable ? h('div', { class: 'acts5' }, ACTS.map(([item, ic]) => h('button', {
      type: 'button', class: 'a tap' + (live.some((r) => r.item === item) ? ' on' : ''), 'data-item': item,
      onclick: () => on.tap(baby, item),
    }, h('span', { class: 'ab', html: icon(ic) }), h('span', {}, item)))) : null,
    // 태블릿은 체온·특이사항을 버튼으로(.acts2), 폰은 줄로(.memo). 어느 쪽이 보이는지는 CSS(tablet.css)가 정함.
    wideQ.matches ? h('div', { class: 'acts2' }, tempButton(baby, now, editable), memoButton(baby, now, editable)) : null,
    tempRow(baby, now, editable),
    memoRow(baby, now, editable));
  return card;
}

function liveRow(baby, r, { now, editable, dismissed, on }) {
  const ask = editable && overdue(r, now) && overdueStep(r, now) > (dismissed.get(r.id) || 0);
  return h('div', { class: 'now', 'data-id': r.id, 'data-item': r.item },
    h('div', { class: 'l' },
      h('div', { class: 'lab' }, h('i'), r.item, h('span', { class: 'since num' }, `${hm(r.start)} 시작`)),
      h('div', { class: 'val num', 'data-start': String(r.start) }, clock(now - r.start))),
    !editable ? null : ask
      ? h('div', { class: 'ask' }, h('b', {}, '아직 진행 중?'), h('div', {},
        button('pill solid tap', '지금 종료', () => on.stop(baby, r)),
        button('pill ghost tap', '종료 시간 선택', () => on.pickEnd(baby, r)),
        button('pill ghost tap', '계속', () => on.keep(r, overdueStep(r, Date.now())))))
      : h('div', { class: 'bt' }, button('pill ghost tap', '수정', () => on.edit(baby, r)), button('pill solid tap', '종료', () => on.stop(baby, r))));
}

function idleRow(baby, now) {
  const last = latest(baby.id);
  const feed = latest(baby.id, FEEDS);
  const [main, small] = last ? recText(last) : ['없음', null];
  const showFeed = feed && last && !FEEDS.includes(last.item);
  return h('div', { class: 'now idle' }, h('div', { class: 'l' },
    h('div', { class: 'lab' }, '최근 기록'),
    h('div', { class: 'val num' }, main, small ? h('small', {}, small) : null),
    showFeed ? h('div', { class: 'lf num' }, `마지막 수유 ${ago(now - (feed.end ?? feed.start))}`) : null));
}
