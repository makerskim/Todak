// 토닥 서버 스크립트 (이 파일 하나가 전부입니다)
// 사용법: 이 파일 내용 전체를 Apps Script 편집기의 코드.gs에 붙여넣으세요.
// 아래 첫 줄의 따옴표 사이에 카카오 REST API 키를 넣으세요.
// 카카오에서 클라이언트 시크릿이 켜져 있으면 둘째 줄 따옴표 사이에 그 값을 넣으세요(꺼져 있으면 비워 둡니다).
// 코드를 바꾼 뒤에는 배포 관리 → 수정 → 새 버전을 눌러야 주소가 그대로 유지됩니다.
const KAKAO_REST_KEY = '';
const KAKAO_CLIENT_SECRET = '';
const SERVER_VERSION = '99b3d24deb';

// ---- table.gs ----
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

// ---- records.gs ----
// 기록 처리: 시작/종료, 추가, 수정, 삭제, 받아오기. 호출하는 쪽(applyOps)이 스크립트 잠금을 잡는다.

const TIMED = ['분유', '모유', '수면'];
const AUTO_END = { '모유': '수면', '수면': '모유' };
const DUP_WINDOW_MS = 120000; // 같은 아기·항목을 다른 사람이 이 안에 이미 시작했으면 그대로 돌려준다
const OP_CACHE_SEC = 21600;   // 처리한 opId를 6시간 기억
const PULL_OVERLAP_MS = 60000; // 바뀐시각을 찍고 시트에 실제로 쓰일 때까지 걸리는 시간만큼 겹쳐 줌(그 사이 받아 간 기기가 놓치지 않게)
const PATCH_FIELDS = ['start', 'end', 'ml', 'poo', 'value', 'memo', 'babyId'];

const REC_COLS = {
  id: 'id', babyId: '아기id', item: '항목', start: '시작', end: '종료', ml: '양ml', poo: '대변상태',
  value: '값', memo: '메모', by: '기록한사람', created: '만든시각', updated: '바뀐시각', deleted: '삭제됨',
};

// 걸린 시간 글자(앱과 같은 말씨): 40분, 1시간, 1시간 36분. 최소 1분.
function durText_(min) {
  const t = Math.max(1, Math.round(min));
  const h = Math.floor(t / 60), m = t % 60;
  if (!h) return m + '분';
  return m ? h + '시간 ' + m + '분' : h + '시간';
}

function isTrue_(v) {
  return v === true || v === 'TRUE' || v === 'true';
}

function blankNull_(v) {
  return v === '' || v === undefined ? null : v;
}

function recFromRow(r) {
  return {
    id: String(r['id']), babyId: String(r['아기id']), item: r['항목'],
    start: r['시작'], end: r['종료'], ml: blankNull_(r['양ml']), poo: blankNull_(r['대변상태']),
    value: blankNull_(r['값']), memo: r['메모'] === null || r['메모'] === undefined ? '' : String(r['메모']),
    by: r['기록한사람'], created: r['만든시각'], updated: r['바뀐시각'], deleted: isTrue_(r['삭제됨']),
  };
}

function recToRow(rec) {
  const row = {};
  Object.keys(REC_COLS).forEach(function (k) {
    if (rec[k] !== undefined) row[REC_COLS[k]] = rec[k];
  });
  return row;
}

function babyFromRow(r) {
  return {
    id: String(r['id']), name: r['이름'], sex: r['성별'], birth: r['태어난날'], color: r['색'],
    photoId: blankNull_(r['사진파일id']), order: typeof r['순서'] === 'number' ? r['순서'] : 0, hidden: isTrue_(r['숨김']),
  };
}

function memberFromRow(r) {
  return {
    id: String(r['id']), name: r['이름'], kind: String(r['로그인종류'] || ''), role: String(r['권한'] === undefined || r['권한'] === null ? '' : r['권한']).trim(), joined: r['참여시각'], removed: isTrue_(r['내보냄']),
    hasSiriKey: r['시리열쇠'] !== undefined && r['시리열쇠'] !== null && String(r['시리열쇠']) !== '', // 열쇠 자체는 내보내지 않음
  };
}

function settingsFromRows(rows) {
  const m = {};
  rows.forEach(function (r) { m[r['이름']] = r['값']; });
  return {
    recordName: m['기록이름'] === undefined ? '' : m['기록이름'],
    nightStart: hhmmOf_(m['밤잠시작'], '19:00'), nightEnd: hhmmOf_(m['밤잠끝'], '07:00'),
    tz: m['시간대'] === undefined ? undefined : String(m['시간대']), version: m['버전'] === undefined ? undefined : String(m['버전']),
    buttons: buttonsParse_(m['버튼']),
    address: m['주소'] ? String(m['주소']) : '',
    autoSleep: String(m['수유뒤수면']) === 'true', // 가족 모두 같음: 수유 끝나면 수면 자동 시작
    groups: groupsParse_(m['가족그룹']), reminders: remindersParse_(m['할일알림']), reminderDone: doneParse_(m['할일완료']),
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  };
}

// 홈 버튼(설계 14.6): 설정 탭 "버튼" = JSON [{id,name,icon,kind,unit?,step?,on,base?}]. 저장 안 했으면 null(앱이 기본 8개).
// 기본 8개는 이름·종류를 바꾸거나 뺄 수 없고 끄기만. 새 버튼 이름은 1~6자, 겹치거나 앱의 다른 항목 이름이면 안 됨. 이름은 만든 뒤 그대로.
const BASE_BUTTONS = [
  ['분유', 'bottle', 'time'], ['모유', 'breast', 'time'], ['수면', 'moon', 'time'], ['소변', 'drop', 'once'],
  ['대변', 'poo', 'once'], ['체온', 'temp', 'value'], ['체중', 'scale', 'value'], ['특이사항', 'note', 'memo'],
];
const BUTTON_KINDS = ['time', 'once', 'value', 'memo'];
const RESERVED_ITEMS = ['유축수유', '유축', '약', '키', '메모', '키몸무게'];
// 새 버튼에 쓸 수 있는 아이콘(앱 ui/icons.js의 CUSTOM_ICONS + 기본 버튼 아이콘). 모르는 이름이면 앱이 그릴 수 없음.
const BUTTON_ICONS = ['blocks', 'bath', 'stroller', 'pill', 'bowl', 'diaper', 'book', 'music', 'star', 'heart', 'hand', 'bottle2',
  'bottle', 'breast', 'moon', 'drop', 'poo', 'temp', 'scale', 'note'];
const MAX_BUTTONS = 24;

function buttonsParse_(v) {
  if (v === undefined || v === null || v === '') return null;
  try {
    const a = JSON.parse(String(v));
    return Array.isArray(a) ? a : null;
  } catch (e) {
    return null;
  }
}

// 검사하고 정리한 목록, 틀리면 null
function buttonsValid_(list) {
  if (!Array.isArray(list) || list.length > MAX_BUTTONS) return null;
  const baseIds = BASE_BUTTONS.map(function (b) { return b[0]; });
  const ids = {}, names = {};
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || x.id.length > 40 || ids[x.id]) return null;
    if (typeof x.on !== 'boolean') return null;
    ids[x.id] = true;
    const bi = baseIds.indexOf(x.id);
    if (bi >= 0) {
      const d = BASE_BUTTONS[bi];
      names[d[0]] = true;
      out.push({ id: d[0], name: d[0], icon: d[1], kind: d[2], on: x.on, base: true });
      continue;
    }
    const name = typeof x.name === 'string' ? x.name.trim() : '';
    const len = Array.from(name).length;
    if (len < 1 || len > 6 || /\s/.test(name) || names[name] || baseIds.indexOf(name) >= 0 || RESERVED_ITEMS.indexOf(name) >= 0) return null;
    names[name] = true;
    if (BUTTON_KINDS.indexOf(x.kind) < 0) return null;
    if (BUTTON_ICONS.indexOf(x.icon) < 0) return null;
    const b = { id: x.id, name: name, icon: x.icon, kind: x.kind };
    if (x.kind === 'value') {
      const unit = typeof x.unit === 'string' ? x.unit.trim() : '';
      const step = x.step;
      if (Array.from(unit).length < 1 || Array.from(unit).length > 6) return null;
      if (typeof step !== 'number' || !isFinite(step) || step <= 0 || step > 1000 || Math.abs(Math.round(step * 100) - step * 100) > 1e-6) return null;
      b.unit = unit; b.step = step;
    }
    b.on = x.on;
    out.push(b);
  }
  if (baseIds.some(function (id) { return !ids[id]; })) return null;
  return out;
}

