/* SALUS chart library — inline SVG, monochrome, no dependencies. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmt = (v, nd = 1) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('ru-RU', { minimumFractionDigits: nd, maximumFractionDigits: nd });
};
export const fmtInt = (v) => (v === null || v === undefined ? '—' : Math.round(Number(v)).toLocaleString('ru-RU'));
export const fmtCompact = (v) => {
  if (v === null || v === undefined) return '—';
  if (Math.abs(v) < 1000) return Math.round(v).toLocaleString('ru-RU');
  return new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
};
export const fmtDuration = (min) => {
  if (min === null || min === undefined) return '—';
  const t = Math.round(min);
  return `${Math.floor(t / 60)} ч ${String(t % 60).padStart(2, '0')} мин`;
};

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export function tipAttr(title, lines) {
  return `data-tip="${encodeURIComponent(JSON.stringify({ title, lines: lines || [] }))}"`;
}

function parseBucket(s) {
  if (!s) return new Date(NaN);
  if (s.length === 13 && s[10] === 'T') return new Date(s + ':00');
  if (s.length === 7) return new Date(s + '-01T00:00:00');
  return new Date(s + 'T00:00:00');
}
export function fmtBucket(s, interval = 'day') {
  if (!s) return '';
  const d = parseBucket(s);
  if (Number.isNaN(d.getTime())) return s;
  if (interval === 'hour') return `${String(d.getHours()).padStart(2, '0')}:00`;
  if (interval === 'month') return `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function fmtDateLong(s) {
  const d = parseBucket(s);
  if (Number.isNaN(d.getTime())) return s || '';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

export function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { lo: 0, hi: 1, ticks: [0, 1] };
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad; max += pad;
  }
  const span = max - min;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 0.001; v += step) ticks.push(Number(v.toFixed(10)));
  return { lo, hi, ticks, step };
}

function pathSegments(points, x, y) {
  let d = '';
  let pen = false;
  for (const p of points) {
    if (p.value === null || p.value === undefined || Number.isNaN(p.value)) { pen = false; continue; }
    const px = x(p.i), py = y(p.value);
    d += `${pen ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)} `;
    pen = true;
  }
  return d;
}

function xLabelsFor(points, plot, fmt) {
  const n = points.length;
  if (!n) return '';
  const maxLabels = 7;
  const step = Math.max(1, Math.ceil(n / maxLabels));
  let out = '';
  for (let i = 0; i < n; i += step) {
    const x = plot.x0 + (n === 1 ? plot.w / 2 : (i / (n - 1)) * plot.w);
    out += `<text x="${x.toFixed(1)}" y="${plot.y0 + plot.h + 16}" text-anchor="middle">${esc(fmt(points[i].bucket))}</text>`;
  }
  return out;
}

function frame({ width = 960, height = 280, unit = '', label = '', m = { l: 52, r: 14, t: 14, b: 26 } }) {
  const plot = { x0: m.l, y0: m.t, w: width - m.l - m.r, h: height - m.t - m.b };
  return { width, height, plot, m };
}

function yAxis({ plot, extent, fmtY, zero = false, topLabel = '' }) {
  let { lo, hi, ticks } = niceTicks(extent[0], extent[1], 4);
  if (zero) lo = Math.min(0, lo);
  const y = (v) => plot.y0 + plot.h - ((v - lo) / (hi - lo)) * plot.h;
  let out = '';
  for (const t of ticks) {
    if (t < lo - 1e-9 || t > hi + 1e-9) continue;
    const py = y(t);
    out += `<line class="grid-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${py.toFixed(1)}" y2="${py.toFixed(1)}"/>`;
    out += `<text x="${plot.x0 - 8}" y="${(py + 3).toFixed(1)}" text-anchor="end">${esc(fmtY(t))}</text>`;
  }
  return { out, y, lo, hi };
}

/* ---------------- sparkline ---------------- */
export function sparkline(series, { width = 240, height = 44, unit = '', nd = 1 } = {}) {
  const pts = (series || []).map((p, i) => ({ i, value: p.value, bucket: p.bucket }));
  const vals = pts.filter((p) => p.value !== null && p.value !== undefined).map((p) => p.value);
  if (!vals.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" aria-hidden="true"><line class="grid-line" x1="0" x2="${width}" y1="${height / 2}" y2="${height / 2}" stroke-dasharray="2 3"/></svg>`;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= Math.abs(lo) * 0.05 || 1; hi += Math.abs(hi) * 0.05 || 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const x = (i) => (pts.length === 1 ? width / 2 : (i / (pts.length - 1)) * (width - 2) + 1);
  const y = (v) => height - 3 - ((v - lo) / (hi - lo)) * (height - 6);
  const d = pathSegments(pts, x, y);
  const first = pts.findIndex((p) => p.value !== null && p.value !== undefined);
  let last = pts.length - 1;
  while (last > 0 && (pts[last].value === null || pts[last].value === undefined)) last--;
  const area = d ? `<path class="data-area" d="${d}L${x(last).toFixed(1)} ${height} L${x(first).toFixed(1)} ${height} Z"/>` : '';
  const dots = pts.map((p) => p.value === null || p.value === undefined ? '' : `<rect class="hit" x="${(x(p.i) - 3).toFixed(1)}" y="0" width="6" height="${height}" ${tipAttr(fmtDateLong(p.bucket), [`${fmt(p.value, nd)} ${unit}`])}/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Динамика">${area}<path class="data-line" d="${d}"/>${dots}</svg>`;
}

/* ---------------- line chart (with band & baseline) ---------------- */
export function lineChart({ points = [], unit = '', height = 280, width = 960, label = 'График', baseline = null, band = false, zero = false, nd = 1, secondSeries = null, yLabel = '', xFormat = null }) {
  const f = frame({ width, height, unit, label });
  const { plot } = f;
  const n = points.length;
  if (!n) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных за период</text></svg>`;
  const data = points.map((p, i) => ({ p, i, value: p.value }));
  const all = [];
  for (const p of data) {
    if (p.value !== null && p.value !== undefined) all.push(p.value);
    if (band) { if (p.p.min != null) all.push(p.p.min); if (p.p.max != null) all.push(p.p.max); }
    if (secondSeries && p.p.value2 != null) all.push(p.p.value2);
  }
  const basePts = baseline && baseline.points ? baseline.points : [];
  for (const b of basePts) { all.push(b.low, b.high); }
  if (!all.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных за период</text></svg>`;
  const ext = [Math.min(...all), Math.max(...all)];
  const ax = yAxis({ plot, extent: ext, fmtY: (v) => fmtCompact(v), zero });
  const x = (i) => plot.x0 + (n === 1 ? plot.w / 2 : (i / (n - 1)) * plot.w);
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += ax.out;

  // baseline band
  const baseByBucket = new Map(basePts.map((b) => [b.bucket, b]));
  const bvals = data.map((d) => ({ i: d.i, b: baseByBucket.get(d.p.bucket) }));
  if (basePts.length) {
    let seg = [];
    const flush = () => {
      if (seg.length > 1) {
        const up = seg.map((s) => `${x(s.i).toFixed(1)},${ax.y(s.b.high).toFixed(1)}`).join(' ');
        const dn = [...seg].reverse().map((s) => `${x(s.i).toFixed(1)},${ax.y(s.b.low).toFixed(1)}`).join(' ');
        out += `<polygon class="base-band" points="${up} ${dn}"/>`;
        const med = seg.map((s, k) => `${k ? 'L' : 'M'}${x(s.i).toFixed(1)} ${ax.y(s.b.median).toFixed(1)}`).join(' ');
        out += `<path class="base-line" d="${med}"/>`;
      }
      seg = [];
    };
    for (const v of bvals) { if (v.b) seg.push(v); else flush(); }
    flush();
  }

  // range band
  if (band) {
    let seg = [];
    const flush = () => {
      if (seg.length > 1) {
        const up = seg.map((s) => `${x(s.i).toFixed(1)},${ax.y(s.max).toFixed(1)}`).join(' ');
        const dn = [...seg].reverse().map((s) => `${x(s.i).toFixed(1)},${ax.y(s.min).toFixed(1)}`).join(' ');
        out += `<polygon class="data-band" points="${up} ${dn}"/>`;
      }
      seg = [];
    };
    for (const d of data) { if (d.p.min != null && d.p.max != null) seg.push({ i: d.i, min: d.p.min, max: d.p.max }); else flush(); }
    flush();
  }

  if (zero) out += `<line class="zero-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${ax.y(0).toFixed(1)}" y2="${ax.y(0).toFixed(1)}"/>`;

  const lineD = pathSegments(data, x, ax.y);
  out += `<path class="data-line" d="${lineD}"/>`;
  if (secondSeries) {
    const pts2 = data.map((d) => ({ i: d.i, value: d.p.value2 }));
    out += `<path class="data-line secondary dashed" d="${pathSegments(pts2, x, ax.y)}"/>`;
  }
  // dots for sparse data
  const realCount = data.filter((d) => d.value != null).length;
  if (realCount <= 40) {
    for (const d of data) if (d.value != null) out += `<circle class="data-dot" cx="${x(d.i).toFixed(1)}" cy="${ax.y(d.value).toFixed(1)}" r="2.4"/>`;
  }
  out += xLabelsFor(points, plot, xFormat || ((b) => fmtBucket(b)));
  // hover hits
  const hitW = Math.max(2, plot.w / n);
  if (n <= 1200) {
    for (const d of data) {
      const p = d.p;
      const lines = [];
      if (p.value != null) lines.push(`${fmt(p.value, nd)} ${unit}`);
      if (band && p.min != null && p.max != null) lines.push(`диапазон ${fmt(p.min, nd)}–${fmt(p.max, nd)} ${unit}`);
      const b = baseByBucket.get(p.bucket);
      if (b) lines.push(`норма ${fmt(b.low, nd)}–${fmt(b.high, nd)} (медиана ${fmt(b.median, nd)})`);
      if (p.count === 0) lines.push('нет измерений');
      out += `<rect class="hit" data-bucket="${esc(p.bucket)}" x="${(x(d.i) - hitW / 2).toFixed(1)}" y="${plot.y0}" width="${hitW.toFixed(1)}" height="${plot.h}" ${tipAttr(fmtDateLong(p.bucket), lines)}/>`;
    }
  }
  out += '</svg>';
  return out;
}

/* ---------------- bar chart ---------------- */
export function barChart({ points = [], unit = '', height = 260, width = 960, label = 'Столбцы', nd = 1, goal = null, zero = true, highlight = null }) {
  const f = frame({ width, height, label });
  const { plot } = f;
  const n = points.length;
  if (!n) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных за период</text></svg>`;
  const vals = points.map((p) => p.value).filter((v) => v != null);
  if (!vals.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных за период</text></svg>`;
  const ext = [Math.min(0, ...vals), Math.max(...vals, goal || 0)];
  const ax = yAxis({ plot, extent: ext, fmtY: (v) => fmtCompact(v), zero });
  const slot = plot.w / n;
  const bw = Math.max(1.5, Math.min(28, slot * 0.72));
  const baseY = ax.y(Math.max(0, ax.lo));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${ax.out}`;
  if (goal != null) {
    const gy = ax.y(goal);
    out += `<line class="zero-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}"/>`;
    out += `<text x="${plot.x0 + plot.w}" y="${(gy - 5).toFixed(1)}" text-anchor="end">цель ${esc(fmt(goal, nd))}</text>`;
  }
  points.forEach((p, i) => {
    const cx = plot.x0 + slot * i + slot / 2;
    if (p.value == null) {
      out += `<line class="zero-line" x1="${(cx - 1).toFixed(1)}" x2="${(cx + 1).toFixed(1)}" y1="${baseY.toFixed(1)}" y2="${baseY.toFixed(1)}"/>`;
    } else {
      const y0 = ax.y(Math.max(0, p.value));
      const h = Math.max(0.8, Math.abs(baseY - y0));
      const cls = highlight != null ? (p.bucket === highlight ? 'data-bar' : 'data-bar muted') : 'data-bar';
      out += `<rect class="${cls}" x="${(cx - bw / 2).toFixed(1)}" y="${(p.value >= 0 ? y0 : baseY).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"/>`;
    }
    const hw = Math.max(slot, 4);
    out += `<rect class="hit" x="${(cx - hw / 2).toFixed(1)}" y="${plot.y0}" width="${hw.toFixed(1)}" height="${plot.h}" ${tipAttr(fmtDateLong(p.bucket), [p.value == null ? 'нет измерений' : `${fmt(p.value, nd)} ${unit}`])}/>`;
  });
  out += xLabelsFor(points, plot, (b) => fmtBucket(b));
  out += '</svg>';
  return out;
}

/* ---------------- stacked bars ---------------- */
let _uid = 0;
export function patternDefs(id, specs) {
  // specs: [{key, kind:'solid'|'hatch'|'dots'|'lines'|'hollow'}]
  let out = `<defs>`;
  for (const s of specs) {
    if (s.kind === 'hatch') {
      out += `<pattern id="${id}-${s.key}" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--data-1)" stroke-width="1.6"/></pattern>`;
    } else if (s.kind === 'dots') {
      out += `<pattern id="${id}-${s.key}" patternUnits="userSpaceOnUse" width="5" height="5"><rect width="5" height="5" fill="var(--surface)"/><circle cx="2" cy="2" r="1.1" fill="var(--data-2)"/></pattern>`;
    } else if (s.kind === 'lines') {
      out += `<pattern id="${id}-${s.key}" patternUnits="userSpaceOnUse" width="5" height="5"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="2.5" x2="5" y2="2.5" stroke="var(--data-2)" stroke-width="1.4"/></pattern>`;
    } else if (s.kind === 'hollow') {
      out += `<pattern id="${id}-${s.key}" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="4" height="4" fill="var(--surface)"/><rect x="0.8" y="0.8" width="2.4" height="2.4" fill="var(--data-3)"/></pattern>`;
    }
  }
  out += '</defs>';
  return out;
}

