import * as C from './charts.js?v=4';
import * as H from './humanize.js?v=4';

const { esc, fmt, fmtInt, fmtDuration } = C;

/* ---------- base components ---------- */
export function MetricValue(value, { unit = '', nd = 1, hero = false, small = false, accent = false, kind = 'num' } = {}) {
  const cls = hero ? 'metric-hero' : 'metric-value';
  const v = value == null ? '—' : kind === 'int' ? fmtInt(value) : kind === 'duration' ? fmtDuration(value) : fmt(value, nd);
  return `<span class="${cls}${small ? ' small' : ''}" style="${accent ? 'color:var(--text)' : ''}">${esc(v)}</span>${unit ? `<span class="metric-unit">${esc(unit)}</span>` : ''}`;
}

export function MetricDelta(pct, { invert = false, suffix = '%' } = {}) {
  if (pct == null) return `<span class="delta flat">—</span>`;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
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
    ${(title || kicker || headExtra) ? `<header class="panel-head"><div>${kicker ? `<div class="panel-kicker">${kicker}</div>` : ''}${title ? `<h2 class="panel-title">${esc(title)}</h2>` : ''}${note ? `<div class="panel-note" style="margin-top:4px">${esc(note)}</div>` : ''}</div><div class="row" style="gap:8px">${headExtra}</div></header>` : ''}
    ${flush ? body : `<div class="panel-body">${body}</div>`}
    ${foot ? `<div class="panel-foot">${foot}</div>` : ''}
  </section>`;
}

/* Section header: kicker "01 / PHYSIOLOGICAL STATE", H1, serif subtitle. */
export function SectionHeader({ index, title, en, lead = '', side = '' }) {
  const kicker = [index, en ? String(en).toUpperCase() : ''].filter(Boolean).join(' / ');
  return `<div class="page-head">
    <div>
      <div class="page-kicker">${esc(kicker)}</div>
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

export function ChartPanel({ title, kicker = '', note = '', chart, legend = '', extra = '', foot = '', cls = '' }) {
  return Panel({ title, kicker, note, body: `<div class="chart-frame">${chart}</div>`, headExtra: extra, foot: (legend || '') + (foot ? `<div style="margin-top:8px">${foot}</div>` : ''), cls });
}

/* ---------- v3 editorial / instrument components ---------- */
export function MethodDetails(summary, body, { open = false } = {}) {
  return `<details class="method"${open ? ' open' : ''}><summary>${esc(summary)}</summary><div class="method-body air-note">${body}</div></details>`;
}

export function ConfidenceLine(text, level = '') {
  if (!text) return '';
  return `<div class="confidence"><span>Достоверность</span><b>${esc(text)}</b></div>`;
}

export function TrendGlyph(points) {
  return C.trendGlyph(points);
}

/* Research card — editorial composition for one hypothesis.
   Answers 4 questions: what happens, how much changed, why, how reliable. */
export function ResearchCard({ h, sys, isMain = false, evidenceHtml = '', linksHtml = '', layout = 'split' }) {
  if (!h) return '';
  const levelCls = (h.level === 'sustained' || h.level === 'repeated') ? 'solid' : (h.level === 'insufficient' || h.level === 'none') ? 'dash' : '';
  const period = h.period ? `${esc(h.period.from.split('-').reverse().join('.'))} — ${esc(h.period.to.split('-').reverse().join('.'))}` : '—';
  const win = h.analysisWindow ? `${esc(h.analysisWindow.from.split('-').reverse().join('.'))} — ${esc(h.analysisWindow.to.split('-').reverse().join('.'))} · ${h.analysisWindow.days} дн.` : '—';
  const headline = isMain
    ? `<div class="research-spread-head">
        <div style="min-width:0">
          <div class="research-kicker">Главное наблюдение · ${esc(period)}</div>
          <h2 class="research-title">${esc(h.title)}</h2>
          <p class="research-verdict">${esc(h.verdict)}</p>
          <div class="research-meta"><span>окно анализа ${win}</span><span>признаки сохраняются ${h.persistenceDays || 0} дн.</span><span>${esc(H.levelExplanation(h))}</span></div>
        </div>
        <div class="row" style="gap:8px;flex-shrink:0"><span class="badge ${levelCls}">${esc(h.levelLabel)}</span></div>
      </div>`
    : `<div class="row between" style="gap:10px;align-items:flex-start"><div><div class="panel-kicker">Гипотеза ${esc(h.id)} · ${esc(period)}</div><h3 class="panel-title" style="font-size:20px">${esc(h.title)}</h3></div><span class="badge ${levelCls}">${esc(h.levelLabel)}</span></div>`;
  const body = isMain
    ? `<div class="research-body">
        <div>
          <div class="research-evidence-title">Визуальные доказательства</div>
          ${evidenceHtml || '<span class="air-note">Нет доступных сигналов для оценки.</span>'}
        </div>
        <div class="research-aside">
          ${h.alternatives?.length ? `<div><div class="research-evidence-title">Альтернативные объяснения</div><ul class="alt-list">${h.alternatives.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
          ${h.limitations?.length ? `<div><div class="research-evidence-title">Ограничения</div><ul class="alt-list">${h.limitations.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
          ${linksHtml || ''}
          ${MethodDetails('Методология и расчёт', `${esc(h.method || '')} Версия движка ${esc(sys?.engineVersion || '2.0')}. Статистическое отклонение не является медицинской оценкой.`)}
        </div>
      </div>`
    : `<p class="secondary" style="margin:8px 0 0;font-size:13.5px;line-height:1.55">${esc(h.verdict)}</p>
       <div class="metric-meta"><span>подтверждает: ${h.support?.length || 0}</span><span>противоречит: ${h.contradict?.length || 0}</span><span>недостаёт: ${h.missing?.length || 0}</span><span>наблюдение ${h.persistenceDays || 0} дн.</span></div>
       ${MethodDetails('Доказательства и метод', `${evidenceHtml || ''}<div class="air-note" style="margin-top:8px">${esc(h.method || '')}</div>`)}`;
  return `<section class="research-spread${isMain ? '' : ' research-card-mini'}" style="${isMain ? '' : 'padding:18px 20px'}">${headline}${body}</section>`;
}

/* Compact reference-style metric tile */
export function ObsTile({ label, value, unit = '', human = '', spark = null, href = null, sparkNd = 0, sparkUnit = '', vt = '' }) {
  const inner = `<span class="obs-tile-label">${esc(label)}</span>
    <span class="obs-tile-value"><span class="v">${esc(value == null ? '—' : value)}</span>${unit ? `<span class="u">${esc(unit)}</span>` : ''}</span>
    ${human ? `<span class="obs-tile-human">${esc(human)}</span>` : ''}
    ${spark ? `<span class="obs-tile-spark">${C.sparkline(spark, { unit: sparkUnit || unit, nd: sparkNd })}</span>` : ''}`;
  const vtStyle = vt ? ` style="view-transition-name:${esc(vt)}"` : '';
  if (href) return `<a class="obs-tile" href="${href}"${vtStyle} data-vt="${esc(vt)}">${inner}</a>`;
  return `<div class="obs-tile"${vtStyle}>${inner}</div>`;
}

export { C, H };
