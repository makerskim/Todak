// 구글로 시트 만들기 · 서버 업데이트: 사람의 구글 토큰으로 시트, 시트에 붙은 Apps Script, 웹 앱 배포를 만든다.
// 화면과 상관없는 함수만 있다(fetch와 토큰을 받음). 화면은 screens/setup-google.js, settings/server.js.
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/script.projects',
  'https://www.googleapis.com/auth/script.deployments',
  'https://www.googleapis.com/auth/userinfo.email', // 다 만든 뒤 구글로 시작(주인 확인)에 같은 토큰을 씀
];

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const SCRIPT = 'https://script.googleapis.com/v1/projects';
export const USER_SETTINGS = 'https://script.google.com/home/usersettings';
const DESC = '토닥';

// 웹 앱: 만든 사람 권한으로 실행, 누구나(로그인 없이) 접근. oauthScopes는 적지 않아 구글이 코드에서 알아냄.
export const MANIFEST = { timeZone: 'Asia/Seoul', runtimeVersion: 'V8', exceptionLogging: 'STACKDRIVER', webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' } };

/**
 * 구글 오류. code:
 * api_off(사람의 Apps Script API 스위치가 꺼짐) · auth(토큰 만료·거절) · busy(잠시 뒤) · network(연결 끊김) · google(그 밖)
 */
export class GoogleError extends Error {
  constructor(code, status = 0, detail = '') { super(code); this.name = 'GoogleError'; this.code = code; this.status = status; this.detail = detail; }
}

function classify(status, message) {
  // 사람별 스위치: "User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings"
  if (status === 403 && /usersettings|user has not enabled/i.test(message)) return 'api_off';
  if (status === 401) return 'auth';
  if (status === 429 || status >= 500) return 'busy';
  return 'google';
}

async function gapi(fetchFn, token, method, url, body) {
  let r, text = '';
  try {
    r = await fetchFn(url, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=utf-8' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await r.text();
  } catch (e) {
    throw new GoogleError('network', 0, String((e && e.message) || e));
  }
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch { /* 아래에서 오류로 */ }
  if (!r.ok || data === null) {
    const msg = (data && data.error && (data.error.message || data.error.status)) || text.slice(0, 200);
    throw new GoogleError(r.ok ? 'google' : classify(r.status, String(msg || '')), r.status, String(msg || ''));
  }
  return data;
}

/** 서버 코드 첫 줄에 카카오 REST 키를 넣고, 클라이언트 시크릿 줄은 비운다. */
export function fillServerCode(code, kakaoKey) {
  if (!/^[\w-]+$/.test(String(kakaoKey || ''))) throw new GoogleError('google', 0, 'bad kakao key');
  if (!/^const KAKAO_REST_KEY = '[^'\n]*';$/m.test(code)) throw new GoogleError('google', 0, 'no key line');
  return code
    .replace(/^const KAKAO_REST_KEY = '[^'\n]*';$/m, `const KAKAO_REST_KEY = '${kakaoKey}';`)
    .replace(/^const KAKAO_CLIENT_SECRET = '[^'\n]*';$/m, "const KAKAO_CLIENT_SECRET = '';");
}

const contentFiles = (code) => [
  { name: 'appsscript', type: 'JSON', source: JSON.stringify(MANIFEST, null, 2) },
  { name: '코드', type: 'SERVER_JS', source: code },
];

/** 웹 앱 주소: 배포 응답의 webApp.url, 없으면 deploymentId로 만든다. */
export function endpointOf(dep) {
  const web = (dep.entryPoints || []).find((e) => e && (e.entryPointType === 'WEB_APP' || e.webApp));
  return (web && web.webApp && web.webApp.url) || `https://script.google.com/macros/s/${dep.deploymentId}/exec`;
}

/** 저장된 /exec 주소에서 배포 id. 없으면 null. */
export function deploymentIdFromUrl(url) {
  // 실제는 script.google.com, 시험 서버는 http://127.0.0.1:포트/macros/s/…/exec
  const m = /^https?:\/\/[^/]+\/(?:a\/macros\/[^/]+|macros)\/s\/([\w-]+)\/exec(?:[?#].*)?$/.exec(String(url || ''));
  return m ? m[1] : null;
}

/** 앱과 함께 올린 최신 서버 코드(npm run build:gas가 만든 app/server/code.gs.txt) */
export async function loadServerCode(fetchFn) {
  let r, text = '';
  try { r = await fetchFn('server/code.gs.txt', { cache: 'no-store' }); text = await r.text(); } catch (e) { throw new GoogleError('network', 0, String(e)); }
  if (!r.ok || !/^const KAKAO_REST_KEY = /m.test(text)) throw new GoogleError('network', r.status, 'server code');
  return text;
}

async function uploadAndVersion(fetchFn, token, scriptId, code, kakaoKey) {
  await gapi(fetchFn, token, 'PUT', `${SCRIPT}/${scriptId}/content`, { files: contentFiles(fillServerCode(code, kakaoKey)) });
  const v = await gapi(fetchFn, token, 'POST', `${SCRIPT}/${scriptId}/versions`, { description: DESC });
  return v.versionNumber;
}

/**
 * 처음 만들기. progress {spreadsheetId, scriptId, deploymentId, endpoint}에 이미 있는 단계는 건너뛴다(다시 시도해도 시트가 두 개 생기지 않게).
 * 단계마다 save(progress)를 부른다. 끝나면 {endpoint, progress}.
 */
export async function createSetup({ fetch: fetchFn, token, code, kakaoKey, progress = {}, save = () => {} }) {
  const p = { ...progress };
  const step = (patch) => { Object.assign(p, patch); save({ ...p }); };
  if (p.endpoint && p.deploymentId) return { endpoint: p.endpoint, progress: p };
  if (!p.spreadsheetId) {
    const s = await gapi(fetchFn, token, 'POST', SHEETS, { properties: { title: '토닥 기록', locale: 'ko_KR', timeZone: 'Asia/Seoul' } });
    step({ spreadsheetId: s.spreadsheetId });
  }
  if (!p.scriptId) {
    const pr = await gapi(fetchFn, token, 'POST', SCRIPT, { title: '토닥', parentId: p.spreadsheetId });
    step({ scriptId: pr.scriptId });
  }
  // 버전을 만든 뒤 배포에서 실패했으면, 다시 시도할 때 같은 버전을 씀
  if (!p.versionNumber) step({ versionNumber: await uploadAndVersion(fetchFn, token, p.scriptId, code, kakaoKey) });
  const dep = await gapi(fetchFn, token, 'POST', `${SCRIPT}/${p.scriptId}/deployments`, { versionNumber: p.versionNumber, manifestFileName: 'appsscript', description: DESC });
  step({ deploymentId: dep.deploymentId, endpoint: endpointOf(dep) });
  return { endpoint: p.endpoint, progress: p };
}

/** 서버 업데이트: 새 코드 → 새 버전 → 같은 배포를 새 버전으로(주소 그대로). 배포 manifest는 새로 올린 것. */
export async function updateServer({ fetch: fetchFn, token, scriptId, endpoint, code, kakaoKey }) {
  const deploymentId = deploymentIdFromUrl(endpoint);
  // scriptId는 서버 답에서 온 값: 구글 주소에 넣기 전에 모양 확인
  if (!/^[A-Za-z0-9_-]{20,}$/.test(String(scriptId || ''))) throw new GoogleError('google', 0, 'bad script id');
  if (!deploymentId) throw new GoogleError('google', 0, 'no deployment id');
  const versionNumber = await uploadAndVersion(fetchFn, token, scriptId, code, kakaoKey);
  await gapi(fetchFn, token, 'PUT', `${SCRIPT}/${scriptId}/deployments/${deploymentId}`, {
    deploymentConfig: { scriptId, versionNumber, manifestFileName: 'appsscript', description: DESC },
  });
  return { versionNumber };
}