// 보낸 목록을 저장된 목록과 합침(오래된·인터넷 없던 기기의 목록이 남의 버튼을 지우지 않게).
// 이미 저장된 새 버튼은 이름·아이콘·종류·단위·간격이 그대로(켜기·순서만 바뀜), 빠졌으면 저장된 켜짐 그대로 맨 뒤에 다시 붙임.
function buttonsMerge_(list, saved) {
  if (!Array.isArray(list)) return list;
  const mine = (saved || []).filter(function (b) { return b && !b.base && typeof b.id === 'string'; });
  const fixed = function (o, on) {
    const b = { id: o.id, name: o.name, icon: BUTTON_ICONS.indexOf(o.icon) >= 0 ? o.icon : 'star', kind: o.kind };
    if (o.kind === 'value') { b.unit = o.unit; b.step = o.step; }
    b.on = on;
    return b;
  };
  const out = list.map(function (x) {
    const o = x && typeof x === 'object' ? mine.filter(function (m) { return m.id === x.id; })[0] : null;
    return o ? fixed(o, x.on) : x;
  });
  mine.forEach(function (o) {
    if (!list.some(function (x) { return x && x.id === o.id; })) out.push(fixed(o, o.on !== false));
  });
  return out;
}

// 지금 저장된 버튼 목록(없으면 null)
function savedButtons_() {
  const row = readAll('설정').filter(function (r) { return r['이름'] === '버튼'; })[0];
  return row ? buttonsParse_(row['값']) : null;
}

// 시작/종료가 되는 항목: 기본 셋 + 새 시간 버튼(꺼진 것도 — 진행 중인 것을 끝낼 수 있게)
function isTimedItem_(item) {
  if (TIMED.indexOf(item) >= 0) return true;
  return (savedButtons_() || []).some(function (b) { return !b.base && b.kind === 'time' && b.name === item; });
}

function allRecs_() {
  return readAll('기록').map(recFromRow);
}

function saveRec_(rec) {
  upsert('기록', recToRow(rec), 'id');
  return rec;
}

function findRec_(id) {
  const f = findRow('기록', 'id', id);
  return f ? recFromRow(f.obj) : null;
}

function isOpen_(rec, babyId, item) {
  return !rec.deleted && rec.babyId === babyId && rec.item === item && rec.end === null;
}

// 기록한 사람이 이 가족인지: 기록에는 이름만 남으므로, 시리가 붙인 "(시리)"를 떼고 가족 이름으로 견준다.
// (앱에서 시작한 것을 시리로, 시리로 시작한 것을 앱에서 2분 안에 끝낼 수 있게)
const SIRI_TAG = '(시리)';
function ownerName_(name) {
  const s = String(name === undefined || name === null ? '' : name);
  return s.slice(-SIRI_TAG.length) === SIRI_TAG ? s.slice(0, -SIRI_TAG.length) : s;
}
function sameOwner_(by, member) {
  return ownerName_(by) === ownerName_(member.name);
}

const FEED_ITEMS_ = ['분유', '모유', '유축수유'];
// 설정 "수유 뒤 수면"이 켜져 있으면 수유를 시작할 때 진행 중 수면을 끝냄(앱과 같게)
function autoSleepSetting_() {
  return readAll('설정').some(function (r) { return r['이름'] === '수유뒤수면' && String(r['값']) === 'true'; });
}

function opToggle_(member, op, now) {
  const babyId = op.babyId, item = op.item, at = op.at;
  if (!isTimedItem_(item)) return { ok: false, err: 'bad_item' };
  if (!babyId || typeof at !== 'number' || !op.newId) return { ok: false, err: 'bad_op' };
  const dup = findRec_(op.newId);
  if (dup) return { ok: true, rec: dup, ended: [] };
  const recs = allRecs_();
  const open = recs.filter(function (r) { return isOpen_(r, babyId, item); })[0];
  if (open) {
    if (at <= open.start) return { ok: true, rec: open, ended: [] };
    if (at - open.start < DUP_WINDOW_MS && !sameOwner_(open.by, member)) return { ok: true, rec: open, ended: [] };
    open.end = at;
    open.updated = now;
    return { ok: true, rec: saveRec_(open), ended: [] };
  }
  // 이미 끝낸 동작을 다시 보낸 것(캐시가 사라진 뒤 재전송): 같은 시각에 끝난 기록이 있으면 그대로 돌려준다.
  const already = recs.filter(function (r) {
    return !r.deleted && r.babyId === babyId && r.item === item && r.end === at;
  })[0];
  if (already) return { ok: true, rec: already, ended: [] };
  const ended = [];
  const others = [AUTO_END[item]].concat(FEED_ITEMS_.indexOf(item) >= 0 && autoSleepSetting_() ? ['수면'] : []).filter(Boolean);
  if (others.length) {
    recs.filter(function (r) { return others.some(function (o) { return isOpen_(r, babyId, o); }); }).forEach(function (r) {
      r.end = Math.max(at, r.start);
      r.updated = now;
      ended.push(saveRec_(r));
    });
  }
  const rec = saveRec_({
    id: op.newId, babyId: babyId, item: item, start: at, end: null, ml: null, poo: null, value: null, memo: '',
    by: member.name, created: now, updated: now, deleted: false,
  });
  return { ok: true, rec: rec, ended: ended };
}

function opAdd_(member, op, now) {
  const src = op.rec;
  if (!src || !src.id || !src.babyId || !src.item || typeof src.start !== 'number') return { ok: false, err: 'bad_op' };
  const dup = findRec_(src.id);
  if (dup) return { ok: true, rec: dup, ended: [] };
  if (typeof src.end === 'number' && src.end < src.start) return { ok: false, err: 'bad_time' };
  // 다른 기기가 이미 시작한 같은 항목이 있으면 하나 더 만들지 않음(수면이 두 개 떠 있지 않게)
  if (typeof src.end !== 'number' && isTimedItem_(src.item)) {
    const open = allRecs_().filter(function (r) { return isOpen_(r, String(src.babyId), src.item); })[0];
    if (open) return { ok: true, rec: open, ended: [] };
  }
  const rec = saveRec_({
    id: String(src.id), babyId: String(src.babyId), item: src.item, start: src.start,
    end: typeof src.end === 'number' ? src.end : null,
    ml: blankNull_(src.ml), poo: blankNull_(src.poo), value: blankNull_(src.value), memo: src.memo ? String(src.memo) : '',
    by: member.name, created: now, updated: now, deleted: false,
  });
  return { ok: true, rec: rec, ended: [] };
}

function opUpdate_(member, op, now) {
  const rec = findRec_(op.id);
  if (!rec) return { ok: false, err: 'not_found' };
  const patch = op.patch || {};
  PATCH_FIELDS.forEach(function (k) {
    if (patch[k] !== undefined) rec[k] = patch[k];
  });
  if (rec.memo === null) rec.memo = '';
  if (typeof rec.end === 'number' && rec.end < rec.start) return { ok: false, err: 'bad_time' };
  rec.updated = now;
  return { ok: true, rec: saveRec_(rec), ended: [] };
}

function opSetDeleted_(op, now, deleted) {
  const rec = findRec_(op.id);
  if (!rec) return { ok: false, err: 'not_found' };
  rec.deleted = deleted;
  rec.updated = now;
  return { ok: true, rec: saveRec_(rec), ended: [] };
}

function runOp_(member, op) {
  const now = nowMs();
  if (op.t === 'toggle') return opToggle_(member, op, now);
  if (op.t === 'add') return opAdd_(member, op, now);
  if (op.t === 'update') return opUpdate_(member, op, now);
  if (op.t === 'delete') return opSetDeleted_(op, now, true);
  if (op.t === 'restore') return opSetDeleted_(op, now, false);
  return { ok: false, err: 'bad_op' };
}

function applyOps(member, ops) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (e) {
    return { ok: false, err: 'busy' };
  }
  try {
    const cache = CacheService.getScriptCache();
    const now = nowMs();
    const results = (ops || []).map(function (op) {
      const cacheKey = 'op:' + op.opId;
      const seen = op.opId ? cache.get(cacheKey) : null;
      if (seen) return JSON.parse(seen);
      let res;
      try {
        res = runOp_(member, op);
      } catch (e) {
        res = { ok: false, err: 'server' };
      }
      const out = { opId: op.opId };
      Object.keys(res).forEach(function (k) { out[k] = res[k]; });
      if (out.ok && op.opId) cache.put(cacheKey, JSON.stringify(out), OP_CACHE_SEC);
      return out;
    });
    SpreadsheetApp.flush(); // 잠금을 풀기 전에 시트에 다 씀
    return { ok: true, now: now, results: results };
  } finally {
    lock.releaseLock();
  }
}