export function stackedBars({ points = [], keys = [], label = 'Состав', height = 260, width = 960, unit = '', keysLabels = {}, heightPxPerUnit = null }) {
  const f = frame({ width, height, label });
  const { plot } = f;
  const n = points.length;
  const id = `st${++_uid}`;
  const kinds = [
    { key: 'deep', kind: 'solid' }, { key: 'core', kind: 'hatch' }, { key: 'rem', kind: 'dots' },
    { key: 'awake', kind: 'lines' }, { key: 'asleep', kind: 'lines' }, { key: 'inbed', kind: 'hollow' },
  ];
  const specs = keys.map((k) => ({ key: k, kind: (kinds.find((x) => x.key === k) || { kind: k === keys[0] ? 'solid' : 'hatch' }).kind }));
  const totals = points.map((p) => keys.reduce((s, k) => s + (p.values?.[k] || 0), 0));
  if (!n || !totals.some((t) => t > 0)) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const maxTotal = Math.max(...totals) || 1;
  const ax = yAxis({ plot, extent: [0, maxTotal], fmtY: (v) => fmtCompact(v), zero: true });
  const slot = plot.w / n;
  const bw = Math.max(2, Math.min(22, slot * 0.72));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${patternDefs(id, specs)}${ax.out}`;
  points.forEach((p, i) => {
    const cx = plot.x0 + slot * i + slot / 2;
    let yCursor = ax.y(0);
    const lines = [`сумма ${fmt(totals[i], 1)} ${unit}`];
    for (const k of keys) {
      const v = p.values?.[k] || 0;
      if (v <= 0) continue;
      const h = (v / (ax.hi - ax.lo)) * plot.h;
      const fill = specs.find((s) => s.key === k).kind === 'solid' ? 'var(--data-1)' : specs.find((s) => s.key === k).kind === 'hollow' ? 'var(--surface-raised)' : `url(#${id}-${k})`;
      out += `<rect class="data-bar" x="${(cx - bw / 2).toFixed(1)}" y="${(yCursor - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" stroke="var(--surface)" stroke-width="0.6"/>`;
      yCursor -= h;
      lines.push(`${keysLabels[k] || k}: ${fmt(v, 1)} ${unit}`);
    }
    const hw = Math.max(slot, 4);
    out += `<rect class="hit" x="${(cx - hw / 2).toFixed(1)}" y="${plot.y0}" width="${hw.toFixed(1)}" height="${plot.h}" ${tipAttr(fmtDateLong(p.bucket), lines)}/>`;
  });
  out += xLabelsFor(points, plot, (b) => fmtBucket(b));
  out += '</svg>';
  return out;
}

