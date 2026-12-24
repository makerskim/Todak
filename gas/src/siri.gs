// 시리 단축어: {siri:<열쇠>, say:"하준 수면"} → 한 줄 글자 대답.

const SIRI_ITEMS = ['분유', '모유', '수면', '소변', '대변'];
const SIRI_ONCE = ['소변', '대변'];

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

// 잠금 안에서 부른다. member는 시리 열쇠로 찾은 가족.
// "수유 뒤 수면"이 켜져 있으면 자던 수면을 끝내고 지금부터 새 수면을 시작. 대답에 붙일 글을 돌려준다.
function siriSleepAfterFeed_(babyId, by, now) {
  if (!autoSleepSetting_()) return '';
  allRecs_().filter(function (r) { return isOpen_(r, babyId, '수면'); }).forEach(function (r) {
    r.end = Math.max(now, r.start);
    r.updated = now;
    saveRec_(r);
  });
  saveRec_({
    id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: '수면', start: now, end: null,
    ml: null, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
  });
  return ', 수면 시작';
}

function siriReply(member, say, now) {
  const hit = parseSay(say, readAll('아기').map(babyFromRow), savedButtons_());
  if (!hit) return '이름이나 항목 확인 필요';
  const by = member.name + SIRI_TAG;
  const name = hit.baby.name, item = hit.item, babyId = hit.baby.id;
  if (hit.verb) { // 새 시간 버튼 "시작"·"종료": 이미 그 상태면 기록하지 않고 대답만
    const open = allRecs_().some(function (r) { return isOpen_(r, babyId, item); });
    if (hit.verb === '시작' && open) return name + ' ' + item + ' 이미 진행 중';
    if (hit.verb === '종료' && !open) return name + ' ' + item + ' 진행 중 아님';
  }
  if (SIRI_ONCE.indexOf(item) >= 0 || hit.kind === 'once') {
    saveRec_({
      id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: item, start: now, end: now,
      ml: null, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
    });
    return name + ' ' + item + ' 저장';
  }
  if (item === '분유') {
    // 숫자의 점·쉼표는 위에서 빠지므로("70.5" → 705) 잘못 적지 않게 다시 묻게 함
    if (hit.ml === 0 || (hit.ml !== null && /\d[.,·]\d/.test(String(say)))) return '양 확인 필요';
    const ml = hit.ml === null ? lastFormulaMl_(babyId) : hit.ml;
    if (ml === null) return '양도 함께 말하기';
    // 앱에서 시작해 둔 분유가 있으면 새로 적지 않고 그것을 끝냄
    const open = allRecs_().filter(function (r) { return isOpen_(r, babyId, item); })[0];
    if (open) {
      open.end = Math.max(now, open.start);
      open.ml = ml;
      open.updated = now;
      saveRec_(open);
    } else saveRec_({
      id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: item, start: now, end: now,
      ml: ml, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
    });
    return name + ' 분유 ' + ml + 'ml 저장' + siriSleepAfterFeed_(babyId, by, now);
  }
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
