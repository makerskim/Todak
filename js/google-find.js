// 새 기기에서 구글로 시작: 이 앱이 만든 내 구글 시트(drive.file로 보이는 것만)를 찾고, 설정 탭의 '주소'(기록 서버)와 '기록이름'을 읽는다.
// 화면과 상관없는 함수만(fetch와 토큰을 받음). 토큰은 저장하지 않는다.
import { GoogleError } from './google-setup.js';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

async function get(fetchFn, token, url) {
  let r, text = '';
  try { r = await fetchFn(url, { headers: { Authorization: 'Bearer ' + token } }); text = await r.text(); } catch (e) { throw new GoogleError('network', 0, String(e)); }
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch { /* 아래 */ }
  if (!r.ok || data === null) {
    // 403: 구글 클라우드 프로젝트에서 드라이브·시트 API가 꺼짐(drive_off) / 구글 창에서 체크를 안 함(scope)
    const t = text.slice(0, 400);
    const code = r.status === 401 ? 'auth' : r.status === 429 || r.status >= 500 ? 'busy'
      : r.status === 403 && /has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(t) ? (/sheets/i.test(t) ? 'sheets_off' : 'drive_off')
      : r.status === 403 && /insufficient|scope/i.test(t) ? 'scope' : 'google';
    throw new GoogleError(code, r.status, t);
  }
  return data;
}

/** 기록 서버 주소 모양: 진짜 웹 앱 주소, 시험은 http://127.0.0.1 */
export const validServer = (u) => /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/.test(u) || /^http:\/\/127\.0\.0\.1:\d+\/(?:exec|macros\/s\/[\w-]+\/exec)$/.test(u);

/** 내 기록들 → [{id, name, endpoint}] (최근에 바뀐 시트 먼저, 주소가 없는 시트는 noAddress에 셈) */
export async function findRecords({ fetch: fetchFn, token }) {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false").replace(/'/g, '%27');
  const list = await get(fetchFn, token, `${DRIVE}?q=${q}&orderBy=modifiedTime%20desc&pageSize=20&fields=files(id%2Cname)`);
  const out = [];
  let noAddress = 0;
  for (const f of list.files || []) {
    if (!/^[\w-]{10,}$/.test(String(f.id || ''))) continue;
    let rows = [];
    try { rows = (await get(fetchFn, token, `${SHEETS}/${f.id}/values/${encodeURIComponent('설정!A1:B60')}`)).values || []; } catch (e) { if (e.code === 'auth' || e.code === 'sheets_off' || e.code === 'scope') throw e; continue; }
    const m = Object.fromEntries(rows.filter((r) => r && r[0]).map((r) => [String(r[0]), String(r[1] ?? '')]));
    if (!('밤잠시작' in m) && !('기록이름' in m)) continue; // 토닥 시트가 아님
    if (!validServer(m['주소'] || '')) { noAddress++; continue; }
    out.push({ id: f.id, name: m['기록이름'] || f.name || '토닥 기록', endpoint: m['주소'] });
  }
  return { records: out, noAddress };
}