/* ---------------- histogram ---------------- */
export function histogram({ bins = [], unit = '', height = 220, width = 520, label = 'Распределение', nd = 1 }) {
  const f = frame({ width, height, label, m: { l: 44, r: 10, t: 12, b: 30 } });
  const { plot } = f;
  if (!bins.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const ax = yAxis({ plot, extent: [0, Math.max(...bins.map((b) => b.count)) || 1], fmtY: (v) => fmtCompact(v), zero: true });
  const slot = plot.w / bins.length;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${ax.out}`;
  bins.forEach((b, i) => {
    const y0 = ax.y(b.count || 0);
    const h = ax.y(0) - y0;
    const bw = Math.max(1, slot * 0.86);
    out += `<rect class="data-bar" x="${(plot.x0 + slot * i + (slot - bw) / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"/>`;
    out += `<rect class="hit" x="${(plot.x0 + slot * i).toFixed(1)}" y="${plot.y0}" width="${slot.toFixed(1)}" height="${plot.h}" ${tipAttr(`${fmt(b.from, nd)}–${fmt(b.to, nd)} ${unit}`, [`измерений: ${b.count}`])}/>`;
    if (bins.length <= 8) out += `<text x="${(plot.x0 + slot * i + slot / 2).toFixed(1)}" y="${(plot.y0 + plot.h + 14).toFixed(1)}" text-anchor="middle">${esc(fmt(b.from, nd))}</text>`;
  });
  if (bins.length > 1) {
    out += `<text x="${plot.x0}" y="${plot.y0 + plot.h + 24}" text-anchor="start">${esc(fmt(bins[0].from, nd))}</text>`;
    out += `<text x="${plot.x0 + plot.w}" y="${plot.y0 + plot.h + 24}" text-anchor="end">${esc(fmt(bins[bins.length - 1].to, nd))} ${esc(unit)}</text>`;
  }
  out += '</svg>';
  return out;
}

/* ---------------- dot plot ---------------- */
export function dotPlot({ points = [], unit = '', height = 220, width = 960, label = 'Измерения', nd = 1, yExtent = null }) {
  const f = frame({ width, height, label });
  const { plot } = f;
  if (!points.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const times = points.map((p) => new Date(p.t).getTime());
  const vals = points.map((p) => p.v).filter((v) => v != null);
  const ext = yExtent || [Math.min(...vals), Math.max(...vals)];
  const ax = yAxis({ plot, extent: ext, fmtY: (v) => fmtCompact(v), zero: false });
  const t0 = Math.min(...times), t1 = Math.max(...times) || t0 + 1;
  const x = (t) => plot.x0 + ((t - t0) / (t1 - t0 || 1)) * plot.w;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${ax.out}`;
  for (const p of points) {
    const t = new Date(p.t).getTime();
    const cx = x(t), cy = ax.y(p.v);
    out += `<circle class="data-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.6" opacity="0.82" ${tipAttr(p.t.slice(0, 16).replace('T', ' '), [`${fmt(p.v, nd)} ${unit}`])}/>`;
  }
  out += `<line class="axis-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${plot.y0 + plot.h}" y2="${plot.y0 + plot.h}"/>`;
  out += `<text x="${plot.x0}" y="${plot.y0 + plot.h + 16}">${esc(points[0].t.slice(0, 10))}</text>`;
  out += `<text x="${plot.x0 + plot.w}" y="${plot.y0 + plot.h + 16}" text-anchor="end">${esc(points[points.length - 1].t.slice(0, 10))}</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- scatter ---------------- */
export function scatterChart({ points = [], xLabel = 'X', yLabel = 'Y', height = 320, width = 520, label = 'Диаграмма рассеяния', fit = false, unitX = '', unitY = '' }) {
  const f = frame({ width, height, label, m: { l: 52, r: 14, t: 14, b: 36 } });
  const { plot } = f;
  if (!points.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Недостаточно данных</text></svg>`;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const xext = niceTicks(Math.min(...xs), Math.max(...xs), 4);
  const yext = niceTicks(Math.min(...ys), Math.max(...ys), 4);
  const sx = (v) => plot.x0 + ((v - xext.lo) / (xext.hi - xext.lo)) * plot.w;
  const sy = (v) => plot.y0 + plot.h - ((v - yext.lo) / (yext.hi - yext.lo)) * plot.h;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (const t of yext.ticks) {
    out += `<line class="grid-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${sy(t).toFixed(1)}" y2="${sy(t).toFixed(1)}"/><text x="${plot.x0 - 8}" y="${(sy(t) + 3).toFixed(1)}" text-anchor="end">${esc(fmtCompact(t))}</text>`;
  }
  for (const t of xext.ticks) {
    out += `<line class="grid-line" x1="${sx(t).toFixed(1)}" x2="${sx(t).toFixed(1)}" y1="${plot.y0}" y2="${plot.y0 + plot.h}"/><text x="${sx(t).toFixed(1)}" y="${plot.y0 + plot.h + 15}" text-anchor="middle">${esc(fmtCompact(t))}</text>`;
  }
  out += `<line class="axis-line" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${plot.y0 + plot.h}" y2="${plot.y0 + plot.h}"/>`;
  for (const p of points) {
    out += `<circle class="data-dot" cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="2.8" opacity="0.78" ${tipAttr(p[2] ? fmtDateLong(p[2]) : '', [`${xLabel}: ${fmt(p[0], 2)} ${unitX}`, `${yLabel}: ${fmt(p[1], 2)} ${unitY}`])}/>`;
  }
  if (fit && points.length > 2) {
    const n = points.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
    if (den) {
      const b = num / den, a = my - b * mx;
      const x1 = xext.lo, x2 = xext.hi;
      out += `<line class="data-line dashed" x1="${sx(x1).toFixed(1)}" y1="${sy(a + b * x1).toFixed(1)}" x2="${sx(x2).toFixed(1)}" y2="${sy(a + b * x2).toFixed(1)}"/>`;
    }
  }
  out += `<text x="${plot.x0 + plot.w}" y="${height - 4}" text-anchor="end">${esc(xLabel)} ${unitX ? '· ' + esc(unitX) : ''}</text>`;
  out += `<text x="${plot.x0 - 44}" y="${plot.y0 + 4}" text-anchor="start">${esc(yLabel)}</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- calendar heatmap ---------------- */
export function calendarHeatmap({ days = {}, from, to, unit = '', label = 'Календарь', width = 960, nd = 0, goal = null }) {
  const start = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  const first = new Date(start); first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const last = new Date(end); last.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
  const weeks = Math.round((last - first) / 86400000 / 7) + 1;
  const cell = Math.max(8, Math.min(22, Math.floor((width - 34) / weeks) - 3));
  const gap = 3;
  const left = 30, top = 20;
  const h = top + 7 * (cell + gap) + 6;
  const vals = Object.values(days).filter((v) => v != null && v > 0).sort((a, b) => a - b);
  const q = (p) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(p * (vals.length - 1)))] : 0;
  const th = [q(0.2), q(0.4), q(0.6), q(0.8)];
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(label)}">`;
  for (let w = 0; w < weeks; w++) {
    const d = new Date(first); d.setDate(d.getDate() + w * 7);
    if (d.getDate() <= 7 && w > 0) {
      out += `<text x="${left + w * (cell + gap)}" y="11">${esc(MONTHS[d.getMonth()])}</text>`;
    }
  }
  ['Пн', 'Ср', 'Пт'].forEach((nm, idx) => {
    out += `<text x="0" y="${top + (idx * 2) * (cell + gap) + cell * 0.75}">${nm}</text>`;
  });
  for (let w = 0; w < weeks; w++) {
    for (let k = 0; k < 7; k++) {
      const d = new Date(first); d.setDate(d.getDate() + w * 7 + k);
      if (d < start || d > end) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const v = days[key];
      let op = 0;
      if (v != null && v > 0) { op = v <= th[0] ? 0.24 : v <= th[1] ? 0.42 : v <= th[2] ? 0.64 : v <= th[3] ? 0.82 : 0.96; }
      const x = left + w * (cell + gap), y = top + k * (cell + gap);
      out += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="${v != null && v > 0 ? 'var(--data-1)' : 'var(--surface-raised)'}" opacity="${v != null && v > 0 ? op : 1}" stroke="var(--border)" stroke-width="0.5"/>`;
      out += `<rect class="hit" x="${x}" y="${y}" width="${cell}" height="${cell}" ${tipAttr(`${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`, [v != null && v > 0 ? `${fmt(v, nd)} ${unit}` : 'нет измерений'])}/>`;
    }
  }
  out += '</svg>';
  return out;
}

/* ---------------- hourly heatmap ---------------- */
export function hourlyHeatmap({ cells = [], label = 'Паттерн по часам', width = 760, height = 230, unit = '', nd = 0, weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] }) {
  const left = 34, top = 10, bottom = 22, right = 8;
  const cw = (width - left - right) / 24;
  const ch = (height - top - bottom) / 7;
  const map = new Map();
  for (const c of cells) map.set(`${c.weekday}-${c.hour}`, c);
  const vals = cells.map((c) => c.value).filter((v) => v != null);
  if (!vals.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (let k = 0; k < 7; k++) out += `<text x="0" y="${(top + k * ch + ch * 0.62).toFixed(1)}">${weekdays[k]}</text>`;
  for (let h = 0; h < 24; h++) {
    if (h % 3 === 0) out += `<text x="${(left + h * cw + cw / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle">${String(h).padStart(2, '0')}</text>`;
    for (let k = 0; k < 7; k++) {
      const c = map.get(`${k + 1}-${h}`);
      const v = c?.value;
      const op = v == null ? 0 : 0.14 + 0.82 * ((v - lo) / (hi - lo || 1));
      out += `<rect x="${(left + h * cw + 1).toFixed(1)}" y="${(top + k * ch + 1).toFixed(1)}" width="${(cw - 2).toFixed(1)}" height="${(ch - 2).toFixed(1)}" fill="${v == null ? 'var(--surface-raised)' : 'var(--data-1)'}" opacity="${v == null ? 1 : op.toFixed(2)}" stroke="var(--border)" stroke-width="0.5"/>`;
      out += `<rect class="hit" x="${(left + h * cw).toFixed(1)}" y="${(top + k * ch).toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" ${tipAttr(`${weekdays[k]} ${String(h).padStart(2, '0')}:00`, [v == null ? 'нет данных' : `${fmt(v, nd)} ${unit}` + (c.count ? ` · n=${c.count}` : '')])}/>`;
    }
  }
  out += '</svg>';
  return out;
}

/* ---------------- radial clock ---------------- */
export function radialClock({ data = [], label = '24 часа', width = 440, height = 440, unit = '', centerValue = '', centerLabel = '' }) {
  const cx = width / 2, cy = height / 2, r0 = 78, rMax = 172;
  const vals = data.map((d) => d.value ?? 0);
  const max = Math.max(...vals, 1);
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<circle cx="${cx}" cy="${cy}" r="${rMax + 12}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${r0}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  for (let h = 0; h < 24; h++) {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + Math.cos(a) * (rMax + 6), y1 = cy + Math.sin(a) * (rMax + 6);
    const x2 = cx + Math.cos(a) * (rMax + 12), y2 = cy + Math.sin(a) * (rMax + 12);
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--border-strong)" stroke-width="${h % 6 === 0 ? 1.6 : 0.8}"/>`;
    if (h % 6 === 0) {
      const lx = cx + Math.cos(a) * (rMax + 28), ly = cy + Math.sin(a) * (rMax + 28);
      out += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle">${String(h).padStart(2, '0')}</text>`;
    }
  }
  const byHour = new Map(data.map((d) => [d.hour, d.value]));
  for (let h = 0; h < 24; h++) {
    const v = byHour.get(h);
    if (v == null) continue;
    const a0 = ((h + 0.08) / 24) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((h + 0.92) / 24) * Math.PI * 2 - Math.PI / 2;
    const rr = r0 + 6 + ((v / max) ** 0.8) * (rMax - r0 - 14);
    const x1 = cx + Math.cos(a0) * r0, y1 = cy + Math.sin(a0) * r0;
    const x2 = cx + Math.cos(a1) * r0, y2 = cy + Math.sin(a1) * r0;
    const x3 = cx + Math.cos(a1) * rr, y3 = cy + Math.sin(a1) * rr;
    const x4 = cx + Math.cos(a0) * rr, y4 = cy + Math.sin(a0) * rr;
    const large = 0;
    out += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${r0} ${r0} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${rr.toFixed(1)} ${rr.toFixed(1)} 0 ${large} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z" fill="var(--data-1)" opacity="0.88" ${tipAttr(`${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`, [`${fmt(v, 0)} ${unit}`])}/>`;
  }
  out += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" style="font-size:22px;fill:var(--text);font-weight:500">${esc(centerValue)}</text>`;
  out += `<text x="${cx}" y="${cy + 14}" text-anchor="middle" style="font-size:9px;letter-spacing:.1em">${esc(centerLabel)}</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- circadian dial (multi-track) ---------------- */
export function circadianDial({ sleepStages = [], stepsByHour = [], hrByHour = [], workouts = [], width = 560, height = 560 }) {
  const cx = width / 2, cy = height / 2;
  const tracks = [
    { key: 'sleep', r0: 210, r1: 232, label: 'Сон' },
    { key: 'steps', r0: 168, r1: 198, label: 'Шаги' },
    { key: 'hr', r0: 128, r1: 156, label: 'Пульс' },
    { key: 'workout', r0: 96, r1: 116, label: 'Тренировки' },
  ];
  const ang = (h) => (h / 24) * Math.PI * 2 - Math.PI / 2;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Циркадный циферблат">`;
  for (const t of tracks) {
    out += `<circle cx="${cx}" cy="${cy}" r="${t.r1}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
    out += `<circle cx="${cx}" cy="${cy}" r="${t.r0}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  }
  out += `<circle cx="${cx}" cy="${cy}" r="${tracks[0].r1 + 10}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  for (let h = 0; h < 24; h++) {
    const a = ang(h);
    const x1 = cx + Math.cos(a) * (tracks[0].r1 + 6), y1 = cy + Math.sin(a) * (tracks[0].r1 + 6);
    const x2 = cx + Math.cos(a) * (tracks[0].r1 + 10), y2 = cy + Math.sin(a) * (tracks[0].r1 + 10);
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--border-strong)" stroke-width="${h % 6 === 0 ? 1.5 : 0.7}"/>`;
    if (h % 3 === 0) {
      const lx = cx + Math.cos(a) * (tracks[0].r1 + 26), ly = cy + Math.sin(a) * (tracks[0].r1 + 26);
      out += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle">${String(h).padStart(2, '0')}</text>`;
    }
  }
  const arcPath = (r0, r1, h0, h1) => {
    const a0 = ang(h0), a1 = ang(h1);
    const large = h1 - h0 > 12 ? 1 : 0;
    const x1 = cx + Math.cos(a0) * r1, y1 = cy + Math.sin(a0) * r1;
    const x2 = cx + Math.cos(a1) * r1, y2 = cy + Math.sin(a1) * r1;
    const x3 = cx + Math.cos(a1) * r0, y3 = cy + Math.sin(a1) * r0;
    const x4 = cx + Math.cos(a0) * r0, y4 = cy + Math.sin(a0) * r0;
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r1} ${r1} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${r0} ${r0} 0 ${large} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
  };
  // sleep stages
  for (const st of sleepStages) {
    const a = new Date(st.start), b = new Date(st.end);
    let h0 = a.getHours() + a.getMinutes() / 60;
    let h1 = b.getHours() + b.getMinutes() / 60;
    const dur = (b - a) / 3600000;
    if (h1 < h0) h1 += 24;
    if (dur <= 0 || dur > 24) continue;
    const t = tracks[0];
    const fills = { deep: 'var(--data-1)', core: 'url(#dial-hatch)', rem: 'url(#dial-dots)', awake: 'url(#dial-hollow)', asleep: 'var(--data-2)' };
    out += `<path d="${arcPath(t.r0, t.r1, h0, h1)}" fill="${fills[st.stage] || 'var(--data-2)'}" stroke="var(--surface)" stroke-width="0.8" ${tipAttr(st.stage, [`${st.start.slice(11, 16)}–${st.end.slice(11, 16)}`, `${Math.round(dur * 60)} мин`])}/>`;
  }
  // steps & hr density
  const drawBars = (arr, track, unit, scaleBase = 1, useThickness = false) => {
    if (!arr || !arr.length) return;
    const vals = arr.map((d) => d.value).filter((v) => v != null);
    const max = Math.max(...vals, 1);
    for (const d of arr) {
      if (d.value == null || d.value <= 0) continue;
      const f = Math.pow(d.value / max, 0.8);
      if (useThickness) {
        const mid = (track.r0 + track.r1) / 2;
        const half = Math.max(1.5, ((track.r1 - track.r0) / 2) * f);
        // angular width fixed 50 minutes
        const h0 = d.hour + 0.08, h1 = d.hour + 0.92;
        out += `<path d="${arcPath(mid - half, mid + half, h0, h1)}" fill="var(--data-1)" opacity="0.86" ${tipAttr(`${String(d.hour).padStart(2, '0')}:00`, [`${fmt(d.value, 0)} ${unit}`])}/>`;
      } else {
        const r1 = track.r0 + 4 + f * (track.r1 - track.r0 - 4);
        out += `<path d="${arcPath(track.r0, r1, d.hour + 0.08, d.hour + 0.92)}" fill="var(--data-1)" opacity="0.82" ${tipAttr(`${String(d.hour).padStart(2, '0')}:00`, [`${fmt(d.value, 0)} ${unit}`])}/>`;
      }
    }
  };
  out += `<defs>
    <pattern id="dial-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--data-1)" stroke-width="1.6"/></pattern>
    <pattern id="dial-dots" patternUnits="userSpaceOnUse" width="5" height="5"><rect width="5" height="5" fill="var(--surface)"/><circle cx="2" cy="2" r="1.1" fill="var(--data-2)"/></pattern>
    <pattern id="dial-hollow" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="4" height="4" fill="var(--surface)"/><rect x="0.8" y="0.8" width="2.4" height="2.4" fill="var(--data-3)"/></pattern>
  </defs>`;
  drawBars(stepsByHour, tracks[1], 'шагов');
  drawBars(hrByHour, tracks[2], 'bpm', 1, true);
  for (const w of workouts || []) {
    const a = new Date(w.start);
    const h0 = a.getHours() + a.getMinutes() / 60;
    const durH = Math.max(0.25, (w.durationMin || 30) / 60);
    out += `<path d="${arcPath(tracks[3].r0, tracks[3].r1, h0, h0 + durH)}" fill="var(--data-1)" ${tipAttr(w.title || 'Тренировка', [`${w.start?.slice(11, 16) || ''} · ${Math.round(w.durationMin || 0)} мин`])}/>`;
  }
  out += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" style="font-size:11px;fill:var(--text);letter-spacing:.12em">24 H</text>`;
  out += `<text x="${cx}" y="${cy + 14}" text-anchor="middle" style="font-size:9px">циркадный профиль</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- hypnogram ---------------- */
export function hypnogram({ stages = [], from, to, width = 960, height = 260, label = 'Гипнограмма' }) {
  const rows = [['awake', 'Бодрствование'], ['rem', 'REM-сон'], ['core', 'Базовый сон'], ['deep', 'Глубокий сон']];
  const left = 118, right = 14, top = 14, bottom = 30;
  const plotW = width - left - right, plotH = height - top - bottom;
  const rowH = plotH / rows.length;
  if (!stages.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет стадий сна</text></svg>`;
  const t0 = new Date(from).getTime(), t1 = new Date(to).getTime();
  const x = (t) => left + ((new Date(t).getTime() - t0) / (t1 - t0 || 1)) * plotW;
  const fills = { awake: 'url(#hyp-hollow)', rem: 'url(#hyp-dots)', core: 'url(#hyp-hatch)', deep: 'var(--data-1)', asleep: 'var(--data-2)' };
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<defs>
    <pattern id="hyp-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--data-1)" stroke-width="1.6"/></pattern>
    <pattern id="hyp-dots" patternUnits="userSpaceOnUse" width="5" height="5"><rect width="5" height="5" fill="var(--surface)"/><circle cx="2" cy="2" r="1.1" fill="var(--data-2)"/></pattern>
    <pattern id="hyp-hollow" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="4" height="4" fill="var(--surface)"/><rect x="0.8" y="0.8" width="2.4" height="2.4" fill="var(--data-3)"/></pattern>
  </defs>`;
  rows.forEach(([key, nm], idx) => {
    const y = top + idx * rowH;
    out += `<line class="grid-line" x1="${left}" x2="${left + plotW}" y1="${y}" y2="${y}"/>`;
    out += `<text x="0" y="${(y + rowH * 0.62).toFixed(1)}">${esc(nm)}</text>`;
    for (const st of stages) {
      if (st.stage !== key) continue;
      const sx = Math.max(left, x(st.start)), ex = Math.min(left + plotW, x(st.end));
      if (ex <= sx) continue;
      const h = rowH * 0.64;
      const durMin = (new Date(st.end) - new Date(st.start)) / 60000;
      out += `<rect x="${sx.toFixed(1)}" y="${(y + rowH * 0.18).toFixed(1)}" width="${Math.max(1, ex - sx).toFixed(1)}" height="${h.toFixed(1)}" fill="${fills[key] || 'var(--data-2)'}" stroke="var(--surface)" stroke-width="0.5" ${tipAttr(nm, [`${st.start.slice(11, 16)}–${st.end.slice(11, 16)}`, `${Math.round(durMin)} мин`])}/>`;
    }
  });
  out += `<line class="axis-line" x1="${left}" x2="${left + plotW}" y1="${top + plotH}" y2="${top + plotH}"/>`;
  const span = t1 - t0;
  const step = span / 6;
  for (let i = 0; i <= 6; i++) {
    const tt = t0 + step * i;
    const d = new Date(tt);
    const lx = left + (i / 6) * plotW;
    out += `<text x="${lx.toFixed(1)}" y="${top + plotH + 17}" text-anchor="middle">${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</text>`;
  }
  out += '</svg>';
  return out;
}

/* ---------------- waterfall ---------------- */
export function waterfall({ base = 50, components = [], score = null, width = 520, height = 280, label = 'Декомпозиция индекса', unit = '' }) {
  const f = frame({ width, height, label, m: { l: 40, r: 12, t: 16, b: 46 } });
  const { plot } = f;
  const avail = components.filter((c) => c.available && c.contribution != null);
  if (!avail.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Компоненты ещё не рассчитаны</text></svg>`;
  let run = base;
  const bars = [{ key: 'base', label: 'База', start: 0, end: base, kind: 'base' }];
  for (const c of avail) {
    const start = Math.min(run, run + c.contribution);
    const end = Math.max(run, run + c.contribution);
    bars.push({ key: c.key, label: c.label, start, end, kind: c.contribution >= 0 ? 'pos' : 'neg', value: c.contribution });
    run += c.contribution;
  }
  bars.push({ key: 'score', label: 'Итог', start: 0, end: score ?? run, kind: 'total' });
  const maxV = Math.max(100, ...bars.map((b) => b.end));
  const ax = yAxis({ plot, extent: [0, maxV], fmtY: (v) => fmtCompact(v), zero: true });
  const slot = plot.w / bars.length;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${ax.out}`;
  bars.forEach((b, i) => {
    const cx = plot.x0 + slot * i + slot / 2;
    const bw = Math.min(44, slot * 0.62);
    const yTop = ax.y(b.end), yBot = ax.y(b.start);
    const h = Math.max(1, yBot - yTop);
    let fill = 'var(--data-1)';
    if (b.kind === 'neg') fill = 'url(#wf-hatch)';
    if (b.kind === 'base' || b.kind === 'total') fill = 'none';
    out += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" stroke="var(--data-1)" stroke-width="${b.kind === 'pos' ? 0 : 1.2}"/>`;
    if (b.kind !== 'pos' && b.kind !== 'neg') {
      out += `<text x="${cx.toFixed(1)}" y="${(yTop - 5).toFixed(1)}" text-anchor="middle" class="lbl-strong">${esc(fmt(b.end, 0))}</text>`;
    } else {
      out += `<text x="${cx.toFixed(1)}" y="${(Math.min(yTop, yBot) - 5).toFixed(1)}" text-anchor="middle">${b.value > 0 ? '+' : ''}${esc(fmt(b.value, 1))}</text>`;
    }
    const short = b.label.length > 12 ? b.label.split(' ')[0] : b.label;
    out += `<text x="${cx.toFixed(1)}" y="${plot.y0 + plot.h + 14}" text-anchor="middle">${esc(short)}</text>`;
    out += `<rect class="hit" x="${(cx - slot / 2).toFixed(1)}" y="${plot.y0}" width="${slot.toFixed(1)}" height="${plot.h}" ${tipAttr(b.label, [b.kind === 'base' ? `база индекса ${fmt(base, 0)}` : b.kind === 'total' ? `итоговый балл ${fmt(b.end, 1)} ${unit}` : `вклад ${b.value > 0 ? '+' : ''}${fmt(b.value, 1)} баллов`])}/>`;
  });
  out += '<defs><pattern id="wf-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--data-1)" stroke-width="1.5"/></pattern></defs>';
  out += '</svg>';
  return out;
}

