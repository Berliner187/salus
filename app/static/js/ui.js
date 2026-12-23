import * as C from './charts.js';

const { esc, fmt, fmtInt, fmtCompact, fmtDuration } = C;

/* ---------- components ---------- */
export function MetricValue(value, { unit = '', nd = 1, hero = false, small = false, accent = false, kind = 'num' } = {}) {
  const cls = hero ? 'metric-hero' : 'metric-value';
  const v = value == null ? '—' : kind === 'int' ? fmtInt(value) : kind === 'duration' ? fmtDuration(value) : fmt(value, nd);
  return `<span class="${cls}${small ? ' small' : ''}" style="${accent ? 'color:var(--text)' : ''}">${esc(v)}</span>${unit ? `<span class="metric-unit">${esc(unit)}</span>` : ''}`;
}

export function MetricDelta(pct, { invert = false, suffix = '%' } = {}) {
  if (pct == null) return `<span class="delta flat">—</span>`;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  const good = invert ? pct < 0 : pct > 0;
  return `<span class="delta ${dir}">${pct > 0 ? '+' : ''}${fmt(pct, 1)}${suffix}</span>`;
}

export function Sparkline(series, { unit = '', nd = 1 } = {}) {
  return `<div class="spark">${C.sparkline(series, { unit, nd })}</div>`;
}

export function MetricCard({ title, en, value, unit = '', nd = 1, kind = 'num', deltaPct = null, invert = false, spark = null, coverage = null, href = null, note = '', badge = '', sparkUnit = '' }) {
  const inner = `
    <div class="metric-label"><span>${esc(title)}</span>${badge || ''}</div>
    <div class="metric-main">${MetricValue(value, { unit, nd, kind })}</div>
    <div class="metric-meta">${MetricDelta(deltaPct, { invert })}${coverage != null ? `<span>${coverage}</span>` : ''}${note ? `<span>${esc(note)}</span>` : ''}</div>
    ${spark ? Sparkline(spark, { unit: sparkUnit || unit, nd }) : ''}`;
  if (href) return `<a class="metric-cell" href="${href}" style="text-decoration:none;color:inherit;display:block">${inner}</a>`;
  return `<div class="metric-cell">${inner}</div>`;
}

export function MetricInline(name, value, unit = '', { nd = 1, kind = 'num' } = {}) {
  return `<div class="metric-inline"><span class="name">${esc(name)}</span><span class="val">${esc(value == null ? '—' : kind === 'int' ? fmtInt(value) : fmt(value, nd))}${unit ? `<small>${esc(unit)}</small>` : ''}</span></div>`;
}

export function Badge(text, cls = '') { return `<span class="badge ${cls}">${esc(text)}</span>`; }
export function Status(text, cls = '') { return `<span class="status ${cls}">${esc(text)}</span>`; }
export function DataSourceLabel(src) { return `<span class="panel-note">источник: ${esc(src || '—')}</span>`; }

export function Panel({ title, kicker = '', note = '', body = '', cls = '', headExtra = '', foot = '', id = '', flush = false }) {
  return `<section class="panel ${cls}" ${id ? `id="${id}"` : ''}>
    ${(title || kicker || headExtra) ? `<header class="panel-head"><div>${kicker ? `<div class="panel-kicker">${esc(kicker)}</div>` : ''}${title ? `<h2 class="panel-title">${esc(title)}</h2>` : ''}${note ? `<div class="panel-note" style="margin-top:4px">${esc(note)}</div>` : ''}</div><div class="row" style="gap:8px">${headExtra}</div></header>` : ''}
    ${flush ? body : `<div class="panel-body">${body}</div>`}
    ${foot ? `<div class="panel-foot">${foot}</div>` : ''}
  </section>`;
}

