// 앱스 스크립트 웹 앱으로 보내는 통로. 열쇠(k)는 저장만 하고 보냄(로그인은 auth.js).
const TIMEOUT_MS = 15000;
let endpoint = '';
let key = null;

const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export class ApiError extends Error {
  constructor(err) { super(err); this.name = 'ApiError'; this.err = err; }
}
export class NetworkError extends ApiError {
  constructor(msg) { super('network'); this.name = 'NetworkError'; this.detail = msg; }
}

export function setEndpoint(url) { endpoint = url; }
export function getEndpoint() { return endpoint; }
export function setKey(k) {
  key = k || null;
  const s = ls();
  try { if (s) { if (key) s.setItem('bl.key', key); else s.removeItem('bl.key'); } } catch { /* 자리가 없으면 이번 실행 동안만 메모리에 */ }
}
export function getKey() {
  if (key === null) { const s = ls(); key = (s && s.getItem('bl.key')) || null; }
  return key;
}

export async function call(a, body = {}) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), TIMEOUT_MS);
  let text;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ a, k: getKey() || undefined, ...body }),
      redirect: 'follow',
      signal: ctl ? ctl.signal : undefined,
    });
    text = await res.text();
  } catch (e) {
    throw new NetworkError(String(e && e.message || e));
  } finally {
    clearTimeout(timer);
  }
  let out;
  try { out = JSON.parse(text); } catch (e) { throw new ApiError('bad_response'); }
  if (!out || out.ok !== true) throw new ApiError((out && out.err) || 'server');
  return out;
}
