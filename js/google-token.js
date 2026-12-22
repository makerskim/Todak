// 구글 로그인 창(Google Identity Services)으로 짧은 토큰을 받는다. 토큰은 메모리에만 두고 저장하지 않는다.
// 스크립트는 앱을 켤 때가 아니라 구글 버튼이 있는 화면에서만 불러온다(서비스 워커도 저장하지 않음: 다른 출처).
import { GOOGLE_CLIENT_ID } from './config.js';
import { SCOPES, GoogleError } from './google-setup.js';

const GIS = 'https://accounts.google.com/gsi/client';
let loading = null;
const tokens = new Map(); // 권한 묶음 → {value, until}

const oauth2 = () => globalThis.google && globalThis.google.accounts && globalThis.google.accounts.oauth2;

/** 구글 로그인 스크립트 불러오기(한 번만). 버튼을 누를 때 바로 창을 열 수 있게 버튼이 보일 때 미리 부른다. */
export function loadGis() {
  if (oauth2()) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GIS; s.async = true;
      s.onload = () => (oauth2() ? resolve() : reject(new GoogleError('network')));
      s.onerror = () => { loading = null; s.remove(); reject(new GoogleError('network')); };
      document.head.append(s);
    });
  }
  return loading;
}

export const forgetToken = () => { tokens.clear(); };

/** 남아 있는 토큰(창을 열지 않음). 없으면 null. */
export function peekToken(scopes = SCOPES) {
  const t = tokens.get(scopes.join(' '));
  return t && t.until > Date.now() ? t.value : null;
}

/** 토큰. 남은 것이 있으면 그대로, 없으면 구글 창을 연다(누른 순간에 불러야 창이 막히지 않음). */
/** required: 꼭 받아야 하는 권한(나머지는 사람이 체크를 풀어도 됨) */
export async function googleToken(scopes = SCOPES, required = scopes) {
  const want = scopes.join(' ');
  const had = tokens.get(want);
  if (had && had.until > Date.now()) return had.value;
  await loadGis();
  const o = oauth2();
  return new Promise((resolve, reject) => {
    const client = o.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: want,
      callback: (r) => {
        if (!r || r.error || !r.access_token) { reject(new GoogleError('denied', 0, (r && r.error) || '')); return; }
        // 사람이 일부 권한의 체크를 풀 수 있음: 다 받아야 함
        if (typeof o.hasGrantedAllScopes === 'function' && !o.hasGrantedAllScopes(r, ...required)) { reject(new GoogleError('denied', 0, 'scope')); return; }
        const t = { value: r.access_token, until: Date.now() + Math.max(60, (Number(r.expires_in) || 3600) - 120) * 1000 };
        tokens.set(want, t);
        resolve(t.value);
      },
      error_callback: (e) => reject(new GoogleError('denied', 0, (e && e.type) || '')),
    });
    client.requestAccessToken();
  });
}