/* ---------------- bullet ---------------- */
export function bulletChart({ value = null, target = null, max = 100, title = '', unit = '', width = 520, height = 96 }) {
  const left = 0, right = 0, w = width - left - right;
  const y = 34, h = 14;
  if (value == null) return `<div class="muted mono" style="font-size:11px">${esc(title)}: нет данных</div>`;
  const pct = Math.max(0, Math.min(1, value / (max || 1)));
  const tpct = target != null ? Math.max(0, Math.min(1, target / (max || 1))) : null;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`;
  out += `<text x="0" y="14" style="fill:var(--text-secondary);font-size:10px">${esc(title)}</text>`;
  out += `<rect x="0" y="${y}" width="${w}" height="${h}" fill="var(--surface-raised)" stroke="var(--border-strong)" stroke-width="1"/>`;
  out += `<rect x="0.5" y="${y + 0.5}" width="${(w * pct).toFixed(1)}" height="${h - 1}" fill="var(--data-1)"/>`;
  if (tpct != null) out += `<line x1="${(w * tpct).toFixed(1)}" x2="${(w * tpct).toFixed(1)}" y1="${y - 5}" y2="${y + h + 5}" stroke="var(--text)" stroke-width="2"/>`;
  out += `<text x="${w}" y="${y + h + 18}" text-anchor="end">${esc(fmt(value, 0))} ${esc(unit)}${target != null ? ` · цель ${esc(fmt(target, 0))}` : ''}</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- route map ---------------- */
export function routeMap({ points = [], width = 520, height = 340, label = 'Маршрут' }) {
  if (!points || points.length < 2) return `<div class="state-block"><span class="state-title">Маршрут недоступен</span><span class="muted">В архиве нет GPX-точек для этой тренировки</span></div>`;
  const pad = 34;
  const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const midLat = (minLat + maxLat) / 2;
  const cos = Math.cos((midLat * Math.PI) / 180);
  const spanX = (maxLon - minLon) * cos || 1e-6, spanY = maxLat - minLat || 1e-6;
  const plotW = width - pad * 2, plotH = height - pad * 2 - 18;
  const scale = Math.min(plotW / spanX, plotH / spanY);
  const ox = pad + (plotW - spanX * scale) / 2, oy = pad + (plotH - spanY * scale) / 2;
  const px = (lon) => ox + (lon - minLon) * cos * scale;
  const py = (lat) => oy + plotH - (lat - minLat) * scale;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${px(p.lon).toFixed(1)} ${py(p.lat).toFixed(1)}`).join(' ');
  const kmPerPx = 111.32 / scale;
  const barKmRaw = kmPerPx * 90;
  const nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].reduce((a, b) => Math.abs(b - barKmRaw) < Math.abs(a - barKmRaw) ? b : a, 1);
  const barPx = nice / kmPerPx;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="var(--surface)" stroke="var(--border)"/>`;
  for (let i = 1; i < 5; i++) {
    out += `<line class="grid-line" x1="${((width / 5) * i).toFixed(1)}" x2="${((width / 5) * i).toFixed(1)}" y1="0" y2="${height}"/>`;
    out += `<line class="grid-line" x1="0" x2="${width}" y1="${((height / 5) * i).toFixed(1)}" y2="${((height / 5) * i).toFixed(1)}"/>`;
  }
  out += `<path d="${d}" fill="none" stroke="var(--data-1)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const s = points[0], e = points[points.length - 1];
  out += `<circle cx="${px(s.lon).toFixed(1)}" cy="${py(s.lat).toFixed(1)}" r="4.5" fill="var(--text)" stroke="var(--surface)" stroke-width="1.5"/>`;
  out += `<rect x="${(px(e.lon) - 4).toFixed(1)}" y="${(py(e.lat) - 4).toFixed(1)}" width="8" height="8" fill="var(--text)" stroke="var(--surface)" stroke-width="1.2"/>`;
  out += `<g transform="translate(${width - 28}, 20)"><path d="M0 -10 L5 6 L0 3 L-5 6 Z" fill="var(--text)"/><text x="0" y="18" text-anchor="middle">N</text></g>`;
  const by = height - 14;
  out += `<line x1="${pad}" x2="${(pad + barPx).toFixed(1)}" y1="${by}" y2="${by}" stroke="var(--text)" stroke-width="2"/>`;
  out += `<line x1="${pad}" x2="${pad}" y1="${by - 4}" y2="${by + 4}" stroke="var(--text)"/>`;
  out += `<line x1="${(pad + barPx).toFixed(1)}" x2="${(pad + barPx).toFixed(1)}" y1="${by - 4}" y2="${by + 4}" stroke="var(--text)"/>`;
  out += `<text x="${(pad + barPx + 8).toFixed(1)}" y="${by + 3}">${esc(nice < 1 ? nice * 1000 + ' м' : nice + ' км')}</text>`;
  out += `<text x="${pad}" y="18">${esc(fmtDateLong(''))}${points.length} точек</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- elevation profile ---------------- */
export function elevationProfile({ points = [], width = 520, height = 160, label = 'Профиль высоты' }) {
  const pts = points.filter((p) => p.ele != null && p.distKm != null);
  if (pts.length < 2) return `<div class="muted mono" style="font-size:10px">Профиль высоты недоступен</div>`;
  const m = { l: 44, r: 10, t: 10, b: 24 };
  const plot = { x0: m.l, y0: m.t, w: width - m.l - m.r, h: height - m.t - m.b };
  const xmax = Math.max(...pts.map((p) => p.distKm)) || 1;
  const ymin = Math.min(...pts.map((p) => p.ele)), ymax = Math.max(...pts.map((p) => p.ele));
  const ax = yAxis({ plot, extent: [ymin, ymax], fmtY: (v) => fmtCompact(v) });
  const x = (p) => plot.x0 + (p.distKm / xmax) * plot.w;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${ax.y(p.ele).toFixed(1)}`).join(' ');
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${ax.out}`;
  out += `<path d="${d} L${x(pts[pts.length - 1]).toFixed(1)} ${plot.y0 + plot.h} L${x(pts[0]).toFixed(1)} ${plot.y0 + plot.h} Z" fill="var(--data-1)" opacity="0.16"/>`;
  out += `<path class="data-line" d="${d}"/>`;
  out += `<text x="${plot.x0}" y="${height - 5}">0 км</text><text x="${plot.x0 + plot.w}" y="${height - 5}" text-anchor="end">${esc(fmt(xmax, 1))} км</text>`;
  out += `<text x="0" y="${plot.y0 + 8}">м</text>`;
  out += '</svg>';
  return out;
}

/* ---------------- waterfall / data coverage ---------------- */
export function dataCoverage({ days = [], from, to, width = 960, height = 34, label = 'Полнота данных' }) {
  const start = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
  const n = Math.round((end - start) / 86400000) + 1;
  const present = new Set(days);
  const gap = n > 200 ? 0 : 1;
  const cw = (width - (n - 1) * gap) / n;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (let i = 0; i < n; i++) {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const on = present.has(key);
    out += `<rect x="${(i * (cw + gap)).toFixed(1)}" y="6" width="${Math.max(1, cw).toFixed(1)}" height="${height - 12}" fill="${on ? 'var(--data-1)' : 'transparent'}" opacity="${on ? 0.9 : 1}" stroke="${on ? 'none' : 'var(--border-strong)'}" stroke-width="0.6" stroke-dasharray="2 2" ${tipAttr(key, [on ? 'данные есть' : 'нет данных'])}/>`;
  }
  out += '</svg>';
  return out;
}

/* ---------------- human state atlas ---------------- */
export function humanStateAtlas({ domains = [], width = 780, height = 700, label = 'Атлас состояния человека' }) {
  const cx = width / 2, cy = height / 2;
  const n = domains.length || 6;
  const r0 = 130, baseR = 180, maxLen = 62;
  const outerR = baseR + maxLen + 28;
  const tickOuter = outerR + 6;
  const hourR = outerR - 12;
  const slice = (Math.PI * 2) / n;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${baseR}" fill="none" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 4"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${r0}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + Math.cos(a) * outerR, y1 = cy + Math.sin(a) * outerR;
    const x2 = cx + Math.cos(a) * tickOuter, y2 = cy + Math.sin(a) * tickOuter;
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--border-strong)" stroke-width="${i % 6 === 0 ? 1.6 : 0.8}"/>`;
    if (i % 6 === 0) {
      const lx = cx + Math.cos(a) * hourR, ly = cy + Math.sin(a) * hourR;
      out += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" style="fill:var(--text-muted);font-size:10px">${String(i).padStart(2, '0')}:00</text>`;
    }
  }
  const arc = (rIn, rOut, a0, a1) => {
    const x1 = cx + Math.cos(a0) * rOut, y1 = cy + Math.sin(a0) * rOut;
    const x2 = cx + Math.cos(a1) * rOut, y2 = cy + Math.sin(a1) * rOut;
    const x3 = cx + Math.cos(a1) * rIn, y3 = cy + Math.sin(a1) * rIn;
    const x4 = cx + Math.cos(a0) * rIn, y4 = cy + Math.sin(a0) * rIn;
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${rOut} ${rOut} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${rIn} ${rIn} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
  };
  const valueText = (d) => {
    if (d.value == null) return '—';
    switch (d.unit) {
      case 'min': return fmtDuration(d.value);
      case 'steps': return `${fmtInt(d.value)} шагов`;
      case 'bpm': return `${fmt(d.value, 0)} уд/мин`;
      case 'br/min': return `${fmt(d.value, 1)} вд/мин`;
      case 'kg': return `${fmt(d.value, 1)} кг`;
      case '/100': return `${fmt(d.value, 0)} / 100`;
      default: return `${fmt(d.value, 1)} ${d.unit || ''}`.trim();
    }
  };
  domains.forEach((d, i) => {
    const a0 = -Math.PI / 2 + i * slice + 0.10;
    const a1 = -Math.PI / 2 + (i + 1) * slice - 0.10;
    const has = d.available && d.z != null;
    const len = has ? Math.min(1, Math.abs(d.z) / 2) : 0;
    const rOut = has ? baseR + 10 + len * (maxLen - 10) : baseR;
    if (has) {
      out += `<path d="${arc(r0, rOut, a0, a1)}" fill="var(--data-1)" opacity="${(0.30 + len * 0.66).toFixed(2)}" stroke="var(--surface)" stroke-width="2"/>`;
    } else {
      out += `<path d="${arc(r0, baseR, a0, a1)}" fill="none" stroke="var(--border-strong)" stroke-width="1.3" stroke-dasharray="4 4"/>`;
    }
    const mid = (a0 + a1) / 2;
    const lr = outerR + 18;
    const lx = cx + Math.cos(mid) * lr;
    const ly = cy + Math.sin(mid) * lr;
    const cosv = Math.cos(mid), sinv = Math.sin(mid);
    const anchor = cosv > 0.2 ? 'start' : cosv < -0.2 ? 'end' : 'middle';
    let ty = ly;
    if (sinv < -0.3) ty -= 40;
    else if (sinv > 0.3) ty -= 4;
    else ty -= 26;
    const title = (d.title || '').toUpperCase();
    out += `<text x="${lx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" style="fill:var(--text-secondary);font-size:11px;letter-spacing:.08em">${esc(title)}</text>`;
    out += `<text x="${lx.toFixed(1)}" y="${(ty + 19).toFixed(1)}" text-anchor="${anchor}" style="fill:var(--text);font-size:15px;font-weight:500">${esc(valueText(d))}</text>`;
    if (has) {
      out += `<text x="${lx.toFixed(1)}" y="${(ty + 35).toFixed(1)}" text-anchor="${anchor}" style="fill:var(--text-secondary);font-size:10.5px">${d.z > 0 ? '▲ выше базы' : d.z < 0 ? '▼ ниже базы' : '– на уровне базы'} · z ${d.z > 0 ? '+' : ''}${fmt(d.z, 1)}</text>`;
    } else {
      out += `<text x="${lx.toFixed(1)}" y="${(ty + 35).toFixed(1)}" text-anchor="${anchor}" style="fill:var(--text-muted);font-size:10.5px">нет данных</text>`;
    }
    out += `<path d="${arc(r0, has ? rOut : baseR, a0, a1)}" fill="transparent" ${tipAttr(d.title || '', [valueText(d), has ? `отклонение от персональной медианы: z = ${d.z > 0 ? '+' : ''}${fmt(d.z, 2)} (${d.z > 0 ? 'выше' : d.z < 0 ? 'ниже' : 'на уровне'} базы)` : 'недостаточно данных для персональной нормы'])}/>`;
  });
  out += `<text x="${cx}" y="${cy - 10}" text-anchor="middle" style="fill:var(--text);font-size:30px;font-weight:600;letter-spacing:.16em">SALUS</text>`;
  out += `<text x="${cx}" y="${cy + 10}" text-anchor="middle" style="fill:var(--text-secondary);font-size:9.5px;letter-spacing:.14em">АТЛАС СОСТОЯНИЯ</text>`;
  out += `<text x="${cx}" y="${cy + 26}" text-anchor="middle" style="fill:var(--text-muted);font-size:8.5px">длина сектора = |z| отклонения</text>`;
  out += '</svg>';
  return out;
}

export function legend(items) {
  return `<div class="legend">${items.map((it) => `<span><i class="sw ${it.sw || ''}"></i>${esc(it.label)}</span>`).join('')}</div>`;
}

/* ================= v2.0 analytical compositions ================= */
export function deviationFingerprint({ axes = [], width = 560, height = null, title = '' }) {
  const rowH = 34, top = 26, left = 146, right = 46, bottom = 20;
  const h = height || top + rowH * Math.max(1, axes.length) + bottom;
  if (!axes.length) return `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="Отпечаток отклонений"><text class="empty-note" x="${width / 2}" y="${h / 2}" text-anchor="middle">Недостаточно данных</text></svg>`;
  const x0 = left, x1 = width - right, mid = (x0 + x1) / 2, max = 2.5;
  const sx = (v) => mid + Math.max(-max, Math.min(max, v)) / max * ((x1 - x0) / 2);
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="Отпечаток отклонений">`;
  out += `<defs><pattern id="fp-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--data-1)" stroke-width="1.6"/></pattern></defs>`;
  for (const t of [-2, -1, 0, 1, 2]) {
    const x = sx(t);
    out += `<line class="${t === 0 ? 'zero-line' : 'grid-line'}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top - 6}" y2="${h - bottom}"/>`;
    out += `<text x="${x.toFixed(1)}" y="${top - 12}" text-anchor="middle">${t > 0 ? '+' : ''}${t}σ</text>`;
  }
  out += `<rect x="${sx(-1).toFixed(1)}" y="${top - 6}" width="${(sx(1) - sx(-1)).toFixed(1)}" height="${h - bottom - top + 6}" fill="var(--data-1)" opacity="0.05"/>`;
  if (title) out += `<text x="${x0}" y="${top - 12}" style="fill:var(--text-secondary)">${esc(title)}</text>`;
  axes.forEach((a, i) => {
    const cy = top + i * rowH + rowH / 2;
    out += `<text x="0" y="${(cy + 4).toFixed(1)}" style="fill:var(--text-secondary);font-size:11px">${esc(a.label)}</text>`;
    const cur = a.current, prev = a.previous;
    if (cur == null) {
      out += `<text x="${mid.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" style="fill:var(--text-muted)">нет данных</text>`;
    } else {
      const xc = sx(cur);
      const bx = Math.min(mid, xc), bw = Math.abs(xc - mid);
      out += `<rect x="${bx.toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="${Math.max(1, bw).toFixed(1)}" height="16" fill="${cur >= 0 ? 'var(--data-1)' : 'url(#fp-hatch)'}" opacity="0.9"/>`;
      if (prev != null) {
        const xp = sx(prev);
        out += `<line x1="${xp.toFixed(1)}" x2="${xp.toFixed(1)}" y1="${(cy - 11).toFixed(1)}" y2="${(cy + 11).toFixed(1)}" stroke="var(--text)" stroke-width="2"/>`;
        out += `<circle cx="${xp.toFixed(1)}" cy="${(cy - 11).toFixed(1)}" r="3" fill="var(--surface)" stroke="var(--text)" stroke-width="1.5"/>`;
      }
      out += `<text x="${(width - 4).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="end" style="fill:var(--text);font-size:11px">${cur > 0 ? '+' : ''}${fmt(cur, 1)}</text>`;
    }
    out += `<rect class="hit" x="${x0}" y="${(cy - rowH / 2).toFixed(1)}" width="${x1 - x0}" height="${rowH}" ${tipAttr(a.label, [cur == null ? 'нет данных' : `текущий период: z ${cur > 0 ? '+' : ''}${fmt(cur, 2)}`, prev == null ? 'предыдущий период: нет данных' : `предыдущий период: z ${prev > 0 ? '+' : ''}${fmt(prev, 2)}`])}/>`;
  });
  out += '</svg>';
  return out;
}

