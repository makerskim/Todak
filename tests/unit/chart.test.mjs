import test from 'node:test';
import assert from 'node:assert/strict';
import { drawChart } from '../../app/js/screens/chart.js';
import { buildStats, dot } from '../../app/js/screens/stats-data.js';

const DAY = 86400e3, MIN = 60e3, OFF = 9 * 3600e3;
const NOW = Date.parse('2026-12-20T21:40+09:00');
const t0 = Math.floor((NOW + OFF) / DAY) * DAY - OFF;
const fake = () => ({ html: '', setAttribute() {}, set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; } });
const pts = (svg, id) => svg.html.match(new RegExp(`data-baby="${id}"[^>]*points="([^"]+)"`))[1].split(' ').map((p) => p.split(',').map(Number));
const spec = (o = {}) => ({ unit: 1, minSpan: 100, tick: (v) => `${v}ml`, names: true, ...o });

test('형제 생일이 달라도 한 날짜 축: 점 x가 날짜에 맞고, 늦게 태어난 아기 선은 중간에서 시작, 시작 글자 = 가장 이른 시작', () => {
  const start = t0 - 48 * DAY, end = t0;
  const mk = (from) => Array.from({ length: Math.round((end - from) / DAY) + 1 }, (_, i) => ({ day: from + i * DAY, value: 100 + i }));
  const svg = fake();
  drawChart(svg, [{ id: 'a', name: '하준', vars: '', pts: mk(start) }, { id: 'b', name: '서아', vars: '', pts: mk(t0 - 10 * DAY) }], spec({ startDay: start, endDay: end }), 375);
  const a = pts(svg, 'a'), b = pts(svg, 'b');
  assert.equal(a.length, 49); assert.equal(b.length, 11);
  const L = 46, PR = 12 + 2 * 13, wid = 375 - PR - L - 4;
  assert.ok(Math.abs(a[0][0] - L) < 0.1 && Math.abs(a[48][0] - (L + wid)) < 0.1);
  assert.ok(Math.abs(b[0][0] - (L + wid * 38 / 48)) < 0.1, String(b[0][0]));
  assert.ok(Math.abs(b[10][0] - (L + wid)) < 0.1);
  assert.ok(svg.html.includes(`>${dot(start)}</text>`));
  // buildStats 의 chartStart 가 가장 이른 시작
  const babies = [{ id: 'a', name: 'a', birth: start + 3 * 3600e3 }, { id: 'b', name: 'b', birth: t0 - 10 * DAY }];
  const m = buildStats({ records: [], babies, period: '3m', now: NOW });
  assert.equal(m.chartStart, start);
  assert.equal(m.labelFrom, start);
});

test('y축 아래 끝은 0 아래로 내려가지 않음(기저귀 0.5 근처)', () => {
  const svg = fake();
  const p = Array.from({ length: 10 }, (_, i) => ({ day: t0 + i * DAY, value: 0.5 }));
  drawChart(svg, [{ id: 'a', name: 'a', vars: '', pts: p }], spec({ unit: 1, minSpan: 2, tick: (v) => `${v}회`, names: false, startDay: t0, endDay: t0 + 9 * DAY }), 375);
  const ticks = [...svg.html.matchAll(/>(-?[\d.]+)회</g)].map((m) => Number(m[1]));
  assert.ok(ticks.length >= 1 && ticks.every((v) => v >= 0), ticks.join());
  // 가운데에서 위로 밀렸으니 선은 y축 안
  const ys = pts(svg, 'a').map((q) => q[1]);
  assert.ok(ys.every((y) => y >= 0 && y <= 120));
  // 모두 같은 값(최소 폭 0이어도)도 나눗셈 오류 없음
  const s2 = fake();
  drawChart(s2, [{ id: 'a', name: 'a', vars: '', pts: p }], spec({ minSpan: 0, names: false, startDay: t0, endDay: t0 + 9 * DAY }), 375);
  assert.ok(!/NaN|Infinity/.test(s2.html));
});
