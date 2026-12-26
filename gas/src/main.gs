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