export function seismograph({ days = [], tracks = [], episodes = [], width = 980, height = null, label = 'Физиологический сейсмограф' }) {
  const left = 118, right = 14, top = 18, bottom = 24, trackH = 40;
  const h = height || top + tracks.length * trackH + bottom;
  if (!days.length || !tracks.length) return `<svg class="chart" viewBox="0 0 ${width} ${h || 120}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${(h || 120) / 2}" text-anchor="middle">Недостаточно данных</text></svg>`;
  const n = days.length, pw = width - left - right, ph = tracks.length * trackH;
  const x = (i) => left + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(label)}">`;
  for (const ep of episodes || []) {
    const i0 = dayIdx.get(ep.start), i1 = dayIdx.get(ep.end);
    if (i0 == null || i1 == null) continue;
    const x0 = x(Math.max(0, i0 - 0.5)), x1 = x(Math.min(n - 1, i1 + 0.5));
    out += `<rect x="${x0.toFixed(1)}" y="${top - 8}" width="${Math.max(4, x1 - x0).toFixed(1)}" height="${ph + 10}" fill="var(--data-1)" opacity="0.08" ${tipAttr('Эпизод совместного отклонения', [`${ep.start.split('-').reverse().join('.')} — ${ep.end.split('-').reverse().join('.')}`, `дней: ${ep.days}`, ep.metrics.join(', ')])}/>`;
    out += `<line x1="${x0.toFixed(1)}" x2="${x0.toFixed(1)}" y1="${top - 8}" y2="${top + ph + 2}" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 3"/>`;
    out += `<line x1="${x1.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${top - 8}" y2="${top + ph + 2}" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 3"/>`;
  }
  tracks.forEach((t, ti) => {
    const y0 = top + ti * trackH, yc = y0 + trackH / 2;
    const amp = trackH / 2 - 6;
    const sy = (z) => yc - (Math.max(-2.5, Math.min(2.5, z)) / 2.5) * amp;
    out += `<text x="0" y="${(yc + 8).toFixed(1)}" style="fill:var(--text-secondary);font-size:10.5px">${esc(t.label)}</text>`;
    out += `<line class="grid-line" x1="${left}" x2="${left + pw}" y1="${yc.toFixed(1)}" y2="${yc.toFixed(1)}"/>`;
    if (!t.values.some((z) => z != null)) {
      out += `<text x="${(left + pw / 2).toFixed(1)}" y="${(yc + 4).toFixed(1)}" text-anchor="middle" style="fill:var(--text-muted);font-size:10px">нет данных за период</text>`;
      return;
    }
    let d = '', pen = false;
    t.values.forEach((z, i) => {
      if (z == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${sy(z).toFixed(1)} `;
      pen = true;
    });
    if (d) {
      out += `<path d="${d}" fill="none" stroke="var(--data-2)" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>`;
      if (t.values.some((z) => z != null && Math.abs(z) >= 1)) {
        out += `<path d="${d}" fill="none" stroke="var(--data-1)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${t.values.map((z) => z != null && Math.abs(z) >= 1 ? '0' : '0').join('')}" opacity="0.0"/>`;
      }
    }
    t.values.forEach((z, i) => {
      if (z == null || Math.abs(z) < 1) return;
      out += `<circle cx="${x(i).toFixed(1)}" cy="${sy(z).toFixed(1)}" r="3.1" fill="var(--text)" stroke="var(--surface)" stroke-width="1"/>`;
    });
    const step = Math.max(1, Math.ceil(n / 60));
    for (let i = 0; i < n; i += step) {
      const xa = x(i), xb = x(Math.min(n - 1, i + step - 1));
      const zval = t.values[i];
      const tip = tipAttr(days[i], [t.label, zval == null ? 'нет данных' : `z ${zval > 0 ? '+' : ''}${fmt(zval, 2)}${Math.abs(zval) >= 1 ? ' · вне диапазона' : ''}`]);
      out += `<rect class="hit" x="${(xa - 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(4, xb - xa + 4).toFixed(1)}" height="${trackH}" ${tip}/>`;
    }
  });
  const step = Math.max(1, Math.ceil(n / 7));
  for (let i = 0; i < n; i += step) {
    out += `<text x="${x(i).toFixed(1)}" y="${h - 7}" text-anchor="middle">${esc(fmtBucket(days[i]))}</text>`;
  }
  out += '</svg>';
  return out;
}

export function recoveryRiver({ days = [], width = 980, height = 360, label = 'Recovery River' }) {
  const left = 72, right = 12, top = 14, bottom = 24;
  const tracks = [
    { key: 'load', label: 'Нагрузка', kind: 'bar', color: 'var(--data-2)' },
    { key: 'sleep', label: 'Сон', kind: 'bar', color: 'var(--data-1)', op: 0.45 },
    { key: 'hrv', label: 'HRV', kind: 'line', color: 'var(--data-1)' },
    { key: 'rhr', label: 'Пульс покоя', kind: 'line', color: 'var(--data-2)', dash: true },
    { key: 'recovery', label: 'Восстановление', kind: 'area', color: 'var(--data-1)' },
  ];
  const ph = height - top - bottom, th = ph / tracks.length, pw = width - left - right;
  if (!days.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const n = days.length;
  const sx = (i) => left + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
  const slot = n > 1 ? pw / (n - 1) : pw;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  tracks.forEach((t, ti) => {
    const y0 = top + ti * th;
    const vals = days.map((d) => d[t.key]).filter((v) => v != null);
    const vmin = vals.length ? Math.min(...vals) : 0, vmax = vals.length ? Math.max(...vals) : 1;
    const lo = t.key === 'recovery' ? 0 : vmin - (vmax - vmin) * 0.1, hi = t.key === 'recovery' ? 100 : vmax + (vmax - vmin) * 0.1 || 1;
    const sy = (v) => y0 + th - 6 - ((v - lo) / (hi - lo || 1)) * (th - 12);
    out += `<text x="0" y="${(y0 + th / 2 + 3).toFixed(1)}" style="fill:var(--text-secondary);font-size:10.5px">${esc(t.label)}</text>`;
    out += `<line class="grid-line" x1="${left}" x2="${left + pw}" y1="${(y0 + th - 1).toFixed(1)}" y2="${(y0 + th - 1).toFixed(1)}"/>`;
    if (t.kind === 'bar') {
      const bw = Math.max(1, Math.min(10, slot * 0.6));
      days.forEach((d, i) => {
        const v = d[t.key];
        if (v == null) return;
        const y = sy(v);
        out += `<rect x="${(sx(i) - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.8, y0 + th - 6 - y).toFixed(1)}" fill="${t.color}" opacity="${t.op || 0.85}"/>`;
      });
    } else {
      let dpath = '';
      let pen = false;
      days.forEach((d, i) => {
        const v = d[t.key];
        if (v == null) { pen = false; return; }
        dpath += `${pen ? 'L' : 'M'}${sx(i).toFixed(1)} ${sy(v).toFixed(1)} `;
        pen = true;
      });
      if (t.kind === 'area' && dpath) {
        const lastIdx = days.map((d, i) => d[t.key] != null ? i : -1).filter((i) => i >= 0).pop();
        const firstIdx = days.findIndex((d) => d[t.key] != null);
        if (firstIdx >= 0 && lastIdx != null) out += `<path d="${dpath}L${sx(lastIdx).toFixed(1)} ${(y0 + th - 6).toFixed(1)} L${sx(firstIdx).toFixed(1)} ${(y0 + th - 6).toFixed(1)} Z" fill="${t.color}" opacity="0.14"/>`;
      }
      out += `<path d="${dpath}" fill="none" stroke="${t.color}" stroke-width="1.7" ${t.dash ? 'stroke-dasharray="4 3"' : ''}/>`;
    }
    // day column tips
    const step = Math.max(1, Math.ceil(n / 40));
    for (let i = 0; i < n; i += step) {
      const d = days[i];
      const x = left + (i / n) * pw;
      out += `<rect class="hit" x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${(pw / n * step).toFixed(1)}" height="${th.toFixed(1)}" ${tipAttr(d.bucket, ['нагрузка: ' + (d.load ?? '—') + ' у.е.', 'сон: ' + (d.sleep != null ? fmtDuration(d.sleep) : '—'), 'HRV: ' + (d.hrv ?? '—') + ' мс', 'пульс покоя: ' + (d.rhr ?? '—') + ' bpm', 'восстановление: ' + (d.recovery ?? '—')])}/>`;
    }
  });
  const step = Math.max(1, Math.ceil(n / 7));
  for (let i = 0; i < n; i += step) {
    out += `<text x="${sx(i).toFixed(1)}" y="${height - 7}" text-anchor="middle">${esc(fmtBucket(days[i].bucket))}</text>`;
  }
  out += '</svg>';
  return out;
}

export function stateCalendar({ cells = [], from, to, width = 980, label = 'Календарь состояний' }) {
  const start = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
  const first = new Date(start); first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const last = new Date(end); last.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
  const weeks = Math.round((last - first) / 86400000 / 7) + 1;
  const cell = Math.max(14, Math.min(26, Math.floor((width - 22) / weeks) - 4));
  const gap = 4, left = 24, top = 20;
  const h = top + 7 * (cell + gap) + 8;
  const map = new Map(cells.map((c) => [c.date, c]));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(label)}">`;
  out += `<defs>
    <pattern id="sc-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" fill="transparent"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--data-1)" stroke-width="1.4"/></pattern>
    <pattern id="sc-dots" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="4" height="4" fill="transparent"/><circle cx="2" cy="2" r="1" fill="var(--data-2)"/></pattern>
  </defs>`;
  ['Пн', 'Ср', 'Пт'].forEach((nm, i) => { out += `<text x="0" y="${top + i * 2 * (cell + gap) + cell * 0.72}">${nm}</text>`; });
  for (let w = 0; w < weeks; w++) {
    const d0 = new Date(first); d0.setDate(d0.getDate() + w * 7);
    if (d0.getDate() <= 7 && w > 0) out += `<text x="${left + w * (cell + gap)}" y="12">${esc(MONTHS[d0.getMonth()])}</text>`;
    for (let k = 0; k < 7; k++) {
      const d = new Date(first); d.setDate(d.getDate() + w * 7 + k);
      if (d < start || d > end) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const c = map.get(key) || {};
      const x = left + w * (cell + gap), y = top + k * (cell + gap);
      const pad = 2, half = (cell - pad * 3) / 2;
      const quad = [['sleep', 0, 0], ['hrv', 1, 0], ['rhr', 0, 1], ['steps', 1, 1]];
      let qhtml = '';
      for (const [key2, qx, qy] of quad) {
        const v = c[key2];
        const xx = x + pad + qx * (half + pad), yy = y + pad + qy * (half + pad);
        let fill = 'var(--surface-raised)', op = 1, stroke = 'var(--border)', dash = '';
        if (v === 1) fill = 'var(--data-1)';
        else if (v === -1) fill = 'url(#sc-hatch)';
        else if (v === 0) fill = 'var(--data-2)';
        else { fill = 'none'; stroke = 'var(--border-strong)'; dash = 'stroke-dasharray="2 2"'; }
        qhtml += `<rect x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" width="${half.toFixed(1)}" height="${half.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="0.7" ${dash}/>`;
      }
      const tipLines = ['сон: ' + (c.sleep === 1 ? 'выше нормы' : c.sleep === -1 ? 'ниже нормы' : c.sleep === 0 ? 'в норме' : 'нет данных'),
        'HRV: ' + (c.hrv === 1 ? 'выше нормы' : c.hrv === -1 ? 'ниже нормы' : c.hrv === 0 ? 'в норме' : 'нет данных'),
        'пульс покоя: ' + (c.rhr === 1 ? 'выше нормы' : c.rhr === -1 ? 'ниже нормы' : c.rhr === 0 ? 'в норме' : 'нет данных'),
        'шаги: ' + (c.steps === 1 ? 'выше нормы' : c.steps === -1 ? 'ниже нормы' : c.steps === 0 ? 'в норме' : 'нет данных')];
      out += `<a href="/day?date=${key}"><g>${qhtml}<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="transparent" ${tipAttr(key.split('-').reverse().join('.'), tipLines)}/></g></a>`;
      out += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="none" stroke="var(--border)" stroke-width="0.5" pointer-events="none"/>`;
    }
  }
  out += '</svg>';
  return out;
}

export function constellation({ nodes = [], edges = [], width = 760, height = 560, label = 'Созвездие показателей' }) {
  if (!nodes.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text></svg>`;
  const cx = width / 2, cy = height / 2, R = Math.min(width, height) * 0.34;
  const avail = nodes.filter((n) => n.available);
  const pos = new Map();
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
    pos.set(n.id, { x: cx + Math.cos(a) * (n.available ? R : R * 0.72), y: cy + Math.sin(a) * (n.available ? R : R * 0.72), a });
  });
  const maxCov = Math.max(...nodes.map((n) => n.coverage || 0), 1);
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--border)" stroke-width="1" stroke-dasharray="2 5"/>`;
  edges.forEach((e, idx) => {
    const pa = pos.get(e.a), pb = pos.get(e.b);
    if (!pa || !pb) return;
    const thick = 0.8 + Math.abs(e.r) * 5;
    out += `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}" stroke="var(--data-1)" stroke-width="${thick.toFixed(1)}" ${e.r < 0 ? 'stroke-dasharray="5 4"' : ''} opacity="0.55"/>`;
    out += `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}" stroke="transparent" stroke-width="16" style="cursor:pointer" data-conset-edge="${idx}" ${tipAttr(`${e.labelA} × ${e.labelB}`, [`r = ${fmt(e.r, 3)} · n = ${e.n}`, e.r < 0 ? 'отрицательная связь (пунктир)' : 'положительная связь', 'нажмите, чтобы открыть диаграмму рассеяния'])}/>`;
  });
  nodes.forEach((n) => {
    const p = pos.get(n.id);
    const radius = n.available ? 8 + 12 * Math.sqrt((n.coverage || 0) / maxCov) : 6;
    out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${radius.toFixed(1)}" fill="${n.available ? 'var(--surface)' : 'transparent'}" stroke="${n.flagged ? 'var(--text)' : 'var(--border-strong)'}" stroke-width="${n.flagged ? 3 : 1.4}" stroke-dasharray="${n.available ? '' : '2 3'}"/>`;
    if (n.flagged) out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(radius + 4).toFixed(1)}" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 3"/>`;
    out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${radius.toFixed(1)}" fill="transparent" ${tipAttr(n.label, [`дней с данными: ${n.coverage || 0}`, n.deviationZ == null ? 'отклонение: нет базы' : `отклонение: z ${n.deviationZ > 0 ? '+' : ''}${fmt(n.deviationZ, 2)}`, 'размер узла — число дней с данными', n.flagged ? 'контур — отклонение |z| ≥ 1' : ''])}/>`;
    const lx = cx + Math.cos(p.a) * (R + 42), ly = cy + Math.sin(p.a) * (R + 42) + 4;
    out += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${Math.cos(p.a) > 0.3 ? 'start' : Math.cos(p.a) < -0.3 ? 'end' : 'middle'}" style="fill:${n.available ? 'var(--text)' : 'var(--text-muted)'};font-size:11px">${esc(n.label)}</text>`;
  });
  out += '</svg>';
  return out;
}

