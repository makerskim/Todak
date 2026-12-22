// 아기 카드(9판 14.1·14.3): 머리(사진·이름·D+일), 진행 중 칸(여럿 가능) 또는 최근 기록 칸, 버튼 8개(4×2).
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { hm, clock, dPlus, milestone, durText, dayStart } from '../../time.js';
import { daySummary } from '../../stats.js';
import * as store from '../../store.js';
import { babyVars, ava, liveOf, latest, doneText, button } from './common.js';
import { homeButtons, itemOf } from './buttons.js';

/**
 * ctx: {now, editable, onLoad, on: {tap, more, stop, edit}}
 */
export function babyCard(baby, ctx) {
  const { now, editable, on } = ctx;
  const live = liveOf(baby.id);
  const ms = milestone(baby.birth, now);
  const cel = ms === '오늘 백일' || ms === '오늘 돌';
  return h('div', { class: 'baby' + (live.length ? ' live' : ''), 'data-baby': baby.id, style: babyVars(baby) },
    h('div', { class: 'bh' }, ava(baby, ctx.onLoad),
      h('div', {}, h('div', { class: 'bn' }, baby.name),
        h('div', { class: 'bsub' }, h('b', { class: 'num' }, `D+${dPlus(baby.birth, now)}`), h('span', { class: 'num' + (cel ? ' cel' : '') }, ms))),
      editable ? h('button', { type: 'button', class: 'ibtn tap', 'aria-label': '더보기', html: icon('more'), onclick: () => on.more(baby) }) : null),
    h('div', { class: 'lives' }, live.length ? live.map((r) => liveRow(baby, r, ctx)) : doneRow(baby, ctx)),
    h('div', { class: 'acts8' }, homeButtons().map((b) => h('button', {
      type: 'button', class: 'a8 tap' + (live.some((r) => r.item === itemOf(b)) ? ' on' : ''), 'data-item': itemOf(b), disabled: !editable,
      'aria-label': b.name, onclick: () => on.tap(baby, b),
    }, h('span', { class: 'ab', html: icon(b.icon) }), h('span', { class: 'an' }, b.name)))));
}

/** 오늘 합계 3칸(수유 · 수면 · 기저귀): 사진·이름 바로 아래 */
function totals(baby, now) {
  const s = daySummary(store.list(), baby.id, dayStart(now), now);
  const rows = [['수유', String(s.feedMl), 'ml'], ['수면', s.sleepMin ? durText(s.sleepMin) : '0분', ''], ['기저귀', String(s.diapers), '회']];
  return h('div', { class: 'sum3' }, rows.map(([a, b, u]) => h('div', {}, h('small', {}, `오늘 ${a}`), h('b', { class: 'num' }, b, u ? h('em', {}, u) : null))));
}

/** 진행 중: 항목 · 시작 시각 · 큰 타이머 · [종료] 하나 */
function liveRow(baby, r, { now, editable, on }) {
  return h('div', { class: 'now', 'data-id': r.id, 'data-item': r.item },
    h('div', { class: 'l' },
      h('div', { class: 'lab' }, h('i'), r.item, h('span', { class: 'since num' }, `${hm(r.start)} 시작`)),
      h('div', { class: 'val big num', 'data-start': String(r.start) }, clock(now - r.start))),
    h('div', { class: 'bt' }, button('pill solid tap', '종료', () => on.stop(baby, r), { disabled: !editable })));
}

/** 진행 중이 없을 때: 가장 최근 기록 + [수정] (기록이 없으면 "기록 없음") */
function doneRow(baby, { now, editable, on }) {
  const r = latest(baby.id);
  if (!r) return h('div', { class: 'now idle' }, h('div', { class: 'l' }, h('div', { class: 'val num' }, '기록 없음')));
  const t = doneText(r, now);
  return h('div', { class: 'now done', 'data-id': r.id, 'data-item': r.item },
    h('div', { class: 'l' },
      h('div', { class: 'lab' }, r.item, h('span', { class: 'since num' }, t.since)),
      h('div', { class: 'val num' + (t.hot ? ' hot' : '') + (t.text ? ' txt' : '') }, t.main, t.small ? h('small', {}, t.small) : null)),
    h('div', { class: 'bt' }, button('pill ghost tap', '수정', () => on.edit(baby, r), { disabled: !editable })));
}
