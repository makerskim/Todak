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
