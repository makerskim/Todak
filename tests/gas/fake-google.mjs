// 앱스 스크립트 서비스의 작은 가짜. gas/src/*.gs가 쓰는 진짜 메서드 이름과 같은 것만 만든다.
import { randomUUID } from 'node:crypto';

const isDate = (v) => Object.prototype.toString.call(v) === '[object Date]';
const clone = (v) => (isDate(v) ? new Date(v.getTime()) : v);

// 시간대 tz의 벽시계 시각(y,mo,d,h,mi) → Date. 진짜 시트처럼 1899년은 그 시절 시간대(서울 +8:27:52)를 따른다.
export function zonedDate(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(guess)).filter((p) => p.type !== 'literal').map((p) => [p.type, +p.value]));
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return new Date(guess - (asUtc - guess));
}

// 시트가 들어온 값을 해석하는 방식 흉내:
// 서식이 '@'(일반 텍스트)면 글자 그대로, 아니면 "19:00"은 시각(1899-12-30의 그 시각), "2026-11-21"은 날짜, "000123"은 숫자로 바뀐다.
function coerce(format, v, tz = 'Asia/Seoul') {
  if (v === null || v === undefined) return '';
  if (format === '@') return v === '' ? '' : (isDate(v) ? v : String(v));
  if (typeof v === 'string') {
    let m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
    if (m) return zonedDate(1899, 11, 30, +m[1], +m[2], tz);
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
    if (m) return zonedDate(+m[1], +m[2] - 1, +m[3], 0, 0, tz);
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  }
  return clone(v);
}

class FakeRange {
  constructor(sheet, row, col, nr, nc, stats) {
    Object.assign(this, { sheet, row, col, nr, nc, stats });
  }
  getValues() {
    this.stats.getValues++;
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const line = [];
      for (let c = 0; c < this.nc; c++) line.push(clone(this.sheet._get(this.row + r, this.col + c)));
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.nr || values.some((l) => l.length !== this.nc)) {
      throw new Error(`setValues: 범위 ${this.nr}x${this.nc}와 값 크기가 다름`);
    }
    this.stats.setValues++;
    values.forEach((line, r) => line.forEach((v, c) => this.sheet._set(this.row + r, this.col + c, v)));
    return this;
  }
  setNumberFormats(fmts) {
    if (fmts.length !== this.nr || fmts.some((l) => l.length !== this.nc)) throw new Error('setNumberFormats: 크기가 다름');
    fmts.forEach((line, r) => line.forEach((f, c) => this.sheet.formats.set(`${this.row + r},${this.col + c}`, f)));
    return this;
  }
  setNumberFormat(fmt) {
    for (let r = 0; r < this.nr; r++)
      for (let c = 0; c < this.nc; c++) this.sheet.formats.set(`${this.row + r},${this.col + c}`, fmt);
    return this;
  }
}

class FakeSheet {
  constructor(name, stats, tz = () => 'Asia/Seoul') {
    this.name = name; this.stats = stats; this.tz = tz;
    this.cells = new Map(); this.formats = new Map();
    this.frozen = 0; this.maxRows = 1000; this.maxCols = 26;
  }
  _get(r, c) { const v = this.cells.get(`${r},${c}`); return v === undefined ? '' : v; }
  _set(r, c, v, typed = false) {
    if (r < 1 || c < 1) throw new Error('행·열은 1부터');
    if (r > this.maxRows) this.maxRows = r;
    if (c > this.maxCols) this.maxCols = c;
    // typed: appendRow는 사람이 친 것처럼 해석해 칸 서식이 '@'여도 "19:00"이 시각으로 바뀐다(진짜 시트에서 본 일)
    const val = coerce(typed ? undefined : this.formats.get(`${r},${c}`), v, this.tz());
    if (val === '') this.cells.delete(`${r},${c}`); else this.cells.set(`${r},${c}`, val);
  }
  insertRowsAfter(after, n) {
    if (after < 1 || n < 1) throw new Error('잘못된 인자');
    this.maxRows += n;
  }
  getName() { return this.name; }
  getMaxRows() { return this.maxRows; }
  getLastRow() {
    let last = 0;
    for (const k of this.cells.keys()) last = Math.max(last, +k.split(',')[0]);
    return last;
  }
  getLastColumn() {
    let last = 0;
    for (const k of this.cells.keys()) last = Math.max(last, +k.split(',')[1]);
    return last;
  }
  getRange(row, col, nr = 1, nc = 1) {
    if (row < 1 || col < 1 || nr < 1 || nc < 1) throw new Error('잘못된 범위');
    if (row + nr - 1 > this.maxRows || col + nc - 1 > this.maxCols) {
      throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    }
    return new FakeRange(this, row, col, nr, nc, this.stats);
  }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(values) {
    const row = this.getLastRow() + 1;
    values.forEach((v, i) => this._set(row, i + 1, v, true));
    return this;
  }
  setFrozenRows(n) { this.frozen = n; }
  getFrozenRows() { return this.frozen; }
}

