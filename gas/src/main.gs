// 웹 앱 진입점. 열쇠 확인은 Task 4에서 resolveMember_ 안으로 들어간다.

const TABS_VERSION = '1';

function readyTabs_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('tabsVersion') !== TABS_VERSION) {
    ensureTabs();
    props.setProperty('tabsVersion', TABS_VERSION);
  }
}

// 시험용: k가 "test"이면 관리자. Task 4가 기기 열쇠 확인으로 바꾼다.
function __testMember(k) {
  return k === 'test' ? { id: 'test', name: '시험', role: '관리자', joined: null, removed: false } : null;
}

function resolveMember_(body) {
  return __testMember(body.k);
}

function respond_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function route_(body) {
  const a = body.a;
  if (a !== 'pull' && a !== 'ops') return { ok: false, err: 'bad_action' };
  const member = resolveMember_(body);
  if (!member) return { ok: false, err: 'bad_key' };
  readyTabs_();
  if (a === 'pull') return pull(member, body.since);
  return applyOps(member, body.ops);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return respond_({ ok: false, err: 'bad_request' });
  }
  if (!body || typeof body !== 'object') return respond_({ ok: false, err: 'bad_request' });
  let result;
  try {
    result = route_(body);
  } catch (err) {
    result = { ok: false, err: 'server' };
  }
  return respond_(result);
}