function pull(member, since) {
  const now = nowMs();
  const from = (typeof since === 'number' ? since : 0) - PULL_OVERLAP_MS;
  const records = allRecs_().filter(function (r) { return r.updated !== null && r.updated > from; });
  return {
    ok: true, now: now, records: records,
    babies: readAll('아기').map(babyFromRow),
    family: readAll('가족').map(memberFromRow),
    settings: settingsFromRows(readAll('설정')),
    me: member,
  };
}

// ---- auth.gs ----
// 로그인 · 기기 열쇠 · 초대 · 권한. 쓰기 동작은 withLock_ 안에서 돈다.
// KAKAO_REST_KEY · KAKAO_CLIENT_SECRET 상수는 여기 없다(빌드가 맨 위에 한 번 넣는다). kakaoRestKey_() · kakaoSecret_()로만 읽는다.

const ROLES = ['보기', '기록', '관리자'];
const INVITE_MS = 7 * 24 * 3600 * 1000;
const AUTHORIZE_URL = 'https://kauth.kakao.com/oauth/authorize';
const INVITE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function kakaoRestKey_() {
  if (typeof KAKAO_REST_KEY !== 'undefined' && KAKAO_REST_KEY) return KAKAO_REST_KEY;
  return PropertiesService.getScriptProperties().getProperty('KAKAO_REST_KEY') || '';
}

// 카카오 클라이언트 시크릿. 켜 둔 경우에만 값이 있고, 있으면 토큰 요청에 함께 보낸다.
function kakaoSecret_() {
  if (typeof KAKAO_CLIENT_SECRET !== 'undefined' && KAKAO_CLIENT_SECRET) return KAKAO_CLIENT_SECRET;
  return PropertiesService.getScriptProperties().getProperty('KAKAO_CLIENT_SECRET') || '';
}

function newKey() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
}

function newInviteCode_() {
  const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  let out = '';
  for (let i = 0; i < 10; i++) out += INVITE_CHARS.charAt(parseInt(hex.substr(i * 2, 2), 16) % INVITE_CHARS.length);
  return out;
}

function roleRank_(role) {
  return ROLES.indexOf(role);
}

function requireRole(member, min) {
  return !!member && roleRank_(member.role) >= roleRank_(min);
}

// 카카오에 물어 {id, nickname}을 얻는다. 실패하면 null.
function kakaoUser(code, redirect) {
  try {
    if (!code) return null;
    const payload = { grant_type: 'authorization_code', client_id: kakaoRestKey_(), redirect_uri: redirect || '', code: String(code) };
    const secret = kakaoSecret_();
    if (secret) payload.client_secret = secret;
    const tok = UrlFetchApp.fetch('https://kauth.kakao.com/oauth/token', {
      method: 'post',
      payload,
      muteHttpExceptions: true,
    });
    if (tok.getResponseCode() !== 200) return null;
    const access = JSON.parse(tok.getContentText()).access_token;
    if (!access) return null;
    const me = UrlFetchApp.fetch('https://kapi.kakao.com/v2/user/me', {
      method: 'get', headers: { Authorization: 'Bearer ' + access }, muteHttpExceptions: true,
    });
    if (me.getResponseCode() !== 200) return null;
    const u = JSON.parse(me.getContentText());
    if (u.id === undefined || u.id === null) return null;
    const profile = (u.kakao_account && u.kakao_account.profile) || {};
    const nickname = (u.properties && u.properties.nickname) || profile.nickname || '';
    return { id: String(u.id), nickname: String(nickname) };
  } catch (e) {
    return null;
  }
}

function memberByKey(k) {
  if (typeof k !== 'string' || !k) return null;
  const dev = findRow('기기', '열쇠', k);
  if (!dev) return null;
  const fam = findRow('가족', 'id', dev.obj['가족id']);
  if (!fam) return null;
  const m = memberFromRow(fam.obj);
  return m.removed ? null : m;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (e) {
    return { ok: false, err: 'busy' };
  }
  try {
    const out = fn();
    SpreadsheetApp.flush(); // 잠금을 풀기 전에 시트에 다 씀
    return out;
  } finally {
    lock.releaseLock();
  }
}

function addDevice_(memberId) {
  const k = newKey();
  upsert('기기', { 열쇠: k, 가족id: memberId, 만든시각: nowMs() }, '열쇠');
  return k;
}

function memberById_(id) {
  const f = findRow('가족', 'id', id);
  return f ? memberFromRow(f.obj) : null;
}

function authConfig() {
  const props = PropertiesService.getScriptProperties();
  fillAddress_();
  const rn = readAll('설정').filter(function (r) { return r['이름'] === '기록이름'; })[0];
  return {
    ok: true, kakaoKey: kakaoRestKey_(), hasAdmin: readAll('가족').length > 0,
    recordName: rn && rn['값'] !== undefined ? String(rn['값']) : '',
    authorizeUrl: props.getProperty('KAKAO_AUTH_URL') || AUTHORIZE_URL,
    // 앱의 "서버 업데이트"가 쓰는 값: 이 스크립트의 id와 코드 버전(빌드가 맨 위에 SERVER_VERSION을 넣는다)
    scriptId: ScriptApp.getScriptId(),
    serverVersion: typeof SERVER_VERSION !== 'undefined' ? SERVER_VERSION : '',
    google: true, // 구글 로그인(login.google)을 아는 서버
  };
}

function setupFamily(body) {
  const u = kakaoUser(body.code, body.redirect);
  return withLock_(function () {
    if (readAll('가족').length > 0) return { ok: false, err: 'already_setup' };
    if (!u) return { ok: false, err: 'kakao' };
    const id = 'kakao:' + u.id;
    upsert('가족', { id: id, 로그인종류: '카카오', 이름: u.nickname, 권한: '관리자', 시리열쇠: null, 참여시각: nowMs(), 내보냄: false });
    upsert('설정', { 이름: '기록이름', 값: String(body.recordName || '') }, '이름');
    return { ok: true, k: addDevice_(id), me: memberById_(id) };
  });
}

function login(body) {
  const u = kakaoUser(body.code, body.redirect);
  if (!u) return { ok: false, err: 'kakao' };
  return withLock_(function () {
    const id = 'kakao:' + u.id;
    const cur = memberById_(id);
    if (cur && !cur.removed) return { ok: true, k: addDevice_(id), me: cur };
    if (!body.invite) return { ok: false, err: 'not_member' };
    const inv = findRow('초대', '코드', body.invite);
    if (!inv) return { ok: false, err: 'bad_invite' };
    const now = nowMs();
    if (typeof inv.obj['만료'] !== 'number' || now > inv.obj['만료']) return { ok: false, err: 'invite_expired' };
    if (ROLES.indexOf(inv.obj['권한']) < 0) return { ok: false, err: 'bad_invite' };
    upsert('가족', { id: id, 로그인종류: '카카오', 이름: u.nickname, 권한: inv.obj['권한'], 시리열쇠: null, 참여시각: now, 내보냄: false });
    const used = String(inv.obj['사용한사람'] || '').split(',').filter(Boolean);
    if (used.indexOf(u.nickname) < 0) used.push(u.nickname);
    upsert('초대', { 코드: inv.obj['코드'], 사용한사람: used.join(',') }, '코드');
    return { ok: true, k: addDevice_(id), me: memberById_(id) };
  });
}

function inviteCreate(member, body) {
  if (ROLES.indexOf(body.role) < 0) return { ok: false, err: 'bad_role' };
  return withLock_(function () {
    const code = newInviteCode_();
    const expires = nowMs() + INVITE_MS;
    upsert('초대', { 코드: code, 권한: body.role, 만료: expires, 사용한사람: '' }, '코드');
    return { ok: true, code: code, expires: expires };
  });
}

function activeAdmins_() {
  return readAll('가족').map(memberFromRow).filter(function (m) { return m.role === '관리자' && !m.removed; });
}

function familyUpdate(member, body) {
  if (body.role !== undefined && ROLES.indexOf(body.role) < 0) return { ok: false, err: 'bad_role' };
  return withLock_(function () {
    const target = memberById_(body.id);
    if (!target) return { ok: false, err: 'not_found' };
    const demote = body.role !== undefined && body.role !== '관리자';
    const remove = body.removed === true;
    // 기록을 만든 사람(가장 먼저 참여한 관리자)은 늘 관리: 권한을 낮추거나 내보낼 수 없음
    const first = firstAdmin_();
    if ((demote || remove) && first && first.id === target.id) return { ok: false, err: 'owner' };
    if ((demote || remove) && target.role === '관리자' && !target.removed) {
      const others = activeAdmins_().filter(function (m) { return m.id !== target.id; });
      if (others.length === 0) return { ok: false, err: 'last_admin' };
    }
    const patch = { id: target.id };
    if (body.role !== undefined) patch['권한'] = body.role;
    if (body.removed !== undefined) patch['내보냄'] = body.removed === true;
    if (remove) {
      groupsDrop_(target.id); // 다시 초대되면 "그룹 없음"부터
      patch['시리열쇠'] = null;
      readAll('기기').forEach(function (d) {
        if (String(d['가족id']) === target.id) upsert('기기', { 열쇠: d['열쇠'], 가족id: null }, '열쇠');
      });
      // 내보낸 사람이 아직 살아 있는 옛 초대 링크로 다시 들어오지 못하게, 살아 있는 초대를 모두 끝낸다.
      // (다른 사람에게 보낸 링크도 같이 끝나므로 필요하면 새 링크를 만든다.)
      const now = nowMs();
      readAll('초대').forEach(function (inv) {
        if (typeof inv['만료'] === 'number' && inv['만료'] >= now) upsert('초대', { 코드: inv['코드'], 만료: now - 1 }, '코드');
      });
    }
    upsert('가족', patch, 'id');
    return { ok: true, member: memberById_(target.id) };
  });
}

