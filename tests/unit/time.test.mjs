import {test} from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../../app/js/time.js';
const K=(s)=>Date.parse(s+'+09:00');
test('hm은 한국 시간', ()=>assert.equal(T.hm(Date.parse('2026-12-19T17:32:00Z')), '02:32'));
test('durText', ()=>{assert.equal(T.durText(40),'40분');assert.equal(T.durText(96),'1시간 36분');assert.equal(T.durText(60),'1시간');assert.equal(T.durText(0.2),'1분');});
test('rangeText', ()=>assert.equal(T.rangeText(K('2026-12-20T18:30'),K('2026-12-20T20:06')),'18:30 – 20:06 · 1시간 36분'));
test('D+일은 태어난 날이 1일', ()=>{assert.equal(T.dPlus(K('2026-11-02T10:14'),K('2026-12-19T09:00')),48);assert.equal(T.dPlus(K('2026-11-02T10:14'),K('2026-11-02T23:00')),1);});
test('백일과 돌은 일수로', ()=>{const b=K('2026-11-02T10:14');assert.equal(T.dPlus(b,K('2026-12-20T00:30')),49);assert.equal(T.milestone(b,K('2026-12-20T09:00')),'백일까지 51일');assert.equal(T.milestone(b,K('2027-02-09T09:00')),'오늘 백일');assert.equal(T.milestone(b,K('2027-02-10T09:00')),'돌까지 265일');assert.equal(T.milestone(b,K('2027-11-02T09:00')),'오늘 돌');});
test('2월 29일생 돌은 2월 28일', ()=>assert.equal(T.milestone(K('2028-02-29T08:00'),K('2029-02-28T09:00')),'오늘 돌'));
test('한국 자정 직전 출생도 날짜로 셈', ()=>assert.equal(T.dPlus(K('2026-11-02T23:59'),K('2026-11-03T00:01')),2));
test('자정 넘는 수면 나누기', ()=>{const p=T.splitByDay(K('2026-12-19T22:00'),K('2026-12-20T02:00'));assert.equal(p.length,2);assert.equal(p[0].end-p[0].start,2*3600e3);assert.equal(p[1].day,K('2026-12-20T00:00'));});
test('dateTitle', ()=>assert.equal(T.dateTitle(K('2026-12-20T03:12')),'12월 20일 일요일'));
test('돌이 지나면 n일째', ()=>{const b=K('2026-11-02T10:14');assert.equal(T.milestone(b,K('2027-11-03T09:00')),'367일째');});
test('clock', ()=>{assert.equal(T.clock(65e3),'0:01:05');assert.equal(T.clock(3600e3+65e3),'1:01:05');assert.equal(T.clock(0),'0:00:00');});
test('md와 relDay(홈 특이사항 줄)', ()=>{const now=K('2026-12-20T03:12');assert.equal(T.md(K('2026-12-19T21:40')),'12월 19일');assert.equal(T.relDay(K('2026-12-20T01:00'),now),'오늘');assert.equal(T.relDay(K('2026-12-19T21:40'),now),'어제');assert.equal(T.relDay(K('2026-12-18T14:05'),now),'18일');assert.equal(T.relDay(K('2026-11-30T14:05'),now),'11월 30일');assert.equal(T.relDay(K('2025-12-18T14:05'),now),'2025년 12월 18일');});
test('ago: 지난 시간 글자', ()=>{assert.equal(T.ago(130*60e3),'2시간 10분 전');assert.equal(T.ago(20e3),'1분 전');});
test('milestones: 아기 추가 화면의 백일·돌 두 줄(11월 2일생, 12월 20일 → 51일, 317일)', () => {
  const b = K('2026-11-02T10:14');
  assert.deepEqual(T.milestones(b, K('2026-12-20T09:00')), ['백일까지 51일', '돌까지 317일']);
  assert.deepEqual(T.milestones(b, K('2027-02-09T09:00')), ['오늘 백일', '돌까지 266일']);
  assert.deepEqual(T.milestones(b, K('2027-11-02T09:00')), ['', '오늘 돌']);
  assert.deepEqual(T.milestones(b, K('2027-11-03T09:00')), ['', '']);
});

test('아기 추가의 생일 줄 글자: 날짜(요일)와 오전·오후 시각, 저장 값 모양은 그대로', async () => {
  const { dateText, timeText, birthMs } = await import('../../app/js/screens/baby-edit.js');
  assert.equal(dateText('2026-11-01'), '2026년 11월 1일 (일)');
  assert.equal(timeText('07:22'), '오전 7:22');
  assert.equal(timeText('00:05'), '오전 12:05');
  assert.equal(timeText('12:00'), '오후 12:00');
  assert.equal(timeText('19:22'), '오후 7:22');
  assert.equal(birthMs('2026-11-01', '07:22'), Date.parse('2026-11-01T07:22:00+09:00'));
});

test('hhmmOf: "19:00"은 그대로, 옛 서버의 날짜 글자는 이 기기 시각으로, 못 읽으면 기본값', async () => {
  const { hhmmOf } = await import('../../app/js/time.js');
  assert.equal(hhmmOf('19:00', 'x'), '19:00');
  assert.equal(hhmmOf('7:05', 'x'), '07:05');
  assert.equal(hhmmOf('19:00:00', 'x'), '19:00');
  const d = new Date('1899-12-30T10:32:08.000Z');
  assert.equal(hhmmOf('1899-12-30T10:32:08.000Z', 'x'), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  for (const bad of [undefined, null, '', '25:00', 'abc', {}]) assert.equal(hhmmOf(bad, '07:00'), '07:00');
});
test('홈 맨 위 날짜·시계: dayLabel, wallClock(오전/오후 12시간)', ()=>{
  assert.equal(T.dayLabel(K('2026-12-23T01:29')),'12월 23일 (수)');
  assert.equal(T.wallClock(K('2026-12-23T01:29')),'오전 1:29');
  assert.equal(T.wallClock(K('2026-12-23T00:05')),'오전 12:05');
  assert.equal(T.wallClock(K('2026-12-23T12:00')),'오후 12:00');
  assert.equal(T.wallClock(K('2026-12-23T23:59')),'오후 11:59');
});
