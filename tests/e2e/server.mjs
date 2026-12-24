// 시험용 서버: app/ 정적 제공(화면 출처)과 /exec·가짜 카카오(스크립트 출처)를 서로 다른 포트에 연다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { makeGoogle } from '../gas/fake-google.mjs';
import { loadGasFile } from '../gas/load.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = path.join(ROOT, 'app');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp',
};

const listen = (srv, port) => new Promise((res, rej) => { srv.once('error', rej); srv.listen(port, '127.0.0.1', () => res(srv.address().port)); });
const readBody = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c).toString('utf8'))); });

export async function startServer({ port = 0 } = {}) {
  const kakao = {};
  // 구글 사용자 정보 흉내(토큰 → 계정). 시트 주인은 owner@example.com. 구글 창 흉내의 기본 토큰 tok-test = 주인
  const googleUsers = { 'tok-test': { sub: 'g-owner', email: 'owner@example.com', name: '주인' } };
  const google = makeGoogle({ kakao, google: googleUsers, owner: 'owner@example.com' });
  let oldServer = false;
  // 묶은 파일을 그대로 올린다(사용자가 붙여넣는 것과 같은 코드).
  const gas = loadGasFile(path.join(ROOT, 'gas/dist/코드.gs'), google.globals);
  const props = google.globals.PropertiesService.getScriptProperties();
  props.setProperty('KAKAO_REST_KEY', 'test-rest-key');

  let user = { id: 1001, nickname: '엄마' };
  let n = 0;
  // 구글로 새로 만든 웹 앱 흉내: 주인이 주소를 인터넷 창에서 열어 "허용"하기 전에는 POST에 구글 오류 페이지(CORS 없음)
  let needAllow = false;
  // 시험에서 앱 파일 하나를 바꿔 내보냄(예: 새 버전 sw.js) — {'/sw.js': '글'}
  const overrides = new Map();

  const appSrv = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const rel = pathname === '/' ? 'index.html' : pathname;
      const file = path.resolve(APP, '.' + path.sep + rel.replace(/^\/+/, ''));
      if (file !== APP && !file.startsWith(APP + path.sep)) { res.writeHead(404).end('not found'); return; }
      // 시험은 공개 설정을 비운 채로 시작한다(실제 키가 들어 있어도). 구글 시험은 page.route로 따로 넣는다.
      const key = '/' + rel.replace(/^\/+/, '');
      const data = overrides.has(key) ? overrides.get(key) : rel === '/js/config.js'
        ? "export const GOOGLE_CLIENT_ID = '';\nexport const KAKAO_REST_KEY = '';\n"
        : await readFile(file);
      const type = MIME[path.extname(file).toLowerCase()];
      if (!type) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404).end('not found'); }
  });

  let execOrigin = '';
  const execSrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    // /exec 또는 진짜 모양 /macros/s/배포id/exec
    if (u.pathname === '/exec' || /^\/macros\/s\/[\w-]+\/exec$/.test(u.pathname)) {
      if (req.method === 'GET') {
        needAllow = false;
        const page = gas.doGet({ parameter: Object.fromEntries(u.searchParams) });
        res.writeHead(200, { 'Content-Type': `${u.searchParams.has('siri') ? 'text/plain' : 'text/html'}; charset=utf-8` }).end(page.getContent());
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405).end('method not allowed'); return; }
      if (needAllow) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<html>권한 필요</html>'); return; }
      const text = await readBody(req);
      if (oldServer && /"a":"login\.google"/.test(text)) { // 구글 로그인을 모르는 옛 서버
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' }).end('{"ok":false,"err":"bad_action"}');
        return;
      }
      let out;
      try {
        out = gas.doPost({ postData: { contents: text, type: req.headers['content-type'] || '', length: Buffer.byteLength(text) }, parameter: {} });
      } catch (err) { res.writeHead(500).end(String(err && err.message)); return; }
      const mime = String(out.getMimeType ? out.getMimeType() : '');
      res.writeHead(200, { 'Content-Type': /json/i.test(mime) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(out.getContent());
      return;
    }
    if (u.pathname === '/kakao/authorize' && req.method === 'GET') {
      const q = u.searchParams;
      if (q.get('client_id') !== 'test-rest-key') { res.writeHead(400).end('bad client_id'); return; }
      const redirect = q.get('redirect_uri');
      if (!redirect) { res.writeHead(400).end('no redirect_uri'); return; }
      const code = `test-${++n}`;
      kakao[code] = { ...user };
      const to = new URL(redirect);
      to.hash = '';
      to.searchParams.set('code', code);
      if (q.get('state') !== null) to.searchParams.set('state', q.get('state'));
      res.writeHead(302, { Location: to.toString() }).end();
      return;
    }
    res.writeHead(404).end('not found');
  });

  const appPort = await listen(appSrv, port);
  const execPort = await listen(execSrv, 0);
  execOrigin = `http://127.0.0.1:${execPort}`;
  props.setProperty('KAKAO_AUTH_URL', `${execOrigin}/kakao/authorize`);

  const closeOne = (s) => new Promise((r) => { s.close(() => r()); s.closeAllConnections && s.closeAllConnections(); });
  return {
    url: `http://127.0.0.1:${appPort}`,
    execUrl: `${execOrigin}/exec`,
    google,
    setKakaoUser(next) { user = { id: next.id, nickname: next.nickname }; },
    /** 구글 토큰 → 계정 {sub, email, name} (서버가 구글에 물으면 이 답) */
    setGoogleUser(token, who) { googleUsers[token] = who; },
    /** true면 login.google을 모르는 옛 서버처럼 */
    setOldServer(v) { oldServer = !!v; },
    /** 진짜 모양의 웹 앱 주소(같은 서버): http://127.0.0.1:포트/macros/s/{id}/exec */
    macroUrl: (id) => `${execOrigin}/macros/s/${id}/exec`,
    /** true면 주소를 GET으로 한 번 열 때까지 POST가 실패(구글 "허용" 전) */
    setNeedAllow(v) { needAllow = !!v; },
    /** 앱 파일 하나를 이 글로 바꿔 내보냄(p는 '/sw.js' 모양). text가 null이면 원래대로 */
    override(p, text) { if (text === null) overrides.delete(p); else overrides.set(p, text); },
    close: () => Promise.all([closeOne(appSrv), closeOne(execSrv)]).then(() => {}),
  };
}