function siriKeyNew(member) {
  return withLock_(function () {
    const k = newKey();
    upsert('가족', { id: member.id, 시리열쇠: k }, 'id');
    return { ok: true, siriKey: k };
  });
}

// 내 이름 바꾸기: 본인만. 옛 기록의 by(글자)는 건드리지 않는다.
function meRename(member, body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 20) return { ok: false, err: 'bad_name' };
  return withLock_(function () {
    upsert('가족', { id: member.id, 이름: name }, 'id');
    PropertiesService.getScriptProperties().setProperty('named:' + member.id, '1');
    return { ok: true, me: memberById_(member.id) };
  });
}

const SETTING_KEYS = { recordName: '기록이름', nightStart: '밤잠시작', nightEnd: '밤잠끝', address: '주소', autoSleep: '수유뒤수면' };

function settingsSave(member, body) {
  const s = body.settings;
  if (!s || typeof s !== 'object') return { ok: false, err: 'bad_request' };
  if (s.recordName !== undefined && (typeof s.recordName !== 'string' || s.recordName.length > 30)) {
    return { ok: false, err: 'bad_request' };
  }
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if ((s.nightStart !== undefined && !hhmm.test(s.nightStart)) || (s.nightEnd !== undefined && !hhmm.test(s.nightEnd))) {
    return { ok: false, err: 'bad_request' };
  }
  if (s.buttons !== undefined && !Array.isArray(s.buttons)) return { ok: false, err: 'bad_request' };
  if (s.autoSleep !== undefined && typeof s.autoSleep !== 'boolean') return { ok: false, err: 'bad_request' };
  if (s.address !== undefined && (typeof s.address !== 'string' || !EXEC_RE.test(s.address))) return { ok: false, err: 'bad_request' };
  const group = s.group === undefined ? null : groupOf_(s.group);
  const reminder = s.reminder === undefined ? null : reminderOf_(s.reminder);
  if ((s.group !== undefined && !group) || (s.reminder !== undefined && !reminder)) return { ok: false, err: 'bad_request' };
  return withLock_(function () {
    let groups = null, reminders = null;
    if (group && !(groups = groupsPut_(group))) return { ok: false, err: 'bad_request' };
    if (reminder && !(reminders = remindersPut_(reminder))) return { ok: false, err: 'bad_request' };
    let buttons = null;
    if (s.buttons !== undefined) { // 저장된 것과 합친 뒤 검사(잠금 안에서 읽어야 두 관리자가 겹쳐도 안전)
      buttons = buttonsValid_(buttonsMerge_(s.buttons, savedButtons_()));
      if (!buttons) return { ok: false, err: 'bad_request' };
    }
    Object.keys(SETTING_KEYS).forEach(function (k) {
      if (s[k] !== undefined) upsert('설정', { 이름: SETTING_KEYS[k], 값: String(s[k]) }, '이름');
    });
    if (buttons) upsert('설정', { 이름: '버튼', 값: JSON.stringify(buttons) }, '이름');
    if (groups) upsert('설정', { 이름: '가족그룹', 값: JSON.stringify(groups) }, '이름');
    if (reminders) upsert('설정', { 이름: '할일알림', 값: JSON.stringify(reminders) }, '이름');
    return { ok: true, settings: settingsFromRows(readAll('설정')) };
  });
}

// 초대 미리보기: 열쇠 없이 기록 이름과 숨기지 않은 아기 이름만 돌려준다(열쇠·가족 정보 없음).
function invitePeek(body) {
  const inv = body.invite ? findRow('초대', '코드', String(body.invite)) : null;
  if (!inv) return { ok: false, err: 'bad_invite' };
  if (typeof inv.obj['만료'] !== 'number' || nowMs() > inv.obj['만료']) return { ok: false, err: 'invite_expired' };
  const rn = readAll('설정').filter(function (r) { return r['이름'] === '기록이름'; })[0];
  const babies = readAll('아기').map(babyFromRow).filter(function (x) { return !x.hidden; })
    .sort(function (a, b) { return a.order - b.order; })
    .map(function (x) { return x.name; });
  return { ok: true, recordName: rn && rn['값'] !== undefined ? String(rn['값']) : '', babies: babies };
}

// 연결 코드: 홈 화면 앱으로 로그인이 돌아오지 못할 때. 6자리, 5분, 한 번만. 같은 가족에게 새 기기 열쇠를 준다.
const CONNECT_SEC = 300;
const CONNECT_TRIES = 10;
const CONNECT_WINDOW_MS = 10 * 60 * 1000;

function connectCreate(member) {
  const cache = CacheService.getScriptCache();
  let code;
  do {
    const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    code = '';
    for (let i = 0; i < 6; i++) code += String(parseInt(hex.substr(i * 2, 2), 16) % 10);
  } while (cache.get('cc:' + code));
  cache.put('cc:' + code, member.id, CONNECT_SEC);
  return { ok: true, code: code };
}

function connectUse(body) {
  return withLock_(function () {
    const cache = CacheService.getScriptCache();
    const now = nowMs();
    let bad = { n: 0, t0: now };
    const raw = cache.get('cc:bad');
    if (raw) {
      try { bad = JSON.parse(raw); } catch (e) { bad = { n: 0, t0: now }; }
      if (now - bad.t0 >= CONNECT_WINDOW_MS) bad = { n: 0, t0: now };
    }
    if (bad.n >= CONNECT_TRIES) return { ok: false, err: 'busy' };
    const code = String(body.code || '');
    const id = /^\d{6}$/.test(code) ? cache.get('cc:' + code) : null;
    const m = id ? memberById_(id) : null;
    if (!m || m.removed) {
      bad.n += 1;
      cache.put('cc:bad', JSON.stringify(bad), CONNECT_WINDOW_MS / 1000);
      return { ok: false, err: 'bad_code' };
    }
    cache.remove('cc:' + code);
    return { ok: true, k: addDevice_(m.id), me: m };
  });
}

// ---- 구글 로그인(기록 주인 · 구글로 초대받은 가족) ----
// 주인 확인: 이 스크립트가 붙은 시트의 주인 이메일과 구글 계정 이메일이 같으면 주인(관리자).
// 토큰은 구글에 사용자 정보를 묻는 데만 쓰고 저장하지 않는다. 이메일도 시트에 적지 않는다(비교만).
const GOOGLE_USERINFO = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GLINK = 'glink:'; // 스크립트 속성 glink:{구글 sub} = 가족 id (주인의 예전 카카오 줄에 구글 계정을 이음)

