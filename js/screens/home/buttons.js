// 홈 버튼 정의(9판 14.1): 한 곳에 둠 — 설정에서 순서·추가를 바꾸는 Task 21이 이 목록을 대신 채운다.
// kind: time(시작/종료) · once(누르면 바로 기록) · value(눈금 창) · memo(글 창)
export const BUTTONS = [
  { id: '분유', name: '분유', icon: 'bottle', kind: 'time' },
  { id: '모유', name: '모유', icon: 'breast', kind: 'time' },
  { id: '수면', name: '수면', icon: 'moon', kind: 'time' },
  { id: '소변', name: '소변', icon: 'drop', kind: 'once' },
  { id: '대변', name: '대변', icon: 'poo', kind: 'once' },
  { id: '체온', name: '체온', icon: 'temp', kind: 'value' },
  { id: '체중', name: '체중', icon: 'scale', kind: 'value' },
  { id: '특이사항', name: '특이사항', icon: 'note', kind: 'memo' },
];

/** 지금 홈에 보일 버튼(순서대로). Task 21에서 설정을 읽어 돌려줌. */
export const homeButtons = () => BUTTONS;
export const buttonOf = (id) => BUTTONS.find((b) => b.id === id) || null;
