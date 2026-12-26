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
