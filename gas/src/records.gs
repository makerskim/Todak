// 기록 처리: 시작/종료, 추가, 수정, 삭제, 받아오기. 호출하는 쪽(applyOps)이 스크립트 잠금을 잡는다.

const TIMED = ['분유', '모유', '수면'];
const AUTO_END = { '모유': '수면', '수면': '모유' };
const DUP_WINDOW_MS = 120000; // 같은 아기·항목을 다른 사람이 이 안에 이미 시작했으면 그대로 돌려준다
const OP_CACHE_SEC = 21600;   // 처리한 opId를 6시간 기억
const PULL_OVERLAP_MS = 5000; // 시트 시각 반올림 대비 겹침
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
    id: String(r['id']), name: r['이름'], role: String(r['권한'] === undefined || r['권한'] === null ? '' : r['권한']).trim(), joined: r['참여시각'], removed: isTrue_(r['내보냄']),
    hasSiriKey: r['시리열쇠'] !== undefined && r['시리열쇠'] !== null && String(r['시리열쇠']) !== '', // 열쇠 자체는 내보내지 않음
  };
}

function settingsFromRows(rows) {
  const m = {};
  rows.forEach(function (r) { m[r['이름']] = r['값']; });
  return {
    recordName: m['기록이름'] === undefined ? '' : m['기록이름'],
    nightStart: m['밤잠시작'], nightEnd: m['밤잠끝'], tz: m['시간대'], version: m['버전'],
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  };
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

function opToggle_(member, op, now) {
  const babyId = op.babyId, item = op.item, at = op.at;
  if (TIMED.indexOf(item) < 0) return { ok: false, err: 'bad_item' };
  if (!babyId || typeof at !== 'number' || !op.newId) return { ok: false, err: 'bad_op' };
  const dup = findRec_(op.newId);
  if (dup) return { ok: true, rec: dup, ended: [] };
  const recs = allRecs_();
  const open = recs.filter(function (r) { return isOpen_(r, babyId, item); })[0];
  if (open) {
    if (at <= open.start) return { ok: true, rec: open, ended: [] };
    if (at - open.start < DUP_WINDOW_MS && open.by !== member.name) return { ok: true, rec: open, ended: [] };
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
  const other = AUTO_END[item];
  if (other) {
    recs.filter(function (r) { return isOpen_(r, babyId, other); }).forEach(function (r) {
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