export function biologicalBarcode({ days = [], tracks = [], width = 960, label = 'Биологический штрихкод' }) {
  const left = 110, right = 10, top = 24, rowH = 16, bottom = 20;
  const h = top + tracks.length * rowH + bottom;
  if (!days.length || !tracks.length) return `<svg class="chart" viewBox="0 0 ${width} ${h || 80}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="40" text-anchor="middle">Нет данных</text></svg>`;
  const pw = width - left - right, cw = pw / days.length;
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(label)}">`;
  out += `<defs><pattern id="bc-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--data-1)" stroke-width="1.4"/></pattern></defs>`;
  tracks.forEach((t, ti) => {
    const y = top + ti * rowH;
    out += `<text x="0" y="${(y + rowH - 4).toFixed(1)}" style="fill:var(--text-secondary);font-size:10.5px">${esc(t.label)}</text>`;
    t.values.forEach((z, i) => {
      const x = left + i * cw;
      if (z == null) {
        out += `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, cw - 0.5).toFixed(1)}" height="${rowH - 3}" fill="var(--surface-raised)"/>`;
      } else {
        const op = (0.16 + Math.min(1, Math.abs(z) / 2) * 0.8).toFixed(2);
        out += `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, cw - 0.5).toFixed(1)}" height="${rowH - 3}" fill="${z >= 0 ? 'var(--data-1)' : 'url(#bc-hatch)'}" opacity="${op}"/>`;
      }
      if (days.length <= 120 || i % Math.ceil(days.length / 60) === 0) {
        out += `<rect class="hit" x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, cw).toFixed(1)}" height="${rowH - 3}" ${tipAttr(days[i], [t.label, z == null ? 'нет данных' : `z ${z > 0 ? '+' : ''}${fmt(z, 2)}`])}/>`;
      }
    });
  });
  const step = Math.max(1, Math.ceil(days.length / 7));
  for (let i = 0; i < days.length; i += step) {
    out += `<text x="${(left + i * cw).toFixed(1)}" y="${h - 5}">${esc(fmtBucket(days[i]))}</text>`;
  }
  out += '</svg>';
  return out;
}

