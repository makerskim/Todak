// 시리 단축어: {siri:<열쇠>, say:"하준 수면"} → 한 줄 글자 대답.

const SIRI_ITEMS = ['분유', '모유', '수면', '소변', '대변'];
const SIRI_ONCE = ['소변', '대변'];

function stripSpace_(s) {
  return String(s === undefined || s === null ? '' : s).replace(/\s/g, '');
}

// 말에서 아기와 항목을 찾는다. 모르면 null. 이름이 서로 앞부분이면 긴 이름이 이긴다.
function parseSay(say, babies) {
  const text = stripSpace_(say);
  let best = null;
  (babies || []).forEach(function (b) {
    if (b.hidden) return;
    const name = stripSpace_(b.name);
    if (!name || text.indexOf(name) !== 0) return;
    const item = text.slice(name.length);
    if (SIRI_ITEMS.indexOf(item) < 0) return;
    if (!best || name.length > stripSpace_(best.baby.name).length) best = { baby: b, item: item };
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
function siriReply(member, say, now) {
  const hit = parseSay(say, readAll('아기').map(babyFromRow));
  if (!hit) return '이름이나 항목 확인 필요';
  const by = member.name + '(시리)';
  const name = hit.baby.name, item = hit.item, babyId = hit.baby.id;
  if (SIRI_ONCE.indexOf(item) >= 0) {
    saveRec_({
      id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: item, start: now, end: now,
      ml: null, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
    });
    return name + ' ' + item + ' 저장';
  }
  if (item === '분유') {
    const ml = lastFormulaMl_(babyId);
    if (ml === null) return '앱에서 양 입력 필요';
    saveRec_({
      id: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), babyId: babyId, item: item, start: now, end: now,
      ml: ml, poo: null, value: null, memo: '', by: by, created: now, updated: now, deleted: false,
    });
    return name + ' 분유 ' + ml + 'ml 저장';
  }
  const res = opToggle_({ id: member.id, name: by, role: member.role }, {
    t: 'toggle', babyId: babyId, item: item, at: now, newId: 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 10),
  }, now);
  if (!res.ok) return '저장 실패';
  if (res.rec.end === null) return name + ' ' + item + ' 시작';
  return name + ' ' + item + ' 종료, ' + durText_((res.rec.end - res.rec.start) / 60000);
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
