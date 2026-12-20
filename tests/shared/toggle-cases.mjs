// 시작/종료 판단 표(자료만). 서버(tests/gas/records.test.mjs)와 화면 쪽 localToggle(Task 7)이 같은 표를 쓴다.
// existing: 이미 있는 기록(삭제 안 됨). op: 누른 것. me: 누른 사람 이름.
// expect.rec: 결과 기록(일부 칸), expect.created: 새 줄이 생기는가, expect.ended: 이 동작으로 끝난 다른 기록 [{id,end}].
const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const MIN = 60000;
const open = (id, babyId, item, start, by = '엄마') => ({ id, babyId, item, start, end: null, by });

export const TOGGLE_CASES = [
  {
    name: '진행 중 없으면 새로 시작',
    me: '엄마', existing: [],
    op: { babyId: 'b1', item: '분유', at: T0, newId: 'n1' },
    expect: { created: true, rec: { id: 'n1', babyId: 'b1', item: '분유', start: T0, end: null }, ended: [] },
  },
  {
    name: '진행 중이면 종료(새 줄 없음)',
    me: '엄마', existing: [open('r1', 'b1', '수면', T0 - 90 * MIN)],
    op: { babyId: 'b1', item: '수면', at: T0, newId: 'n2' },
    expect: { created: false, rec: { id: 'r1', babyId: 'b1', item: '수면', start: T0 - 90 * MIN, end: T0 }, ended: [] },
  },
  {
    name: '모유 시작은 같은 아기 수면을 끝낸다',
    me: '엄마', existing: [open('s1', 'b1', '수면', T0 - 60 * MIN)],
    op: { babyId: 'b1', item: '모유', at: T0, newId: 'n3' },
    expect: { created: true, rec: { id: 'n3', babyId: 'b1', item: '모유', start: T0, end: null }, ended: [{ id: 's1', end: T0 }] },
  },
  {
    name: '수면 시작은 같은 아기 모유를 끝낸다',
    me: '엄마', existing: [open('m1', 'b1', '모유', T0 - 20 * MIN)],
    op: { babyId: 'b1', item: '수면', at: T0, newId: 'n4' },
    expect: { created: true, rec: { id: 'n4', babyId: 'b1', item: '수면', start: T0, end: null }, ended: [{ id: 'm1', end: T0 }] },
  },
  {
    name: '분유 시작은 수면을 끝내지 않는다',
    me: '엄마', existing: [open('s1', 'b1', '수면', T0 - 60 * MIN)],
    op: { babyId: 'b1', item: '분유', at: T0, newId: 'n5' },
    expect: { created: true, rec: { id: 'n5', babyId: 'b1', item: '분유', start: T0, end: null }, ended: [] },
  },
  {
    name: '다른 아기 수면은 그대로',
    me: '엄마', existing: [open('s2', 'b2', '수면', T0 - 60 * MIN)],
    op: { babyId: 'b1', item: '모유', at: T0, newId: 'n6' },
    expect: { created: true, rec: { id: 'n6', babyId: 'b1', item: '모유', start: T0, end: null }, ended: [] },
  },
  {
    name: '다른 사람이 2분 안에 시작한 같은 항목은 종료하지 않고 그대로 돌려줌',
    me: '아빠', existing: [open('s3', 'b1', '수면', T0 - 30 * 1000, '엄마')],
    op: { babyId: 'b1', item: '수면', at: T0, newId: 'n7' },
    expect: { created: false, rec: { id: 's3', babyId: 'b1', item: '수면', start: T0 - 30 * 1000, end: null }, ended: [] },
  },
  {
    name: '2분이 넘으면 다른 사람 기록도 정상 종료',
    me: '아빠', existing: [open('s4', 'b1', '수면', T0 - 121 * 1000, '엄마')],
    op: { babyId: 'b1', item: '수면', at: T0, newId: 'n8' },
    expect: { created: false, rec: { id: 's4', babyId: 'b1', item: '수면', start: T0 - 121 * 1000, end: T0 }, ended: [] },
  },
  {
    name: '같은 사람이 2분 안에 다시 누르면 종료',
    me: '엄마', existing: [open('s5', 'b1', '수면', T0 - 30 * 1000, '엄마')],
    op: { babyId: 'b1', item: '수면', at: T0, newId: 'n9' },
    expect: { created: false, rec: { id: 's5', babyId: 'b1', item: '수면', start: T0 - 30 * 1000, end: T0 }, ended: [] },
  },
];