export function phaseSpace({ points = [], width = 560, height = 460, label = 'Фазовая диаграмма нагрузки и восстановления' }) {
  const m = { l: 54, r: 16, t: 16, b: 40 };
  const plot = { x0: m.l, y0: m.t, w: width - m.l - m.r, h: height - m.t - m.b };
  if (!points.length) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Недостаточно данных</text></svg>`;
  const ext = 2.5;
  const sx = (v) => plot.x0 + ((Math.max(-ext, Math.min(ext, v)) + ext) / (2 * ext)) * plot.w;
  const sy = (v) => plot.y0 + plot.h - ((Math.max(-ext, Math.min(ext, v)) + ext) / (2 * ext)) * plot.h;
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (const t of [-2, -1, 0, 1, 2]) {
    out += `<line class="${t === 0 ? 'zero-line' : 'grid-line'}" x1="${sx(t).toFixed(1)}" x2="${sx(t).toFixed(1)}" y1="${plot.y0}" y2="${plot.y0 + plot.h}"/>`;
    out += `<line class="${t === 0 ? 'zero-line' : 'grid-line'}" x1="${plot.x0}" x2="${plot.x0 + plot.w}" y1="${sy(t).toFixed(1)}" y2="${sy(t).toFixed(1)}"/>`;
    out += `<text x="${sx(t).toFixed(1)}" y="${plot.y0 + plot.h + 15}" text-anchor="middle">${t > 0 ? '+' : ''}${t}σ</text>`;
    out += `<text x="${plot.x0 - 8}" y="${(sy(t) + 3).toFixed(1)}" text-anchor="end">${t > 0 ? '+' : ''}${t}σ</text>`;
  }
  let path = '';
  points.forEach((p, i) => { path += `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)} `; });
  out += `<path d="${path}" fill="none" stroke="var(--data-1)" stroke-width="1" opacity="0.2"/>`;
  const tailStart = Math.max(0, points.length - 14);
  if (tailStart > 0) {
    let tail = '';
    for (let i = tailStart; i < points.length; i++) tail += `${i === tailStart ? 'M' : 'L'}${sx(points[i].x).toFixed(1)} ${sy(points[i].y).toFixed(1)} `;
    out += `<path d="${tail}" fill="none" stroke="var(--data-1)" stroke-width="2" opacity="0.95"/>`;
  }
  const labelEvery = Math.max(1, Math.round(points.length / 10));
  points.forEach((p, i) => {
    const isLast = i === points.length - 1;
    const show = isLast || i === 0 || i % labelEvery === 0;
    const tip = tipAttr(p.bucket.split('-').reverse().join('.'), [`активность (шаги): z ${p.x > 0 ? '+' : ''}${fmt(p.x, 2)}`, `HRV: z ${p.y > 0 ? '+' : ''}${fmt(p.y, 2)}`]);
    if (isLast) {
      out += `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="5" fill="var(--text)" stroke="var(--surface)" stroke-width="1.5" ${tip}/>`;
      out += `<text x="${(sx(p.x) + 9).toFixed(1)}" y="${(sy(p.y) + 4).toFixed(1)}" class="lbl-strong">сейчас</text>`;
    } else if (show) {
      out += `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="${i === 0 ? 3.5 : 2.4}" fill="${i === 0 ? 'var(--surface)' : 'var(--surface)'}" stroke="var(--data-1)" stroke-width="1.4" ${tip}/>`;
    } else {
      out += `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="2.6" fill="transparent" ${tip}/>`;
    }
    if (i % Math.max(1, Math.round(points.length / 5)) === 0 && !isLast) {
      const anchor = p.x > 0.8 ? 'end' : 'start';
      out += `<text x="${(sx(p.x) + (anchor === 'start' ? 7 : -7)).toFixed(1)}" y="${(sy(p.y) - 7).toFixed(1)}" text-anchor="${anchor}" style="font-size:9.5px">${esc(p.bucket.slice(5).split('-').reverse().join('.'))}</text>`;
    }
  });
  if (points.length) {
    const p0 = points[0];
    out += `<text x="${(sx(p0.x) + 8).toFixed(1)}" y="${(sy(p0.y) - 6).toFixed(1)}">старт</text>`;
  }
  out += `<text x="${plot.x0 + plot.w}" y="${height - 6}" text-anchor="end" style="fill:var(--text-secondary)">активность (шаги), z →</text>`;
  out += `<text x="${plot.x0 - 44}" y="${plot.y0 - 4}" style="fill:var(--text-secondary)">HRV, z ↑</text>`;
  out += '</svg>';
  return out;
}

export function circadianOverlay({ series = [], width = 580, height = 500, unit = '' }) {
  const cx = width / 2, cy = height / 2, r0 = 62, r1 = 196;
  const names = ['00', '03', '06', '09', '12', '15', '18', '21'];
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Наложение суточных профилей">`;
  for (const r of [r0, (r0 + r1) / 2, r1]) out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border)" stroke-width="1"/>`;
  for (let h = 0; h < 24; h += 3) {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    out += `<line x1="${(cx + Math.cos(a) * r0).toFixed(1)}" y1="${(cy + Math.sin(a) * r0).toFixed(1)}" x2="${(cx + Math.cos(a) * r1).toFixed(1)}" y2="${(cy + Math.sin(a) * r1).toFixed(1)}" stroke="var(--grid)" stroke-width="0.8"/>`;
    out += `<text x="${(cx + Math.cos(a) * (r1 + 16)).toFixed(1)}" y="${(cy + Math.sin(a) * (r1 + 16) + 3).toFixed(1)}" text-anchor="middle">${names[h / 3]}</text>`;
  }
  const styles = ['', 'stroke-dasharray="5 4"', 'stroke-dasharray="2 3"', 'stroke-dasharray="9 3 2 3"'];
  series.forEach((s, si) => {
    const vals = s.values.map((v) => v == null ? null : Number(v));
    const max = Math.max(...vals.filter((v) => v != null), 1);
    let d = '';
    let started = false;
    vals.forEach((v, h) => {
      if (v == null) { started = false; return; }
      const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
      const r = r0 + Math.max(0, v / max) * (r1 - r0);
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      d += `${started ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
      started = true;
    });
    out += `<path d="${d}" fill="none" stroke="var(--data-${(si % 3) + 1})" stroke-width="${1.8 - si * 0.25}" ${styles[si % styles.length]} opacity="${(0.95 - si * 0.16).toFixed(2)}"/>`;
  });
  out += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" style="fill:var(--text);font-size:10px;letter-spacing:.1em">СУТКИ</text>`;
  out += `<text x="${cx}" y="${cy + 13}" text-anchor="middle" style="fill:var(--text-muted);font-size:8.5px">${esc(unit || 'нормировано к максимуму')}</text>`;
  out += '</svg>';
  return out;
}


export function lagMatrixChart({ metrics = [], cells = [], width = 620, height = null, label = 'Матрица временных лагов' }) {
  if (!metrics.length) return `<svg class="chart" viewBox="0 0 ${width} 160" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="80" text-anchor="middle">Нет данных</text></svg>`;
  const left = 104, top = 86, right = 10, bottom = 8;
  const size = Math.min(58, Math.floor((width - left - right) / metrics.length));
  const h = height || top + size * metrics.length + bottom;
  const map = new Map();
  cells.forEach((c, idx) => map.set(`${c.a}-${c.b}`, { ...c, idx }));
  let out = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(label)}">`;
  out += `<defs><pattern id="lm-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--surface)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--data-1)" stroke-width="1.4"/></pattern></defs>`;
  const short = (l) => l.length > 11 ? l.split(' ')[0] : l;
  out += `<text x="${left}" y="12" style="fill:var(--text-muted);font-size:9px">B → (со сдвигом во времени)</text>`;
  metrics.forEach((m, j) => {
    const cx = left + j * size + size / 2;
    out += `<text x="${cx}" y="${top - 10}" text-anchor="end" transform="rotate(-38 ${cx} ${top - 10})" style="fill:var(--text-secondary);font-size:10px">${esc(short(m.label))}</text>`;
  });
  metrics.forEach((m, i) => {
    const cy = top + i * size + size / 2;
    out += `<text x="${left - 8}" y="${(cy + 3).toFixed(1)}" text-anchor="end" style="fill:var(--text-secondary);font-size:10.5px">${esc(short(m.label))}</text>`;
  });
  metrics.forEach((a, i) => {
    metrics.forEach((b, j) => {
      const x = left + j * size, y = top + i * size;
      const c = map.get(`${a.key}-${b.key}`);
      if (a.key === b.key) {
        out += `<rect x="${x + 1}" y="${y + 1}" width="${size - 2}" height="${size - 2}" fill="transparent" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="2 2"/>`;
        return;
      }
      if (!c || !c.available) {
        out += `<rect x="${x + 2}" y="${y + 2}" width="${size - 5}" height="${size - 5}" fill="var(--surface-raised)" stroke="var(--border)" stroke-width="0.7" stroke-dasharray="2 2"/>`;
        return;
      }
      const abs = Math.min(1, Math.abs(c.r));
      const tip = tipAttr(`${a.label} → ${b.label}`, [`лучший лаг: ${c.lag} дн.`, `r = ${fmt(c.r, 3)} · n = ${c.n} пар`, c.r < 0 ? 'отрицательная связь (штриховка)' : 'положительная связь (сплошной)', 'нажмите для деталей']);
      if (c.r >= 0) {
        out += `<rect x="${x + 2}" y="${y + 2}" width="${size - 5}" height="${size - 5}" fill="var(--data-1)" opacity="${(0.12 + abs * 0.84).toFixed(2)}" data-lag-cell="${c.idx}" style="cursor:pointer" ${tip}/>`;
      } else {
        out += `<rect x="${x + 2}" y="${y + 2}" width="${size - 5}" height="${size - 5}" fill="var(--surface)"/>`;
        out += `<rect x="${x + 2}" y="${y + 2}" width="${size - 5}" height="${size - 5}" fill="url(#lm-hatch)" opacity="${(0.35 + abs * 0.65).toFixed(2)}" data-lag-cell="${c.idx}" style="cursor:pointer" ${tip}/>`;
      }
      out += `<rect x="${x + 2}" y="${y + 2}" width="${size - 5}" height="${size - 5}" fill="none" stroke="var(--border-strong)" stroke-width="0.6" pointer-events="none"/>`;
      out += `<text x="${x + size / 2}" y="${y + size / 2 + 3}" text-anchor="middle" style="fill:var(--text);font-size:9.5px;pointer-events:none">${c.lag === 0 ? '●' : 'L' + c.lag}</text>`;
    });
  });
  out += '</svg>';
  return out;
}

export function echoRadar({ axes = [], series = [], width = 540, height = 440, label = 'Historical Echo · профиль состояния' }) {
  const cx = width / 2, cy = height / 2 + 4, R = Math.min(width, height) * 0.35;
  const n = axes.length;
  if (!n) return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">Нет сигналов для сравнения</text></svg>`;
  const ang = (i) => -Math.PI / 2 + (i / n) * Math.PI * 2;
  const rad = (z) => ((Math.max(-2, Math.min(2, z)) + 2) / 4) * R;
  const pt = (i, z) => [cx + Math.cos(ang(i)) * rad(z), cy + Math.sin(ang(i)) * rad(z)];
  let out = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (const t of [-2, -1, 0, 1, 2]) {
    const r = ((t + 2) / 4) * R;
    const pts = axes.map((_, i) => `${(cx + Math.cos(ang(i)) * r).toFixed(1)},${(cy + Math.sin(ang(i)) * r).toFixed(1)}`).join(' ');
    out += `<polygon points="${pts}" fill="none" stroke="${t === 0 ? 'var(--border-strong)' : 'var(--grid)'}" stroke-width="1" stroke-dasharray="${t === 0 ? '3 4' : ''}"/>`;
    out += `<text x="${(cx + 4).toFixed(1)}" y="${(cy - r + 10).toFixed(1)}" style="font-size:8.5px">${t > 0 ? '+' : ''}${t}σ</text>`;
  }
  axes.forEach((a, i) => {
    const ex = cx + Math.cos(ang(i)) * R, ey = cy + Math.sin(ang(i)) * R;
    out += `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="var(--border)" stroke-width="0.8"/>`;
    const lx = cx + Math.cos(ang(i)) * (R + 26), ly = cy + Math.sin(ang(i)) * (R + 26);
    out += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${Math.cos(ang(i)) > 0.3 ? 'start' : Math.cos(ang(i)) < -0.3 ? 'end' : 'middle'}" style="fill:var(--text-secondary);font-size:10.5px">${esc(a.label)}</text>`;
  });
  series.forEach((sr, si) => {
    const pts = axes.map((a, i) => { const z = sr.values?.[a.key]; return z == null ? null : pt(i, z); });
    if (pts.some((p) => p == null)) return;
    const str = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    if (si === 0) {
      out += `<polygon points="${str}" fill="var(--data-1)" opacity="0.14" stroke="var(--data-1)" stroke-width="2.2" stroke-linejoin="round"/>`;
    } else {
      out += `<polygon points="${str}" fill="none" stroke="var(--data-${si === 1 ? 2 : 3})" stroke-width="1.6" stroke-dasharray="${si === 1 ? '6 4' : '2 3'}" stroke-linejoin="round"/>`;
    }
    pts.forEach((p, i) => {
      if (si === 0) out += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" fill="var(--text)" ${tipAttr(sr.label, [`${axes[i].label}: z ${sr.values[axes[i].key] > 0 ? '+' : ''}${fmt(sr.values[axes[i].key], 2)}`])}/>`;
    });
  });
  out += '</svg>';
  return out;
}

/* =====================================================================
   v3 pattern library — documented data↔visual mapping (design/VISUALIZATION_CATALOG.md)
   ===================================================================== */

/* Instrument Gauge: segmented 180° scale, filled segments = value / max. */
export function instrumentGauge({ value = null, min = 0, max = 100, segments = 26, width = 440, height = 196, label = 'Измерительный прибор', unit = '', marker = null, markerLabel = '', bands = [] } = {}) {
  const cx = width / 2, cy = height - 26;
  const r = Math.min(width / 2 - 36, height - 60);
  const sw = 12;
  const frac = value == null ? null : Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
  const ang = (f) => Math.PI + Math.PI * f;
  const pt = (f, rr = r) => [cx + Math.cos(ang(f)) * rr, cy + Math.sin(ang(f)) * rr];
  const arc = (f0, f1, rr, stroke, swid = sw, opacity = 1) => {
    const [x0, y0] = pt(f0, rr), [x1, y1] = pt(f1, rr);
    return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${rr} ${rr} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${swid}" opacity="${opacity}" stroke-linecap="butt"/>`;
  };
  let out = `<svg class="chart gauge-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  // optional reference bands (e.g. personal normal range)
  for (const b of bands || []) {
    const f0 = Math.max(0, Math.min(1, (b.from - min) / (max - min || 1)));
    const f1 = Math.max(0, Math.min(1, (b.to - min) / (max - min || 1)));
    if (f1 > f0) out += arc(f0, f1, r + 12, 'var(--border-strong)', 2, 0.8);
  }
  for (let i = 0; i < segments; i++) {
    const f0 = i / segments + 0.008, f1 = (i + 1) / segments - 0.008;
    const on = frac != null && (i + 0.5) / segments <= frac;
    out += arc(f0, f1, r, on ? 'var(--data-1)' : 'var(--border)', sw);
  }
  // ticks
  for (let i = 0; i <= 4; i++) {
    const f = i / 4;
    const [tx, ty] = pt(f, r - 22);
    out += `<text x="${tx.toFixed(1)}" y="${(ty + 3).toFixed(1)}" text-anchor="middle" style="font-size:9.5px">${esc(fmt(min + (max - min) * f, 0))}</text>`;
  }
  if (marker != null) {
    const f = Math.max(0, Math.min(1, (marker - min) / (max - min || 1)));
    const [mx, my] = pt(f, r + 20);
    const [ix, iy] = pt(f, r - 2);
    out += `<line x1="${ix.toFixed(1)}" y1="${iy.toFixed(1)}" x2="${mx.toFixed(1)}" y2="${my.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="1.2" stroke-dasharray="3 3"/>`;
    out += `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="3" fill="none" stroke="var(--text-secondary)" stroke-width="1.2"/>`;
  }
  if (frac != null) {
    const a = ang(frac);
    const nx = cx + Math.cos(a) * (r - 26), ny = cy + Math.sin(a) * (r - 26);
    const ex = cx + Math.cos(a) * (r + 10), ey = cy + Math.sin(a) * (r + 10);
    out += `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="var(--text)" stroke-width="1.6"/>`;
    out += `<circle cx="${cx}" cy="${cy}" r="3.5" fill="var(--text)"/>`;
    out += `<text x="${cx}" y="${(cy - 34).toFixed(1)}" text-anchor="middle" style="font-size:34px;fill:var(--text);font-weight:500;letter-spacing:-.04em">${esc(value != null ? fmt(value, 0) : '—')}</text>`;
    if (unit) out += `<text x="${cx}" y="${(cy - 14).toFixed(1)}" text-anchor="middle" style="font-size:10px">${esc(unit)}</text>`;
  } else {
    out += `<text x="${cx}" y="${(cy - 28).toFixed(1)}" text-anchor="middle" style="font-size:12px">${esc('Пока недостаточно измерений для сравнения')}</text>`;
  }
  if (markerLabel) out += `<text x="${width - 12}" y="14" text-anchor="end" style="font-size:9px">${esc(markerLabel)}</text>`;
  out += '</svg>';
  return out;
}

/* Personal Range: horizontal axis, band [low..high], median tick, current value marker. */
export function personalRange({ value = null, baseline = null, unit = '', nd = 1, width = 440, height = 104, label = 'Положение в персональном диапазоне', format = null } = {}) {
  const f = format || ((v) => fmt(v, nd));
  const m = { l: 18, r: 18, t: 30, b: 26 };
  const W = width - m.l - m.r;
  const y = 46;
  let lo, hi;
  if (baseline && baseline.low != null && baseline.high != null) {
    lo = baseline.low; hi = baseline.high;
    if (value != null) { lo = Math.min(lo, value); hi = Math.max(hi, value); }
    const pad = (hi - lo) * 0.18 || Math.abs(hi) * 0.1 || 1;
    lo -= pad; hi += pad;
  } else if (value != null) {
    const pad = Math.abs(value) * 0.2 || 1; lo = value - pad; hi = value + pad;
  } else { lo = 0; hi = 1; }
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * W;
  const { ticks } = niceTicks(lo, hi, 4);
  let out = `<svg class="chart range-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<line class="axis-line" x1="${m.l}" x2="${width - m.r}" y1="${y}" y2="${y}"/>`;
  for (const t of ticks) {
    if (t < lo - 1e-9 || t > hi + 1e-9) continue;
    const px = x(t);
    out += `<line class="grid-line" x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${y - 4}" y2="${y + 4}"/>`;
    out += `<text x="${px.toFixed(1)}" y="${y + 20}" text-anchor="middle" style="font-size:9.5px">${esc(f(t))}</text>`;
  }
  if (baseline && baseline.low != null && baseline.high != null) {
    const x0 = x(baseline.low), x1 = x(baseline.high);
    out += `<rect x="${x0.toFixed(1)}" y="${y - 9}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="18" fill="var(--data-2)" opacity="0.16"/>`;
    out += `<line x1="${x0.toFixed(1)}" x2="${x0.toFixed(1)}" y1="${y - 11}" y2="${y + 11}" stroke="var(--data-2)" stroke-width="1"/>`;
    out += `<line x1="${x1.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y - 11}" y2="${y + 11}" stroke="var(--data-2)" stroke-width="1"/>`;
    if (baseline.median != null) out += `<line x1="${x(baseline.median).toFixed(1)}" x2="${x(baseline.median).toFixed(1)}" y1="${y - 13}" y2="${y + 13}" stroke="var(--text-secondary)" stroke-width="1" stroke-dasharray="3 3"/>`;
  } else {
    out += `<text x="${width / 2}" y="${y - 18}" text-anchor="middle" style="font-size:11px">Персональный диапазон формируется</text>`;
  }
  if (value != null) {
    const vx = x(value);
    out += `<line x1="${vx.toFixed(1)}" x2="${vx.toFixed(1)}" y1="${y - 22}" y2="${y + 14}" stroke="var(--text)" stroke-width="1.6"/>`;
    out += `<path d="M${vx.toFixed(1)} ${y - 26} l-6 -9 h12 z" fill="var(--text)"/>`;
    out += `<rect x="${Math.max(m.l, Math.min(width - m.r - 76, vx - 38)).toFixed(1)}" y="2" width="76" height="17" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="0.8"/>`;
    out += `<text x="${Math.max(m.l + 38, Math.min(width - m.r - 38, vx)).toFixed(1)}" y="14" text-anchor="middle" style="font-size:10px;fill:var(--text)">${esc(f(value))}${unit ? ' ' + esc(unit) : ''}</text>`;
  }
  out += '</svg>';
  return out;
}

/* Deviation Ruler: linear ±maxZ scale with ±1σ band and markers for current/previous. */
export function deviationRuler({ z = null, previous = null, width = 440, height = 86, maxZ = 2.5, label = 'Шкала отклонения' } = {}) {
  const m = { l: 18, r: 18 }; const W = width - m.l - m.r; const y = 38;
  const x = (v) => m.l + ((Math.max(-maxZ, Math.min(maxZ, v)) + maxZ) / (2 * maxZ)) * W;
  let out = `<svg class="chart ruler-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<rect x="${x(-1).toFixed(1)}" y="${y - 6}" width="${(x(1) - x(-1)).toFixed(1)}" height="12" fill="var(--data-2)" opacity="0.14"/>`;
  out += `<line class="axis-line" x1="${m.l}" x2="${width - m.r}" y1="${y}" y2="${y}"/>`;
  out += `<line x1="${x(0).toFixed(1)}" x2="${x(0).toFixed(1)}" y1="${y - 8}" y2="${y + 8}" stroke="var(--border-strong)" stroke-dasharray="2 2"/>`;
  for (const t of [-2, -1, 0, 1, 2]) {
    const px = x(t);
    out += `<line class="grid-line" x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${y - 4}" y2="${y + 4}"/>`;
    out += `<text x="${px.toFixed(1)}" y="${y + 24}" text-anchor="middle" style="font-size:9.5px">${t > 0 ? '+' : ''}${t}</text>`;
  }
  out += `<text x="${m.l}" y="${y + 42}" style="font-size:9px;fill:var(--text-muted)">ниже обычного</text>`;
  out += `<text x="${width - m.r}" y="${y + 42}" text-anchor="end" style="font-size:9px;fill:var(--text-muted)">выше обычного</text>`;
  if (previous != null) {
    out += `<circle cx="${x(previous).toFixed(1)}" cy="${y}" r="4.5" fill="none" stroke="var(--text-secondary)" stroke-width="1.2"/>`;
  }
  if (z != null) {
    out += `<line x1="${x(z).toFixed(1)}" x2="${x(z).toFixed(1)}" y1="${y - 18}" y2="${y + 10}" stroke="var(--text)" stroke-width="1.8"/>`;
    out += `<path d="M${x(z).toFixed(1)} ${y - 22} l-5 -8 h10 z" fill="var(--text)"/>`;
    out += `<text x="${x(z).toFixed(1)}" y="${y - 34}" text-anchor="middle" style="font-size:10px;fill:var(--text)">z ${z > 0 ? '+' : ''}${fmt(z, 2)}</text>`;
  } else {
    out += `<text x="${width / 2}" y="${y - 14}" text-anchor="middle" style="font-size:10px">пока недостаточно измерений для сравнения</text>`;
  }
  out += '</svg>';
  return out;
}

/* Distribution Fingerprint: histogram + personal band + median + rug of observations. */
export function distributionFingerprint({ bins = [], values = [], median = null, low = null, high = null, unit = '', width = 440, height = 124, nd = 1 } = {}) {
  const m = { l: 18, r: 18, t: 16, b: 24 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const vs = (values || []).filter((v) => v != null);
  const src = bins?.length ? bins : [];
  if (!src.length && !vs.length) return `<svg class="chart fingerprint-svg" viewBox="0 0 ${width} ${height}" aria-label="Распределение отсутствует"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" style="font-size:11px">Недостаточно измерений для распределения</text></svg>`;
  const allX = src.length ? [...src.map((b) => b.from), ...src.map((b) => b.to)] : vs;
  let lo = Math.min(...allX), hi = Math.max(...allX);
  if (low != null) lo = Math.min(lo, low); if (high != null) hi = Math.max(hi, high);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * W;
  const counts = src.length ? src : [{ from: lo, to: hi, count: vs.length }];
  const maxC = Math.max(...counts.map((b) => b.count), 1);
  let out = `<svg class="chart fingerprint-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Распределение измерений">`;
  if (low != null && high != null) out += `<rect x="${x(low).toFixed(1)}" y="${m.t}" width="${Math.max(1, x(high) - x(low)).toFixed(1)}" height="${H}" fill="var(--data-2)" opacity="0.10"/>`;
  counts.forEach((b) => {
    const bx = x(b.from), bw = Math.max(1, x(b.to) - bx - 1);
    const bh = (b.count / maxC) * H;
    out += `<rect x="${bx.toFixed(1)}" y="${(m.t + H - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="var(--data-1)" opacity="0.78" ${tipAttr(`${fmt(b.from, nd)}–${fmt(b.to, nd)} ${unit}`, [`измерений: ${b.count}`])}/>`;
  });
  if (median != null) out += `<line x1="${x(median).toFixed(1)}" x2="${x(median).toFixed(1)}" y1="${m.t - 4}" y2="${m.t + H}" stroke="var(--text)" stroke-width="1.4" stroke-dasharray="4 3"/>`;
  if (vs.length && vs.length <= 140) vs.forEach((v) => { out += `<line x1="${x(v).toFixed(1)}" x2="${x(v).toFixed(1)}" y1="${m.t + H - 5}" y2="${m.t + H}" stroke="var(--data-2)" stroke-width="1" opacity="0.8"/>`; });
  const { ticks } = niceTicks(lo, hi, 4);
  for (const t of ticks) {
    if (t < lo - 1e-9 || t > hi + 1e-9) continue;
    out += `<text x="${x(t).toFixed(1)}" y="${height - 6}" text-anchor="middle" style="font-size:9.5px">${esc(fmt(t, nd))}</text>`;
  }
  out += '</svg>';
  return out;
}

/* Signal Strips: synchronous tracks on a shared time axis (independent y-scale per track). */
export function signalStrips({ tracks = [], width = 960, height = null, label = 'Синхронные дорожки показателей' } = {}) {
  const rows = tracks.filter((t) => (t.points || []).some((p) => p.value != null));
  if (!rows.length) return `<svg class="chart strips-svg" viewBox="0 0 ${width} 90" aria-label="${esc(label)}"><text x="${width / 2}" y="46" text-anchor="middle" style="font-size:11px">Недостаточно одновременных измерений</text></svg>`;
  const left = 112, right = 12, top = 10, rowH = 48, gap = 14;
  const H = height || top + rows.length * (rowH + gap) + 18;
  const W = width - left - right;
  const n = Math.max(...rows.map((t) => t.points.length));
  const x = (i) => left + (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  let out = `<svg class="chart strips-svg" viewBox="0 0 ${width} ${H}" role="img" aria-label="${esc(label)}">`;
  rows.forEach((t, ri) => {
    const y0 = top + ri * (rowH + gap);
    const vals = t.points.map((p) => p.value).filter((v) => v != null);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) { lo -= Math.abs(lo) * 0.08 || 1; hi += Math.abs(hi) * 0.08 || 1; }
    const y = (v) => y0 + rowH - ((v - lo) / (hi - lo)) * rowH;
    out += `<text x="${left - 10}" y="${y0 + 13}" text-anchor="end" style="font-size:10px;fill:var(--text-secondary)">${esc(t.label)}</text>`;
    out += `<text x="${left - 10}" y="${y0 + 27}" text-anchor="end" style="font-size:9px">${vals.length ? `${esc(fmt(Math.min(...vals), t.nd ?? 0))}–${esc(fmt(Math.max(...vals), t.nd ?? 0))} ${esc(t.unit || '')}` : ''}</text>`;
    out += `<rect x="${left}" y="${y0}" width="${W}" height="${rowH}" fill="none" stroke="var(--grid)" stroke-width="1"/>`;
    if (t.baseline && t.baseline.low != null && t.baseline.high != null) {
      const by0 = Math.max(y0, y(t.baseline.high)), by1 = Math.min(y0 + rowH, y(t.baseline.low));
      if (by1 > by0) out += `<rect x="${left}" y="${by0.toFixed(1)}" width="${W}" height="${(by1 - by0).toFixed(1)}" fill="var(--data-2)" opacity="0.13"/>`;
    }
    let d = '', pen = false;
    t.points.forEach((p, i) => {
      if (p.value == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)} `;
      pen = true;
    });
    out += `<path d="${d}" fill="none" stroke="var(--data-${ri === 0 ? 1 : 2})" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    // hit areas on a sparse subset
    const step = Math.max(1, Math.ceil(n / 40));
    t.points.forEach((p, i) => {
      if (i % step || p.value == null) return;
      out += `<rect class="hit" x="${(x(i) - W / n / 2).toFixed(1)}" y="${y0}" width="${Math.max(4, W / n).toFixed(1)}" height="${rowH}" ${tipAttr(t.bucket ? t.bucket(p.bucket) : String(p.bucket || ''), [`${t.label}: ${fmt(p.value, t.nd ?? 0)} ${t.unit || ''}`])}/>`;
    });
  });
  const axisY = top + rows.length * (rowH + gap) - 4;
  const first = rows[0].points;
  const maxLabels = 6;
  const labelStep = Math.max(1, Math.ceil(n / maxLabels));
  for (let i = 0; i < n; i += labelStep) {
    const p = first[i];
    out += `<text x="${x(i).toFixed(1)}" y="${axisY + 10}" text-anchor="middle" style="font-size:9.5px">${esc(p ? fmtBucket(p.bucket) : '')}</text>`;
  }
  out += '</svg>';
  return out;
}

/* Trend Glyph: compact normalized spark with end dot and direction. */
export function trendGlyph(points = [], { width = 34, height = 13 } = {}) {
  const vals = (points || []).map((p) => p?.value ?? p).filter((v) => v != null);
  if (vals.length < 2) return '<span class="trend-glyph" aria-hidden="true">—</span>';
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const r = hi - lo || 1;
  const d = vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${(2 + (i / (vals.length - 1)) * (width - 4)).toFixed(1)} ${(height - 2 - ((v - lo) / r) * (height - 4)).toFixed(1)}`).join(' ');
  const last = vals[vals.length - 1];
  const ly = height - 2 - ((last - lo) / r) * (height - 4);
  return `<span class="trend-glyph" aria-hidden="true"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${width - 2}" cy="${ly.toFixed(1)}" r="1.8" fill="currentColor"/></svg></span>`;
}

/* Comparative Silhouette: overlay several normalized profiles on a shared categorical axis. */
export function comparativeSilhouette({ series = [], width = 440, height = 136, label = 'Сравнение профилей' } = {}) {
  const rows = (series || []).filter((s) => (s.values || []).some((v) => v != null));
  if (!rows.length) return `<svg class="chart silhouette-svg" viewBox="0 0 ${width} ${height}" aria-label="${esc(label)}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" style="font-size:11px">Нет данных для сравнения</text></svg>`;
  const m = { l: 22, r: 14, t: 16, b: 22 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const n = Math.max(...rows.map((r) => r.values.length));
  const x = (i) => m.l + (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  let out = `<svg class="chart silhouette-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  out += `<line class="axis-line" x1="${m.l}" x2="${width - m.r}" y1="${m.t + H}" y2="${m.t + H}"/>`;
  rows.forEach((s, si) => {
    const vals = s.values;
    const norm = s.normalize === 'row' ? null : vals;
    if (norm) {
      const got = norm.filter((v) => v != null);
      const lo = Math.min(...got, 0), hi = Math.max(...got, 1);
      var y = (v) => m.t + H - ((v - lo) / (hi - lo || 1)) * H;
    } else {
      var y = (v) => m.t + H - v * H;
    }
    let d = '', pen = false;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    });
    const dash = s.dashed ? 'stroke-dasharray="5 3"' : si === 2 ? 'stroke-dasharray="2 3"' : '';
    out += `<path d="${d}" fill="none" stroke="var(--data-${Math.min(3, si + 1)})" stroke-width="${si === 0 ? 1.8 : 1.3}" ${dash} stroke-linejoin="round" stroke-linecap="round"/>`;
  });
  out += '</svg>';
  return out;
}

/* Sleep Timing Distribution: one row per night on a 18:00→18:00 axis, midpoint marker. */
export function sleepTimingBands({ nights = [], width = 440, height = 176, label = 'Распределение времени сна' } = {}) {
  const rows = (nights || []).filter((n) => n.bedtime && n.wakeTime).slice(-28);
  if (!rows.length) return `<svg class="chart silhouette-svg" viewBox="0 0 ${width} ${height}" aria-label="${esc(label)}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" style="font-size:11px">Нет ночей с временем сна</text></svg>`;
  const m = { l: 34, r: 10, t: 12, b: 24 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const rowH = Math.max(2, H / rows.length);
  const hourOf = (iso) => { const d = new Date(iso); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };
  const toAxis = (h) => { let v = (h - 18 + 24) % 24; return v; };
  const x = (h) => m.l + (h / 24) * W;
  let out = `<svg class="chart silhouette-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (const h of [18, 0, 6, 12]) {
    const px = x(toAxis(h));
    out += `<line class="grid-line" x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${m.t}" y2="${m.t + H}"/>`;
    out += `<text x="${px.toFixed(1)}" y="${height - 7}" text-anchor="middle" style="font-size:9.5px">${String(h).padStart(2, '0')}:00</text>`;
  }
  rows.forEach((n, i) => {
    const b = new Date(n.bedtime), w = new Date(n.wakeTime);
    const dur = Math.max(0.05, (w - b) / 3600000);
    const start = toAxis(hourOf(n.bedtime));
    const end = Math.min(24, start + dur);
    const y = m.t + i * rowH;
    const bh = Math.max(2, rowH - 1.5);
    out += `<rect x="${x(start).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, x(end) - x(start)).toFixed(1)}" height="${bh.toFixed(1)}" fill="var(--data-1)" opacity="${i === rows.length - 1 ? 0.95 : 0.55}" ${tipAttr(n.date || '', [`сон ${fmt(n.totalAsleepMin ?? dur * 60, 0)} мин`, `засыпание ${n.bedtime.slice(11, 16)} · пробуждение ${n.wakeTime.slice(11, 16)}`])}/>`;
    const mid = (start + end) / 2;
    out += `<line x1="${x(mid).toFixed(1)}" x2="${x(mid).toFixed(1)}" y1="${y.toFixed(1)}" y2="${(y + bh).toFixed(1)}" stroke="var(--surface)" stroke-width="1"/>`;
  });
  out += '</svg>';
  return out;
}

/* Volume Scale: segmented linear scale for activity volume + target line. */
export function volumeScale({ value = null, target = null, max = null, unit = 'шагов', width = 440, height = 86, segments = 32, label = 'Шкала объёма нагрузки' } = {}) {
  const m = { l: 12, r: 12 }; const W = width - m.l - m.r;
  const hi = max || Math.max((value || 0) * 1.25, (target || 0) * 1.1, 1);
  const frac = value == null ? null : Math.max(0, Math.min(1, value / hi));
  const y = 38, h = 12;
  let out = `<svg class="chart ruler-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  for (let i = 0; i < segments; i++) {
    const x = m.l + (i / segments) * W;
    const w = W / segments - 1.5;
    const on = frac != null && (i + 0.5) / segments <= frac;
    out += `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, w).toFixed(1)}" height="${h}" fill="${on ? 'var(--data-1)' : 'var(--border)'}"/>`;
  }
  if (target != null) {
    const tx = m.l + Math.min(1, target / hi) * W;
    out += `<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${y - 8}" y2="${y + h + 8}" stroke="var(--text-secondary)" stroke-width="1.2" stroke-dasharray="3 3"/>`;
    out += `<text x="${tx.toFixed(1)}" y="${y - 12}" text-anchor="middle" style="font-size:9px">ориентир ${esc(fmt(target, 0))}</text>`;
  }
  out += `<text x="${m.l}" y="${y + h + 18}" style="font-size:9.5px">0</text>`;
  out += `<text x="${width - m.r}" y="${y + h + 18}" text-anchor="end" style="font-size:9.5px">${esc(fmt(hi, 0))} ${esc(unit)}</text>`;
  if (value != null) {
    out += `<text x="${m.l}" y="${y - 12}" style="font-size:13px;fill:var(--text)">${esc(fmt(value, 0))} ${esc(unit)}</text>`;
  }
  out += '</svg>';
  return out;
}

/* Hour Distribution: 24 bars of average activity by hour. */
export function hourDistribution({ hourly = [], width = 440, height = 112, unit = '', label = 'Распределение движения по часам' } = {}) {
  const arr = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: null }));
  for (const p of hourly || []) { const h = Number(p.hour); if (h >= 0 && h < 24) arr[h].value = p.value; }
  if (!arr.some((p) => p.value != null)) return `<svg class="chart" viewBox="0 0 ${width} ${height}" aria-label="${esc(label)}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" style="font-size:11px">Нет почасовых данных</text></svg>`;
  const max = Math.max(...arr.map((p) => p.value || 0), 1);
  const m = { l: 16, r: 12, t: 12, b: 22 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const bw = W / 24;
  let out = `<svg class="chart ruler-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`;
  arr.forEach((p, h) => {
    if (p.value == null) return;
    const bh = (p.value / max) * H;
    out += `<rect x="${(m.l + h * bw + 1).toFixed(1)}" y="${(m.t + H - bh).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" fill="${h >= 22 || h < 6 ? 'var(--data-3)' : 'var(--data-1)'}" opacity="0.86" ${tipAttr(`${String(h).padStart(2, '0')}:00`, [`${fmt(p.value, 0)} ${unit}`])}/>`;
  });
  for (const h of [0, 6, 12, 18]) {
    out += `<text x="${(m.l + h * bw + bw / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle" style="font-size:9.5px">${String(h).padStart(2, '0')}</text>`;
  }
  out += '</svg>';
  return out;
}
