// 구글 시트를 표처럼 다루는 도구. 앱스 스크립트(V8)에서 그대로 돌아간다: 모듈 문법 없음.

const TABS = {
  '기록': ['id', '아기id', '항목', '시작', '종료', '양ml', '대변상태', '값', '메모', '기록한사람', '만든시각', '바뀐시각', '삭제됨'],
  '아기': ['id', '이름', '성별', '태어난날', '색', '사진파일id', '순서', '숨김'],
  '가족': ['id', '로그인종류', '이름', '권한', '시리열쇠', '참여시각', '내보냄'],
  '기기': ['열쇠', '가족id', '만든시각'],
  '초대': ['코드', '권한', '만료', '사용한사람'],
  '설정': ['이름', '값'],
};

// 시트에는 날짜로 저장하고 주고받을 때는 밀리초로 바꾸는 칸
const DATE_COLS = {
  '기록': ['시작', '종료', '만든시각', '바뀐시각'],
  '아기': ['태어난날'],
  '가족': ['참여시각'],
  '기기': ['만든시각'],
  '초대': ['만료'],
  '설정': [],
};

// 시트가 숫자·날짜로 멋대로 바꾸지 못하게 "일반 텍스트"로 두는 칸
// (예: 19:00이 시각으로, 000123이 123으로, 1/2가 날짜로 바뀌는 것을 막는다)
const TEXT_COLS = {
  '기록': ['id', '아기id', '항목', '대변상태', '값', '메모', '기록한사람'],
  '아기': ['id', '이름', '성별', '색', '사진파일id'],
  '가족': ['id', '로그인종류', '이름', '권한', '시리열쇠'],
  '기기': ['열쇠', '가족id'],
  '초대': ['코드', '권한', '사용한사람'],
  '설정': ['이름', '값'],
};

const SETTING_DEFAULTS = [
  ['기록이름', ''],
  ['밤잠시작', '19:00'],
  ['밤잠끝', '07:00'],
  ['시간대', 'Asia/Seoul'],
  ['버전', '1'],
];

function nowMs() {
  return new Date().getTime();
}

function isDateValue_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

// 시트가 글자를 멋대로 날짜·시각으로 바꾼 칸(예: 사람이 친 "19:00", appendRow로 넣은 값)을 다시 글자로.
// 시각만 있는 값(1899-12-30)은 "HH:mm", 자정이면 "yyyy-MM-dd", 그 밖은 "yyyy-MM-dd HH:mm". 시트의 시간대로 읽는다.
function cellText_(v) {
  if (!isDateValue_(v)) return v;
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Asia/Seoul';
  const day = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const time = Utilities.formatDate(v, tz, 'HH:mm');
  if (day === '1899-12-30') return time;
  return time === '00:00' ? day : day + ' ' + time;
}

// 설정의 밤잠 시각: "19:00" 모양이 아니면(시각 칸 Date, "19:00:00", "오후 7:00:00") 고쳐 읽고, 못 읽으면 기본값
function hhmmOf_(v, fallback) {
  const t = cellText_(v);
  const s = String(t === null || t === undefined ? '' : t).trim();
  let m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  let h = m ? +m[1] : NaN;
  const mi = m ? +m[2] : NaN;
  if (!m) {
    m = /^(오전|오후)\s*(\d{1,2}):(\d{2})/.exec(s);
    if (m) return hhmmOf_(((+m[2] % 12) + (m[1] === '오후' ? 12 : 0)) + ':' + m[3], fallback);
    return fallback;
  }
  if (h > 23 || mi > 59) return fallback;
  return (h < 10 ? '0' : '') + h + ':' + m[2];
}

function sheetOf_(tab) {
  if (!TABS[tab]) throw new Error('없는 탭: ' + tab);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tab);
  if (!sheet) throw new Error('탭이 아직 없음: ' + tab);
  return sheet;
}

function ensureTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getSpreadsheetTimeZone() !== 'Asia/Seoul') ss.setSpreadsheetTimeZone('Asia/Seoul');
  Object.keys(TABS).forEach(function (tab) {
    const heads = TABS[tab];
    let sheet = ss.getSheetByName(tab);
    if (!sheet) sheet = ss.insertSheet(tab);
    TEXT_COLS[tab].forEach(function (name) {
      sheet.getRange(1, heads.indexOf(name) + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
    });
    if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, heads.length).setValues([heads]);
    sheet.setFrozenRows(1);
  });
  const have = {};
  readAll('설정').forEach(function (r) { have[r['이름']] = true; });
  // appendRow는 사람이 친 것처럼 해석해 "19:00"을 시각으로 바꾸므로 글자 서식을 지정하는 upsert로 쓴다
  SETTING_DEFAULTS.forEach(function (d) {
    if (!have[d[0]]) upsert('설정', { 이름: d[0], 값: d[1] }, '이름');
  });
}

function rowToObj_(tab, row) {
  const heads = TABS[tab];
  const dates = DATE_COLS[tab];
  const obj = {};
  heads.forEach(function (h, i) {
    const v = row[i];
    if (dates.indexOf(h) >= 0) obj[h] = isDateValue_(v) ? v.getTime() : (typeof v === 'number' ? v : null);
    else obj[h] = TEXT_COLS[tab].indexOf(h) >= 0 ? cellText_(v) : v;
  });
  return obj;
}

function isBlankRow_(row) {
  return row.every(function (v) { return v === ''; });
}

function readAll(tab) {
  const values = sheetOf_(tab).getDataRange().getValues();
  const out = [];
  for (let i = 1; i < values.length; i++) {
    if (!isBlankRow_(values[i])) out.push(rowToObj_(tab, values[i]));
  }
  return out;
}

function findRow(tab, key, val) {
  const heads = TABS[tab];
  const col = heads.indexOf(key);
  if (col < 0) throw new Error('없는 칸: ' + key);
  if (val === null || val === undefined || val === '') return null;
  const text = TEXT_COLS[tab].indexOf(key) >= 0;
  const values = sheetOf_(tab).getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const cell = text ? cellText_(values[i][col]) : values[i][col];
    if (String(cell) === String(val)) return { row: i + 1, obj: rowToObj_(tab, values[i]) };
  }
  return null;
}

// obj에 없는(undefined) 칸은 그대로 두고, null은 비운다. 날짜 칸은 밀리초 숫자.
function upsert(tab, obj, key) {
  key = key || 'id';
  const heads = TABS[tab];
  const dates = DATE_COLS[tab];
  if (obj[key] === undefined || obj[key] === null || obj[key] === '') throw new Error('열쇠 칸 비어 있음: ' + key);
  const found = findRow(tab, key, obj[key]);
  const sheet = sheetOf_(tab);
  const old = found ? sheet.getRange(found.row, 1, 1, heads.length).getValues()[0] : null;
  const row = heads.map(function (h, i) {
    let v = obj[h];
    if (v === undefined) return old ? old[i] : '';
    if (v === null) return '';
    if (dates.indexOf(h) >= 0 && typeof v === 'number') return new Date(v);
    return v;
  });
  const at = found ? found.row : sheet.getLastRow() + 1;
  // 진짜 시트는 줄 수 밖의 범위를 쓰면 오류가 나므로 먼저 줄을 늘린다.
  if (at > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), Math.max(at - sheet.getMaxRows(), 1000));
  // 시트가 커져 처음 서식 범위를 넘은 줄도 글자 그대로 저장되도록, 쓰는 줄마다 서식을 한 번에 지정한다.
  sheet.getRange(at, 1, 1, heads.length).setNumberFormats([heads.map(function (h) {
    if (TEXT_COLS[tab].indexOf(h) >= 0) return '@';
    return dates.indexOf(h) >= 0 ? 'yyyy-mm-dd hh:mm:ss' : 'General';
  })]);
  sheet.getRange(at, 1, 1, heads.length).setValues([row]);
  return rowToObj_(tab, sheet.getRange(at, 1, 1, heads.length).getValues()[0]);
}
