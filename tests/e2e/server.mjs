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
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

const listen = (srv, port) => new Promise((res, rej) => { srv.once('error', rej); srv.listen(port, '127.0.0.1', () => res(srv.address().port)); });
const readBody = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c).toString('utf8'))); });

export async function startServer({ port = 0 } = {}) {
  const kakao = {};
  const google = makeGoogle({ kakao });
  // 묶은 파일을 그대로 올린다(사용자가 붙여넣는 것과 같은 코드).
  const gas = loadGasFile(path.join(ROOT, 'gas/dist/코드.gs'), google.globals);
  const props = google.globals.PropertiesService.getScriptProperties();
  props.setProperty('KAKAO_REST_KEY', 'test-rest-key');

  let user = { id: 1001, nickname: '엄마' };
  let n = 0;

  const appSrv = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const rel = pathname === '/' ? 'index.html' : pathname;
      const file = path.resolve(APP, '.' + path.sep + rel.replace(/^\/+/, ''));
      if (file !== APP && !file.startsWith(APP + path.sep)) { res.writeHead(404).end('not found'); return; }
      const data = await readFile(file);
      const type = MIME[path.extname(file).toLowerCase()];
      if (!type) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404).end('not found'); }
  });

  let execOrigin = '';
  const execSrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/exec') {
      if (req.method !== 'POST') { res.writeHead(405).end('method not allowed'); return; }
      const text = await readBody(req);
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
    close: () => Promise.all([closeOne(appSrv), closeOne(execSrv)]).then(() => {}),
  };
}