export function SectionHeader({ index, title, en, lead = '', side = '' }) {
  return `<div class="page-head">
    <div>
      <div class="page-kicker">${esc(index)}${title ? ` · ${esc(String(title).toUpperCase())}` : ''}</div>
      <h1 class="page-title">${esc(title)}</h1>
      ${lead ? `<p class="page-sub">${esc(lead)}</p>` : ''}
    </div>
    ${side ? `<div class="page-head-side">${side}</div>` : ''}
  </div>`;
}

export function ChartLegend(items) { return C.legend(items); }
export function EmptyState(title, text = '', action = '') {
  return `<div class="state-block"><span class="state-title">${esc(title)}</span>${text ? `<span>${esc(text)}</span>` : ''}${action}</div>`;
}
export function LoadingState(text = 'Загрузка данных') {
  return `<div class="loading-wrap"><div class="skeleton lg"></div><div class="skeleton"></div><div class="skeleton" style="width:70%"></div><span class="panel-note">${esc(text)}</span></div>`;
}
export function ErrorState(msg, retryId = 'retry') {
  return `<div class="state-block error"><span class="state-title">Ошибка запроса</span><span>${esc(msg)}</span><button class="btn" id="${retryId}">Повторить</button></div>`;
}

export function DataTable(columns, rows, { rowClass = null, rowAttrs = null, foot = '', emptyText = 'Нет данных' } = {}) {
  const head = columns.map((c) => `<th class="${c.num ? 'num' : ''}" ${c.style ? `style="${c.style}"` : ''}>${esc(c.label)}</th>`).join('');
  const body = rows.map((r, i) => `<tr class="${rowClass ? rowClass(r, i) : ''}" ${rowAttrs ? rowAttrs(r, i) : ''}>${columns.map((c) => `<td class="${c.num ? 'num' : ''} ${c.dim ? 'dim' : ''}">${c.render ? c.render(r) : esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${rows.length ? body : `<tr><td colspan="${columns.length}" class="dim">${esc(emptyText)}</td></tr>`}</tbody></table></div>${foot ? `<div class="table-foot">${foot}</div>` : ''}`;
}

export function InsightBlock(items) {
  if (!items?.length) return '';
  return `<div class="insight-list">${items.map((it, i) => `<div class="insight"><span class="idx">${String(i + 1).padStart(2, '0')}</span><span>${esc(it.text)}</span></div>`).join('')}</div>`;
}

export function RecoveryHero(rec) {
  const score = rec?.available ? rec.score : null;
  const meter = score != null ? `<div class="recovery-meter" aria-hidden="true"><div class="fill" style="width:${Math.max(0, Math.min(100, score))}%"></div></div>` : '';
  const trend = rec?.trend != null ? `${rec.trend > 0 ? '+' : ''}${fmt(rec.trend, 1)} к медиане` : '—';
  const status = rec?.available ? (score >= 60 ? 'выше базы' : score >= 40 ? 'около базы' : 'ниже базы') : 'формирование';
  return `<div class="recovery-hero">
    <div>
      <div class="panel-kicker">Индекс восстановления · SALUS v${esc(rec?.version || '1.0')}</div>
      <div class="recovery-score"><span class="v">${score == null ? '—' : fmt(score, 0)}</span><span class="u">/ 100 · ${esc(status)}</span></div>
      ${meter}
      <div class="metric-meta" style="margin-top:12px">
        ${rec?.available ? `<span>Готовность ${fmt(rec.readiness, 0)}</span><span>Баланс сна ${fmt(rec.sleepBalance, 0)}%</span><span>Тренд ${esc(trend)}</span>` : ''}
      </div>
    </div>
    <div class="air-note">${rec?.available ? esc(rec.formula) : esc(rec?.reason || 'Нет достаточной истории')}<br><span style="opacity:.8">${esc(rec?.caveat || '')}</span></div>
  </div>`;
}

export function ChartPanel({ title, kicker = '', note = '', chart, legend = '', extra = '', foot = '', cls = '' }) {
  return Panel({ title, kicker, note, body: chart, headExtra: extra, foot: (legend || '') + (foot ? `<div style="margin-top:8px">${foot}</div>` : ''), cls });
}

export { C };
