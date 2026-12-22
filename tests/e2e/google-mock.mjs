// 구글 흉내(화면 시험과 안내 그림 만들기가 함께 씀): 구글 로그인 스크립트, 시트·Apps Script API, 앱의 공개 설정을 page.route로 바꾼다.
export const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const SCRIPT = 'https://script.googleapis.com/v1/projects';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS' };
export const API_OFF = { status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings then retry.' } } };

// 가짜 구글 로그인 창: 누르면 바로 토큰(범위 셋 다 허용)
const GIS = `window.google = { accounts: { oauth2: {
  initTokenClient(cfg) { window.__gisCfg = { client_id: cfg.client_id, scope: cfg.scope }; return { requestAccessToken() { setTimeout(() => cfg.callback({ access_token: window.__gTok || 'tok-test', expires_in: 3599, scope: cfg.scope }), 0); } }; },
  hasGrantedAllScopes(r, ...s) { const got = String(r.scope || '').split(' '); return s.every((x) => got.includes(x)); },
} } };`;

/** 창 하나에 구글 흉내를 건다. replies[`METHOD url`] = {status, body} | (요청 본문) => {status, body}. 받은 요청은 calls에. */
export async function mockGoogle(ctx, { replies = {}, clientId = 'test-client.apps.googleusercontent.com', kakaoKey = 'test-rest-key', appVersion } = {}) {
  const calls = [];
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const GOOGLE_CLIENT_ID = '${clientId}';\nexport const KAKAO_REST_KEY = '${kakaoKey}';\n` }));
  if (appVersion) await ctx.route('**/js/server-version.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SERVER_VERSION = '${appVersion}';\n` }));
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: GIS }));
  const handle = async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const key = `${req.method()} ${req.url()}`;
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    calls.push({ key, body, auth: req.headers().authorization });
    let r = replies[key];
    if (typeof r === 'function') r = r(body);
    if (!r) r = { status: 404, body: { error: { code: 404, message: 'not mocked: ' + key } } };
    return route.fulfill({ status: r.status || 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(r.body) });
  };
  await ctx.route('https://sheets.googleapis.com/**', handle);
  await ctx.route('https://script.googleapis.com/**', handle);
  await ctx.route('https://www.googleapis.com/drive/**', handle);
  return calls;
}

export const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_Q = '?q=' + encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false").replace(/'/g, '%27') + '&orderBy=modifiedTime%20desc&pageSize=20&fields=files(id%2Cname)';
/** 내 드라이브의 토닥 시트들 흉내: [{id, name, address}] → 파일 목록과 각 시트 설정 탭 답 */
export const driveRecords = (list) => Object.fromEntries([
  [`GET ${DRIVE}${DRIVE_Q}`, { body: { files: list.map((x) => ({ id: x.id, name: x.name })) } }],
  ...list.map((x) => [`GET ${SHEETS}/${x.id}/values/${encodeURIComponent('설정!A1:B60')}`, { body: { values: [['이름', '값'], ['밤잠시작', '19:00'], ['기록이름', x.name], ...(x.address ? [['주소', x.address]] : [])] } }]),
]);

export const happy = (execUrl) => ({
  [`POST ${SHEETS}`]: { body: { spreadsheetId: 'sheet-t' } },
  [`POST ${SCRIPT}`]: { body: { scriptId: 'script-t' } },
  [`PUT ${SCRIPT}/script-t/content`]: { body: { scriptId: 'script-t' } },
  [`POST ${SCRIPT}/script-t/versions`]: { body: { versionNumber: 1 } },
  [`POST ${SCRIPT}/script-t/deployments`]: { body: { deploymentId: 'dep-t', entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: execUrl } }] } },
});

