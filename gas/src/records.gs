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
