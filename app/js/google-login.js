// 구글로 시작: 구글 창 → (이 기기에 기록 주소가 없으면) 내 구글 드라이브에서 토닥 시트를 찾아 주소를 읽음 → 서버가 구글 계정을 확인(login.google).
// 기록 주인은 구글 계정으로 바로 관리자, 구글로 초대받은 가족은 같은 계정으로 어느 기기에서든 같은 사람. 토큰은 메모리에만.
import { call, getEndpoint, setEndpoint, ApiError } from './api.js';
import { googleToken, forgetToken } from './google-token.js';
import { findRecords } from './google-find.js';
import { SCOPES, updateServer, loadServerCode, deploymentIdFromUrl } from './google-setup.js';
import { SERVER_VERSION } from './server-version.js';
import { KAKAO_REST_KEY } from './config.js';
import { toast } from './ui/toast.js';
import * as auth from './auth.js';

/** 로그인에 쓰는 권한: 이메일(주인 확인) + 이 앱이 만든 파일(내 토닥 시트 찾기) */
export const LOGIN_SCOPES = ['https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/drive.file'];

/**
 * 기록 주인 쪽 구글로 시작(초대 없이): 서버 업데이트 권한도 같은 구글 창에서 받아 둔다(서버가 옛 버전이면 저절로 업데이트).
 * 주인이 아니면 업데이트는 구글이 거절하고, 그냥 로그인만 시도한다.
 */
async function autoUpdate(token, cfg) {
  const endpoint = getEndpoint();
  if (!cfg || !cfg.scriptId || cfg.serverVersion === SERVER_VERSION || !deploymentIdFromUrl(endpoint)) return false;
  toast('서버 업데이트 중');
  try {
    const code = await loadServerCode((u, i) => fetch(u, i));
    await updateServer({ fetch: (u, i) => fetch(u, i), token, scriptId: cfg.scriptId, endpoint, code, kakaoKey: cfg.kakaoKey || KAKAO_REST_KEY });
    toast('서버 업데이트 완료');
    return true;
  } catch (e) {
    return false; // 주인이 아님·스위치 꺼짐 등: 설정 → 서버에서 직접
  }
}

/**
 * 구글로 시작. pick(records)는 시트가 여러 개일 때 하나를 고르게 하는 함수(Promise, 안 고르면 null).
 * 시트가 없으면 ApiError('no_sheet'), 옛 서버면 ApiError('old_server'). 돌려줌: 로그인 결과(고르기를 그만두면 null).
 */
export async function googleSignIn({ invite, pick, token: given } = {}) {
  const owner = !invite;
  const token = given || await googleToken(owner ? [...new Set([...LOGIN_SCOPES, ...SCOPES])] : LOGIN_SCOPES, LOGIN_SCOPES); // 누른 순간 구글 창
  if (!getEndpoint()) {
    const { records } = await findRecords({ fetch: (u, i) => fetch(u, i), token });
    if (!records.length) throw new ApiError('no_sheet');
    const r = records.length === 1 ? records[0] : await pick(records);
    if (!r) return null;
    setEndpoint(r.endpoint);
  }
  let updated = false;
  if (owner) {
    const cfg = await call('config').catch(() => null);
    updated = await autoUpdate(token, cfg);
  }
  const login = () => call('login.google', { accessToken: token, ...(invite ? { invite } : {}) });
  let res;
  try {
    res = await login();
  } catch (e) {
    if (e && e.err === 'google') { forgetToken(); throw new ApiError('google_server'); }
    if (!e || e.err !== 'bad_action') throw e;
    // 구글 로그인을 모르는 옛 서버: 막 업데이트했으면 새 버전이 퍼질 때까지 잠깐 기다려 한 번 더
    if (!updated) throw new ApiError('old_server');
    await new Promise((r) => setTimeout(r, 1500));
    try { res = await login(); } catch (e2) { throw e2 && e2.err === 'bad_action' ? new ApiError('old_server') : e2; }
  }
  await auth.afterLogin(res, 'google');
  return res;
}