// 구글에 물어 {sub, email, name}을 얻는다. 실패하면 null.
function googleUser_(accessToken) {
  try {
    if (typeof accessToken !== 'string' || !/^[\w.\-~+/=]{8,4096}$/.test(accessToken)) return null;
    const r = UrlFetchApp.fetch(GOOGLE_USERINFO, { method: 'get', headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return null;
    const u = JSON.parse(r.getContentText());
    if (!u || !u.sub) return null;
    return { sub: String(u.sub), email: u.email && u.email_verified !== false ? String(u.email).toLowerCase() : '', name: String(u.name || u.given_name || '') };
  } catch (e) {
    return null;
  }
}

// 기록 주인(시트 주인)의 이메일. 못 알면 ''.
function ownerEmail_() {
  try {
    const owner = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getOwner();
    const e = owner && owner.getEmail();
    if (e) return String(e).toLowerCase();
  } catch (err) { /* 아래로 */ }
  try { return String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (err) { return ''; }
}

// 가장 먼저 참여한 관리자(내보내지 않은)
function firstAdmin_() {
  return activeAdmins_().sort(function (a, b) { return (a.joined || 0) - (b.joined || 0); })[0] || null;
}

// login.google {accessToken, invite?, recordName?}
//  1) 이 구글 계정으로 만든 가족(google:sub) → 로그인  2) 이어 둔 가족(glink) → 로그인
//  3) 시트 주인 → 첫 관리자에 이음(없으면 관리자로 새 기록 시작)  4) 살아 있는 초대 → 그 권한으로 참여  5) 그 밖은 not_member
function loginGoogle(body) {
  const u = googleUser_(body.accessToken);
  if (!u) return { ok: false, err: 'google' };
  return withLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const id = 'google:' + u.sub;
    const cur = memberById_(id);
    if (cur && !cur.removed) return { ok: true, k: addDevice_(id), me: cur };
    const linked = props.getProperty(GLINK + u.sub);
    const lm = linked ? memberById_(linked) : null;
    if (lm && !lm.removed) {
      if (lm.kind !== '구글') upsert('가족', { id: lm.id, 로그인종류: '구글' }); // 이제 구글로 씀: 가족 목록에 구글로 표시
      return { ok: true, k: addDevice_(lm.id), me: memberById_(lm.id) };
    }
    const owner = ownerEmail_();
    if (owner && u.email && owner === u.email) {
      const admin = firstAdmin_();
      if (admin) { props.setProperty(GLINK + u.sub, admin.id); upsert('가족', { id: admin.id, 로그인종류: '구글' }); return { ok: true, k: addDevice_(admin.id), me: memberById_(admin.id) }; }
      if (readAll('가족').length === 0) {
        upsert('가족', { id: id, 로그인종류: '구글', 이름: u.name || '관리자', 권한: '관리자', 시리열쇠: null, 참여시각: nowMs(), 내보냄: false });
        if (body.recordName !== undefined) upsert('설정', { 이름: '기록이름', 값: String(body.recordName || '').slice(0, 30) }, '이름');
        return { ok: true, k: addDevice_(id), me: memberById_(id), created: true };
      }
    }
    if (!body.invite) return { ok: false, err: 'not_member' };
    const inv = findRow('초대', '코드', body.invite);
    if (!inv) return { ok: false, err: 'bad_invite' };
    const now = nowMs();
    if (typeof inv.obj['만료'] !== 'number' || now > inv.obj['만료']) return { ok: false, err: 'invite_expired' };
    if (ROLES.indexOf(inv.obj['권한']) < 0) return { ok: false, err: 'bad_invite' };
    const name = u.name || '가족';
    upsert('가족', { id: id, 로그인종류: '구글', 이름: name, 권한: inv.obj['권한'], 시리열쇠: null, 참여시각: now, 내보냄: false });
    const used = String(inv.obj['사용한사람'] || '').split(',').filter(Boolean);
    if (used.indexOf(name) < 0) used.push(name);
    upsert('초대', { 코드: inv.obj['코드'], 사용한사람: used.join(',') }, '코드');
    return { ok: true, k: addDevice_(id), me: memberById_(id) };
  });
}

// 기록 서버 주소(설정 탭 '주소'): 새 기기에서 구글로 시트를 찾았을 때 어느 서버인지 알려 준다. 비어 있으면 채움.
const EXEC_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;
function fillAddress_() {
  let url = '';
  try { url = String(ScriptApp.getService().getUrl() || ''); } catch (e) { return; }
  if (!EXEC_RE.test(url)) return;
  const row = readAll('설정').filter(function (r) { return r['이름'] === '주소'; })[0];
  if (row && row['값']) return;
  withLock_(function () { upsert('설정', { 이름: '주소', 값: url }, '이름'); return { ok: true }; });
}

// ---- reminders.gs ----
// 가족 그룹과 할 일 알림. 둘 다 설정 탭에 JSON 한 칸으로 저장하고, 하나씩 더하고 고치고 지움(두 관리자가 겹쳐도 서로 지우지 않게).
// 가족그룹 = [{id,name,members:[가족id]}] : 한 사람은 한 그룹에만. 권한과는 상관없는 정리용.
// 할일알림 = [{id,text,time:'HH:mm',babies:[아기id],on,since}] : since(ms) 뒤에 오는 시각부터 알림.
// 할일완료 = {'yyyy-MM-dd': {알림id: ['아기id/할 일']}} : 가족 휴대폰끼리 같은 체크. 최근 3일만 둠.

const MAX_GROUPS = 12, MAX_REMINDERS = 30, DONE_DAYS = 3;
const SHORT_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function jsonOf_(v, fallback) {
  try {
    const x = JSON.parse(String(v === undefined || v === null || v === '' ? 'null' : v));
    return x && Array.isArray(x) === Array.isArray(fallback) && typeof x === 'object' ? x : fallback;
  } catch (e) {
    return fallback;
  }
}
function groupsParse_(v) { return jsonOf_(v, []); }
function remindersParse_(v) { return jsonOf_(v, []); }
function doneParse_(v) { return jsonOf_(v, {}); }

function settingValue_(name) {
  const row = readAll('설정').filter(function (r) { return r['이름'] === name; })[0];
  return row ? row['값'] : null;
}

function idsOf_(list) {
  if (!Array.isArray(list) || list.length > 60) return null;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (typeof list[i] !== 'string' || !list[i] || list[i].length > 100) return null;
    if (out.indexOf(list[i]) < 0) out.push(list[i]);
  }
  return out;
}

// 받은 그룹 하나 검사: {id, removed:true} 또는 {id, name, members}
function groupOf_(g) {
  if (!g || typeof g !== 'object' || !SHORT_ID_RE.test(String(g.id || ''))) return null;
  if (g.removed === true) return { id: g.id, removed: true };
  const name = typeof g.name === 'string' ? g.name.trim() : '';
  const members = idsOf_(g.members);
  if (!name || Array.from(name).length > 10 || !members) return null;
  return { id: g.id, name: name, members: members };
}

function groupsPut_(g) {
  const list = groupsParse_(settingValue_('가족그룹'));
  if (g.removed) return list.filter(function (x) { return x.id !== g.id; });
  if (list.some(function (x) { return x.id !== g.id && x.name === g.name; })) return null; // 같은 이름
  const out = list.map(function (x) {
    if (x.id === g.id) return g;
    return { id: x.id, name: x.name, members: (x.members || []).filter(function (m) { return g.members.indexOf(m) < 0; }) };
  });
  if (!out.some(function (x) { return x.id === g.id; })) out.push(g);
  return out.length > MAX_GROUPS ? null : out;
}

function groupsDrop_(memberId) {
  const list = groupsParse_(settingValue_('가족그룹'));
  if (!list.some(function (g) { return (g.members || []).indexOf(memberId) >= 0; })) return;
  upsert('설정', { 이름: '가족그룹', 값: JSON.stringify(list.map(function (g) {
    return { id: g.id, name: g.name, members: (g.members || []).filter(function (m) { return m !== memberId; }) };
  })) }, '이름');
}

// 받은 알림 하나 검사: {id, removed:true} 또는 {id, text, time, babies, on}
function reminderOf_(r) {
  if (!r || typeof r !== 'object' || !SHORT_ID_RE.test(String(r.id || ''))) return null;
  if (r.removed === true) return { id: r.id, removed: true };
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  const babies = idsOf_(r.babies);
  if (!text || Array.from(text).length > 40 || !babies || !babies.length) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) || typeof r.on !== 'boolean') return null;
  return { id: r.id, text: text, time: r.time, babies: babies, on: r.on };
}

function remindersPut_(r) {
  const list = remindersParse_(settingValue_('할일알림'));
  if (r.removed) return list.filter(function (x) { return x.id !== r.id; });
  const old = list.filter(function (x) { return x.id === r.id; })[0];
  // 새로 만들거나, 고치거나, 다시 켜면 그때부터(이미 지난 시각이 바로 뜨지 않게)
  const same = old && old.on && r.on && old.time === r.time && old.text === r.text && String(old.babies) === String(r.babies);
  r.since = same ? old.since : nowMs();
  const out = old ? list.map(function (x) { return x.id === r.id ? r : x; }) : list.concat([r]);
  return out.length > MAX_REMINDERS ? null : out;
}

// 팝업의 체크: {day:'yyyy-MM-dd', id, keys:['아기id/할 일'], on}. 기록 권한이면 됨
function reminderCheck(body) {
  const keys = idsOf_(body.keys);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) || !SHORT_ID_RE.test(String(body.id || '')) || !keys || !keys.length || typeof body.on !== 'boolean') {
    return { ok: false, err: 'bad_request' };
  }
  return withLock_(function () {
    const all = doneParse_(settingValue_('할일완료'));
    const day = all[body.day] || {};
    const cur = (day[body.id] || []).filter(function (k) { return keys.indexOf(k) < 0; });
    day[body.id] = body.on ? cur.concat(keys) : cur;
    all[body.day] = day;
    const out = {};
    Object.keys(all).sort().slice(-DONE_DAYS).forEach(function (d) { out[d] = all[d]; });
    upsert('설정', { 이름: '할일완료', 값: JSON.stringify(out) }, '이름');
    return { ok: true, settings: settingsFromRows(readAll('설정')) };
  });
}

