// 통계 그래프: 아기마다 꺾은선 하나(아기 색), 가로 눈금, 아래에 날짜.
const FONT = 'font-family="Pretendard, sans-serif"';
const H_MAX = 620;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 눈금: 범위 안의 보기 좋은 값(1·2·5 × 10의 거듭제곱 × unit) 두세 개
export function niceTicks(lo, hi, unit = 1, n = 2.5) {
  const span = (hi - lo) / unit;
  if (!(span > 0)) return [];
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) * mag) * unit;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/**
 * 꺾은선: 날(주·달)마다 점 하나. 변화가 보이게 눈금은 값 가까이. 칸이 넉넉하면 점마다 값을 씀(둘이면 위 선은 위, 아래 선은 아래).
 * series: [{id, vars, pts:[{day, value}]}]  spec: {unit, minSpan, line(경고선), tick, short(점의 값), label(day)}
 * pick: 고른 날. svg._at(x) = 그 자리에서 가장 가까운 날
 */
export function drawLines(svg, series, spec, W, boxH, pick) {
  const H = Math.min(Math.max(80, Math.floor(boxH || 0) - 24), H_MAX);
  W = Math.round(W || svg.getBoundingClientRect().width) || 311;
  const days = [...new Set(series.flatMap((s) => s.pts.map((p) => p.day)))].sort((a, b) => a - b), all = series.flatMap((s) => s.pts.map((p) => p.value));
  if (spec.line != null) all.push(spec.line);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < spec.minSpan) { const mid = (hi + lo) / 2; lo = mid - spec.minSpan / 2; hi = mid + spec.minSpan / 2; }
  if (lo < 0) { hi -= lo; lo = 0; }
  const span = hi - lo; lo = Math.max(0, lo - span * Math.min(.35, 30 / H)); hi += span * Math.min(.3, 22 / H); // 점의 값이 들어갈 위아래 자리
  const ticks = niceTicks(lo, hi, spec.unit, H > 260 ? 5 : 3), L = Math.max(...ticks.map((v) => String(spec.tick(v)).length), 3) * 7.4 + 8, side = Math.min(26, (W - L) / 8);
  const d0 = days[0], d1 = days[days.length - 1], X = (d) => (d1 > d0 ? L + side + (d - d0) / (d1 - d0) * (W - L - side * 2) : (L + W) / 2), Y = (v) => 8 + (H - 8) * (hi - v) / (hi - lo);
  const slot = days.length > 1 ? Math.min(...days.slice(1).map((d, i) => X(d) - X(days[i]))) : W;
  let s = '';
  const picked = days.includes(pick);
  if (picked) s += `<line class="pk" x1="${X(pick).toFixed(1)}" x2="${X(pick).toFixed(1)}" y1="0" y2="${H}" stroke="var(--faint)" stroke-width="1.5"/>`;
  const near = (v) => spec.line != null && Math.abs(Y(v) - Y(spec.line)) < 14;
  for (const v of ticks) s += `<line x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/>` + (near(v) ? '' : `<text ${FONT} x="0" y="${Y(v) + 4}" font-size="12" font-weight="500" fill="var(--sub)">${esc(spec.tick(v))}</text>`);
  if (spec.line != null) s += `<line x1="${L}" x2="${W}" y1="${Y(spec.line)}" y2="${Y(spec.line)}" stroke="var(--del-ink)" stroke-dasharray="4 4" stroke-width="1.5"/><text ${FONT} x="0" y="${Y(spec.line) + 4}" font-size="12" font-weight="600" fill="var(--del-ink)">${esc(spec.tick(spec.line))}</text>`;
  const named = series.length < 3 && slot >= 36, dots = slot >= 14;
  series.forEach((ln, i) => {
    const pts = ln.pts, n = pts.length, at = (p) => `${X(p.day).toFixed(1)},${Y(p.value).toFixed(1)}`;
    if (!n) return;
    const end = `fill="none" stroke="var(--c)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"`;
    s += `<g style="${ln.vars}"><polyline class="ln" data-baby="${esc(ln.id)}" ${end} points="${pts.map(at).join(' ')}"/>`;
    for (const p of pts) if (dots || p.day === pick || p === pts[n - 1]) s += `<circle cx="${X(p.day).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="${p.day === pick ? 6 : 4}" fill="var(--c)" stroke="var(--card)" stroke-width="2"/>`;
    s += '</g>';
    if (named) for (const p of pts) {
      const other = series.length > 1 && series[1 - i].pts.find((q) => q.day === p.day);
      const under = other && (other.value > p.value || (other.value === p.value && i === 1)), y = Y(p.value) + (under ? 20 : -11);
      if (other && other.value === p.value && i === 1) continue; // 같은 값은 한 번만
      s += `<text ${FONT} x="${X(p.day).toFixed(1)}" y="${Math.min(H - 3, Math.max(11, y)).toFixed(1)}" font-size="12" font-weight="${p.day === pick ? 700 : 600}" fill="var(--ink)" stroke="var(--card)" stroke-width="4" paint-order="stroke" text-anchor="middle">${esc(spec.short(p.value))}</text>`;
    }
  });
  let lastX = Infinity;
  for (const d of [...days].reverse()) { if (lastX - X(d) < 46) continue; lastX = X(d); s += `<text ${FONT} x="${X(d).toFixed(1)}" y="${H + 18}" font-size="12" font-weight="${d === pick ? 700 : 500}" fill="var(${d === pick ? '--ink' : '--sub'})" text-anchor="middle">${esc(spec.label(d))}</text>`; }
  svg.setAttribute('viewBox', `0 0 ${W} ${H + 24}`);
  svg.innerHTML = s;
  svg._at = (x) => days.reduce((a, d) => (Math.abs(X(d) - x) < Math.abs(X(a) - x) ? d : a), days[0]);
}