class FakeSpreadsheet {
  constructor(stats) { this.stats = stats; this.sheets = []; this.tz = 'America/Los_Angeles'; }
  getSheets() { return this.sheets.slice(); }
  getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error(`이미 있는 시트: ${name}`);
    const s = new FakeSheet(name, this.stats, () => this.tz);
    this.sheets.push(s);
    return s;
  }
  setSpreadsheetTimeZone(tz) { this.tz = tz; }
  getSpreadsheetTimeZone() { return this.tz; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/FAKE-SHEET-ID/edit'; }
  getId() { return 'FAKE-SHEET-ID'; }
}

function iterator(items) {
  let i = 0;
  return { hasNext: () => i < items.length, next: () => items[i++] };
}

// google: {토큰: {sub, email, name}} 구글 사용자 정보 흉내. owner: 시트 주인 이메일. serviceUrl: 웹 앱 주소(ScriptApp.getService().getUrl())
export function makeGoogle({ now, kakao = {}, google = {}, owner = 'owner@gmail.com', serviceUrl = 'https://script.google.com/macros/s/FAKE-DEPLOY-ID/exec' } = {}) {
  let clockMs = null;
  const clock = () => (clockMs !== null ? clockMs : now ? now() : Date.now());
  const setNow = (ms) => { clockMs = ms; };

  // vm 안의 `new Date()`가 가짜 시계를 따르도록 하는 Date. 호스트 Date의 하위 클래스라 instanceof도 맞다.
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(clock()); else super(...a); }
    static now() { return clock(); }
  }

  const stats = { getValues: 0, setValues: 0 };
  const ss = new FakeSpreadsheet(stats);
  const SpreadsheetApp = { getActiveSpreadsheet: () => ss, flush: () => {} };

  const lock = { waits: 0, releases: 0, held: false };
  const LockService = {
    getScriptLock: () => ({
      waitLock(ms) {
        if (typeof ms !== 'number') throw new Error('waitLock에는 밀리초가 필요');
        if (lock.held) throw new Error('이미 잠겨 있음(한 번에 하나만)');
        lock.waits++; lock.held = true;
      },
      releaseLock() { lock.releases++; lock.held = false; },
      hasLock: () => lock.held,
    }),
  };

  const props = new Map();
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (props.has(k) ? props.get(k) : null),
      setProperty(k, v) { props.set(k, String(v)); },
      deleteProperty(k) { props.delete(k); },
      getProperties: () => Object.fromEntries(props),
    }),
  };

  const cacheMap = new Map(); // key -> {v, exp}
  const cache = {
    get(k) {
      const e = cacheMap.get(k);
      if (!e) return null;
      if (e.exp <= clock()) { cacheMap.delete(k); return null; }
      return e.v;
    },
    put(k, v, ttlSec = 600) { cacheMap.set(k, { v: String(v), exp: clock() + ttlSec * 1000 }); },
    remove(k) { cacheMap.delete(k); },
  };
  const CacheService = { getScriptCache: () => cache };

  const toBytes = (data) => (typeof data === 'string' ? [...Buffer.from(data, 'utf8')].map((b) => (b << 24) >> 24) : Array.from(data));
  const toBuffer = (bytes) => Buffer.from(bytes.map((b) => b & 255));
  const newBlob = (data, contentType = null, name = null) => {
    let bytes = toBytes(data); let ct = contentType; let nm = name;
    return {
      getBytes: () => bytes.slice(),
      getDataAsString: () => toBuffer(bytes).toString('utf8'),
      getContentType: () => ct, setContentType(c) { ct = c; return this; },
      getName: () => nm, setName(n) { nm = n; return this; },
    };
  };
  const Utilities = {
    getUuid: () => randomUUID(),
    // 진짜와 같은 모양 글자(yyyy MM dd HH mm ss)만
    formatDate(date, tz, pattern) {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(date).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
      return pattern.replace(/yyyy|MM|dd|HH|mm|ss/g, (t) => ({ yyyy: p.year, MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second })[t]);
    },
    base64Encode: (x) => toBuffer(toBytes(x)).toString('base64'),
    base64Decode: (s) => toBytes(Buffer.from(s, 'base64')),
    newBlob,
  };

  // DriveApp: 폴더 이름으로 찾기/만들기, 파일 만들기/덮어쓰기/휴지통
  let driveSeq = 0;
  const driveFiles = new Map(); const driveFolders = new Map();
  const makeFile = (folder, name, bytes, mime) => {
    const f = { id: `file${++driveSeq}`, name, bytes, mime, trashed: false, folder };
    driveFiles.set(f.id, f);
    return fileApi(f);
  };
  const fileApi = (f) => ({
    getId: () => f.id, getName: () => f.name, getMimeType: () => f.mime, isTrashed: () => f.trashed,
    getBlob: () => newBlob(f.bytes, f.mime, f.name),
    setContent(text) { f.bytes = toBytes(text); return this; },
    setTrashed(t) { f.trashed = !!t; return this; },
  });
  const folderApi = (fo) => ({
    getId: () => fo.id, getName: () => fo.name,
    getFilesByName: (name) => iterator([...driveFiles.values()].filter((f) => f.folder === fo.id && f.name === name && !f.trashed).map(fileApi)),
    createFile(a, b, c) {
      if (typeof a === 'object') return makeFile(fo.id, a.getName(), a.getBytes(), a.getContentType());
      return makeFile(fo.id, a, toBytes(b), c || 'text/plain');
    },
  });
  const DriveApp = {
    getFoldersByName: (name) => iterator([...driveFolders.values()].filter((f) => f.name === name).map(folderApi)),
    createFolder(name) { const fo = { id: `folder${++driveSeq}`, name }; driveFolders.set(fo.id, fo); return folderApi(fo); },
    getFolderById(id) { if (!driveFolders.has(id)) throw new Error('폴더 없음'); return folderApi(driveFolders.get(id)); },
    getFileById(id) {
      if (id === 'FAKE-SHEET-ID') return { getId: () => id, getOwner: () => ({ getEmail: () => owner }) };
      if (!driveFiles.has(id)) throw new Error('파일 없음'); return fileApi(driveFiles.get(id));
    },
  };

  const MimeType = { JSON: 'JSON', TEXT: 'TEXT' };
  const ContentService = {
    MimeType,
    createTextOutput(text = '') {
      let mime = MimeType.TEXT;
      return {
        setMimeType(m) { mime = m; return this; },
        getContent: () => text, getMimeType: () => mime,
      };
    },
  };

  // UrlFetchApp: 카카오 토큰 교환과 사용자 정보만 흉내
  const fetchLog = [];
  const response = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  const UrlFetchApp = {
    fetch(url, params = {}) {
      fetchLog.push({ url, method: (params.method || 'get').toLowerCase(), payload: params.payload, headers: params.headers || {} });
      const u = new URL(url);
      let res;
      if (u.host === 'kauth.kakao.com' && u.pathname === '/oauth/token') {
        const p = typeof params.payload === 'string' ? Object.fromEntries(new URLSearchParams(params.payload)) : (params.payload || {});
        res = kakao[p.code] && p.grant_type === 'authorization_code'
          ? response(200, { access_token: `tok-${p.code}`, token_type: 'bearer' })
          : response(400, { error: 'invalid_grant', error_code: 'KOE320' });
      } else if (u.host === 'kapi.kakao.com' && u.pathname === '/v2/user/me') {
        const m = /^Bearer tok-(.+)$/.exec((params.headers || {}).Authorization || '');
        const who = m && kakao[m[1]];
        res = who ? response(200, { id: who.id, properties: { nickname: who.nickname } }) : response(401, { code: -401 });
      } else if (u.host === 'www.googleapis.com' && u.pathname === '/oauth2/v3/userinfo') {
        const m = /^Bearer (.+)$/.exec((params.headers || {}).Authorization || '');
        const who = m && google[m[1]];
        res = who ? response(200, { sub: who.sub, email: who.email, email_verified: true, name: who.name }) : response(401, { error: 'invalid_token' });
      } else {
        throw new Error(`가짜 구글이 모르는 주소: ${url}`);
      }
      if (res.getResponseCode() >= 400 && !params.muteHttpExceptions) {
        throw new Error(`Request failed for ${u.origin} returned code ${res.getResponseCode()}`);
      }
      return res;
    },
  };

  // 웹 앱 GET 화면(연결 완료 페이지)과 이 스크립트의 id
  const HtmlService = {
    createHtmlOutput(html = '') {
      let title = '';
      const metas = {};
      return {
        setTitle(t) { title = t; return this; },
        addMetaTag(n, c) { metas[n] = c; return this; },
        getTitle: () => title, getContent: () => html, getMetaTags: () => ({ ...metas }),
      };
    },
  };
  const ScriptApp = { getScriptId: () => 'script-test-id-0123456789', getService: () => ({ getUrl: () => serviceUrl }) };

  const Session = { getScriptTimeZone: () => 'Asia/Seoul', getEffectiveUser: () => ({ getEmail: () => owner }) };
  const Logger = { log() {} };

  return {
    globals: { SpreadsheetApp, LockService, UrlFetchApp, PropertiesService, CacheService, Utilities, DriveApp, ContentService, HtmlService, ScriptApp, Session, Logger, Date: FakeDate },
    ss, setNow, fetchLog, lock, stats,
  };
}