// ---- babies.gs ----
// 아기 저장 · 사진(드라이브) · 사진 읽기.

const BABY_COLORS = ['#3366E6', '#E86A32', '#1F9D6B', '#C2458A', '#8A6A3D'];
const PHOTO_FOLDER = '아기 기록 사진';
const PHOTO_MAX_BYTES = 300 * 1024;

function newBabyId_() {
  return 'b' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

function photoFolder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
}

// base64(또는 data: 주소)를 바이트로. 너무 크거나 깨졌으면 {err}.
function decodePhoto_(photo) {
  const b64 = String(photo).replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (b64.length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4) return { err: 'photo_too_big' };
  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { err: 'bad_photo' };
  }
  if (!bytes || bytes.length === 0) return { err: 'bad_photo' };
  if (bytes.length > PHOTO_MAX_BYTES) return { err: 'photo_too_big' };
  return { bytes: bytes };
}

// 새 파일을 만든 뒤 같은 이름의 이전 파일을 휴지통으로: 아기당 살아 있는 파일은 하나.
function storePhoto_(babyId, bytes) {
  const folder = photoFolder_();
  const name = babyId + '.jpg';
  const file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
  const it = folder.getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (f.getId() !== file.getId()) f.setTrashed(true);
  }
  return file.getId();
}

function validBaby_(b, old) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 20) return { err: 'bad_name' };
  if (b.sex !== '남아' && b.sex !== '여아') return { err: 'bad_sex' };
  if (typeof b.birth !== 'number' || !isFinite(b.birth)) return { err: 'bad_birth' };
  if (BABY_COLORS.indexOf(b.color) < 0) return { err: 'bad_color' };
  const order = typeof b.order === 'number' && isFinite(b.order) ? b.order : (old ? old.order : readAll('아기').length);
  const hidden = typeof b.hidden === 'boolean' ? b.hidden : (old ? old.hidden : false);
  return { name: name, sex: b.sex, birth: b.birth, color: b.color, order: order, hidden: hidden };
}

// 아기 저장(새로 만들기·고치기). {ok, baby} 또는 {ok:false, err}.
function saveBaby(member, baby, photoB64) {
  if (!baby || typeof baby !== 'object') return { ok: false, err: 'bad_request' };
  const hasPhoto = photoB64 !== undefined && photoB64 !== null && photoB64 !== '';
  let decoded = null;
  if (hasPhoto) {
    decoded = decodePhoto_(photoB64);
    if (decoded.err) return { ok: false, err: decoded.err };
  }
  return withLock_(function () {
    let old = null;
    if (baby.id !== undefined && baby.id !== null && baby.id !== '') {
      const f = findRow('아기', 'id', baby.id);
      if (!f) return { ok: false, err: 'not_found' };
      old = babyFromRow(f.obj);
    }
    const v = validBaby_(baby, old);
    if (v.err) return { ok: false, err: v.err };
    const id = old ? old.id : newBabyId_();
    const row = { id: id, 이름: v.name, 성별: v.sex, 태어난날: v.birth, 색: v.color, 순서: v.order, 숨김: v.hidden };
    if (decoded) row['사진파일id'] = storePhoto_(id, decoded.bytes);
    upsert('아기', row, 'id');
    return { ok: true, baby: babyFromRow(findRow('아기', 'id', id).obj) };
  });
}

// 아기에게 연결된 사진 파일만 읽는다(다른 드라이브 파일은 not_found).
function photo(photoId) {
  if (typeof photoId !== 'string' || !photoId) return { ok: false, err: 'not_found' };
  const linked = readAll('아기').some(function (r) { return String(r['사진파일id']) === photoId; });
  if (!linked) return { ok: false, err: 'not_found' };
  try {
    const file = DriveApp.getFileById(photoId);
    if (file.isTrashed()) return { ok: false, err: 'not_found' };
    return { ok: true, data: Utilities.base64Encode(file.getBlob().getBytes()) };
  } catch (e) {
    return { ok: false, err: 'not_found' };
  }
}

// ---- siri.gs ----
// 시리 단축어: {siri:<열쇠>, say:"하준 수면"} → 한 줄 글자 대답.

const SIRI_ITEMS = ['분유', '모유', '수면', '소변', '대변'];
const SIRI_ONCE = ['소변', '대변'];
const SIRI_TOGETHER = 15 * 60000; // 이 안에 적은 소변·대변은 기저귀 한 번

function stripSpace_(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[\s.,!?~。·]/g, ''); // 말로 받아 적은 글의 마침표·쉼표도 뺌
}

const SIRI_ML_MAX = 300; // 앱의 양 고르기와 같음

// 말로 한 양: "70", "70ml", "70미리", "칠십", "백이십 밀리" → 숫자. 양이 아니면 null, 1~300 밖이면 0.
function siriMl_(s) {
  const t = s.replace(/(ml|cc|미리|밀리|미리리터|밀리리터|엠엘|씨씨|시시)$/i, '');
  let n = null;
  if (/^\d+$/.test(t)) n = Number(t);
  else if (t) {
    const m = t.match(/^(?:([일이삼사오육칠팔구]?)(백))?(?:([일이삼사오육칠팔구]?)(십))?([일이삼사오육칠팔구]?)$/);
    if (m) {
      const d = function (c) { return c ? '일이삼사오육칠팔구'.indexOf(c) + 1 : 0; };
      n = (m[2] ? (d(m[1]) || 1) * 100 : 0) + (m[4] ? (d(m[3]) || 1) * 10 : 0) + d(m[5]);
    }
  }
  if (n === null) return null;
  return n >= 1 && n <= SIRI_ML_MAX ? n : 0;
}

// "분유70" · "70분유" → 양. 분유 말이 아니거나 뒤가 양이 아니면 null
function siriFeedMl_(rest) {
  if (rest.indexOf('분유') === 0) return siriMl_(rest.slice(2));
  if (rest.slice(-2) === '분유') return siriMl_(rest.slice(0, -2));
  return null;
}

// 설정에서 더한 버튼 중 시리로 되는 것: 켜진 시간·한 번 버튼. {이름: 종류}
function siriCustom_(buttons) {
  const m = {};
  (buttons || []).forEach(function (b) {
    if (!b.base && b.on && (b.kind === 'time' || b.kind === 'once')) m[stripSpace_(b.name)] = b.kind;
  });
  return m;
}

// 말에서 아기와 항목을 찾는다. 모르면 null. 이름이 서로 앞부분이면 긴 이름이 이긴다.
// 새 시간 버튼은 뒤에 "시작"·"종료"를 붙여도 됨(verb). buttons: 설정의 버튼 목록(없으면 기본만).
function parseSay(say, babies, buttons) {
  const text = stripSpace_(say);
  const custom = siriCustom_(buttons);
  let best = null;
  (babies || []).forEach(function (b) {
    if (b.hidden) return;
    const full = stripSpace_(b.name);
    // 성 빼고 불러도 됨: "김시영" → "시영"(세 글자 한글 이름)
    const names = [full].concat(/^[가-힣]{3}$/.test(full) ? [full.slice(1)] : []);
    const name = names.filter(function (n) { return n && text.indexOf(n) === 0; })[0];
    if (!name) return;
    const rest = text.slice(name.length);
    let item = null, verb = null, ml = null;
    if (SIRI_ITEMS.indexOf(rest) >= 0 || custom[rest]) item = rest;
    else {
      const v = rest.slice(-2), it = rest.slice(0, -2);
      if ((v === '시작' || v === '종료') && custom[it] === 'time') { item = it; verb = v; }
      else if ((ml = siriFeedMl_(rest)) !== null) item = '분유';
    }
    if (!item) return;
    if (!best || name.length > best.len) best = { baby: b, item: item, ml: ml, verb: verb, kind: custom[item] || null, len: name.length };
  });
  return best;
}

function memberBySiriKey_(key) {
  if (typeof key !== 'string' || !key) return null;
  const f = findRow('가족', '시리열쇠', key);
  if (!f) return null;
  const m = memberFromRow(f.obj);
  return m.removed ? null : m;
}

function lastFormulaMl_(babyId) {
  const list = allRecs_().filter(function (r) {
    return !r.deleted && r.babyId === babyId && r.item === '분유' && typeof r.ml === 'number' && r.ml > 0;
  }).sort(function (a, b) { return b.start - a.start; });
  return list.length ? list[0].ml : null;
}

