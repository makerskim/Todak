// 통계: 추세선. 시안 chart() 를 옮김. 아기마다 선 하나(아기 색), 끝에 점과 이름, 가로 눈금 두 줄, 아래에 처음·끝 날짜.
import { dot } from './stats-data.js';

const FONT = 'font-family="Pretendard, sans-serif"';
const H0 = 120, H_MAX = 300;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 눈금: 범위 안의 보기 좋은 값(1·2·5 × 10의 거듭제곱 × unit) 두세 개
export function niceTicks(lo, hi, unit = 1) {
  const span = (hi - lo) / unit;
  if (!(span > 0)) return [];
  const raw = span / 2.5, mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) * mag) * unit;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/**
 * series: [{name, vars, pts:[{day, value}]}]  spec: {unit(눈금 단위), tick(값→글자)}
 * svg 의 지금 폭에 맞춰 그림(폭이 0이면 311). boxH: 칸 높이(태블릿은 카드의 남는 높이만큼 큼)
 */
export function drawChart(svg, series, spec, W, boxH) {
  const H = Math.min(Math.max(H0, Math.floor(boxH || 0) - 22), H_MAX);
  W = Math.round(W || svg.getBoundingClientRect().width) || 311;
  const L = 46, maxName = Math.max(...series.map((s) => [...s.name].slice(0, 4).length), 1);
  const PR = spec.names ? Math.min(12 + maxName * 13, 64) : 12;
  const all = series.flatMap((s) => s.pts.map((p) => p.value));
  if (spec.line != null && all.length) all.push(spec.line); // 경고선(체온 38.0)이 늘 보이게
  let lo = Math.min(...all), hi = Math.max(...all);
  if (!all.length) { lo = 0; hi = 1; }
  if (hi - lo < spec.minSpan) { const mid = (hi + lo) / 2; lo = mid - spec.minSpan / 2; hi = mid + spec.minSpan / 2; } // 잔물결이 크게 보이지 않게 최소 폭
  if (lo < 0) { hi -= lo; lo = 0; } // 0 아래로 내려가지 않게 위로 밈
  const pad = (hi - lo) * 0.08 || spec.unit;
  lo = Math.max(0, lo - pad); hi += pad;
  // 한 날짜 축: spec.startDay(가장 일찍 태어난 아기의 시작) ~ spec.endDay. 늦게 태어난 아기의 선은 중간에서 시작.
  const d0 = spec.startDay, d1 = spec.endDay, wid = W - PR - L - 4;
  const X = (day) => (d1 > d0 ? L + (day - d0) / (d1 - d0) * wid : L + wid);
  const Y = (v) => H - (v - lo) / (hi - lo) * (H - 12);
  let s = '';
  // 경고선 글자(빨강)와 같은 높이(14px 안)의 눈금 글자는 쓰지 않음: 두 글자가 겹쳐 번져 보였음
  const nearLine = (v) => spec.line != null && Math.abs(Y(v) - Y(spec.line)) < 14;
  for (const v of niceTicks(lo, hi, spec.unit)) s += `<line x1="${L}" x2="${W - PR}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/>` + (nearLine(v) ? '' : `<text ${FONT} x="0" y="${Y(v) + 4}" font-size="12" font-weight="500" fill="var(--sub)">${esc(spec.tick(v))}</text>`);
  if (spec.line != null) s += `<line x1="${L}" x2="${W - PR}" y1="${Y(spec.line)}" y2="${Y(spec.line)}" stroke="var(--del-ink)" stroke-dasharray="4 4" stroke-width="1.5"/><text ${FONT} x="0" y="${Y(spec.line) + 4}" font-size="12" font-weight="600" fill="var(--del-ink)">${esc(spec.tick(spec.line))}</text>`;
  const ends = [];
  series.forEach((ln) => {
    const n = ln.pts.length;
    if (!n) return;
    const pts = ln.pts.map((p) => `${X(p.day).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ');
    const ex = X(ln.pts[n - 1].day), ey = Y(ln.pts[n - 1].value);
    s += `<g style="${ln.vars}"><polyline class="dr ln" data-baby="${esc(ln.id)}" pathLength="1" style="--d:.3s" fill="none" stroke="var(--c)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4.5" fill="var(--c)" stroke="var(--card)" stroke-width="2"/></g>`;
    ends.push({ y: ey, name: ln.name });
  });
  // 끝 이름이 겹치면 서로 밀어냄
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;
  if (spec.names) for (const e of ends) s += `<text ${FONT} x="${W - PR + 8}" y="${e.y + 4}" font-size="12.5" font-weight="700" fill="var(--ink)">${esc([...e.name].slice(0, 4).join(''))}</text>`;
  if (series.some((x) => x.pts.length)) {
    s += `<text ${FONT} x="${L}" y="${H + 16}" font-size="12" font-weight="500" fill="var(--sub)">${dot(d0)}</text>`;
    s += `<text ${FONT} x="${W - PR}" y="${H + 16}" font-size="12" font-weight="500" fill="var(--sub)" text-anchor="end">${dot(d1)}</text>`;
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H + 22}`);
  svg.innerHTML = s;
}
