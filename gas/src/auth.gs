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