// 시리로만 적는 분유의 시작: 지난번 분유가 걸린 만큼(3분–1시간) 앞. 그 사이 끝난 수유·수면이 있으면 그 끝부터. 지난번이 없으면 지금
function formulaStart_(babyId, now) {
  const recs = allRecs_().filter(function (r) { return !r.deleted && r.babyId === babyId && typeof r.end === 'number' && r.end <= now; });
  const last = recs.filter(function (r) { return r.item === '분유' && r.end - r.start >= 3 * 60000 && r.end - r.start <= 60 * 60000; })
    .sort(function (a, b) { return b.start - a.start; })[0];
  if (!last) return now;
  return recs.filter(function (r) { return r.item === '수면' || FEED_ITEMS_.indexOf(r.item) >= 0; })
    .reduce(function (t, r) { return Math.max(t, r.end); }, now - (last.end - last.start));
}

// 잠금 안에서 부른다. member는 시리 열쇠로 찾은 가족.
// "수유 뒤 수면"이 켜져 있으면 자던 수면을 끝내고 지금부터 새 수면을 시작. 대답에 붙일 글을 돌려준다.
function siriSleepAfterFeed_(babyId, by, now, from) {
  if (!autoSleepSetting_()) return '';
  // 자던 수면은 수유를 시작한 때(from)에 끝냄. 수유 중에 켜 둔 수면이면 시작만 지금으로 옮김
  const start = from === undefined ? now : from;
  let kept = false;
  allRecs_().filter(function (r) { return isOpen_(r, babyId, '수면'); }).forEach(function (r) {
    if (from !== undefined && r.start >= start) { r.start = now; kept = true; } else r.end = Math.max(start, r.start);
    r.updated = now;
    saveRec_(r);
  });
  if (kept) return ', 수면 시작';
  saveRec_({
    id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: '수면', start: now, end: null,
    ml: null, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
  });
  return ', 수면 시작';
}

// "삭제해 줘" · "방금 거 취소" · "시영 분유 지워 줘" → {baby, item}(말하지 않은 것은 null). 지우라는 말이 아니면 null, 모르는 이름·항목이 섞였으면 {bad:true}
function siriUndoSay_(say, babies, buttons) {
  const m = stripSpace_(say).match(/^(.*?)(?:취소|삭제|지워|지우기|지울래|없애|되돌려|되돌리기)(?:해|하기|할래)?(?:줘|줘요|주세요|요)?$/);
  if (!m) return null;
  const custom = siriCustom_(buttons);
  let t = m[1].replace(/^(?:방금|마지막|아까)(?:에)?/, '');
  const cut = function (s) { return s.replace(/(?:기록)?(?:한거|한것|거|것|꺼|건|기록)?(?:을|를)?$/, ''); };
  let baby = null, len = 0;
  (babies || []).forEach(function (b) {
    if (b.hidden) return;
    const full = stripSpace_(b.name);
    [full].concat(/^[가-힣]{3}$/.test(full) ? [full.slice(1)] : []).forEach(function (n) {
      if (n && n.length > len && t.indexOf(n) === 0) { baby = b; len = n.length; }
    });
  });
  t = t.slice(len);
  const recent = function (s) { return s.replace(/^(?:방금|마지막|아까)(?:에)?/, ''); };
  const itemOf = function (s) {
    if (SIRI_ITEMS.indexOf(s) >= 0 || custom[s]) return s;
    return siriFeedMl_(s) !== null ? '분유' : null;
  };
  // "시영 분유", "시영이 분유", "시영 방금 분유 기록을" 모두 되게: 덧붙은 말을 뗀 것까지 차례로 맞춰 봄
  const tries = [t, recent(t)].concat(baby && t.charAt(0) === '이' ? [t.slice(1), recent(t.slice(1))] : []);
  const all = tries.concat(tries.map(cut));
  const item = all.map(itemOf).filter(Boolean)[0] || null;
  if (!item && all.indexOf('') < 0) return { bad: true };
  return { baby: baby, item: item };
}

const SIRI_UNDO_MS = 60 * 60 * 1000; // 한 시간 안의 것만
const SIRI_UNDO_KEEP = 5;
function siriLog_(member, list) {
  const props = PropertiesService.getScriptProperties(), key = 'siriundo:' + member.id;
  if (!list) { try { return JSON.parse(props.getProperty(key) || '[]'); } catch (e) { return []; } }
  try { props.setProperty(key, JSON.stringify(list)); } catch (e) { props.deleteProperty(key); }
  return list;
}

// 그 가족이 시리로 넣은 것 중 맞는 가장 최근 것을 말하기 전으로: 만든 기록은 지우고, 끝냈던 기록은 다시 진행 중으로.
// 그 뒤 앱에서 바뀌었으면 건드리지 않음.
function siriUndo_(member, want, now) {
  const log = siriLog_(member);
  let i = log.length - 1;
  while (i >= 0 && ((want.baby && log[i].babyId !== want.baby.id) || (want.item && log[i].item !== want.item))) i--;
  if (i < 0 || now - log[i].at > SIRI_UNDO_MS) return '지울 시리 기록 없음';
  const e = log[i], byId = {}, recs = allRecs_().filter(function (r) { return r.babyId === e.babyId; });
  recs.forEach(function (r) { byId[r.id] = r; });
  const ids = e.recs.map(function (x) { return x.id; });
  const reopen = e.recs.some(function (x) { return x.was && x.was.end === null; });
  const moved = e.recs.some(function (x) { return !byId[x.id] || byId[x.id].deleted || byId[x.id].updated !== x.upd; }) ||
    reopen && recs.some(function (r) { return !r.deleted && ids.indexOf(r.id) < 0 && r.start >= e.at && (r.item === '수면' || FEED_ITEMS_.indexOf(r.item) >= 0 || r.item === e.item); });
  if (moved) return e.name + ' ' + e.item + ', 앱에서 바뀐 기록. 앱에서 지우기';
  let on = '';
  e.recs.forEach(function (x) {
    const r = x.was || byId[x.id];
    if (!x.was) r.deleted = true;
    else if (r.end === null) on = r.item;
    // 앞서 시리로 바꾼 기록이면 그것도 이어서 무를 수 있게 바뀐 시각을 맞춤
    log.slice(0, i).forEach(function (o) { o.recs.forEach(function (y) { if (y.id === x.id && x.was && y.upd === x.was.updated) y.upd = now; }); });
    r.updated = now;
    saveRec_(r);
  });
  log.splice(i, 1);
  siriLog_(member, log);
  return e.name + ' ' + e.item + ' 취소' + (on ? ', ' + on + ' 다시 진행 중' : '');
}

// 한 마디를 처리하고, 바뀐 기록의 앞 모습을 적어 둠("삭제해 줘" 때 씀)
function siriReply(member, say, now) {
  const babies = readAll('아기').map(babyFromRow), buttons = savedButtons_();
  const hit = parseSay(say, babies, buttons);
  if (!hit) {
    const want = siriUndoSay_(say, babies, buttons);
    return want && !want.bad ? siriUndo_(member, want, now) : '이름이나 항목 확인 필요';
  }
  const mine = function () { return allRecs_().filter(function (r) { return r.babyId === hit.baby.id; }); };
  const was = {};
  mine().forEach(function (r) { was[r.id] = r; });
  const text = siriDo_(member, say, now, hit);
  const recs = mine().filter(function (r) { return !was[r.id] || JSON.stringify(was[r.id]) !== JSON.stringify(r); })
    .map(function (r) { return { id: r.id, was: was[r.id] || null, upd: r.updated }; });
  if (recs.length) siriLog_(member, siriLog_(member).concat([{ at: now, babyId: hit.baby.id, name: hit.baby.name, item: hit.item, recs: recs }]).slice(-SIRI_UNDO_KEEP));
  return text;
}

function siriDo_(member, say, now, hit) {
  const by = member.name + SIRI_TAG;
  const name = hit.baby.name, item = hit.item, babyId = hit.baby.id;
  if (hit.verb) { // 새 시간 버튼 "시작"·"종료": 이미 그 상태면 기록하지 않고 대답만
    const open = allRecs_().some(function (r) { return isOpen_(r, babyId, item); });
    if (hit.verb === '시작' && open) return name + ' ' + item + ' 이미 진행 중';
    if (hit.verb === '종료' && !open) return name + ' ' + item + ' 진행 중 아님';
  }
  if (SIRI_ONCE.indexOf(item) >= 0 || hit.kind === 'once') {
    const put = function (it) {
      saveRec_({
        id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: it, start: now, end: now,
        ml: null, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
      });
    };
    // 기저귀: 대변에는 소변도 함께. 15분 안에 적은 소변이 있으면 대변만, 함께 저장된 소변이 있으면 소변은 또 적지 않음
    const near = allRecs_().filter(function (r) { return !r.deleted && r.babyId === babyId && SIRI_ONCE.indexOf(r.item) >= 0 && Math.abs(now - r.start) <= SIRI_TOGETHER; });
    const pees = near.filter(function (r) { return r.item === '소변'; });
    if (item === '소변' && pees.some(function (p) { return near.some(function (r) { return r.item === '대변' && Math.abs(r.start - p.start) < 1000; }); })) return name + ' 소변 이미 저장됨';
    put(item);
    if (item === '대변' && !pees.length) { put('소변'); return name + ' 대변, 소변 저장'; }
    return name + ' ' + item + ' 저장';
  }
  if (item === '분유') {
    // 숫자의 점·쉼표는 위에서 빠지므로("70.5" → 705) 잘못 적지 않게 다시 묻게 함
    if (hit.ml === 0 || (hit.ml !== null && /\d[.,·]\d/.test(String(say)))) return '양 확인 필요';
    const ml = hit.ml === null ? lastFormulaMl_(babyId) : hit.ml;
    if (ml === null) return '양도 함께 말하기';
    // 앱에서 시작해 둔 분유가 있으면 새로 적지 않고 그것을 끝냄
    const open = allRecs_().filter(function (r) { return isOpen_(r, babyId, item); })[0];
    let from = open ? open.start : now;
    if (open) {
      open.end = Math.max(now, open.start);
      open.ml = ml;
      open.updated = now;
      saveRec_(open);
    } else {
      // 다른 수유가 진행 중이면 지금 끝내고, 아니면 먹인 시간만큼 앞에서 시작한 것으로
      const other = allRecs_().filter(function (r) { return r.item === '모유' && isOpen_(r, babyId, r.item); });
      other.forEach(function (r) { r.end = Math.max(now, r.start); r.updated = now; saveRec_(r); });
      if (!other.length) from = formulaStart_(babyId, now);
      saveRec_({
        id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: item, start: from, end: now,
        ml: ml, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
      });
    }
    return name + ' 분유 ' + ml + 'ml 저장' + siriSleepAfterFeed_(babyId, by, now, from);
  }
  // 분유가 진행 중이면 양을 알아야 끝낼 수 있음
  if ((item === '수면' || FEED_ITEMS_.indexOf(item) >= 0) && allRecs_().some(function (r) { return isOpen_(r, babyId, '분유'); })) return name + ' 분유 진행 중. 분유 양 먼저 말하기';
  const res = opToggle_({ id: member.id, name: by, role: member.role }, {
    t: 'toggle', babyId: babyId, item: item, at: now, newId: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10),
  }, now);
  if (!res.ok) return '저장 실패';
  if (res.rec.end === null) return name + ' ' + item + ' 시작';
  const done = name + ' ' + item + ' 종료, ' + durText_((res.rec.end - res.rec.start) / 60000);
  return done + (item === '모유' && res.rec.end === now ? siriSleepAfterFeed_(babyId, by, now) : '');
}

// doPost가 부르는 입구: 열쇠·권한을 보고, 잠금 안에서 처리하고, 글자만 돌려준다.
function siriHandle(body) {
  try {
    const ready = readyTabs_();
    if (!ready.ok) return '저장 실패';
    const member = memberBySiriKey_(body.siri);
    if (!member) return '열쇠 확인 필요';
    if (!requireRole(member, '기록')) return '권한 확인 필요';
    const out = withLock_(function () { return { ok: true, text: siriReply(member, body.say, nowMs()) }; });
    return out.ok ? out.text : '저장 실패';
  } catch (e) {
    return '저장 실패';
  }
}

// 주소로 온 시리: 말이 비면 기록하지 않음. 인터넷이 같은 요청을 다시 보내도 두 번 적지 않게 8초 동안 같은 말은 앞의 대답을 그대로.
function siriByUrl_(q) {
  let say = String(q.say || '');
  try { if (/%[0-9A-Fa-f]{2}/.test(say)) say = decodeURIComponent(say); } catch (e) { /* 그대로 */ }
  if (!stripSpace_(say)) return '못 들음';
  let cache = null, k = '';
  try {
    cache = CacheService.getScriptCache();
    k = 'siri:' + q.siri + ':' + stripSpace_(say).slice(0, 60);
    const seen = cache.get(k);
    if (seen) return seen;
  } catch (e) { cache = null; }
  const text = siriHandle({ siri: q.siri, say: say });
  try { if (cache && text !== '저장 실패') cache.put(k, text, 8); } catch (e) { /* 대답은 그대로 */ }
  return text;
}

// ---- main.gs ----
// 웹 앱 진입점: 동작 이름으로 나누고, 열쇠로 가족을 찾아 권한을 확인한다.

const TABS_VERSION = '1';

function tabsReady_() {
  if (PropertiesService.getScriptProperties().getProperty('tabsVersion') !== TABS_VERSION) return false;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return Object.keys(TABS).every(function (t) { return !!ss.getSheetByName(t); });
}

// 탭이 없거나 버전이 다르면 잠금 안에서 만든다.
function readyTabs_() {
  if (tabsReady_()) return { ok: true };
  return withLock_(function () {
    if (!tabsReady_()) {
      ensureTabs();
      PropertiesService.getScriptProperties().setProperty('tabsVersion', TABS_VERSION);
    }
    return { ok: true };
  });
}

function respond_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

// 열쇠가 필요한 동작: 최소 권한
const ACTIONS = {
  pull: '보기',
  ops: '기록',
  photo: '보기',
  'baby.save': '기록',
  'siri.key': '기록',
  'settings.save': '관리자',
  'reminder.check': '기록',
  'family.update': '관리자',
  'invite.create': '관리자',
  'connect.create': '보기',
  'me.rename': '보기',
};

function route_(body) {
  const a = body.a;
  const open = a === 'config' || a === 'setup' || a === 'login' || a === 'login.google' || a === 'invite.peek' || a === 'connect.use';
  if (!open && !ACTIONS[a]) return { ok: false, err: 'bad_action' };
  const ready = readyTabs_();
  if (!ready.ok) return ready;
  if (a === 'config') return authConfig();
  if (a === 'setup') return setupFamily(body);
  if (a === 'login') return login(body);
  if (a === 'login.google') return loginGoogle(body);
  if (a === 'invite.peek') return invitePeek(body);
  if (a === 'connect.use') return connectUse(body);
  const member = memberByKey(body.k);
  if (!member) return { ok: false, err: 'bad_key' };
  if (!requireRole(member, ACTIONS[a])) return { ok: false, err: 'forbidden' };
  if (a === 'pull') return pull(member, body.since);
  if (a === 'ops') return applyOps(member, body.ops);
  if (a === 'photo') return photo(body.photoId);
  if (a === 'baby.save') return saveBaby(member, body.baby, body.photo);
  if (a === 'siri.key') return siriKeyNew(member);
  if (a === 'settings.save') return settingsSave(member, body);
  if (a === 'reminder.check') return reminderCheck(body);
  if (a === 'family.update') return familyUpdate(member, body);
  if (a === 'connect.create') return connectCreate(member);
  if (a === 'me.rename') return meRename(member, body);
  return inviteCreate(member, body);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return respond_({ ok: false, err: 'bad_request' });
  }
  if (!body || typeof body !== 'object') return respond_({ ok: false, err: 'bad_request' });
  if (body.siri !== undefined && body.a === undefined) return ContentService.createTextOutput(siriHandle(body));
  let result;
  try {
    result = route_(body);
    // 로그인 응답: 이 사람이 이름을 정해 둔 적 있으면 알려 줌(다른 기기에서 이름 창을 다시 띄우지 않게)
    if (result && result.ok && result.k && result.me && result.me.id) result.named = PropertiesService.getScriptProperties().getProperty('named:' + result.me.id) === '1';
  } catch (err) {
    result = { ok: false, err: 'server' };
  }
  return respond_(result);
}

// 주소를 인터넷 창에서 열었을 때(처음 한 번 주인이 "허용"한 뒤): 돌아가라는 작은 페이지
// 시리 단축어도 이 길로 옴: 주소 뒤 siri(열쇠)·say(말한 것). 대답은 글자만.
function doGet(e) {
  const q = (e && e.parameter) || {};
  if (q.siri) return ContentService.createTextOutput(siriByUrl_(q));
  const html = '<!DOCTYPE html><html lang="ko"><body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,sans-serif;'
    + 'background:#F4F5F7;color:#191B20;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center">'
    + '<div style="padding:24px"><div style="font-size:48px;line-height:1">✓</div>'
    + '<h1 style="font-size:24px;margin:16px 0 8px">토닥 연결 완료</h1>'
    + '<p style="font-size:17px;color:#5B606B;margin:0">이 창을 닫고 토닥으로 돌아가기</p></div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('토닥').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
