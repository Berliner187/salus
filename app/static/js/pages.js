import { api } from './api.js?v=4';
import * as C from './charts.js?v=4';
import * as U from './ui.js?v=4';
import * as H from './humanize.js?v=4';

const { esc, fmt, fmtInt, fmtCompact, fmtDuration } = C;
const { Panel, SectionHeader, MetricCard, MetricInline, MetricDelta, MetricValue, Badge, Status, DataTable, EmptyState, InsightBlock, ChartPanel, ChartLegend, MethodDetails, ResearchCard, ObsTile } = U;

/* ---------- helpers ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
export function isoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function addDays(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoDate(d); }
function todayIso() { return isoDate(new Date()); }
export function period(q, defaultDays = 30) {
  let to = q.get('to'), from = q.get('from');
  if (!from || !to) { to = todayIso(); from = addDays(to, -(defaultDays - 1)); }
  const days = Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000) + 1;
  if (!(days > 0)) { to = todayIso(); from = addDays(to, -(defaultDays - 1)); return { from, to, days: defaultDays }; }
  return { from, to, days };
}
export function rangeText(from, to) {
  const f = from.split('-'), t = to.split('-');
  return `${f[2]}.${f[1]}.${f[0]} — ${t[2]}.${t[1]}.${t[0]}`;
}
const round = (v, nd = 1) => v == null ? null : Math.round(Number(v) * 10 ** nd) / 10 ** nd;
const lastVal = (metric) => {
  if (!metric?.series) return null;
  for (let i = metric.series.length - 1; i >= 0; i--) {
    const p = metric.series[i];
    if (p.value != null && p.count !== 0) return p.value;
  }
  return null;
};
const totalOf = (metric) => metric?.totals ? (metric.totals.sum ?? metric.totals.avg ?? null) : null;
function coverageText(c) { return `${c.daysWithData}/${c.totalDays} дн.`; }
function medianOf(arr) {
  const v = (arr || []).filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function hourMin(min) {
  if (min == null || Number.isNaN(Number(min))) return '—';
  const t = Math.round(Number(min));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function onboarding() {
  return `${SectionHeader({ index: '00', title: 'Добро пожаловать в SALUS', en: 'Human Health Intelligence', lead: 'Локальная система анализа данных Apple Health. Загрузите export.zip — данные останутся на этой машине.' })}
  <div class="empty-big">
    <div class="page-kicker">Нет активного набора данных</div>
    <h2>Загрузите экспорт Apple Health</h2>
    <p>В приложении «Здоровье» на iPhone: профиль → «Экспортировать все данные о здоровье». Полученный <span class="mono">export.zip</span> можно передать через API или в разделе «Настройки».</p>
    <div class="code-line">curl -F file=@export.zip http://127.0.0.1:8080/api/imports</div>
    <p style="margin-top:16px">После завершения импорта обновите страницу. <a href="/settings" class="btn">Открыть настройки и импорт</a></p>
  </div>`;
}

function sectionEmpty(title, en, lead, index) {
  return `${SectionHeader({ index, title, en, lead })}
  <div class="state-block"><span class="state-title">В активном наборе нет данных для этого раздела</span><span>Типы записей, необходимые для раздела, отсутствуют в экспорте или за выбранный период. Выберите другой период или проверьте импорт.</span></div>`;
}

function headSideRange(from, to, extra = '') {
  return `<div class="head-stat"><div class="v mono">${esc(rangeText(from, to))}</div><div class="l">период анализа · ${extra || 'локальное время'}</div></div>`;
}

function metricChartPanel({ metric, title, kicker = '', note = '', band = false, height = 260, width = 960, zero = false, nd = null, extra = '', foot = '', legend = '' }) {
  if (!metric || !metric.series || !metric.series.some((p) => p.value != null)) {
    return Panel({ title: title || metric?.title || '—', kicker, body: EmptyState('Нет данных', 'Показатель отсутствует в архиве за выбранный период'), extra });
  }
  const chart = C.lineChart({
    points: metric.series, unit: metric.unit, label: metric.title || title, band,
    baseline: metric.baseline || null, height, width, zero, nd: nd ?? metric.precision ?? 1,
  });
  return ChartPanel({ title: title || metric.title, kicker: kicker || metric.titleEn || '', note, chart, extra, foot, legend });
}

/* ================= v2/v3 analytical helpers ================= */
function clockFmt(min) { if (min == null) return '—'; let m = Math.round(Number(min)) % 1440; if (m < 0) m += 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; }
function evValue(row, ndOverride = null) {
  if (!row || row.value == null) return '—';
  const u = row.unit || '';
  if (row.kind === 'clock' || (u === 'мин' && ['midpoint', 'wake', 'bedtime'].includes(row.key))) return clockFmt(row.value);
  if (u === 'мин' && row.key === 'sleep') return fmtDuration(row.value);
  if (u === 'мс') return `${fmt(row.value, 1)} мс`;
  if (u === 'bpm') return `${fmt(row.value, 0)} bpm`;
  if (u === '/100') return `${fmt(row.value, 0)} / 100`;
  if (u === 'br/min') return `${fmt(row.value, 1)} вд/мин`;
  if (u === 'шагов' || u === 'шагов/день') return `${fmtInt(row.value)} шагов`;
  if (u === '') return row.value != null && typeof row.value === 'string' ? row.value : fmt(row.value, 1);
  const nd = ndOverride ?? (Math.abs(row.value) >= 100 || Number.isInteger(row.value) ? 0 : 1);
  return `${fmt(row.value, nd)} ${u}`;
}
function dirArrow(dir) { return dir === 'up' ? '▲' : dir === 'down' ? '▼' : dir === 'stable' ? '–' : '·'; }
function zChip(z) {
  if (z == null) return '<span class="badge dash">нет базы</span>';
  const strong = Math.abs(z) >= 1;
  return `<span class="badge ${strong ? 'solid' : ''}" title="${esc(H.zPhrase(z))}">z ${z > 0 ? '+' : ''}${fmt(z, 2)}</span>`;
}
function fmtDomainValue(d) {
  if (!d.availability || d.value == null) return '—';
  if (d.key === 'sleep' || (d.unit === 'мин' && d.key !== 'regularity')) return fmtDuration(d.value);
  if (d.key === 'regularity') return hourMin(d.value);
  if (d.unit === '/100') return `${fmt(d.value, 0)} <span class="metric-unit">/ 100</span>`;
  if (d.unit === 'у.е.') return `${fmt(d.value, 0)} <span class="metric-unit">у.е.</span>`;
  if (d.unit === 'bpm') return `${fmt(d.value, 0)} <span class="metric-unit">bpm</span>`;
  if (d.unit === 'br/min') return `${fmt(d.value, 1)} <span class="metric-unit">вд/мин</span>`;
  if (d.unit === '% CV') return `${fmt(d.value, 1)} <span class="metric-unit">% CV</span>`;
  if (d.unit === 'мин' || d.unit === 'мин SD') return `${fmt(d.value, 0)} <span class="metric-unit">${esc(d.unit)}</span>`;
  return `${fmt(d.value, 1)} <span class="metric-unit">${esc(d.unit || '')}</span>`;
}
function evidenceRow(r) {
  const note = r.note || (r.key === 'cardiovascular' ? 'z — составная оценка HRV и пульса покоя' : '');
  const extra = note ? `<span class="ev-note">${esc(note)}</span>` : '';
  return `<div class="ev-row"><span class="ev-label">${esc(r.label || r.key)}</span>${r.series?.length ? `<span class="ev-spark">${C.sparkline(r.series, { width: 96, height: 28 })}</span>` : ''}<span class="ev-val mono">${esc(evValue(r))}</span>${zChip(r.z)}${extra}</div>`;
}
function evGroup(title, rows, cls) {
  if (!rows || !rows.length) return '';
  return `<div class="ev-group"><div class="ev-group-title"><span class="badge ${cls}">${rows.length}</span> ${esc(title)}</div>${rows.map(evidenceRow).join('')}</div>`;
}
function EvidenceStack(h, { compact = false } = {}) {
  if (!h) return '';
  const html = [evGroup('Подтверждающие сигналы', h.support, 'solid'), evGroup('Противоречащие сигналы', h.contradict, 'hatch'), evGroup('Нейтральные', h.neutral, 'dash'), evGroup('Недостающие данные', h.missing, 'dash')].join('');
  return html ? `<div class="evidence-stack${compact ? ' compact' : ''}">${html}</div>` : '<div class="air-note">Нет доступных сигналов для оценки.</div>';
}
function levelBadge(h) {
  const cls = (h.level === 'sustained' || h.level === 'repeated') ? 'solid' : h.level === 'insufficient' || h.level === 'none' ? 'dash' : '';
  return `<span class="badge ${cls}">${esc(h.levelLabel)}</span>`;
}
function linkChips(links) {
  if (!links?.length) return '';
  return `<div class="chip-row" style="margin-top:12px">${links.map((l) => `<a class="chip" href="${l.href}">${esc(l.label)} →</a>`).join('')}</div>`;
}
function HypothesisMain(h, sys) {
  if (!h) return `<div class="air-note">В окне анализа не сформировано ни одной подтверждённой гипотезы.</div>`;
  const evidence = EvidenceStack(h);
  return `<div class="hyp-main">
    <div class="row" style="gap:10px;align-items:center">${levelBadge(h)}<span class="panel-note">окно ${esc(h.analysisWindow?.from || '')} — ${esc(h.analysisWindow?.to || '')} · признаки сохраняются ${h.persistenceDays || 0} дн.</span></div>
    <h2 class="hyp-title">${esc(h.title)}</h2>
    <p class="hyp-verdict">${esc(h.verdict)}</p>
    <div class="hyp-grid">
      <div><div class="panel-kicker">Доказательства</div>${evidence}</div>
      <div>
        ${h.alternatives?.length ? `<div class="panel-kicker">Возможные альтернативные объяснения</div><ul class="alt-list">${h.alternatives.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
        ${linkChips(h.links)}
        ${MethodDetails('Как рассчитано', `${esc(h.method || '')}<br><b>Ограничения:</b> ${esc((h.limitations || []).join('; '))}. Версия движка ${esc(sys?.engineVersion || '')}.`)}
      </div>
    </div>
  </div>`;
}
function domainGrid(domains) {
  return `<div class="domain-grid">${(domains || []).map((d) => {
    const b = d.baseline;
    let rangeTxt = '';
    if (b && b.low != null && b.high != null) {
      if (d.key === 'regularity' || d.key === 'stability') rangeTxt = `норма до ${fmt(b.high, 0)}`;
      else if (['recovery', 'cardiovascular', 'sleep', 'load', 'respiratory'].includes(d.key)) rangeTxt = `норма ${fmt(b.low, d.unit === 'bpm' || d.unit === 'мин' ? 0 : 1)}–${fmt(b.high, d.unit === 'bpm' || d.unit === 'мин' ? 0 : 1)}`;
    }
    return `<div class="domain-cell ${d.availability ? '' : 'is-missing'}">
      <div class="domain-head"><span class="domain-title">${esc(d.title)}</span><span class="domain-arrow" aria-hidden="true">${dirArrow(d.direction)}</span></div>
      <div class="domain-value">${fmtDomainValue(d)}</div>
      <div class="domain-dir">${esc(d.directionText)}${d.durationDays ? ` · ${d.durationDays} дн.` : ''}</div>
      <div class="domain-meta">${d.availability ? `z ${d.deviationZ != null ? (d.deviationZ > 0 ? '+' : '') + fmt(d.deviationZ, 2) : '—'}${rangeTxt ? ' · ' + rangeTxt : ''}` : 'недоступно'}</div>
      <div class="domain-note">${esc(d.level1)}</div>
      ${MethodDetails('Как рассчитано', esc(d.method))}
      ${d.components?.length ? `<div class="domain-comps">${d.components.map((c) => `<span class="mono">${esc(c.title)}: ${c.available ? esc(evValue({ ...c, key: c.key })) : '—'}${c.z != null ? ` · z ${c.z > 0 ? '+' : ''}${fmt(c.z, 1)}` : ''}</span>`).join('')}</div>` : ''}
    </div>`;
  }).join('')}</div>`;
}
const ANALOG_AXES = [{ key: 'hrv', label: 'HRV' }, { key: 'rhr', label: 'Пульс покоя' }, { key: 'sleep', label: 'Сон' }, { key: 'steps', label: 'Шаги' }, { key: 'resp', label: 'Дыхание' }];
function analogsBlock(analogs) {
  if (!analogs?.available || !analogs.items?.length) return EmptyState('Похожих эпизодов не найдено', analogs?.reason || 'В доступной истории нет периодов с похожим профилем отклонений');
  const axes = ANALOG_AXES.filter((a) => (analogs.dimKeys || Object.keys(analogs.current || {})).includes(a.key));
  const radarSeries = [];
  if (analogs.current) radarSeries.push({ label: 'Текущее окно', values: analogs.current });
  analogs.items.slice(0, 2).forEach((it) => { if (it.candidate) radarSeries.push({ label: `${it.start.split('-').reverse().join('.')} — ${it.end.split('-').reverse().join('.')} · сходство ${Math.round(it.similarity * 100)}%`, values: it.candidate }); });
  const radarHtml = radarSeries.length ? `<div class="air-note" style="margin-bottom:6px">Профиль состояния: средние z-отклонения за окно по доступным сигналам; текущее окно — сплошной контур, исторические аналоги — пунктир/точки. Это сходство, не прогноз.</div>
    <div class="chart-wrap">${C.echoRadar({ axes, series: radarSeries, width: 540, height: 440 })}</div>
    <div class="panel-foot">${esc(analogs.method || '')}</div>` : '';
  const followLabel = { hrv: 'HRV', rhr: 'пульс покоя', sleep: 'сон', steps: 'шаги', resp: 'дыхание' };
  return `${radarHtml}<div class="analog-list">${analogs.items.map((a) => `<div class="analog-card">
    <div class="row between"><span class="mono">${esc(a.start.split('-').reverse().join('.'))} — ${esc(a.end.split('-').reverse().join('.'))}</span><span class="badge solid">сходство ${Math.round(a.similarity * 100)}%</span></div>
    <div class="metric-meta"><span>окно ${a.durationDays} дн.</span><span>по сигналам: ${esc((analogs.dims || []).join(', '))}</span></div>
    ${Object.keys(a.followup || {}).length ? `<div class="air-note" style="margin-top:8px">После эпизода (следующие 7 дней): ${Object.entries(a.followup).map(([k, v]) => `${esc(followLabel[k] || k)} ${v > 0 ? '+' : ''}${fmt(v, 2)} z`).join(' · ')}</div>` : ''}
    ${a.differences?.length ? `<div class="air-note">Отличия: ${a.differences.map((d) => `${esc(d.label)} ${d.deltaZ > 0 ? '+' : ''}${fmt(d.deltaZ, 2)} z`).join(' · ')}</div>` : ''}
  </div>`).join('')}</div><div class="panel-foot">${esc(analogs.caveat || '')} ${esc(analogs.method || '')}</div>`;
}
function qualityTable(ql, limit = 12) {
  if (!ql?.items?.length) return EmptyState('Нет данных о качестве');
  const rows = ql.items.slice(0, limit);
  return DataTable([
    { key: 'title', label: 'Метрика' },
    { key: 'daysWithData', label: 'Дней', num: true, render: (r) => `${r.daysWithData}/${ql.totalDays}` },
    { key: 'count', label: 'Измерений', num: true, render: (r) => fmtInt(r.count) },
    { key: 'density', label: 'Плотность/день', num: true, render: (r) => fmt(r.density, 2) },
    { key: 'lastRecord', label: 'Последняя запись', render: (r) => (r.lastRecord || '—').slice(0, 16).replace('T', ' ') },
    { key: 'longestGapDays', label: 'Макс. пропуск, дн.', num: true, render: (r) => r.longestGapDays ?? '—' },
    { key: 'frequencyChangePct', label: 'Δ частоты', num: true, render: (r) => r.frequencyChangePct == null ? '—' : `${r.frequencyChangePct > 0 ? '+' : ''}${fmt(r.frequencyChangePct, 0)}%` },
    { key: 'sourceOverlaps', label: 'Пересеч.', num: true, render: (r) => r.sourceOverlaps || 0 },
  ], rows, { foot: `${(ql.notes || []).join(' ')} Показано ${rows.length} из ${ql.items.length} метрик.` });
}
function sectionNumber(n, title) { return `<div class="section-divider"><span class="mono">${String(n).padStart(2, '0')}</span><span class="mono">${esc(title)}</span><span class="line"></span></div>`; }
function formatDerived(it) {
  if (it == null || it.value == null) return '—';
  if (typeof it.value === 'string') return it.value;
  const u = it.unit || '';
  if (u === 'clock') return clockFmt(it.value);
  if (u === 'мин') return `${fmt(it.value, 0)} мин`;
  if (u === '%' || u === '% дней' || u === '% CV') return `${fmt(it.value, 1)} ${u}`;
  if (u === 'z' || u === 'Δz' || u === 'r') return `${it.value > 0 ? '+' : ''}${fmt(it.value, 2)}${u === 'Δz' ? ' z' : ''}`;
  if (u.includes('/ 30 дн.')) return `${it.value > 0 ? '+' : ''}${fmt(it.value, 2)} ${u}`;
  if (u === '×' || u === '× ' || u === '×') return `${fmt(it.value, 2)}×`;
  return `${it.value > 0 && ['z', 'Δz'].includes(u) ? '+' : ''}${fmt(it.value, Math.abs(it.value) >= 100 ? 0 : Math.abs(it.value) >= 10 ? 1 : 2)}${u ? ' ' + u : ''}`;
}
function derivedGrid(items) {
  if (!items || !items.length) return EmptyState('Нет производных метрик для этого периода');
  return `<div class="derived-grid">${items.map((it) => `<div class="derived-cell ${it.available ? '' : 'is-missing'}">
    <div class="derived-label">${esc(it.label || it.key)}</div>
    <div class="derived-value">${it.available && it.value != null ? esc(formatDerived(it)) : '—'}</div>
    ${it.note ? `<div class="derived-note">${esc(it.note)}</div>` : ''}
    ${!it.available && it.reason ? `<div class="derived-note">${esc(it.reason)}</div>` : ''}
  </div>`).join('')}</div>`;
}
function missingPanel(sys, title, kicker) {
  return Panel({ title, kicker, body: EmptyState('Недостаточно данных для этого блока', 'Блок появится при наличии исходных измерений за выбранный период') });
}

/* ================= Domain composition helpers (spec §5) ================= */
function domainValue(d) {
  if (d.value == null) return { v: '—', u: '' };
  if (d.key === 'recovery') return { v: fmt(d.value, 0), u: '/ 100' };
  if (d.key === 'sleep') return { v: hourMin(d.value), u: 'ч:мм' };
  if (d.key === 'regularity') return { v: hourMin(d.value), u: 'ч:мм разброс' };
  if (d.key === 'stability') return { v: fmt(d.value, 1), u: '% CV' };
  if (d.key === 'load') return { v: fmtInt(d.value), u: d.unit || 'шагов/день' };
  if (d.key === 'cardiovascular') return { v: fmt(d.value, 0), u: 'bpm' };
  if (d.key === 'respiratory') return { v: fmt(d.value, 1), u: 'вд/мин' };
  return { v: fmt(d.value, 1), u: d.unit || '' };
}

function domainHuman(d) {
  if (!d.availability) return 'Недостаточно измерений для вывода в этом периоде.';
  if (d.key === 'recovery') return d.level1;
  if (d.key === 'cardiovascular') return d.level1;
  if (d.key === 'sleep') return `Сон в среднем ${H.humanDuration(d.value)} — ${d.directionText}. Значение ${H.rangePhrase(d.value, d.baseline, { nd: 0, unit: 'мин' })}.`;
  if (d.key === 'load') return `В среднем ${fmtInt(d.value)} шагов в день — ${d.directionText}. Направление — ${H.zPhrase(d.deviationZ)}.`;
  if (d.key === 'regularity') return d.level1;
  if (d.key === 'stability') return `Относительный разброс HRV составляет ${fmt(d.value, 1)}% — ${d.directionText}. Это сравнение изменчивости с вашей прошлой неделей, не медицинская оценка.`;
  if (d.key === 'respiratory') return `Частота дыхания ${fmt(d.value, 1)} вд/мин — ${d.directionText}. Значение ${H.rangePhrase(d.value, d.baseline, { nd: 1, unit: 'вд/мин' })}.`;
  return d.level1 || '';
}

function domainConfidence(d) {
  if (d.key === 'regularity') {
    if (!d.baseline) return { level: 'нет базы', text: 'Пока недостаточно ночей для оценки регулярности.' };
    const n = d.baseline.n;
    return { level: n >= 20 ? 'высокая' : n >= 12 ? 'средняя' : 'низкая', text: `${n >= 20 ? 'Высокая' : n >= 12 ? 'Средняя' : 'Низкая'} опора: ${n} ночей в базе до окна.` };
  }
  if (d.key === 'stability') {
    const comps = (d.components || []).filter((c) => c.available).length;
    return { level: comps >= 2 ? 'средняя' : 'низкая', text: `Опора: ${comps} из 3 показателей изменчивости рассчитаны.` };
  }
  if (d.baseline?.n != null) {
    const n = d.baseline.n;
    const level = n >= 20 ? 'высокая' : n >= 12 ? 'средняя' : 'низкая';
    return { level, text: `${level === 'высокая' ? 'Высокая' : level === 'средняя' ? 'Средняя' : 'Низкая'} опора: ${n} измерений в базе 28 дн.` };
  }
  return H.baselineConfidence(d.baseline);
}

function domainComponentsHtml(d) {
  if (!d.components?.length) return '';
  return `<div class="domain-comps">${d.components.map((c) => `<span class="mono">${esc(c.title)}: ${c.available ? esc(evValue({ ...c, key: c.key })) : '—'}${c.z != null ? ` · z ${c.z > 0 ? '+' : ''}${fmt(c.z, 1)} — ${esc(H.zShort(c.z))}` : ''}</span>`).join('')}</div>`;
}

function domainCard(d, vizHtml, extraFoot = '') {
  if (!d) return '';
  const val = domainValue(d);
  const conf = domainConfidence(d);
  return `<section class="panel domain-card" data-domain="${esc(d.key)}">
    <div class="domain-card-head">
      <span class="domain-card-title">${esc(d.title)}</span>
      <span class="trend-glyph" title="${esc(d.directionText)}"><span aria-hidden="true">${dirArrow(d.direction)}</span>${esc(d.directionText)}</span>
    </div>
    <div class="domain-card-value"><span class="v">${val.v}</span><span class="u">${esc(val.u)}</span></div>
    <p class="domain-card-human">${esc(domainHuman(d))}</p>
    <div class="domain-card-viz">${vizHtml}</div>
    <div class="domain-card-foot">
      ${extraFoot}
      ${domainComponentsHtml(d)}
      ${d.availability ? '' : '<div class="air-note">Нет достаточных данных для этого домена.</div>'}
      ${MethodDetails('Как рассчитано', `${esc(d.method || '')}${d.baselineMethod ? ` ${esc(d.baselineMethod)}.` : ''} ${esc(H.CAUTION_STAT)}`)}
      <div class="confidence"><span>Достоверность</span><b>${esc(conf.text)}</b></div>
    </div>
  </section>`;
}

/* ---------- 01 Overview ---------- */
export async function overviewPage({ q }) {
  const { from, to } = period(q, 30);
  const [ov, sys, tl, sl, act, resp, rec] = await Promise.all([
    api(`/api/overview?from=${from}&to=${to}`),
    api(`/api/system?from=${from}&to=${to}`).catch((e) => ({ error: e.message })),
    api(`/api/timeline?from=${from}&to=${to}`).catch(() => ({ events: [] })),
    api(`/api/sleep?from=${from}&to=${to}`).catch(() => ({ nights: [], totals: {} })),
    api(`/api/activity?from=${from}&to=${to}`).catch(() => ({ days: [], hourly: [] })),
    api(`/api/respiratory?from=${from}&to=${to}`).catch(() => ({ metrics: {}, oxygenDots: [] })),
    api(`/api/recovery?from=${from}&to=${to}`).catch(() => ({ components: [] })),
  ]);
  if (ov.empty || !ov.dataset) return onboarding();

  const domains = sys.domains || [];
  const byKey = Object.fromEntries(domains.map((d) => [d.key, d]));
  const recD = byKey.recovery, heartD = byKey.cardiovascular, sleepD = byKey.sleep, loadD = byKey.load,
    regD = byKey.regularity, stabD = byKey.stability, respD = byKey.respiratory;
  const mainH = sys.hypotheses?.main;
  const triggered = sys.hypotheses?.triggered || [];
  const others = triggered.filter((h) => h.id !== mainH?.id);
  const state = sys.state || {};
  const rpt = sys.report || {};
  const seismo = sys.seismograph || { tracks: [], episodes: [], days: [] };
  const river = sys.river || { days: [] };
  const quality = sys.quality || { items: [], notes: [], totalDays: 0 };
  const nights = sl.nights || [];
  const lastNightDate = nights.length ? nights[nights.length - 1].date : null;
  let nightDetail = null;
  if (lastNightDate) nightDetail = await api(`/api/sleep/night?date=${lastNightDate}`).catch(() => null);

  const riverDays = river.days || [];
  const last30 = riverDays.slice(-30);
  const ser = (key) => last30.map((d) => ({ bucket: d.bucket, value: d[key] }));
  const sleepMidSeries = nights.map((n) => {
    const b = new Date(n.bedtime), w = new Date(n.wakeTime);
    const mid = new Date((b.getTime() + w.getTime()) / 2);
    return { bucket: n.date, value: mid.getHours() * 60 + mid.getMinutes() };
  });

  /* Reference-style observation band */
  const recScore = recD?.value ?? rec.score;
  const recBand = recD?.baseline;
  const obsTitle = recD?.availability && recD.direction === 'down'
    ? 'Восстановление ниже привычного уровня'
    : (recD?.availability && recD.direction === 'up' ? 'Восстановление выше привычного уровня' : (state.headline || 'Текущее состояние'));
  const obsText = recD?.availability
    ? `${recD.level1}${mainH ? ' ' + mainH.verdict : ''}`
    : (state.text || 'Пока недостаточно измерений для сравнения.');
  const signalCount = mainH ? (mainH.support?.length || 0) : domains.filter((d) => d.availability && Math.abs(d.deviationZ || 0) >= 0.7).length;
  const levelLabel = mainH?.levelLabel || state.level || 'Наблюдение';
  const recoverySub = recBand?.median != null
    ? `медиана ${fmt(recBand.median, 0)} · диапазон ${fmt(recBand.low, 0)}–${fmt(recBand.high, 0)}`
    : 'персональный диапазон формируется';

  const observation = `<section class="observation-band">
    <div>
      <div class="observation-kicker">Главное наблюдение</div>
      <h2 class="observation-title">${esc(obsTitle)}</h2>
      <p class="observation-text">${esc(obsText)}</p>
      <div class="observation-foot">
        <span>${signalCount} ${signalCount === 1 ? 'сигнал' : signalCount >= 2 && signalCount <= 4 ? 'сигнала' : 'сигналов'}</span>
        <span class="badge ${mainH && ['sustained', 'repeated'].includes(mainH.level) ? 'solid' : mainH && mainH.level === 'preliminary' ? '' : 'dash'}">${esc(levelLabel)}</span>
        <span>окно ${esc((sys.analysisWindow?.from || '').split('-').reverse().join('.'))} — ${esc((sys.analysisWindow?.to || '').split('-').reverse().join('.'))}</span>
      </div>
    </div>
    <div class="observation-index">
      <div class="num">${recScore != null ? fmt(recScore, 0) : '—'}</div>
      <div class="lbl">Индекс восстановления</div>
      <div class="sub">${esc(recoverySub)}</div>
    </div>
  </section>`;

  /* Six reference-style tiles */
  const tiles = [
    { label: 'Сердце', value: heartD?.value != null ? fmt(heartD.value, 0) : '—', unit: 'bpm', human: heartD ? `пульс в покое · ${H.zShort(heartD.valueZ ?? heartD.deviationZ)}` : '', spark: ser('rhr'), href: '/cardiovascular', sparkNd: 0, vt: 'vt-heart' },
    { label: 'Сон', value: sleepD?.value != null ? hourMin(sleepD.value) : '—', unit: 'часов', human: sleepD ? `${H.zShort(sleepD.deviationZ)} · ${H.humanDuration(sleepD.value)}` : '', spark: ser('sleep'), href: '/sleep', sparkNd: 0, vt: 'vt-sleep' },
    { label: 'Дыхание', value: respD?.value != null ? fmt(respD.value, 1) : '—', unit: 'вд/мин', human: respD ? H.zShort(respD.deviationZ) : '', spark: resp.metrics?.respiratoryRate?.series || [], href: '/respiratory', sparkNd: 1, vt: 'vt-resp' },
    { label: 'Нагрузка', value: loadD?.value != null ? fmtInt(loadD.value) : '—', unit: 'шагов/день', human: loadD ? H.zShort(loadD.deviationZ) : '', spark: ser('steps'), href: '/activity', sparkNd: 0, vt: 'vt-load' },
    { label: 'Регулярность', value: regD?.value != null ? hourMin(regD.value) : '—', unit: 'ч:мм разброс', human: regD ? regD.directionText : '', spark: sleepMidSeries, href: '/sleep', sparkNd: 0, vt: 'vt-regularity' },
    { label: 'Стабильность', value: stabD?.value != null ? fmt(stabD.value, 1) : '—', unit: '% CV', human: 'разброс HRV', spark: ser('hrv'), href: '/trends', sparkNd: 1, vt: 'vt-stability' },
  ];
  const tilesHtml = `<div class="obs-tiles">${tiles.map((t) => ObsTile(t)).join('')}</div>`;

  /* Domain visuals (unique per domain, real data only) */
  const recGauge = C.instrumentGauge({
    value: recScore, min: 0, max: 100, unit: '/ 100',
    marker: recBand?.median ?? null, markerLabel: 'медиана вашей истории',
    bands: recBand ? [{ from: recBand.low, to: recBand.high }] : [],
    width: 520, height: 196,
  });
  const recViz = `${recGauge}<div class="pattern-caption">Сплошные сегменты — текущий индекс; тонкая дуга — персональный диапазон ${recBand ? `${fmt(recBand.low, 0)}–${fmt(recBand.high, 0)}` : 'формируется'}; пунктир — медиана истории. Экспериментальный индекс SALUS.</div>`;

  const hrvSeries = last30.map((d) => ({ bucket: d.bucket, value: d.hrv }));
  const rhrSeries = last30.map((d) => ({ bucket: d.bucket, value: d.rhr }));
  const heartRange = C.personalRange({ value: heartD?.value, baseline: heartD?.baseline, unit: 'bpm', nd: 0, width: 520, height: 104 });
  const heartRuler = C.deviationRuler({ z: heartD?.valueZ, previous: null, width: 520, height: 72, label: 'Отклонение пульса покоя' });
  const heartStrips = C.signalStrips({
    tracks: [
      { label: 'HRV, мс', unit: 'мс', nd: 1, points: hrvSeries },
      { label: 'Пульс покоя', unit: 'bpm', nd: 0, points: rhrSeries },
    ], width: 520, height: 142,
  });
  const heartViz = `${heartRange}
    <div class="pattern-caption">Маркер — пульс покоя ${fmt(heartD?.value, 0)} bpm; полоса — обычный диапазон; пунктир — медиана 28 дн.</div>
    <div style="margin-top:8px">${heartRuler}</div>
    <div class="pattern-caption">Штриховая шкала — отклонение пульса покоя (z ${heartD?.valueZ != null ? (heartD.valueZ > 0 ? '+' : '') + fmt(heartD.valueZ, 2) : '—'}); направление домена — составное (HRV и пульс).</div>
    <div style="margin-top:10px">${heartStrips}</div>
    <div class="pattern-caption">HRV и пульс покоя на общей временной оси (последние 30 дн.), каждая дорожка в своём масштабе.</div>`;

  const sleepTarget = sl.sleepTargetMin ?? ov.settings?.sleepTargetMin ?? 480;
  const sleepBand = C.volumeScale({ value: sleepD?.value, target: sleepTarget, max: Math.max(600, sleepTarget + 120), unit: 'мин', width: 520, height: 86, label: 'Полосовая шкала продолжительности сна' });
  const eff = sl.totals?.avgEfficiencyPct;
  const effBullet = C.bulletChart({ value: eff, target: 85, max: 100, title: `Эффективность сна · среднее за период (${nights.length} ночей)`, unit: '%', width: 520, height: 88 });
  const sleepViz = `${sleepBand}<div class="pattern-caption">Сплошные сегменты — средняя длительность ${sleepD?.value != null ? H.humanDuration(sleepD.value) : '—'}; пунктир — ваша цель ${H.humanDuration(sleepTarget)}. Ночные эпизоды: ${nights.length}.</div>
    <div style="margin-top:10px">${effBullet}</div>
    <div class="pattern-caption">Эффективность = сон / время в постели × 100. Паузы между эпизодами сна не считаются временем в постели. Ориентир 85% — отображение, не норма.</div>`;

  const avgSteps = act.avgDaily?.steps ?? loadD?.value;
  const loadVolume = C.volumeScale({ value: avgSteps, max: 14000, unit: 'шагов/день', width: 520, height: 86, label: 'Шкала объёма активности' });
  const loadHours = C.hourDistribution({ hourly: act.hourly || [], unit: 'шагов', width: 520, height: 112 });
  const loadViz = `${loadVolume}<div class="pattern-caption">Средние шаги в день: ${avgSteps != null ? fmtInt(avgSteps) : '—'}; шкала 0–14 000 шагов.</div>
    <div style="margin-top:10px">${loadHours}</div>
    <div class="pattern-caption">Среднее движение по часам суток за период; тёмные столбцы — ночные часы.</div>`;

  const regDial = C.radialClock({ data: act.hourly || [], width: 440, height: 440, unit: 'шагов', centerValue: fmtCompact(avgSteps), centerLabel: 'шагов в среднем/день' });
  const regBands = C.sleepTimingBands({ nights, width: 440, height: 150 });
  const regViz = `<div style="max-width:300px;margin:0 auto 8px">${regDial}</div>
    <div class="pattern-caption">Радиальный циферблат: средние шаги по часам суток (угол — время).</div>
    <div style="margin-top:10px">${regBands}</div>
    <div class="pattern-caption">Распределение времени сна: строка — ночь, ось 18:00 → 18:00, деление внутри полосы — середина окна сна.</div>`;

  const stabilityBars = (stabD?.components || []).filter((c) => c.available).map((c) => {
    const ratio = c.ratio != null ? c.ratio : null;
    const pct = ratio != null ? Math.min(100, Math.max(0, (ratio / 1.5) * 100)) : 0;
    return `<div style="margin-bottom:8px"><div class="metric-meta" style="justify-content:space-between;margin-top:0"><span>${esc(c.title)}</span><span class="mono">${fmt(c.value, 1)}%${ratio != null ? ` · к базе ×${fmt(ratio, 2)}` : ''}</span></div><div style="height:5px;background:var(--surface-raised);border:1px solid var(--border);margin-top:4px"><div style="height:100%;width:${pct.toFixed(0)}%;background:var(--data-1)"></div></div></div>`;
  }).join('') || '<span class="air-note">Недостаточно измерений для оценки изменчивости.</span>';
  const hrvVals = last30.map((d) => d.hrv);
  const stabilityViz = `${stabilityBars}<div class="pattern-caption">Полоса — CV HRV / пульса / сна относительно базы; 100% шкалы ≈ ×1,5 к базе.</div>
    <div style="margin-top:8px">${C.distributionFingerprint({ values: hrvVals, median: medianOf(hrvVals), unit: 'мс', width: 440, height: 112, nd: 1 })}</div>
    <div class="pattern-caption">Отпечаток распределения HRV за 30 дн.: столбцы — гистограмма, пунктир — медиана, насечки — отдельные измерения.</div>`;

  const rrViz = C.personalRange({ value: respD?.value, baseline: respD?.baseline, unit: 'вд/мин', nd: 1, width: 440, height: 104 });
  const spo2dots = (resp.oxygenDots || []).slice(-120);
  const respViz = `${rrViz}<div class="pattern-caption">Маркер — частота дыхания ${respD?.value != null ? fmt(respD.value, 1) : '—'} вд/мин; полоса — обычный диапазон.</div>
    <div style="margin-top:10px">${spo2dots.length ? C.dotPlot({ points: spo2dots, unit: '%', height: 120, width: 440, nd: 1, label: 'Насыщение кислородом' }) : ''}</div>
    <div class="pattern-caption">SpO₂: отдельные ночные измерения (${spo2dots.length} точек), без интерполяции и непрерывной линии.</div>`;

  const domainCards = [
    { d: recD, viz: recViz, cls: 'col-6' },
    { d: heartD, viz: heartViz, cls: 'col-6' },
    { d: sleepD, viz: sleepViz, cls: 'col-6' },
    { d: loadD, viz: loadViz, cls: 'col-6' },
    { d: regD, viz: regViz, cls: 'col-4' },
    { d: stabD, viz: stabilityViz, cls: 'col-4' },
    { d: respD, viz: respViz, cls: 'col-4' },
  ].filter((x) => x.d).map((x) => `<div class="${x.cls}">${domainCard(x.d, x.viz)}</div>`).join('');

  /* Research cards */
  const mainResearch = mainH ? ResearchCard({
    h: mainH, sys, isMain: true,
    evidenceHtml: EvidenceStack(mainH),
    linksHtml: linkChips(mainH.links),
  }) : Panel({ title: 'Гипотеза не сформирована', body: `<p class="human-line">${esc(state.text || 'В окне анализа нет проверяемых объяснений.')}</p>` });

  const othersHtml = others.length ? others.map((h) => ResearchCard({
    h, sys, isMain: false,
    evidenceHtml: EvidenceStack(h, { compact: true }),
    linksHtml: linkChips(h.links),
  })).join('') : EmptyState('Дополнительных подтверждённых гипотез нет', 'Остальные проверяемые объяснения не набрали минимального числа признаков в окне анализа');

  /* Decomposition */
  const decomp = rec.components?.length
    ? (() => {
        const comps = rec.components.map((c) => ({ key: c.key, label: c.label, contribution: c.contribution, available: c.available, z: c.z, weight: c.weight }));
        return `<div>${C.waterfall({ base: rec.base ?? 50, components: comps, score: rec.score, width: 520, height: 280 })}</div>
          <div class="panel-foot">Вклад компонентов: ${comps.map((c) => `${esc(c.label)} ${c.contribution != null ? (c.contribution > 0 ? '+' : '') + fmt(c.contribution, 1) : '—'}`).join(' · ')}.</div>`;
      })()
    : EmptyState('Декомпозиция недоступна', 'Недостаточно компонентов для разложения индекса');

  /* Human-readable key facts */
  const facts = [];
  if (mainH) facts.push(`Главное наблюдение: ${mainH.title.toLowerCase()} — ${(H.LEVEL_HUMAN[mainH.level] || mainH.levelLabel)}. ${H.levelExplanation(mainH)}`);
  for (const d of [recD, heartD, sleepD, loadD, regD, stabD, respD].filter(Boolean)) {
    if (d.availability && d.deviationZ != null) facts.push(`${d.title}: ${domainHuman(d)}`);
  }
  const factsHtml = facts.length ? `<ul class="human-list">${facts.slice(0, 7).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  const limitations = [];
  for (const d of domains) {
    if (d.availability && d.baseline?.n != null && d.baseline.n < 14) limitations.push(`${d.title}: малая база (n = ${d.baseline.n}) — вывод предварительный.`);
  }
  if (quality.notes?.length) limitations.push(...quality.notes);
  limitations.push('Все выводы — статистические наблюдения SALUS, не медицинские диагнозы.');

  const events = (tl.events || []).slice(0, 8).map((e) => `<div class="tl-item"><span class="mono muted" style="font-size:10px;min-width:76px">${esc((e.ts || '').slice(0, 16).replace('T', ' '))}</span><span class="badge">${esc(e.kind === 'workout' ? 'Тренировка' : e.kind === 'sleep' ? 'Сон' : 'Измерение')}</span><span>${e.href ? `<a href="${e.href}">${esc(e.title)}</a>` : esc(e.title)}</span><span class="muted">${esc(e.subtitle || '')}</span></div>`).join('');
  const episodesHtml = (seismo.episodes || []).slice(-6).reverse().map((ep) => `<div class="metric-inline"><span class="name">${esc(ep.start.split('-').reverse().join('.'))} — ${esc(ep.end.split('-').reverse().join('.'))}</span><span class="val">${ep.days} дн.<small>${esc(ep.metrics.join(', '))}</small></span></div>`).join('') || EmptyState('Совместных эпизодов не выявлено', 'Не было дней хотя бы с двумя сигналами вне диапазона |z| ≥ 1');

  return `${SectionHeader({
    index: '01', title: 'Состояние организма', en: 'Physiological State',
    lead: 'Персональный физиологический профиль: что происходит, что изменилось и насколько можно доверять наблюдению.',
    side: headSideRange(from, to, `окно анализа ${esc((sys.analysisWindow?.from || '—').split('-').reverse().join('.'))} — ${esc((sys.analysisWindow?.to || '—').split('-').reverse().join('.'))}`),
  })}
  ${sys.error ? `<div class="state-block error" style="margin-bottom:18px"><span class="state-title">Аналитическое ядро недоступно</span><span>${esc(sys.error)}</span></div>` : ''}
  ${observation}
  ${tilesHtml}

  <div class="grid loose" style="margin-top:24px">
    <div class="col-12">${sectionNumber(1, 'Факторы состояния · физиологические домены')}</div>
    ${domainCards}

    <div class="col-7">
      ${Panel({
        title: 'Атлас состояния человека', kicker: '02 · Профиль отклонений', note: '7-дневное среднее относительно персональной медианы (z). Не медицинская оценка.',
        body: `<div class="atlas-svg-wrap">${C.humanStateAtlas({ domains: ov.atlas || [] })}</div>`,
        foot: `Длина сектора пропорциональна |z|; пунктир — недостаточно истории. Источники: ${esc((ov.coverage?.sources || []).slice(0, 4).join(', ') || '—')}. Последняя запись: ${esc((ov.coverage?.lastRecordAt || '—').replace('T', ' ').slice(0, 16))}.`,
      })}
    </div>
    <div class="col-5 stack">
      ${Panel({
        title: 'Отпечаток отклонений', kicker: 'Текущий период к предыдущему · z',
        note: `текущий ${esc(sys.fingerprint?.currentWindow?.from || '')} — ${esc(sys.fingerprint?.currentWindow?.to || '')}; предыдущий ${esc(sys.fingerprint?.previousWindow?.from || '')} — ${esc(sys.fingerprint?.previousWindow?.to || '')}`,
        body: C.deviationFingerprint({ axes: sys.fingerprint?.axes || [], width: 560 }),
        foot: 'Сплошная полоса — текущее отклонение (штриховка — ниже базы), маркер — предыдущий равный период. Полоса ±1σ — обычный диапазон.',
      })}
      ${Panel({ title: 'Что это значит', kicker: 'Понятным языком', body: factsHtml || EmptyState('Нет сравнимых данных'), foot: 'Статистическое отклонение показывает положение относительно вашей личной истории, а не диагноз.' })}
    </div>

    <div class="col-12">${sectionNumber(2, 'Аналитические гипотезы · Research Cards')}</div>
    <div class="col-12">${mainResearch}</div>
    <div class="col-12 grid">${others.map((h) => `<div class="col-6">${ResearchCard({ h, sys, isMain: false, evidenceHtml: EvidenceStack(h, { compact: true }), linksHtml: linkChips(h.links) })}</div>`).join('') || `<div class="col-12">${EmptyState('Дополнительных подтверждённых гипотез нет', 'Остальные проверяемые объяснения не набрали минимального числа признаков в окне анализа')}</div>`}</div>

    <div class="col-12">${sectionNumber(3, 'Согласованность сигналов')}</div>
    <div class="col-8">
      ${Panel({
        title: 'Физиологический сейсмограф', kicker: '05 · Согласованность сигналов', note: 'Нормализованные дневные z-отклонения (каждый день против предыдущей 28-дневной базы). Тень — эпизоды, где ≥ 2 сигнала вышли за |z| ≥ 1.',
        body: C.seismograph({ days: seismo.days, tracks: seismo.tracks, episodes: seismo.episodes, width: 980, height: 270 }),
        foot: ChartLegend([{ label: 'выше базы (сплошной)', sw: 's1' }, { label: 'ниже базы (штриховка)', sw: 's2' }, { label: 'тень — совместное отклонение', sw: 's3' }]) + ` ${esc(seismo.method || '')}`,
      })}
    </div>
    <div class="col-4 stack">
      ${Panel({ title: 'Эпизоды совместных отклонений', kicker: 'Совпадение во времени', body: episodesHtml, foot: 'Эпизод — последовательные дни с ≥ 2 сигналами вне обычного диапазона. Совпадение не доказывает причинность.' })}
      ${Panel({ title: 'Связанные данные', kicker: 'Сквозные связи', body: '<div class="chip-row"><a class="chip" href="/cardiovascular">Сердце → сон, активность</a><a class="chip" href="/sleep">Сон → HRV, пульс</a><a class="chip" href="/recovery">Восстановление → нагрузка</a><a class="chip" href="/correlations">Связи показателей</a></div>' })}
    </div>

    <div class="col-12">${sectionNumber(4, 'Восстановление и нагрузка')}</div>
    <div class="col-5">
      ${Panel({ title: 'Декомпозиция индекса восстановления', kicker: 'Водопад · вклад компонентов', note: `Формула: ${esc(rec.formula || '—')}`, body: decomp, foot: rec.caveat || '' })}
    </div>
    <div class="col-7">
      ${Panel({
        title: 'Recovery River', kicker: 'Многослойная временная композиция', note: 'Нагрузка, сон, HRV, пульс покоя и расчётное восстановление на общей временной оси (каждый слой масштабируется отдельно).',
        body: C.recoveryRiver({ days: river.days || [], width: 700, height: 340 }),
        foot: `Индекс восстановления — экспериментальный SALUS v${esc(sys.recovery?.version || '1.0')}: ${esc(sys.recovery?.formula || '')}. ${esc(river.method || '')}`,
      })}
    </div>

    <div class="col-12">${sectionNumber(5, 'Контекст и данные')}</div>
    <div class="col-7">
      ${Panel({ title: 'Сквозная хронология', kicker: 'Последние события организма', headExtra: `<a class="btn ghost" href="/timeline">Вся хронология →</a>`, body: events ? `<div class="tl-items">${events}</div>` : EmptyState('Событий за период нет'), foot: 'Тренировки, ночи сна и ключевые измерения; подробная хронология с эпизодами и заметками — в разделе «Хронология».' })}
    </div>
    <div class="col-5">
      ${Panel({ title: 'Похожие исторические периоды', kicker: 'Historical Echo', body: analogsBlock(sys.analogs), foot: '' })}
    </div>
    <div class="col-7">
      ${Panel({ title: 'Покрытие по метрикам', kicker: 'Качество и полнота данных', body: qualityTable(quality, 10), foot: '' })}
    </div>
    <div class="col-5 stack">
      ${Panel({ title: 'Ограничения и достоверность', kicker: 'Что важно учитывать', body: `<ul class="alt-list">${limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`, foot: 'Общее число записей в базе не является показателем качества гипотезы.' })}
      ${Panel({ title: 'Дни с измерениями', kicker: 'Полнота периода', body: C.dataCoverage({ days: (ov.cards.find((c) => c.slug === 'steps')?.series || []).filter((p) => p.value > 0).map((p) => p.bucket), from, to, width: 520, height: 44 }), foot: 'Колонка — день периода; штриховой пустой — нет записей шагов.' })}
    </div>

    <div class="col-12">${sectionNumber(6, 'Наблюдения за 7 дней')}</div>
    <div class="col-7">
      ${Panel({ title: 'Факты без интерпретаций', kicker: 'Автоматические наблюдения', body: InsightBlock(ov.insights) || EmptyState('Нет сравнимых данных') })}
    </div>
    <div class="col-5">
      ${Panel({ title: 'Последние тренировки', kicker: 'Тренировки', headExtra: `<a class="btn ghost" href="/workouts?from=${from}&to=${to}">Все →</a>`, body: DataTable([
        { key: 'date', label: 'Дата' }, { key: 'title', label: 'Тренировка' },
        { key: 'durationMin', label: 'Длит.', num: true, render: (r) => `${Math.round(r.durationMin || 0)} мин` },
        { key: 'avgHeartRate', label: 'Пульс', num: true, render: (r) => r.avgHeartRate != null ? `${Math.round(r.avgHeartRate)}` : '—' },
      ], (ov.recentWorkouts || []).map((w) => ({ ...w, date: (w.start || '').slice(5, 10).split('-').reverse().join('.') })), { rowClass: () => 'clickable', rowAttrs: (r) => `data-href="/workouts/${encodeURIComponent(r.id)}?from=${from}&to=${to}"`, emptyText: 'Тренировок за период нет' }) })}
    </div>
  </div>`;
}

/* ================= Day detail ================= */
export async function dayPage({ q }) {
  const dateStr = q.get('date');
  const { from, to } = period(q, 30);
  if (!dateStr) return `${SectionHeader({ index: 'День', title: 'День не указан', lead: 'Откройте день из календаря состояний' })}`;
  let d;
  try { d = await api(`/api/day?date=${encodeURIComponent(dateStr)}`); } catch (e) { return `${SectionHeader({ index: 'День', title: 'Нет данных за день', lead: e.message })}<a class="btn" href="/overview?from=${from}&to=${to}">← К обзору</a>`; }
  const rows = (d.metrics || []).map((m) => ({
    label: m.label, value: m.value, z: m.z, unit: m.unit,
    range: m.baseline ? `${fmt(m.baseline.low, 1)}–${fmt(m.baseline.high, 1)}` : '—',
  }));
  const norm = rows.filter((r) => r.z != null).map((r) => ({ label: r.label, current: r.z, previous: null, unit: r.unit }));
  const pretty = dateStr.split('-').reverse().join('.');
  return `${SectionHeader({ index: 'День', title: pretty, en: 'Day report', lead: 'Детализация дня: показатели относительно 28-дневной базы до этого дня, сон и тренировки.', side: `<a class="btn" href="/trends?from=${from}&to=${to}">← К трендам</a>` })}
  <div class="grid loose">
    <div class="col-7">
      ${Panel({ title: 'Показатели дня', kicker: 'Значения и отклонения', body: DataTable([
        { key: 'label', label: 'Показатель' }, { key: 'value', label: 'Значение', num: true, render: (r) => r.value == null ? '—' : `${fmt(r.value, Math.abs(r.value) >= 100 ? 0 : 1)} ${esc(r.unit === 'шагов' || r.unit === 'мин' ? '' : r.unit)}` },
        { key: 'range', label: 'Личный диапазон', num: true },
        { key: 'z', label: 'z', num: true, render: (r) => r.z == null ? '—' : `${r.z > 0 ? '+' : ''}${fmt(r.z, 2)}` },
      ], rows, { foot: 'База — 28 дней до выбранного дня. Отсутствующие значения не заменяются нулём.' }) })}
    </div>
    <div class="col-5 stack">
      ${Panel({ title: 'Отпечаток дня', kicker: 'Deviation fingerprint', body: C.deviationFingerprint({ axes: norm, width: 520 }), foot: 'Сплошная полоса — отклонение дня; штриховка — ниже базы.' })}
      ${d.sleep ? Panel({ title: 'Сон', kicker: 'Ночь по дате пробуждения', body: `<div class="stat-grid" style="border-radius:0;border-left:0;border-right:0"><div><div class="l">Сон</div><div class="v">${fmtDuration(d.sleep.totalAsleepMin)}</div></div><div><div class="l">Эффективность</div><div class="v">${fmt(d.sleep.efficiencyPct, 0)}<small>%</small></div></div><div><div class="l">Deep</div><div class="v">${fmt(d.sleep.deepMin, 0)}<small>мин</small></div></div><div><div class="l">REM</div><div class="v">${fmt(d.sleep.remMin, 0)}<small>мин</small></div></div><div><div class="l">Core</div><div class="v">${fmt(d.sleep.coreMin, 0)}<small>мин</small></div></div><div><div class="l">Awake</div><div class="v">${fmt(d.sleep.awakeMin, 0)}<small>мин</small></div></div></div>` }) : Panel({ title: 'Сон', kicker: 'Нет данных', body: EmptyState('Нет записи сна за эту ночь') })}
      ${Panel({ title: 'Тренировки', kicker: 'Workouts', body: (d.workouts || []).length ? d.workouts.map((w) => `<div class="metric-inline"><span class="name"><a href="/workouts/${encodeURIComponent(w.id)}?from=${from}&to=${to}">${esc(w.title)}</a> · ${esc((w.start || '').slice(11, 16))}</span><span class="val">${Math.round(w.durationMin || 0)} мин${w.distanceKm ? ` · ${fmt(w.distanceKm, 2)} км` : ''}</span></div>`).join('') : EmptyState('Тренировок в этот день нет') })}
    </div>
  </div>`;
}

/* ================= 02 Cardiovascular ================= */
export async function cardioPage({ q }) {
  const { from, to } = period(q, 30);
  const [d, sys] = await Promise.all([api(`/api/cardio?from=${from}&to=${to}`), api(`/api/system?from=${from}&to=${to}`).catch(() => ({}))]);
  if (d.empty || !d.heartRate || !d.heartRate.series.some((p) => p.value != null)) {
    return sectionEmpty('Сердечно-сосудистая система', 'Cardiovascular', 'Пульс, вариабельность ритма и кардиовыносливость.', '02');
  }
  const hr = d.heartRate, rhr = d.restingHeartRate, hrv = d.hrv, vo2 = d.vo2Max, whr = d.walkingHeartRate;
  const hrVals = hr.series.filter((p) => p.value != null);
  const hrMax = hrVals.length ? Math.max(...hrVals.map((p) => p.max ?? p.value)) : null;
  const hrMin = hrVals.length ? Math.min(...hrVals.map((p) => p.min ?? p.value)) : null;

  const cards = [
    { title: 'Пульс покоя', en: 'Resting HR', value: rhr?.totals?.avg, unit: 'bpm', nd: 0 },
    { title: 'HRV SDNN', en: 'HRV', value: hrv?.totals?.avg, unit: 'мс', nd: 1 },
    { title: 'Средний за период', en: 'Average HR', value: d.avgHeartRate, unit: 'bpm', nd: 0 },
    { title: 'Максимум', en: 'Max HR', value: hrMax, unit: 'bpm', nd: 0 },
    { title: 'Минимум', en: 'Min HR', value: hrMin, unit: 'bpm', nd: 0 },
    { title: 'VO₂ max', en: 'Cardio fitness', value: lastVal(vo2), unit: 'ml/kg/min', nd: 1 },
  ].map((c) => MetricCard({ ...c, badge: '' })).join('');

  const zonesBody = d.zonesConfigured && d.zones
    ? `${d.zones.map((z) => `<div class="metric-inline"><span class="name">Зона ${z.zone} · ${z.fromBpm}–${z.toBpm} bpm</span><span class="val">${fmt(z.pct, 1)}%<small>измерений</small></span></div><div style="height:6px;background:var(--surface-raised);border:1px solid var(--border)"><div style="height:100%;width:${z.pct}%;background:var(--data-${Math.min(3, 4 - z.zone + 1)})"></div></div>`).join('')}
       <div class="panel-foot">Пороги заданы через HR max в настройках: ${fmt(d.zones[0].fromBpm / 0.5, 0)} bpm. Доли — распределение измерений пульса.</div>`
    : `<div class="state-block"><span class="state-title">Пульсовые зоны не настроены</span><span>Укажите максимальный пульс (HR max) в настройках — зоны рассчитаются как 50–60–70–80–90–100% HRmax. Без порогов произвольные границы не выдумываются.</span><a class="btn" href="/settings">Настройки</a></div>`;

  const dailyRows = hr.series.filter((p) => p.value != null).slice(-30).reverse().map((p) => ({
    date: p.bucket, avg: Math.round(p.value), min: p.min != null ? Math.round(p.min) : '—', max: p.max != null ? Math.round(p.max) : '—', n: p.count,
  }));

  const heartD = (sys?.domains || []).find((d) => d.key === 'cardiovascular');
  const riverDays = (sys?.river?.days || []).slice(-30);
  const heartRange = C.personalRange({ value: lastVal(rhr), baseline: heartD?.baseline, unit: 'bpm', nd: 0, width: 520, height: 104 });
  const heartRuler = C.deviationRuler({ z: heartD?.valueZ, previous: null, width: 520, height: 72 });
  const heartStrips = C.signalStrips({
    tracks: [
      { label: 'HRV, мс', unit: 'мс', nd: 1, points: riverDays.map((d) => ({ bucket: d.bucket, value: d.hrv })) },
      { label: 'Пульс покоя', unit: 'bpm', nd: 0, points: riverDays.map((d) => ({ bucket: d.bucket, value: d.rhr })) },
    ], width: 860, height: 142,
  });

  return `${SectionHeader({
    index: '02', title: 'Сердечно-сосудистая система', en: 'Cardiovascular',
    lead: 'Ритм, вариабельность и персональная норма. Показатели приведены в контексте личной истории.',
    side: headSideRange(from, to),
  })}
  <div class="grid loose">
    <div class="col-6">
      ${Panel({ title: 'Пульс в покое · персональный диапазон', kicker: 'Personal Range · пульс покоя', note: heartD ? heartD.level1 : '', body: `<div class="domain-card-viz">${heartRange}</div><div style="margin-top:8px">${heartRuler}</div>`, foot: 'Маркер — 7-дневное среднее пульса покоя; полоса — медиана ± 1.4826·MAD за 28 дней. Составная оценка домена описывает HRV и пульс вместе; z пульса показан отдельно. Это не медицинская оценка.' })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'HRV и пульс покоя синхронно', kicker: 'Signal Strips · общая ось', note: 'Последние 30 дней периода; каждая дорожка в собственном масштабе.', body: heartStrips, foot: 'Пропуски не соединяются; полоса на дорожке — персональный диапазон, если он рассчитан.' })}
    </div>
    <div class="col-8">
      ${ChartPanel({
        title: 'Частота сердечных сокращений', kicker: 'Пульс · дневной диапазон', note: 'Серая полоса — min–max за день, линия — среднее. Пропуски не соединяются.',
        chart: C.lineChart({ points: hr.series, unit: 'bpm', label: 'Пульс по дням', band: true, height: 300, nd: 0 }),
        legend: ChartLegend([{ label: 'среднее за день', sw: 'line' }, { label: 'диапазон min–max', sw: 's3' }, { label: 'нет данных', sw: 'dash' }]),
        foot: `Измерений пульса: ${fmtInt(totalOf(hr) ? hrVals.reduce((s, p) => s + (p.count || 0), 0) : 0)} за период. Источники: Apple Watch / iPhone.`,
      })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'Пульс в покое и персональная норма', kicker: 'Пульс покоя · персональная норма', body: C.lineChart({ points: rhr?.series || [], unit: 'bpm', label: 'Пульс покоя', baseline: rhr?.baseline, height: 220, width: 520, nd: 0 }), foot: rhr?.baseline?.forming ? 'Формирование персонального диапазона: нужно ≥ 14 дней истории.' : 'Пунктир — персональная медиана; полоса — медиана ± 1.4826·MAD (окно 28 дней).' })}
    </div>
    <div class="col-12"><div class="metric-strip six">${cards}</div></div>

    <div class="col-6">
      ${ChartPanel({ title: 'Вариабельность ритма SDNN', kicker: 'HRV · персональная норма', chart: C.lineChart({ points: hrv?.series || [], unit: 'мс', label: 'HRV SDNN', baseline: hrv?.baseline, height: 240, width: 620, nd: 1 }), foot: hrv?.baseline?.forming ? 'Формирование персонального диапазона.' : 'Персональная норма: rolling median ± 1.4826·MAD за 28 дней.' })}
    </div>
    <div class="col-6">
      ${ChartPanel({ title: 'Распределение HRV', kicker: 'Distribution', chart: C.histogram({ bins: d.hrvDistribution || [], unit: 'мс', height: 240, width: 620, nd: 1 }), foot: 'Гистограмма всех значений за период. Не является диагностическим порогом.' })}
    </div>

    <div class="col-8">
      ${ChartPanel({ title: 'Пульс по дням недели и часам', kicker: 'Пульс по часам и дням недели', note: 'Средний пульс по дням недели и часам за период; пустые ячейки — нет измерений.', chart: C.hourlyHeatmap({ cells: d.hourlyHeatmap || [], unit: 'bpm', nd: 0, width: 760, height: 240 }), foot: 'Локальное время сервиса.' })}
    </div>
    <div class="col-4 stack">
      ${Panel({ title: 'День / ночь', kicker: 'Суточный контраст', body: `<div class="kpi-pair"><div><div class="l">Ночь 00–05</div><div class="v">${fmt(d.dayNight?.night, 0)}<span class="metric-unit"> bpm</span></div></div><div><div class="l">День 06–21</div><div class="v">${fmt(d.dayNight?.day, 0)}<span class="metric-unit"> bpm</span></div></div></div><div class="kpi-pair" style="margin-top:8px;border-top:0"><div><div class="l">Будни</div><div class="v">${fmt(d.dayNight?.weekday, 0)}<span class="metric-unit"> bpm</span></div></div><div><div class="l">Выходные</div><div class="v">${fmt(d.dayNight?.weekend, 0)}<span class="metric-unit"> bpm</span></div></div></div>` })}
      ${Panel({ title: 'Пульс покоя по дням недели', kicker: 'Дни недели', body: C.barChart({ points: (d.weekdayResting || []).map((x, i) => ({ bucket: x.day, value: x.value })), unit: 'bpm', height: 190, width: 420, nd: 0, zero: false }), foot: 'Среднее по измерениям за период. Шкала начинается с нуля.' })}
    </div>

    <div class="col-6">
      ${ChartPanel({ title: 'Кардиовыносливость VO₂ max', kicker: 'Долгосрочный тренд', chart: C.lineChart({ points: vo2?.series || [], unit: 'ml/kg/min', label: 'VO2 max', baseline: vo2?.baseline, height: 220, width: 620, nd: 1 }), foot: 'Оценка Apple только при наличии записей VO₂max в архиве.' })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Пульсовые зоны', kicker: 'Пульсовые зоны', body: zonesBody })}
    </div>

    <div class="col-4">
      ${Panel({ title: 'Средний пульс при ходьбе', kicker: 'Пульс при ходьбе', body: (() => { const s = whr?.series || []; if (!s.some((p) => p.value != null)) return EmptyState('Нет данных'); return C.lineChart({ points: s, unit: 'bpm', label: 'Walking HR', height: 180, width: 420, nd: 0 }); })(), foot: whr?.totals ? `Среднее ${fmt(whr.totals.avg, 0)} bpm` : '' })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'Восстановление ЧСС', kicker: 'Восстановление ЧСС · 1 мин', body: (() => { const m = d.heartRateRecovery; if (!m || !m.series.some((p) => p.value != null)) return EmptyState('Нет данных', 'Тип HKQuantityTypeIdentifierHeartRateRecoveryOneMinute отсутствует в архиве за период'); return C.lineChart({ points: m.series, unit: 'bpm', label: 'HR Recovery', height: 180, width: 420, nd: 0 }); })(), foot: d.heartRateRecovery?.totals ? `Среднее ${fmt(d.heartRateRecovery.totals.avg, 0)} bpm` : '' })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'ЭКГ и ритм', kicker: 'ЭКГ · мерцательная аритмия', body: `<div class="state-block"><span class="state-title">${d.ecg?.available ? 'Доступно' : 'Не поддерживается в этой версии'}</span><span>${esc(d.ecg?.note || '')}. AFib history и уведомления о пульсе не отображаются.</span></div>` })}
    </div>

    <div class="col-12">
      ${Panel({ title: 'Кардиологическая аналитика', kicker: 'Отклонения, стабильность, согласованность', note: 'Производные метрики показываются только при достаточных данных; иначе — «—».', body: derivedGrid(sys?.sections?.cardio?.items || []), foot: `${esc(sys?.sections?.cardio?.method || '')} ${esc(sys?.sections?.cardio?.caveat || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Отпечаток сердечно-сосудистых сигналов', kicker: 'Deviation Fingerprint', body: C.deviationFingerprint({ axes: (sys?.fingerprint?.axes || []).filter((a) => ['hrv', 'rhr', 'resp'].includes(a.key)), width: 560 }), foot: 'Текущее окно против предыдущего равного периода; маркер — предыдущее значение.' })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Связанные данные', kicker: 'Сквозные связи', body: `<div class="chip-row"><a class="chip" href="/sleep">Сон → HRV и ночной пульс</a><a class="chip" href="/activity">Активность → пульс</a><a class="chip" href="/workouts">Тренировки → восстановление</a><a class="chip" href="/recovery">Восстановление</a><a class="chip" href="/correlations">Связи показателей</a></div><div class="air-note" style="margin-top:10px">Переходы сохраняют глобальный период и открывают связанные данные.</div>` })}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Детализация по дням', kicker: 'Табличное представление', body: `<details><summary class="btn ghost" style="list-style:none">Показать таблицу (30 дней)</summary><div class="mt-16">${DataTable([
        { key: 'date', label: 'Дата' }, { key: 'avg', label: 'Среднее, bpm', num: true }, { key: 'min', label: 'Мин., bpm', num: true },
        { key: 'max', label: 'Макс., bpm', num: true }, { key: 'n', label: 'Измерений', num: true },
      ], dailyRows)}</div></details>` })}
    </div>
  </div>`;
}

/* ================= 03 Sleep ================= */
export async function sleepPage({ q }) {
  const { from, to } = period(q, 30);
  const [sl, nightList, sys] = await Promise.all([
    api(`/api/sleep?from=${from}&to=${to}`),
    api(`/api/sleep?from=${addDays(from, -2)}&to=${to}`).catch(() => ({ nights: [] })),
    api(`/api/system?from=${from}&to=${to}`).catch(() => ({})),
  ]);
  if (sl.empty || !sl.nights?.length) {
    return sectionEmpty('Сон', 'Sleep', 'Гипнограмма, стадии, эффективность и физиологические сигналы ночи.', '03');
  }
  const nights = sl.nights;
  const selectedDate = q.get('night') && nights.find((n) => n.date === q.get('night')) ? q.get('night') : nights[nights.length - 1].date;
  const night = await api(`/api/sleep/night?date=${selectedDate}`).catch(() => null);
  const tot = sl.totals || {};

  const selector = `<label class="field">Ночь<select class="input" id="night-select">${nights.slice().reverse().map((n) => `<option value="${n.date}" ${n.date === selectedDate ? 'selected' : ''}>${n.date.split('-').reverse().join('.')} · ${fmtDuration(n.totalAsleepMin)}</option>`).join('')}</select></label>`;

  const nightStats = night ? `<div class="stat-grid" style="margin-top:12px">
    <div><div class="l">Сон</div><div class="v">${fmtDuration(night.totalAsleepMin)}</div></div>
    <div><div class="l">Эффективность</div><div class="v">${fmt(night.efficiencyPct, 0)}<small>%</small></div></div>
    <div><div class="l">Deep</div><div class="v">${fmt(night.deepMin, 0)}<small>мин</small></div></div>
    <div><div class="l">Core</div><div class="v">${fmt(night.coreMin, 0)}<small>мин</small></div></div>
    <div><div class="l">REM</div><div class="v">${fmt(night.remMin, 0)}<small>мин</small></div></div>
    <div><div class="l">Awake</div><div class="v">${fmt(night.awakeMin, 0)}<small>мин</small></div></div>
    <div><div class="l">В постели</div><div class="v">${fmt(night.inbedMin, 0)}<small>мин</small></div></div>
    <div><div class="l">Источников</div><div class="v">${night.sourceCount}<small>${esc(night.primarySource || '')}</small></div></div>
  </div>` : '';

  const nightHr = night?.heartRate || [];
  const nightChart = nightHr.length > 1 ? C.lineChart({
    points: nightHr.map((p) => ({ bucket: p.t, value: p.v, min: null, max: null, count: 1 })), unit: 'bpm', label: 'Пульс во сне',
    height: 200, width: 620, nd: 0, xFormat: (t) => (t && t.length >= 16 ? t.slice(11, 16) : String(t || '')),
  }) : EmptyState('Пульс во сне не записан');
  const nightRr = night?.respiratory || [];
  const rrNightChart = nightRr.length >= 8 ? C.lineChart({
    points: nightRr.map((p) => ({ bucket: p.t, value: p.v, min: null, max: null, count: 1 })), unit: 'br/min', label: 'Дыхание во сне',
    height: 180, width: 620, nd: 1, xFormat: (t) => (t && t.length >= 16 ? t.slice(11, 16) : String(t || '')),
  }) : (nightRr.length ? C.dotPlot({ points: nightRr, unit: 'br/min', height: 180, width: 620, nd: 1, label: 'Дыхание во сне' }) : '');

  const stacked = C.stackedBars({
    points: nights.map((n) => ({ bucket: n.date, values: { deep: n.deepMin || 0, core: n.coreMin || 0, rem: n.remMin || 0, awake: n.awakeMin || 0 } })),
    keys: ['deep', 'core', 'rem', 'awake'], keysLabels: { deep: 'Глубокий', core: 'Базовый', rem: 'REM-сон', awake: 'Бодрствование' },
    unit: 'мин', height: 250, width: 760, label: 'Стадии сна по ночам',
  });
  const sleepDays = Object.fromEntries(nights.map((n) => [n.date, n.totalAsleepMin]));
  const effTarget = 85;
  const sleepD = (sys?.domains || []).find((d) => d.key === 'sleep');
  const sleepTargetMin = sl.sleepTargetMin ?? 480;
  const durationBand = C.volumeScale({ value: sleepD?.value ?? tot.avgTotalAsleepMin, target: sleepTargetMin, max: Math.max(600, sleepTargetMin + 120), unit: 'мин', width: 520, height: 86, label: 'Полосовая шкала продолжительности сна' });
  const effGauge = C.instrumentGauge({ value: tot.avgEfficiencyPct, min: 0, max: 100, unit: '%', marker: effTarget, markerLabel: 'ориентир 85%', width: 520, height: 190, label: 'Эффективность сна' });
  const timingBands = C.sleepTimingBands({ nights, width: 660, height: 176 });

  const signalRows = nights.slice().reverse().map((n) => ({
    date: n.date.split('-').reverse().join('.'), total: fmtDuration(n.totalAsleepMin), eff: fmt(n.efficiencyPct, 0) + '%',
    hr: n.signals?.hr != null ? fmt(n.signals.hr, 0) : '—', hrv: n.signals?.hrv != null ? fmt(n.signals.hrv, 1) : '—',
    rr: n.signals?.rr != null ? fmt(n.signals.rr, 1) : '—', spo2: n.signals?.spo2 != null ? fmt(n.signals.spo2, 1) + '%' : '—',
    wt: n.signals?.wt != null ? fmt(n.signals.wt, 2) : '—',
  }));

  return `${SectionHeader({
    index: '03', title: 'Сон', en: 'Sleep',
    lead: 'Архитектура ночи: гипнограмма, стадии, эффективность и синхронизированные сигналы. Формулы — в методологии.',
    side: selector,
  })}
  <div class="grid loose">
    <div class="col-5">
      ${Panel({ title: 'Продолжительность сна', kicker: 'Полосовая шкала · цель', note: sleepD ? sleepD.level1 : '', body: `<div class="domain-card-viz">${durationBand}</div><div class="pattern-caption">Сплошные сегменты — средняя длительность; пунктир — цель ${H.humanDuration(sleepTargetMin)}. Показывается ${nights.length} ночей, дневные эпизоды короче 2,5 ч не считаются ночным сном.</div><div style="margin-top:10px">${effGauge}</div>`, foot: `Эффективность сна = totalAsleep / timeInBed × 100. Среднее ${fmt(tot.avgEfficiencyPct, 0)}%. Паузы между эпизодами не включаются во время в постели. ${esc(H.CAUTION_STAT)}` })}
    </div>
    <div class="col-7">
      ${Panel({ title: 'Распределение времени сна', kicker: 'Регулярность · 18:00 → 18:00', note: 'Каждая полоса — ночь периода; ось показывает время засыпания и пробуждения вокруг полудня.', body: timingBands, foot: 'Переход через полночь не разрывает шкалу: статистика середины сна считается от полудня. Деление внутри полосы — середина окна сна.' })}
    </div>
    <div class="col-12">
      ${Panel({
        title: 'Архитектура сна', kicker: 'Гипнограмма · синхронизированные сигналы', note: `Ночь ${selectedDate.split('-').reverse().join('.')} · ${night ? `${esc(night.bedtime.slice(11, 16))}–${esc(night.wakeTime.slice(11, 16))}` : ''}`,
        body: `${night ? C.hypnogram({ stages: night.stages, from: night.bedtime, to: night.wakeTime, width: 1000, height: 250, label: 'Гипнограмма выбранной ночи' }) : EmptyState('Нет данных ночи')}${nightStats}`,
        foot: ChartLegend([{ label: 'Глубокий — сплошной', sw: 's1' }, { label: 'Базовый — штриховка', sw: 's2' }, { label: 'REM-сон — точки', sw: 's3' }, { label: 'Бодрствование — решётка', sw: 's4' }]),
      })}
    </div>
    <div class="col-6">
      ${ChartPanel({ title: 'Пульс во сне', kicker: 'Синхронная шкала времени', chart: nightChart, foot: 'Общая временная ось с гипнограммой (выбранная ночь).' })}
      ${rrNightChart ? ChartPanel({ title: 'Дыхание во сне', kicker: 'Синхронная шкала времени', chart: rrNightChart }) : ''}
    </div>
    <div class="col-6">
      ${ChartPanel({
        title: 'Стадии сна по ночам', kicker: 'Составные столбцы', chart: stacked,
        legend: ChartLegend([{ label: 'Глубокий', sw: 's1' }, { label: 'Базовый', sw: 's2' }, { label: 'REM-сон', sw: 's3' }, { label: 'Бодрствование', sw: 's4' }]),
        foot: 'Сложные источники объединены: предпочтение отдаётся наиболее детальным стадиям (Deep/Core/REM), InBed не считается сном.',
      })}
      ${Panel({ title: 'Эффективность сна', kicker: 'Шкала · ориентир 85%', body: C.bulletChart({ value: tot.avgEfficiencyPct, target: effTarget, max: 100, title: 'Средняя эффективность за период', unit: '%', width: 560, height: 90 }) + `<div class="air-note" style="margin-top:6px">Эффективность = totalAsleep / timeInBed × 100. Цель 85% — ориентир отображения, не медицинская норма.</div>` })}
    </div>

    <div class="col-7">
      ${ChartPanel({ title: 'Регулярность сна', kicker: 'Календарь', note: 'Длительность сна по датам пробуждения. Чем темнее — дольше сон.', chart: C.calendarHeatmap({ days: sleepDays, from, to, unit: 'мин', nd: 0, label: 'Календарь сна', width: 760 }) })}
    </div>
    <div class="col-5">
      ${Panel({
        title: 'Накопленный дефицит сна', kicker: 'Накопительно · цель', note: `Цель: ${fmtDuration(sl.sleepTargetMin)} (настраивается)`,
        body: C.lineChart({ points: (sl.debt || []).map((x) => ({ bucket: x.bucket, value: x.value, min: null, max: null, count: 1 })), unit: 'мин', label: 'Дефицит сна', height: 230, width: 560, zero: true, nd: 0 }),
        foot: 'Дефицит = Σ max(0, цель − сон) по ночам с данными. Ориентир для отображения, не диагноз.',
      })}
    </div>

    <div class="col-12">
      ${Panel({ title: 'Сигналы во сне по ночам', kicker: 'Сигналы по ночам', note: 'Усреднены в окне [bedtime, wake] из соответствующих записей', body: DataTable([
        { key: 'date', label: 'Ночь' }, { key: 'total', label: 'Сон', num: true }, { key: 'eff', label: 'Эфф.', num: true },
        { key: 'hr', label: 'Пульс, bpm', num: true }, { key: 'hrv', label: 'HRV, мс', num: true }, { key: 'rr', label: 'Дых.,/мин', num: true },
        { key: 'spo2', label: 'SpO₂', num: true }, { key: 'wt', label: 'Запястье, °C', num: true },
      ], signalRows, { foot: `Всего ночей: ${nights.length}. Формула: efficiency = totalAsleep / timeInBed.` }) })}
    </div>

    <div class="col-12">
      ${Panel({ title: 'Циркадные и поведенческие метрики сна', kicker: 'Регулярность, режим, фрагментация', note: 'Стадии Deep/REM не используются как самостоятельное доказательство восстановления.', body: derivedGrid(sys?.sections?.sleep?.items || []), foot: `${esc(sys?.sections?.sleep?.method || '')} ${esc(sys?.sections?.sleep?.caveat || '')}` })}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Стадии и пропорции', kicker: 'Доли стадий', body: `<div class="stat-grid">
        <div><div class="l">Средний сон</div><div class="v">${fmtDuration(tot.avgTotalAsleepMin)}</div></div>
        <div><div class="l">Deep</div><div class="v">${fmt(tot.avgDeepMin, 0)}<small>мин</small></div></div>
        <div><div class="l">Core</div><div class="v">${fmt(tot.avgCoreMin, 0)}<small>мин</small></div></div>
        <div><div class="l">REM</div><div class="v">${fmt(tot.avgRemMin, 0)}<small>мин</small></div></div>
        <div><div class="l">Awake</div><div class="v">${fmt(tot.avgAwakeMin, 0)}<small>мин</small></div></div>
        <div><div class="l">Ночей</div><div class="v">${tot.nights}</div></div>
      </div><div class="air-note" style="margin-top:10px">${esc(sl.formula || '')}. Ночь относится к дате пробуждения.</div>` })}
    </div>
  </div>`;
}

/* ================= 04 Recovery ================= */
export async function recoveryPage({ q }) {
  const { from, to } = period(q, 30);
  const [rec, sys] = await Promise.all([api(`/api/recovery?from=${from}&to=${to}`), api(`/api/system?from=${from}&to=${to}`).catch(() => ({}))]);
  const hist = rec.history || [];
  const compTable = DataTable([
    { key: 'label', label: 'Компонент' },
    { key: 'value', label: '7-дн. значение', num: true, render: (r) => r.value != null ? `${fmt(r.value, 1)} ${esc(r.unit || '')}` : '—' },
    { key: 'baselineMedian', label: 'Медиана 28 дн.', num: true, render: (r) => r.baselineMedian != null ? fmt(r.baselineMedian, 1) : '—' },
    { key: 'z', label: 'z', num: true, render: (r) => r.z != null ? `${r.z > 0 ? '+' : ''}${fmt(r.z, 2)}` : '—' },
    { key: 'weight', label: 'Вес', num: true, render: (r) => `${r.weight > 0 ? '+' : ''}${r.weight}` },
    { key: 'contribution', label: 'Вклад', num: true, render: (r) => r.contribution != null ? `${r.contribution > 0 ? '+' : ''}${fmt(r.contribution, 1)}` : '—' },
    { key: 'available', label: 'Статус', render: (r) => r.available ? Badge('ok', 'solid') : Badge('нет базы', 'dash') },
  ], rec.components || []);

  const histChart = hist.length > 1
    ? C.lineChart({ points: hist.map((h) => ({ bucket: h.date, value: h.score, min: null, max: null, count: 1 })), unit: '/100', label: 'Индекс восстановления', height: 250, width: 760, zero: false, nd: 1 })
    : EmptyState('История индекса ещё не сформирована', 'Нужно ≥ 14 дней истории для отображения динамики.');

  const recD = (sys?.domains || []).find((d) => d.key === 'recovery');
  const recGauge = C.instrumentGauge({
    value: rec.available ? rec.score : null, min: 0, max: 100, unit: '/ 100',
    marker: recD?.baseline?.median ?? null, markerLabel: 'медиана вашей истории',
    bands: recD?.baseline ? [{ from: recD.baseline.low, to: recD.baseline.high }] : [],
    width: 620, height: 220,
  });
  const recRangeNote = recD?.baseline
    ? `Персональный диапазон: ${fmt(recD.baseline.low, 0)}–${fmt(recD.baseline.high, 0)} / 100 (медиана ${fmt(recD.baseline.median, 0)}, n = ${recD.baseline.n}).`
    : 'Персональный диапазон ещё формируется.';
  const statusBlock = rec.available
    ? `<div class="stat-grid">
        <div><div class="l">Индекс восстановления</div><div class="v">${fmt(rec.score, 0)}<small>/100</small></div></div>
        <div><div class="l">Готовность</div><div class="v">${fmt(rec.readiness, 0)}<small>/100</small></div></div>
        <div><div class="l">Баланс сна</div><div class="v">${fmt(rec.sleepBalance, 0)}<small>%</small></div></div>
        <div><div class="l">Тренд к медиане</div><div class="v">${rec.trend != null ? (rec.trend > 0 ? '+' : '') + fmt(rec.trend, 1) : '—'}<small>/100</small></div></div>
        <div><div class="l">Нагрузка 7 дн.</div><div class="v">${fmt(rec.load7d, 0)}<small>у.е.</small></div></div>
      </div>`
    : EmptyState('Формирование персонального диапазона', rec.reason || 'Недостаточно данных');

  return `${SectionHeader({
    index: '04', title: 'Восстановление', en: 'Recovery',
    lead: 'Расчётная модель SALUS на основе HRV, пульса покоя, сна, температуры запястья и нагрузки. Не медицинский показатель.',
    side: headSideRange(from, to),
  })}
  <div class="grid loose">
    <div class="col-5">
      ${Panel({ title: 'Индекс восстановления', kicker: `Сегментированный прибор · SALUS v${rec.version || '1.0'}`, note: rec.date ? `Актуально на ${rec.date.split('-').reverse().join('.')}` : '', body: `<div class="domain-card-viz">${recGauge}</div><div class="pattern-caption">${esc(recRangeNote)} ${recD ? esc(recD.directionText) + ' · ' + esc(H.CAUTION_STAT) : ''}</div>`, foot: `Формула: ${esc(rec.formula || '—')}` })}
    </div>
    <div class="col-7">
      ${Panel({ title: 'Индекс восстановления · динамика', kicker: 'Экспериментальный показатель', note: recD ? `${recD.level1}` : '', body: statusBlock + `<div class="mt-16">${histChart}</div>`, foot: 'Индекс = clamp(50 + вклад компонентов, 0, 100). Пунктир/пустота — недостаточная история. Статистическое отклонение — не медицинская оценка.' })}
    </div>
    <div class="col-5">
      ${Panel({ title: 'Декомпозиция индекса', kicker: 'Водопад · вклад компонентов', body: C.waterfall({ base: rec.base ?? 50, components: rec.components || [], score: rec.score, width: 520, height: 280 }), foot: (rec.components || []).filter((c) => !c.available).length ? `Недоступные компоненты: ${esc((rec.components || []).filter((c) => !c.available).map((c) => c.label).join(', '))}` : 'Все компоненты рассчитаны.' })}
    </div>

    <div class="col-8">
      ${Panel({ title: 'Компоненты', kicker: 'Входные данные и веса', body: compTable })}
    </div>
    <div class="col-8">
      ${Panel({ title: 'Recovery River', kicker: 'Многослойная временная композиция', note: 'Нагрузка, сон, HRV, пульс покоя и восстановление на общей временной оси', body: C.recoveryRiver({ days: sys?.river?.days || [], width: 820, height: 360 }), foot: `${esc(sys?.river?.method || '')} Индекс восстановления помечен как экспериментальный.` })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'Аудит индекса', kicker: 'Экспериментальный показатель', body: `<div class="air-note" style="line-height:1.8">Индекс восстановления SALUS v${esc(rec.version || '1.0')} использует фиксированные веса (HRV +12, пульс покоя −9, сон +9, температура −6, нагрузка −4) без внешней валидации, поэтому помечен как <b>экспериментальный</b> и не используется как единственный вывод.<br><br>При отсутствии обязательных компонентов (HRV, пульс покоя, сон) индекс не рассчитывается и показывается состояние «Формирование персонального диапазона».<br><br>Отображаемые значения совпадают с формулой; вклад каждого компонента виден в декомпозиции.</div><div class="chip-row" style="margin-top:12px"><a class="chip" href="/reports">Отчёт с оговорками →</a><a class="chip" href="/correlations">Связи показателей</a></div>` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Load-Recovery Phase Space', kicker: 'Фазовая диаграмма нагрузки и HRV', note: 'Локальное окно: последние 30 дней периода. X — относительная активность (шаги, z), Y — относительный HRV (z); последние 14 дней выделены. Квадранты не являются диагнозами.', body: C.phaseSpace({ points: (sys?.phaseSpace?.points || []).slice(-30), width: 560, height: 460 }), foot: `${esc(sys?.phaseSpace?.method || '')} ${esc(sys?.phaseSpace?.caveat || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Historical Echo', kicker: 'Похожие прошлые состояния', body: analogsBlock(sys?.analogs || { available: false, items: [], reason: 'Недостаточно истории для поиска аналогов' }), foot: '' })}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Производные метрики восстановления и нагрузки', kicker: 'Recovery & Load', note: 'Каждая метрика считается только при минимальном объёме данных; иначе — «—».', body: derivedGrid(sys?.sections?.recovery?.items || []), foot: `${esc(sys?.sections?.recovery?.method || '')} ${esc(sys?.sections?.recovery?.caveat || '')}` })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'Методология', kicker: 'Формула · ограничения', body: `<div class="air-note" style="line-height:1.8">
        <div><b class="mono">Recovery</b> = ${esc(rec.formula || 'Индекс = clamp(50 + 12·z(HRV7) − 9·z(RHR7) + 9·z(Сон7) − 6·z(Темп7) − 4·z(Нагрузка7), 0, 100)')}</div>
        <div><b class="mono">Веса API</b>: HRV ${rec.weights?.hrv ?? 12}, пульс покоя ${rec.weights?.rhr ?? -9}, сон ${rec.weights?.sleep ?? 9}, температура ${rec.weights?.temp ?? -6}, нагрузка ${rec.weights?.load ?? -4}.</div>
        <div><b class="mono">Готовность</b> = 0.5·Recovery + 0.5·min(100, Баланс сна)</div>
        <div><b class="mono">Баланс сна</b> = 100·сон7 / цель сна</div>
        <div><b class="mono">Нагрузка</b> = Σ минуты · средний пульс / 100</div>
        <div>z — отклонение 7-дневного среднего от медианы 28-дневной базы в единицах 1.4826·MAD. ${esc(rec.minHistory || 'Требуется ≥ 10 значений базы и ≥ 5 ночей.')} Обязательные компоненты: HRV, пульс покоя, сон; температура и нагрузка — опциональны.</div>
        <div>Показанные коэффициенты загружены из API и совпадают с фактическим расчётом. Версия алгоритма: ${esc(rec.version || '1.0')}. ${esc(rec.caveat || '')}</div>
      </div>` })}
    </div>
  </div>`;
}

/* ================= 05 Activity ================= */
export async function activityPage({ q }) {
  const { from, to } = period(q, 30);
  const metricSlug = q.get('metric') || 'steps';
  const [act, cardio, sl, wl, sys] = await Promise.all([
    api(`/api/activity?from=${from}&to=${to}`),
    api(`/api/cardio?from=${from}&to=${to}`).catch(() => null),
    api(`/api/sleep?from=${addDays(from, -1)}&to=${to}`).catch(() => null),
    api(`/api/workouts?from=${from}&to=${to}`).catch(() => null),
    api(`/api/system?from=${from}&to=${to}`).catch(() => ({})),
  ]);
  if (act.empty || !act.days?.length) {
    return sectionEmpty('Активность', 'Activity', 'Шаги, энергия, дистанция, минуты упражнений и циркадный профиль.', '05');
  }
  const days = act.days;
  const metas = act.metas || {};
  const hasAny = days.some((d) => ['steps', 'activeEnergy', 'exerciseTime', 'standHours', 'distanceWalkingRunning'].some((k) => d[k] != null));
  if (!hasAny) return sectionEmpty('Активность', 'Activity', 'В архиве нет записей активности за период.', '05');
  const m = metas[metricSlug] ? metricSlug : 'steps';
  const meta = metas[m];
  const points = days.map((d) => ({ bucket: d.date, value: d[m] ?? null }));

  const stepsHourly = act.hourly || [];
  const hrByHour = (() => {
    const map = new Map();
    for (const c of cardio?.hourlyHeatmap || []) {
      const cur = map.get(c.hour) || { hour: c.hour, sum: 0, n: 0 };
      cur.sum += c.value || 0; cur.n += 1; map.set(c.hour, cur);
    }
    return [...map.values()].sort((a, b) => a.hour - b.hour).map((x) => ({ hour: x.hour, value: x.n ? x.sum / x.n : null }));
  })();
  const lastNight = sl?.nights?.length ? sl.nights[sl.nights.length - 1] : null;
  const nightDetail = lastNight ? await api(`/api/sleep/night?date=${lastNight.date}`).catch(() => null) : null;

  const dial = C.circadianDial({
    sleepStages: nightDetail?.stages || [],
    stepsByHour: stepsHourly,
    hrByHour,
    workouts: (wl?.workouts || []).map((w) => ({ start: w.start, durationMin: w.durationMin, title: w.title })),
  });
  const totalSteps = act.totals?.steps, avgSteps = act.avgDaily?.steps;

  const chips = ['steps', 'activeEnergy', 'distanceWalkingRunning', 'exerciseTime', 'standHours', 'flightsClimbed']
    .filter((k) => metas[k])
    .map((k) => `<a class="chip ${k === m ? 'active' : ''}" href="/activity?from=${from}&to=${to}&metric=${k}">${esc(metas[k].title)}</a>`).join('');

  const cards = [
    { title: 'Шаги за период', en: 'Total steps', value: totalSteps, unit: '', kind: 'int', nd: 0 },
    { title: 'В среднем за день', en: 'Avg/day', value: avgSteps, unit: 'шагов', kind: 'int', nd: 0 },
    { title: 'Активная энергия', en: 'Avg active', value: act.avgDaily?.activeEnergy, unit: 'ккал/день', nd: 0 },
    { title: 'Минуты упражнений', en: 'Avg exercise', value: act.avgDaily?.exerciseTime, unit: 'мин/день', nd: 0 },
    { title: 'Часы стояния', en: 'Avg stand', value: act.avgDaily?.standHours, unit: 'ч/день', nd: 1 },
    { title: 'Дистанция', en: 'Avg distance', value: act.avgDaily?.distanceWalkingRunning, unit: 'км/день', nd: 2 },
  ].map((c) => MetricCard(c)).join('');

  const rows = days.slice().reverse().filter((d) => d.steps != null || d.activeEnergy != null || d.exerciseTime != null).map((d) => ({
    date: d.date.split('-').reverse().join('.'),
    steps: d.steps != null ? fmtInt(d.steps) : '—', active: d.activeEnergy != null ? fmtInt(d.activeEnergy) : '—',
    energyGoal: d.activeEnergyGoal != null ? fmtInt(d.activeEnergyGoal) : '—', exercise: d.exerciseTime != null ? fmtInt(d.exerciseTime) : '—',
    exerciseGoal: d.exerciseGoal != null ? fmtInt(d.exerciseGoal) : '—', stand: d.standHours != null ? fmtInt(d.standHours) : '—',
    standGoal: d.standGoal != null ? fmtInt(d.standGoal) : '—', dist: d.distanceWalkingRunning != null ? fmt(d.distanceWalkingRunning, 2) : '—',
    flights: d.flightsClimbed != null ? fmtInt(d.flightsClimbed) : '—',
  }));

  return `${SectionHeader({
    index: '05', title: 'Активность', en: 'Activity',
    lead: 'Суточный ритм движения: циркадный профиль, объём, цели и регулярность.',
    side: headSideRange(from, to),
  })}
  <div class="grid loose">
    <div class="col-6">
      ${Panel({ title: 'Циркадный циферблат', kicker: 'Сутки · 24 часа', note: 'Сон (последняя ночь), шаги, пульс и тренировки на одной угловой шкале. Угол — время, длина/толщина — величина.', body: dial, foot: ChartLegend([{ label: 'Сон — стадии', sw: 's1' }, { label: 'Шаги — радиальные столбцы', sw: 's3' }, { label: 'Пульс — толщина кольца', sw: 's2' }, { label: 'Тренировки — дуги', sw: 's4' }]) })}
    </div>
    <div class="col-6 stack">
      ${Panel({ title: 'Шкала объёма активности', kicker: 'Volume Scale · шаги в день', note: 'Средние шаги в день относительно ориентира объёма.', body: C.volumeScale({ value: avgSteps, max: 14000, unit: 'шагов/день', width: 520, height: 86 }) + `<div class="pattern-caption">Светлые сегменты — средние шаги за день; шкала 0–14 000 шагов.</div><div style="margin-top:10px">${C.hourDistribution({ hourly: stepsHourly, unit: 'шагов', width: 520, height: 112 })}</div><div class="pattern-caption">Распределение движения по времени суток: средние шаги по часам за период; тёмные столбцы — ночные часы. Дни без записей не считаются неподвижностью.</div>`, foot: `Средние за день: ${avgSteps != null ? fmtInt(avgSteps) : '—'} шагов.` })}
    </div>

    <div class="col-12"><div class="metric-strip six">${cards}</div></div>

    <div class="col-8">
      ${Panel({ title: `${meta.title} по дням`, kicker: 'Столбцы по дням', headExtra: `<div class="chip-row">${chips}</div>`, body: C.barChart({ points, unit: meta.unit, nd: meta.precision, height: 260, width: 820, label: meta.title }), foot: 'Столбцы начинаются с нуля. Кликните подпись показателя, чтобы переключить ряд.' })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'По дням недели', kicker: 'Распределение по дням недели', body: C.barChart({ points: (act.weekday || []).map((x) => ({ bucket: x.day, value: x.value })), unit: 'шагов', nd: 0, height: 260, width: 420, label: 'Шаги по дням недели' }), foot: 'Средние шаги за день по дню недели.' })}
    </div>

    <div class="col-8">
      ${Panel({ title: 'Карта регулярности', kicker: 'Календарь · шаги', body: C.calendarHeatmap({ days: Object.fromEntries(days.filter((d) => d.steps != null).map((d) => [d.date, d.steps])), from, to, unit: 'шагов', nd: 0, width: 820 }), foot: 'Уровни — квартили дневных значений; пустые ячейки — нет данных.' })}
    </div>
    <div class="col-4">
      ${Panel({ title: 'Цели', kicker: 'Выполнение целей активности', body: (() => {
        const withGoal = days.filter((d) => d.activeEnergyGoal != null);
        if (!withGoal.length) return EmptyState('Нет ActivitySummary', 'Цели Apple Activity отсутствуют в архиве');
        const avgGoal = withGoal.reduce((s, d) => s + (d.activeEnergyGoal || 0), 0) / withGoal.length;
        const avgAct = withGoal.reduce((s, d) => s + (d.activeEnergy || 0), 0) / withGoal.length;
        return C.bulletChart({ value: round(avgAct, 0), target: round(avgGoal, 0), max: Math.max(avgGoal * 1.4, avgAct * 1.1, 1), title: 'Активная энергия: среднее к цели', unit: 'ккал', width: 420, height: 96 })
          + `<div class="air-note" style="margin-top:10px">Дней с целями: ${withGoal.length}. Цели задаются в приложении «Здоровье»/«Фитнес» и переносятся из ActivitySummary.</div>`;
      })() })}
    </div>

    <div class="col-12">
      ${Panel({ title: 'Поведенческая аналитика активности', kicker: 'Регулярность, концентрация, сдвиги', note: 'Отсутствие записей движения не считается доказательством неподвижности.', body: derivedGrid(sys?.sections?.activity?.items || []), foot: `${esc(sys?.sections?.activity?.method || '')} ${esc(sys?.sections?.activity?.caveat || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Суточный профиль: шаги', kicker: 'Circadian Overlay', note: 'Текущий период · предыдущий · будни · выходные (нормировано к максимуму каждого ряда)', body: C.circadianOverlay({ series: [
        { label: 'Текущий период', values: sys?.circadian?.steps?.current || [] },
        { label: 'Предыдущий период', values: sys?.circadian?.steps?.previous || [] },
        { label: 'Будни', values: sys?.circadian?.steps?.weekday || [] },
        { label: 'Выходные', values: sys?.circadian?.steps?.weekend || [] },
      ], width: 560, height: 470 }), foot: ChartLegend([{ label: 'текущий период — сплошная', sw: 'line' }, { label: 'предыдущий — пунктир', sw: 'dash' }, { label: 'будни — точки', sw: 's3' }, { label: 'выходные — штрих', sw: 's4' }]) + ` ${esc(sys?.circadian?.method || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Суточный профиль: пульс', kicker: 'Circadian Overlay', note: 'Средний пульс по часам: текущий и предыдущий период', body: C.circadianOverlay({ series: [
        { label: 'Текущий период', values: sys?.circadian?.heartRate?.current || [] },
        { label: 'Предыдущий период', values: sys?.circadian?.heartRate?.previous || [] },
      ], width: 560, height: 470, unit: 'нормировано к максимуму' }), foot: ChartLegend([{ label: 'текущий период — сплошная', sw: 'line' }, { label: 'предыдущий — пунктир', sw: 'dash' }]) })}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Детализация по дням', kicker: 'Табличное представление', body: DataTable([
        { key: 'date', label: 'Дата' }, { key: 'steps', label: 'Шаги', num: true }, { key: 'active', label: 'Актив., ккал', num: true },
        { key: 'energyGoal', label: 'Цель', num: true }, { key: 'exercise', label: 'Упр., мин', num: true }, { key: 'exerciseGoal', label: 'Цель', num: true },
        { key: 'stand', label: 'Стояние, ч', num: true }, { key: 'standGoal', label: 'Цель', num: true }, { key: 'dist', label: 'Дистанция, км', num: true },
        { key: 'flights', label: 'Этажи', num: true },
      ], rows, { foot: 'Пустые измерения отображаются как «—». Дни без каких-либо записей не включаются.' }) })}
    </div>
  </div>`;
}

/* ================= 06 Workouts ================= */
function workoutsListFromData(wl, from, to, wtype) {
  const types = wl.types || [];
  const chips = [`<a class="chip ${!wtype ? 'active' : ''}" href="/workouts?from=${from}&to=${to}">Все</a>`]
    .concat(types.map((t) => `<a class="chip ${wtype === t.type ? 'active' : ''}" href="/workouts?from=${from}&to=${to}&type=${encodeURIComponent(t.type)}">${esc(t.title)} · ${t.count}</a>`)).join('');
  const rows = (wl.workouts || []).map((w) => {
    const d = new Date(w.start);
    return {
      ...w,
      date: `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    };
  });
  // weekly volume
  const weeks = new Map();
  for (const w of wl.workouts || []) {
    const d = new Date(w.start);
    const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7)); monday.setHours(0, 0, 0, 0);
    const key = isoDate(monday);
    const cur = weeks.get(key) || { bucket: key, value: 0, count: 0 };
    cur.value += w.durationMin || 0; cur.count += 1; weeks.set(key, cur);
  }
  const volume = [...weeks.values()].sort((a, b) => a.bucket < b.bucket ? -1 : 1);

  return `${SectionHeader({
    index: '06', title: 'Тренировки', en: 'Workouts',
    lead: 'Объём, интенсивность и маршруты. Детализация каждой тренировки — по нажатию на строку.',
    side: headSideRange(from, to),
  })}
  <div class="grid loose">
    <div class="col-8">
      ${Panel({ title: 'Журнал тренировок', kicker: 'Журнал сессий', headExtra: `<div class="chip-row">${chips}</div>`, body: DataTable([
        { key: 'date', label: 'Дата' },
        { key: 'title', label: 'Тип' },
        { key: 'durationMin', label: 'Длительность', num: true, render: (r) => r.durationMin != null ? `${Math.round(r.durationMin)} мин` : '—' },
        { key: 'distanceKm', label: 'Дистанция', num: true, render: (r) => r.distanceKm != null ? `${fmt(r.distanceKm, 2)} км` : '—' },
        { key: 'avgHeartRate', label: 'Ср. пульс', num: true, render: (r) => r.avgHeartRate != null ? `${Math.round(r.avgHeartRate)}` : '—' },
        { key: 'energyKcal', label: 'Ккал', num: true, render: (r) => r.energyKcal != null ? fmtInt(r.energyKcal) : '—' },
        { key: 'routeAvailable', label: 'Маршрут', render: (r) => r.routeAvailable ? Badge('GPX') : '<span class="muted">—</span>' },
      ], rows, { rowClass: () => 'clickable', rowAttrs: (r) => `data-href="/workouts/${encodeURIComponent(r.id)}?from=${from}&to=${to}"`, foot: `Тренировок: ${(wl.workouts || []).length}. Показаны за выбранный период.` }) })}
    </div>
    <div class="col-4 stack">
      ${Panel({ title: 'Недельный объём', kicker: 'Объём тренировок · мин/нед', body: C.barChart({ points: volume, unit: 'мин', nd: 0, height: 240, width: 420, label: 'Минуты тренировок по неделям' }), foot: 'Сумма длительности тренировок по неделям (пн–вс).' })}
      ${Panel({ title: 'Типы тренировок', kicker: 'Распределение', body: types.length ? `<div class="chip-row">${types.map((t) => `<span class="badge">${esc(t.title)} · ${t.count}</span>`).join('')}</div>` : EmptyState('Нет тренировок') })}
    </div>
  </div>`;
}

export async function workoutsPage({ q }) {
  const { from, to } = period(q, 90);
  const wtype = q.get('type') || '';
  const wl = await api(`/api/workouts?from=${from}&to=${to}${wtype ? `&type=${encodeURIComponent(wtype)}` : ''}`);
  if (wl.empty || !(wl.workouts || []).length) {
    // still show heading with empty state
    return `${SectionHeader({ index: '06', title: 'Тренировки', en: 'Workouts', lead: 'Тренировки из Apple Health: длительность, пульс, маршрут.', side: headSideRange(from, to) })}
    <div class="state-block"><span class="state-title">Тренировок за период нет</span><span>Записи типа Workout отсутствуют в архиве или за выбранный период. Попробуйте расширить период.</span></div>`;
  }
  return workoutsListFromData(wl, from, to, wtype);
}

export async function workoutDetailPage({ q, id }) {
  const { from, to } = period(q, 90);
  const w = await api(`/api/workouts/${encodeURIComponent(id)}`);
  const hrPoints = (w.heartRateSeries || []).map((p) => ({ bucket: p.t, value: p.v, min: null, max: null, count: 1 }));
  const hrChart = hrPoints.length > 1 ? C.lineChart({ points: hrPoints, unit: 'bpm', label: 'Пульс на тренировке', height: 260, width: 760, nd: 0, xFormat: (t) => t && t.length >= 16 ? t.slice(11, 16) : String(t || '') }) : EmptyState('Нет серии пульса');
  const cards = [
    ['Длительность', w.durationMin != null ? `${Math.round(w.durationMin)} мин` : '—'],
    ['Дистанция', w.distanceKm != null ? `${fmt(w.distanceKm, 2)} км` : '—'],
    ['Темп', w.paceMinPerKm != null ? `${fmt(w.paceMinPerKm, 2)} мин/км` : '—'],
    ['Энергия', w.energyKcal != null ? `${fmtInt(w.energyKcal)} ккал` : '—'],
    ['Ср. пульс', w.avgHeartRate != null ? `${Math.round(w.avgHeartRate)} bpm` : '—'],
    ['Макс. пульс', w.maxHeartRate != null ? `${Math.round(w.maxHeartRate)} bpm` : '—'],
    ['Набор высоты', w.elevationGainM != null ? `${fmt(w.elevationGainM, 0)} м` : '—'],
    ['Точек маршрута', w.route?.length || 0],
  ];
  const zoneBlock = w.zoneStats ? `<div class="mt-16">${w.zoneStats.map((z) => `<div class="metric-inline"><span class="name">Зона ${z.zone} · ${z.fromBpm}–${z.toBpm} bpm</span><span class="val">${fmt(z.pct, 0)}%<small>точек пульса</small></span></div>`).join('')}</div>` : '';
  return `${SectionHeader({
    index: '06 / Тренировка', title: w.title, en: 'Workout detail',
    lead: `${(w.start || '').replace('T', ' ').slice(0, 16)} · источник: ${w.source || '—'} · ${w.heartRateSamples || 0} измерений пульса`,
    side: `<a class="btn" href="/workouts?from=${from}&to=${to}">← К списку</a>`,
  })}
  <div class="grid loose">
    <div class="col-12"><div class="stat-grid">${cards.map(([l, v]) => `<div><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join('')}</div></div>
    <div class="col-7">
      ${ChartPanel({ title: 'Пульс по времени', kicker: 'Временной ряд', chart: hrChart, foot: 'Серия из сырых записей пульса в окне тренировки; при >400 точках применяется прореживание с сохранением последней точки.' })}
      ${w.elevation?.length > 1 ? ChartPanel({ title: 'Профиль высоты', kicker: 'Профиль высоты', chart: C.elevationProfile({ points: w.elevation, width: 760, height: 170 }) }) : ''}
    </div>
    <div class="col-5">
      ${Panel({ title: 'Маршрут', kicker: 'Схема маршрута · офлайн', note: 'Схема в координатах GPX без внешних карт', body: C.routeMap({ points: w.route || [], width: 520, height: 360 }), foot: w.routeAvailable ? 'Старт — круг, финиш — квадрат. Масштабная линейка и север рассчитаны из координат.' : '' })}
      ${w.zoneStats ? Panel({ title: 'Время в зонах', kicker: 'Распределение по зонам', body: zoneBlock }) : ''}
    </div>
  </div>`;
}

/* ================= 07 Respiratory ================= */
export async function respiratoryPage({ q }) {
  const { from, to } = period(q, 90);
  const d = await api(`/api/respiratory?from=${from}&to=${to}`);
  if (d.empty || !Object.keys(d.metrics || {}).length) return sectionEmpty('Дыхательная система', 'Respiratory', 'Частота дыхания и насыщение кислородом.', '07');
  const rr = d.metrics.respiratoryRate, sp = d.metrics.oxygenSaturation;
  const cards = [
    { title: 'Частота дыхания', en: 'Avg', value: rr?.totals?.avg, unit: 'вд/мин', nd: 1 },
    { title: 'Мин. частота', en: 'Min', value: rr?.totals?.min, unit: 'вд/мин', nd: 1 },
    { title: 'Макс. частота', en: 'Max', value: rr?.totals?.max, unit: 'вд/мин', nd: 1 },
    { title: 'SpO₂ среднее', en: 'Avg', value: sp?.totals?.avg, unit: '%', nd: 1 },
    { title: 'SpO₂ минимум', en: 'Min', value: sp?.totals?.min, unit: '%', nd: 1 },
    { title: 'SpO₂ максимум', en: 'Max', value: sp?.totals?.max, unit: '%', nd: 1 },
  ].map((c) => MetricCard(c)).join('');
  const sysResp = await api(`/api/system?from=${from}&to=${to}`).catch(() => ({}));
  const respD = (sysResp.domains || []).find((x) => x.key === 'respiratory');
  const rrRange = C.personalRange({ value: respD?.value ?? rr?.totals?.avg, baseline: respD?.baseline, unit: 'вд/мин', nd: 1, width: 520, height: 104 });
  const rrRuler = C.deviationRuler({ z: respD?.deviationZ, previous: null, width: 520, height: 72 });
  return `${SectionHeader({ index: '07', title: 'Дыхательная система', en: 'Respiratory', lead: 'Редкие измерения SpO₂ не интерполируются в непрерывный сигнал. Дыхание во сне — в разделе «Сон».', side: headSideRange(from, to) })}
  <div class="grid loose">
    <div class="col-6">
      ${Panel({ title: 'Положение в персональном диапазоне', kicker: 'Personal Range · частота дыхания', note: respD ? respD.level1 : '', body: `<div class="domain-card-viz">${rrRange}</div><div style="margin-top:8px">${rrRuler}</div>`, foot: 'Маркер — 7-дневное среднее; полоса — медиана ± 1.4826·MAD за 28 дней. Статистическое отклонение — не медицинская оценка.' })}
    </div>
    <div class="col-6">
      ${rr ? ChartPanel({ title: 'Частота дыхания', kicker: 'Дневной тренд · персональная норма', chart: C.lineChart({ points: rr.series, unit: 'br/min', label: 'Частота дыхания', baseline: rr.baseline, height: 230, width: 620, nd: 1 }) }) : ''}
    </div>
    <div class="col-12"><div class="metric-strip six">${cards}</div></div>
    <div class="col-8">
      ${rr ? ChartPanel({ title: 'Частота дыхания · гистограмма', kicker: 'Распределение измерений', chart: C.histogram({ bins: d.respiratoryDistribution || [], unit: 'br/min', height: 260, width: 820, nd: 1 }) }) : ''}
    </div>
    <div class="col-4">
      ${rr ? Panel({ title: 'Распределение', kicker: 'Гистограмма', body: C.histogram({ bins: d.respiratoryDistribution || [], unit: 'br/min', height: 260, width: 420, nd: 1 }) }) : ''}
    </div>
    <div class="col-12">
      ${sp ? Panel({ title: 'Насыщение крови кислородом SpO₂', kicker: 'Точечная диаграмма · отдельные измерения', note: d.note, body: C.dotPlot({ points: d.oxygenDots || [], unit: '%', height: 250, width: 1000, nd: 1 }), foot: `Измерений: ${(d.oxygenDots || []).length}. Редкие измерения отображаются отдельными точками, линия не строится.` }) : ''}
    </div>
    ${sp ? `<div class="col-6">${Panel({ title: 'SpO₂ по дням (среднее)', kicker: 'Time series', body: C.lineChart({ points: sp.series, unit: '%', label: 'SpO2', baseline: sp.baseline, height: 230, width: 620, nd: 1 }) })}</div><div class="col-6">${Panel({ title: 'Примечание', kicker: 'Ограничения', body: '<div class="air-note">SpO₂ измеряется пульсоксиметром Apple Watch периодически, в основном ночью. Интерполяция между редкими измерениями запрещена. Отклонения показаны относительно персональной нормы, рассчитанной по 28-дневному окну.</div>' })}</div>` : ''}
  </div>`;
}

/* ================= 08 Body ================= */
export async function bodyPage({ q }) {
  const { from, to } = period(q, 180);
  const d = await api(`/api/body?from=${from}&to=${to}`);
  const ms = d.metrics || {};
  if (d.empty || !Object.keys(ms).length) return sectionEmpty('Параметры тела', 'Body', 'Масса, состав тела, BMI и температура.', '08');
  const mass = ms.bodyMass;
  const latestMass = lastVal(mass);
  const firstMass = mass?.series?.find((p) => p.value != null)?.value;
  const massDelta = latestMass != null && firstMass != null ? round(latestMass - firstMass, 1) : null;
  const cards = [
    { title: 'Масса тела', en: 'Latest', value: latestMass, unit: 'кг', nd: 1 },
    { title: 'Изменение за период', en: 'Δ', value: massDelta, unit: 'кг', nd: 1, deltaPct: null },
    { title: 'BMI', en: 'Derived', value: lastVal(ms.bmi), unit: 'кг/м²', nd: 1 },
    { title: 'Жировая ткань', en: 'Latest', value: lastVal(ms.bodyFatPercentage), unit: '%', nd: 1 },
    { title: 'Безжировая масса', en: 'Latest', value: lastVal(ms.leanBodyMass), unit: 'кг', nd: 1 },
    { title: 'Талия', en: 'Latest', value: lastVal(ms.waistCircumference), unit: 'см', nd: 0 },
  ].map((c) => MetricCard(c)).join('');

  const massChart = mass ? C.lineChart({ points: mass.series, unit: 'kg', label: 'Масса тела', baseline: mass.baseline, height: 280, width: 820, nd: 1 }) : EmptyState('Нет данных массы тела');
  const comp = lastVal(ms.bodyFatPercentage);
  const lean = lastVal(ms.leanBodyMass);
  const composition = comp != null && lean != null && latestMass
    ? `<div class="metric-meta"><span>Безжировая масса ${fmt(lean, 1)} кг</span><span>Жировая ткань ${fmt(comp, 1)}%</span></div>
       <div style="display:flex;height:18px;border:1px solid var(--border-strong);margin-top:8px"><div style="width:${Math.min(100, lean / latestMass * 100)}%;background:var(--data-1)"></div><div style="flex:1;background:repeating-linear-gradient(45deg,var(--data-2) 0 2px,transparent 2px 5px)"></div></div>`
    : EmptyState('Состав тела не измерялся', 'Нужны bodyFatPercentage и leanBodyMass');
  const tempMetrics = ['bodyTemperature', 'wristTemperature'].filter((s) => ms[s]);

  return `${SectionHeader({ index: '08', title: 'Параметры тела', en: 'Body', lead: 'Масса, состав тела и температура. BMI рассчитывается только при наличии роста и массы.', side: headSideRange(from, to) })}
  <div class="grid loose">
    <div class="col-12"><div class="metric-strip six">${cards}</div><div class="air-note" style="margin-top:8px">BMI = масса (кг) / рост (м)². Текущий рост: ${d.heightLatest != null ? fmt(d.heightLatest, 1) + ' см' : '—'}.</div></div>
    <div class="col-7">
      ${ChartPanel({ title: 'Динамика массы тела', kicker: 'Долгосрочный тренд · персональная норма', chart: massChart, foot: mass?.baseline?.forming ? 'Формирование персонального диапазона.' : 'Пунктир — персональная медиана ± MAD.' })}
    </div>
    <div class="col-5 stack">
      ${Panel({ title: 'Состав тела', kicker: 'Состав тела', body: composition })}
      ${ms.bmi ? Panel({ title: 'ИМТ', kicker: 'Расчётное · последнее', body: C.lineChart({ points: ms.bmi.series, unit: 'kg/m²', label: 'BMI', baseline: ms.bmi.baseline, height: 200, width: 520, nd: 1 }) }) : ''}
    </div>
    ${tempMetrics.map((s) => `<div class="col-6">${ChartPanel({ title: ms[s].title, kicker: 'Отклонение от персональной нормы', chart: C.lineChart({ points: ms[s].series, unit: ms[s].unit, label: ms[s].title, baseline: ms[s].baseline, height: 220, width: 620, nd: 1 }) })}</div>`).join('')}
    <div class="col-12">
      ${Panel({ title: 'История взвешиваний', kicker: 'История измерений', body: DataTable([
        { key: 't', label: 'Дата и время', render: (r) => (r.t || '').replace('T', ' ').slice(0, 16) },
        { key: 'value', label: 'Масса, кг', num: true, render: (r) => fmt(r.value, 2) },
        { key: 'source', label: 'Источник' },
      ], (d.massHistory || []).map((r) => ({ ...r, t: r.t || '' })).sort((a, b) => a.t < b.t ? 1 : -1), { foot: 'Показаны последние 60 измерений за период.' }) })}
    </div>
  </div>`;
}

/* ================= 09 Mobility ================= */
export async function mobilityPage({ q }) {
  const { from, to } = period(q, 90);
  const d = await api(`/api/mobility?from=${from}&to=${to}`);
  const ms = d.metrics || {};
  const order = ['walkingSpeed', 'walkingStepLength', 'walkingAsymmetry', 'doubleSupport', 'walkingSteadiness', 'stairAscentSpeed', 'stairDescentSpeed', 'sixMinuteWalk'];
  if (d.empty || !order.some((s) => ms[s])) return sectionEmpty('Мобильность', 'Mobility', 'Скорость и симметрия ходьбы, устойчивость, лестницы.', '09');
  const latest = (s) => lastVal(ms[s]);
  const cards = order.filter((s) => ms[s]).map((s) => ({ title: C.esc ? ms[s].title : ms[s].title, en: 'Latest', value: latest(s), unit: ms[s].unit, nd: ms[s].precision ?? 1 })).map((c) => MetricCard(c)).join('');
  const asym = d.leftRight?.asymmetryPct;
  const symBlock = asym != null ? `
    <div class="metric-meta" style="justify-content:space-between"><span>Симметричная фаза · ${fmt(100 - asym, 1)}%</span><span>Асимметрия · ${fmt(asym, 1)}%</span></div>
    <div style="display:flex;height:20px;border:1px solid var(--border-strong);margin-top:8px"><div style="width:${Math.max(0, 100 - asym)}%;background:var(--data-1)"></div><div style="flex:1;background:repeating-linear-gradient(45deg,var(--data-2) 0 2px,transparent 2px 5px)"></div></div>
    <div class="air-note" style="margin-top:8px">Сравнительная диаграмма: сплошная часть — доля без асимметрии (100% − асимметрия), штриховка — измеренная асимметрия. Асимметрия не является диагнозом.</div>` : EmptyState('Нет данных асимметрии');
  return `${SectionHeader({ index: '09', title: 'Мобильность', en: 'Mobility', lead: 'Функциональные показатели движения: скорость, длина шага, симметрия, устойчивость.', side: headSideRange(from, to) })}
  <div class="grid loose">
    <div class="col-12"><div class="metric-strip six">${cards}</div></div>
    <div class="col-5">
      ${Panel({ title: 'Симметрия ходьбы', kicker: 'Сравнительная диаграмма', body: symBlock })}
    </div>
    <div class="col-7">
      ${ms.walkingSteadiness ? ChartPanel({ title: ms.walkingSteadiness.title, kicker: 'Отклонение от персональной нормы', chart: C.lineChart({ points: ms.walkingSteadiness.series, unit: '%', label: 'Walking steadiness', baseline: ms.walkingSteadiness.baseline, height: 200, width: 760, nd: 1 }), foot: 'Персональный диапазон — медиана ± MAD; не медицинская норма.' }) : ''}
    </div>
    ${order.filter((s) => ms[s]).map((s) => `<div class="col-6">${ChartPanel({ title: ms[s].title, kicker: 'Тренд · персональная норма', chart: C.lineChart({ points: ms[s].series, unit: ms[s].unit, label: ms[s].title, baseline: ms[s].baseline, height: 200, width: 620, nd: ms[s].precision ?? 1 }), foot: ms[s].baseline?.forming ? 'Формирование персонального диапазона.' : '' })}</div>`).join('')}
  </div>`;
}

/* ================= 10 Environment ================= */
export async function environmentPage({ q }) {
  const { from, to } = period(q, 30);
  const d = await api(`/api/environment?from=${from}&to=${to}`);
  const ms = d.metrics || {};
  if (d.empty || !Object.keys(ms).length) return sectionEmpty('Окружающая среда', 'Environment', 'Шум, наушники и время при дневном свете.', '10');
  const cards = [
    { title: 'Окружающий шум', en: 'Avg', value: ms.environmentalAudio?.totals?.avg, unit: 'dB', nd: 0 },
    { title: 'Шум: максимум', en: 'Max', value: ms.environmentalAudio?.totals?.max, unit: 'dB', nd: 0 },
    { title: 'Наушники', en: 'Avg', value: ms.headphoneAudio?.totals?.avg, unit: 'dB', nd: 0 },
    { title: 'Наушники: максимум', en: 'Max', value: ms.headphoneAudio?.totals?.max, unit: 'dB', nd: 0 },
    { title: 'Дневной свет: сумма', en: 'Total', value: ms.timeInDaylight?.totals?.sum, unit: 'мин', nd: 0 },
    { title: 'Дневной свет: в день', en: 'Avg', value: ms.timeInDaylight?.totals?.avg, unit: 'мин/день', nd: 0 },
  ].map((c) => MetricCard(c)).join('');
  const daylightDays = Object.fromEntries((ms.timeInDaylight?.series || []).filter((p) => p.value != null).map((p) => [p.bucket, p.value]));
  return `${SectionHeader({ index: '10', title: 'Окружающая среда', en: 'Environment', lead: 'Экспозиция шума и дневного света — факторы контекста для сна и восстановления.', side: headSideRange(from, to) })}
  <div class="grid loose">
    <div class="col-12"><div class="metric-strip six">${cards}</div></div>
    ${['environmentalAudio', 'headphoneAudio'].filter((s) => ms[s]).map((s) => `<div class="col-6">${ChartPanel({ title: ms[s].title, kicker: 'Тренд · персональная норма', chart: C.lineChart({ points: ms[s].series, unit: 'dB', label: ms[s].title, baseline: ms[s].baseline, height: 230, width: 620, nd: 0 }) })}</div><div class="col-6">${ChartPanel({ title: ms[s].title + ' — распределение', kicker: 'Histogram', chart: C.histogram({ bins: d[s + 'Distribution'] || [], unit: 'dB', height: 230, width: 620, nd: 0 }), foot: 'Распределение по значениям за период. Пороговые оценки не навязываются.' })}</div>`).join('')}
    ${ms.timeInDaylight ? `<div class="col-12">${Panel({ title: 'Время при дневном свете', kicker: 'Календарь', body: C.calendarHeatmap({ days: daylightDays, from, to, unit: 'мин', nd: 0, width: 960 }), foot: 'Дневной свет измеряется Apple Watch при ношении на открытом воздухе.' })}</div>` : ''}
  </div>`;
}

/* ================= 11 Trends ================= */
export async function trendsPage({ q }) {
  const { from, to } = period(q, 90);
  const [d, sys, barcode] = await Promise.all([api(`/api/trends?from=${from}&to=${to}`), api(`/api/system?from=${from}&to=${to}`).catch(() => ({})), api(`/api/barcode?to=${to}&days=365`).catch(() => ({ days: [], tracks: [] }))]);
  const ms = d.metrics || {};
  if (d.empty || !Object.keys(ms).length) return sectionEmpty('Долгосрочная динамика', 'Trends', 'Small multiples и сравнение периодов.', '11');
  const order = ['steps', 'sleep', 'restingHeartRate', 'hrv', 'activeEnergy', 'vo2Max', 'respiratoryRate', 'bodyMass', 'walkingSpeed'];
  const panels = order.filter((s) => ms[s]).map((s) => {
    const m = ms[s];
    return `<div class="col-6">${ChartPanel({ title: m.title, kicker: m.titleEn || 'Trend', chart: C.lineChart({ points: m.series, unit: m.unit, label: m.title, baseline: m.baseline, height: 200, width: 620, nd: m.precision ?? 1 }), foot: m.baseline?.forming ? 'Формирование персонального диапазона.' : 'Пунктир — персональная медиана; полоса — 28-дневный диапазон.' })}</div>`;
  }).join('');
  const comp = d.comparison || [];
  const compRows = comp.map((c) => ({
    title: c.title, current: `${fmt(c.current, 2)} ${c.unit}`, previous: c.previous != null ? `${fmt(c.previous, 2)} ${c.unit}` : '—',
    deltaPct: c.deltaPct,
  }));
  const sleepSeries = ms.sleep?.series || [];
  return `${SectionHeader({ index: '11', title: 'Долгосрочная динамика', en: 'Trends', lead: 'Единая система координат для нескольких показателей и сравнение с предыдущим равным периодом.', side: headSideRange(from, to, `сравнение с ${rangeText(d.previous?.from || '', d.previous?.to || '')}`) })}
  <div class="grid loose">
    <div class="col-12">
      ${Panel({ title: 'Сравнение периодов', kicker: `Сравнение с предыдущим периодом · ${esc(d.previous?.from || '')} — ${esc(d.previous?.to || '')}`, body: DataTable([
        { key: 'title', label: 'Показатель' }, { key: 'current', label: 'Текущий период', num: true }, { key: 'previous', label: 'Предыдущий', num: true },
        { key: 'deltaPct', label: 'Δ', num: true, render: (r) => MetricDelta(r.deltaPct) },
      ], compRows, { foot: 'Средние значения по периоду для всех метрик; сравнение не смешивает разные методики агрегации.' }) })}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Календарь активности за период', kicker: 'Календарь · шаги', body: C.calendarHeatmap({ days: Object.fromEntries((ms.steps?.series || []).filter((p) => p.value > 0).map((p) => [p.bucket, p.value])), from, to, unit: 'шагов', nd: 0, width: 1000 }) })}
    </div>
    <div class="col-12">
      ${(() => {
        const cp = sys?.changepoints?.items || [];
        return Panel({ title: 'Change Point Atlas', kicker: 'Карта структурных изменений', note: 'Одноточечный поиск сдвига уровня/тренда за выбранный период; порог эффекта 0.9 SD, минимум 5 значений до и после.', body: cp.length ? DataTable([
          { key: 'date', label: 'Дата', render: (r) => r.date.split('-').reverse().join('.') },
          { key: 'title', label: 'Показатель' },
          { key: 'before', label: 'До', num: true }, { key: 'after', label: 'После', num: true },
          { key: 'effect', label: 'Эффект, SD', num: true, render: (r) => fmt(r.effect, 2) },
          { key: 'coMetrics', label: 'Рядом изменились', render: (r) => (r.coMetrics || []).length ? r.coMetrics.join(', ') : '—' },
        ], cp) : EmptyState('Структурных изменений не найдено', 'За период не выявлено устойчивых сдвигов выше порога'), foot: `${esc(sys?.changepoints?.method || '')}` });
      })()}
    </div>
    <div class="col-12">
      ${(() => {
        const se = sys?.seismograph || { days: [], tracks: [] };
        const trackMap = Object.fromEntries((se.tracks || []).map((t) => [t.key, t.values]));
        const sign = (v) => v == null ? null : v >= 0.5 ? 1 : v <= -0.5 ? -1 : 0;
        const cells = (se.days || []).map((day, i) => ({ date: day, sleep: sign(trackMap.sleep?.[i]), hrv: sign(trackMap.hrv?.[i]), rhr: sign(trackMap.rhr?.[i]), steps: sign(trackMap.steps?.[i]) }));
        return Panel({ title: 'State Calendar', kicker: 'Календарь физиологических состояний', note: 'Каждая ячейка — день из четырёх квадратов: слева сверху сон, справа сверху HRV, слева снизу пульс покоя, справа снизу шаги. Сплошной — выше базы, штриховка — ниже, серый — в пределах ±0.5 z, пустой пунктир — нет данных.', body: se.days?.length ? C.stateCalendar({ cells, from, to, width: 1000 }) : EmptyState('Нет данных для календаря состояний'), foot: 'Нажмите на день, чтобы открыть детальный отчёт дня. Состояния — статистические отклонения, не диагнозы.' });
      })()}
    </div>
    <div class="col-12">
      ${Panel({ title: 'Biological Barcode', kicker: 'Компактная полоса длинного периода', note: `Локальное окно: последние ${barcode?.windowDays || '—'} дн. (${esc((barcode?.from || '').split('-').reverse().join('.'))} — ${esc((barcode?.to || '').split('-').reverse().join('.'))}), не зависит от глобального периода. Каждая дорожка — показатель, каждая колонка — день. Сплошной — выше базы, штриховка — ниже; яркость — |z|; серый — нет данных.`, body: ((barcode?.days?.length) ? C.biologicalBarcode({ days: barcode.days, tracks: barcode.tracks, width: 1040 }) : (sys?.seismograph?.days?.length ? C.biologicalBarcode({ days: sys.seismograph.days, tracks: sys.seismograph.tracks, width: 1040 }) : EmptyState('Нет данных для штрихкода'))), foot: `${esc(barcode?.method || '')} ${esc(barcode?.caveat || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Load-Recovery Phase Space', kicker: 'Фазовая диаграмма состояний', note: 'Локальное окно: последние 30 дней периода. X — относительная активность (шаги, z), Y — относительный HRV (z). Точка — день, линия — последовательность дней; последние 14 дней выделены.', body: C.phaseSpace({ points: (sys?.phaseSpace?.points || []).slice(-30), width: 560, height: 460 }), foot: `${esc(sys?.phaseSpace?.method || '')} ${esc(sys?.phaseSpace?.caveat || '')}` })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Суточный профиль', kicker: 'Circadian Overlay', note: 'Шаги: текущий период · предыдущий · будни · выходные', body: C.circadianOverlay({ series: [
        { label: 'Текущий период', values: sys?.circadian?.steps?.current || [] },
        { label: 'Предыдущий период', values: sys?.circadian?.steps?.previous || [] },
        { label: 'Будни', values: sys?.circadian?.steps?.weekday || [] },
        { label: 'Выходные', values: sys?.circadian?.steps?.weekend || [] },
      ], width: 560, height: 440 }), foot: ChartLegend([{ label: 'текущий', sw: 'line' }, { label: 'предыдущий', sw: 'dash' }, { label: 'будни', sw: 's3' }, { label: 'выходные', sw: 's4' }]) + ' ' + esc(sys?.circadian?.method || '') })}
    </div>
    ${panels}
  </div>`;
}

/* ================= 12 Correlations ================= */
export async function correlationsPage({ q }) {
  const { from, to } = period(q, 90);
  const [d, sys] = await Promise.all([api(`/api/correlations?from=${from}&to=${to}`), api(`/api/system?from=${from}&to=${to}`).catch(() => ({}))]);
  const pairs = d.pairs || [];
  if (!pairs.length) return sectionEmpty('Взаимосвязи показателей', 'Correlations', 'Корреляции дневных агрегатов.', '12');
  const notes = { sleep: 'сон, мин', hrv: 'HRV SDNN, мс', steps: 'шаги', rhr: 'пульс в покое, bpm', load: 'нагрузка, у.е.', bedtime: 'засыпание, мин после 21:00', daylight: 'дневной свет, мин', caffeine: 'кофеин, мг' };
  const cards = pairs.map((p) => {
    if (!p.available) {
      return `<div class="col-6">${Panel({ title: p.title, kicker: `Корреляция · лаг ${p.lagDays} дн.`, body: EmptyState('Недостаточно данных', p.reason || 'Нужно ≥ 14 общих дней') })}</div>`;
    }
    const stat = `<div class="metric-meta" style="margin-top:8px"><span>r = ${fmt(p.r, 3)}</span><span>${esc(p.strength)} связь</span><span>n = ${p.n}</span><span>${esc(p.method)}</span></div>`;
    return `<div class="col-6">${Panel({
      title: p.title, kicker: `Корреляция · лаг ${p.lagDays} дн.`, note: p.note,
      body: C.scatterChart({ points: p.points || [], xLabel: notes[p.a] || p.a, yLabel: notes[p.b] || p.b, height: 280, width: 560, fit: true, label: p.title }) + stat,
      foot: `${esc(p.caveat)} Период: ${rangeText(p.period.from, p.period.to)}.`,
    })}</div>`;
  }).join('');
  return `${SectionHeader({ index: '12', title: 'Взаимосвязи показателей', en: 'Correlations', lead: 'Пирсоновская корреляция дневных агрегатов с явным указанием размера выборки, периода, лага и ограничений.', side: headSideRange(from, to) })}
  <div class="grid loose">
    <div class="col-12"><div class="banner-note">Корреляция не означает причинно-следственную связь. Нужно ≥ 14 общих дней; при меньшем объёме карточка показывает причину. Сила связи: |r| ≥ 0.6 — сильная, 0.3–0.6 — умеренная, < 0.3 — слабая.</div></div>
    <div class="col-12">
      ${Panel({ title: 'Physiological Constellation', kicker: 'Карта взаимосвязей показателей', note: 'Узлы — метрики; связи — рассчитанные дневные ассоциации за выбранный период (|r| ≥ 0.2, n ≥ 14). Толщина — |r|, сплошная — положительная, пунктир — отрицательная; размер узла — дни с данными, внешний контур — |z| ≥ 1.', body: (sys?.constellation?.edges?.length ? C.constellation({ nodes: sys.constellation.nodes || [], edges: sys.constellation.edges || [], width: 960, height: 560 }) : EmptyState('Недостаточно пар для созвездия', 'Нужны дневные данные минимум по двум метрикам и ≥ 14 общих дней')), foot: `${esc(sys?.constellation?.method || '')} ${esc(sys?.constellation?.caveat || '')} Нажмите на связь, чтобы открыть диаграмму рассеяния, размер выборки и период.` })}
    </div>
    ${(sys?.constellation?.edges || []).map((e, idx) => `<div class="col-6 conset-detail" id="conset-detail-${idx}" hidden>
      ${Panel({ title: `${e.labelA} × ${e.labelB}`, kicker: 'Диаграмма рассеяния связи', note: `r = ${fmt(e.r, 3)} · n = ${e.n} дней · период ${rangeText(from, to)}`, body: C.scatterChart({ points: e.points || [], xLabel: e.labelA, yLabel: e.labelB, height: 300, width: 560, fit: true, label: e.labelA + ' × ' + e.labelB }), foot: 'Клик по связи в созвездии открывает и закрывает эту панель. Ассоциация не означает причинность.' })}
    </div>`).join('')}

    <div class="col-12">
      ${(() => {
        const lm = sys?.lagMatrix;
        if (!lm?.metrics?.length) return Panel({ title: 'Матрица временных лагов', kicker: 'Lag Matrix', body: EmptyState('Нет данных') });
        const cells = lm.cells || [];
        return Panel({
          title: 'Матрица временных лагов', kicker: 'Lag Matrix · A(t) → B(t+lag)',
          note: 'Строка A — показатель в день t, столбец B — показатель со сдвигом t+lag. В ячейке лучший лаг 0–3 дня по |r|. Светлый — положительная связь, штриховка — отрицательная, серый пунктир — недостаточно пар. Нажмите на ячейку, чтобы увидеть r, лаг и n.',
          body: `<div class="row" style="gap:32px;align-items:flex-start"><div style="flex:1;min-width:340px">${C.lagMatrixChart({ metrics: lm.metrics, cells, width: 640 })}</div>
            <div style="min-width:240px;flex:0 0 260px"><div class="panel-kicker">Деталь ячейки</div><div id="lag-detail" class="air-note" style="line-height:1.7">Выберите ячейку матрицы. Для каждой связи будут показаны коэффициент r, временной лаг, размер выборки n и период.</div>
            <div class="legend" style="margin-top:12px"><span><i class="sw s1"></i>r > 0</span><span><i class="sw s2"></i>r < 0</span><span><i class="sw"></i>нет данных</span></div></div></div>
            <script type="application/json" id="lag-data">${JSON.stringify(lm).replace(/</g, '\\u003c')}</script>`,
          foot: `${esc(lm.method || '')} ${esc(lm.caveat || '')}`,
        });      })()}
    </div>
    ${cards}
  </div>`;
}

/* ================= 13 Timeline ================= */
export async function timelinePage({ q }) {
  const { from, to } = period(q, 30);
  const [d, sys] = await Promise.all([
    api(`/api/timeline?from=${from}&to=${to}`),
    api(`/api/system?from=${from}&to=${to}`).catch(() => ({})),
  ]);
  const events = (d.events || []).map((e) => ({ ...e }));
  for (const ep of sys?.seismograph?.episodes || []) {
    events.push({ ts: `${ep.end}T12:00:00`, kind: 'episode', title: `Эпизод совместного отклонения · ${ep.days} дн.`, subtitle: ep.metrics.join(', '), href: null });
  }
  events.sort((a, b) => (a.ts || '') < (b.ts || '') ? 1 : -1);
  if (d.empty && !events.length) return sectionEmpty('Хронология', 'Timeline', 'Тренировки, ночи сна, значимые измерения и аналитические эпизоды.', '13');
  let notes = {};
  try { notes = JSON.parse(localStorage.getItem('salus_notes') || '{}'); } catch (e) { notes = {}; }
  const groups = new Map();
  for (const e of events) {
    const day = (e.ts || '').slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(e);
  }
  const kindLabel = { workout: 'Тренировка', sleep: 'Сон', measurement: 'Измерение', episode: 'Эпизод', note: 'Заметка' };
  const blocks = [...groups.entries()].map(([day, list]) => `
    <div class="tl-day">
      <div class="tl-date mono">${esc(day.split('-').reverse().join('.'))}</div>
      <div class="tl-items">
        ${notes[day] ? `<div class="tl-item"><span class="badge solid">Заметка</span><span>${esc(notes[day])}</span></div>` : ''}
        ${list.map((e) => `<div class="tl-item tl-event" data-tl-ts="${esc(e.ts || '')}" tabindex="0" role="button" title="Нажмите, чтобы увидеть связанные события в окне">
          <span class="mono muted" style="font-size:10px;min-width:38px">${esc((e.ts || '').slice(11, 16) || '—')}</span>
          <span class="badge ${e.kind === 'episode' ? 'hatch' : ''}">${esc(kindLabel[e.kind] || e.kind)}</span>
          <span>${e.href ? `<a href="${e.href}">${esc(e.title)}</a>` : esc(e.title)}</span>
          <span class="muted">${esc(e.subtitle || '')}</span>
        </div>`).join('')}
      </div>
    </div>`).join('');
  const today = (from <= to && to <= to) ? to : to;
  return `${SectionHeader({ index: '13', title: 'Хронология', en: 'Timeline', lead: 'Единая хронология событий организма: сон, тренировки, измерения и аналитические эпизоды. Нажмите на событие, чтобы увидеть связанные события в окне ±24 часа / 3 дня / 7 дней.', side: headSideRange(from, to) })}
  <div class="panel" style="margin-bottom:16px">
    <form id="tl-note-form" class="form-row">
      <label class="field">Дата<input class="input" type="date" name="date" value="${today}" min="${from}" max="${to}"></label>
      <label class="field" style="flex:1;min-width:220px">Заметка к дню<input class="input" name="text" placeholder="например: смена часового пояса, болезнь, поздний ужин" maxlength="160"></label>
      <button class="btn primary" type="submit">Сохранить заметку</button>
    </form>
    <div class="panel-foot" style="margin-top:8px">Заметки хранятся локально в браузере и отображаются в хронологии. Они не влияют на расчёты, но помогают интерпретировать события.</div>
  </div>
  <div class="panel" style="margin-bottom:16px" id="tl-focus-bar">
    <div class="row between">
      <div><div class="panel-kicker">Исследование последовательности событий</div><div class="panel-title">Связанные события</div></div>
      <div class="chip-row" id="tl-window-row">
        <button type="button" class="chip active" data-tl-window="1">±24 часа</button>
        <button type="button" class="chip" data-tl-window="3">±3 дня</button>
        <button type="button" class="chip" data-tl-window="7">±7 дней</button>
      </div>
    </div>
    <div id="tl-related" class="mt-16"><span class="air-note">Выберите событие в списке ниже — здесь появятся связанные события в выбранном окне. Последовательность событий не доказывает причинность.</span></div>
  </div>
  <div class="panel"><div class="tl">${blocks}</div><div class="panel-foot">Событий: ${events.length}. Эпизоды совместных отклонений рассчитаны движком SALUS v${esc(sys?.engineVersion || '2.0')}. Показаны последние 250 событий периода.</div></div>
  <script type="application/json" id="timeline-data">${JSON.stringify(events).replace(/</g, '\\u003c')}</script>`;
}

/* ================= 14 Reports ================= */
export async function reportsPage({ q }) {
  const { from, to } = period(q, 7);
  const d = await api(`/api/report?from=${from}&to=${to}`);
  if (d.empty) return onboarding();
  const ov = d.overview || {};
  const sl = d.sleep || {};
  const wl = d.workouts || {};
  const tr = d.trends || {};
  const cards = (ov.cards || []).slice(0, 6).map((c) => {
    const val = c.slug === 'sleep' ? fmtDuration(c.value) : c.slug === 'steps' ? fmtInt(c.value) : fmt(c.value, c.unit === 'kcal' || c.unit === 'bpm' ? 0 : 1);
    const unit = c.slug === 'sleep' ? '' : c.slug === 'steps' ? 'шагов/день' : c.unit === 'ms' ? 'мс' : c.unit === 'br/min' ? 'вд/мин' : c.unit === 'kcal' ? 'ккал/день' : c.unit;
    return `<div><div class="l">${esc(c.title)}</div><div class="v">${esc(val)} <small>${esc(unit)}</small></div><div class="metric-meta">${MetricDelta(c.deltaPct)}<span>${coverageText(c)}</span></div></div>`;
  }).join('');
  const wt = (wl.workouts || []).slice(0, 8).map((w) => ({ ...w, date: (w.start || '').slice(0, 10).split('-').reverse().join('.') }));
  const changes = (tr.comparison || []).filter((c) => c.deltaPct != null).sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct)).slice(0, 6);
  const sr = d.system?.report || {};
  const sysReportHtml = sr.mainObservation ? `<div class="grid loose" style="margin-top:28px">
    <div class="col-7">${Panel({ title: sr.mainObservation.title, kicker: `Главное наблюдение · ${sr.mainObservation.level}`, body: `<p class="editorial-lead" style="margin:0 0 10px">${esc(sr.mainObservation.text)}</p>${(sr.explanations || []).length ? `<div class="panel-kicker">Проверяемые гипотезы</div>${sr.explanations.map((e) => `<div class="metric-inline"><span class="name">Гипотеза ${esc(e.id)} · ${esc(e.title)}</span><span class="val">${esc(e.level)}</span></div>`).join('')}` : ''}`, foot: `Окно анализа: ${esc(sr.analysisWindow?.from || '')} — ${esc(sr.analysisWindow?.to || '')} · движок v${esc(sr.engineVersion || '2.0')}` })}</div>
    <div class="col-5">${Panel({ title: 'Что изменилось одновременно', kicker: 'Совместные изменения', body: (sr.simultaneous || []).length ? sr.simultaneous.map((x) => `<div class="metric-inline"><span class="name">${esc(x.title)}</span><span class="val">${esc(x.directionText)} <small>z ${x.z > 0 ? '+' : ''}${fmt(x.z, 1)}</small></span></div>`).join('') : '<span class="air-note">Совместных отклонений доменов не выявлено.</span>' })}</div>
    <div class="col-6">${Panel({ title: 'Что противоречит гипотезам', kicker: 'Противоречащие данные', body: ((sr.contradictions || []).length || (sr.alternatives || []).length) ? `${(sr.contradictions || []).length ? `<div class="panel-kicker">Противоречащие сигналы</div>${sr.contradictions.map((c) => `<div class="air-note">${esc(c)}</div>`).join('')}` : ''}${(sr.alternatives || []).length ? `<div class="panel-kicker" style="margin-top:10px">Возможные альтернативные объяснения</div><ul class="alt-list">${sr.alternatives.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}` : '<span class="air-note">Противоречащих данных не зафиксировано.</span>', foot: 'Противоречащие показатели отображаются наряду с подтверждающими.' })}</div>
    <div class="col-6">${Panel({ title: 'Исторический контекст', kicker: 'Похожие периоды', body: analogsBlock({ available: (sr.historicalContext?.items || []).length > 0, items: sr.historicalContext?.items || [], caveat: sr.historicalContext?.caveat, reason: 'Похожих эпизодов в доступной истории не найдено' }), foot: '' })}</div>
    <div class="col-6">${Panel({ title: 'Что требует наблюдения', kicker: 'Watchlist', body: (sr.watchlist || []).length ? sr.watchlist.map((w) => `<div class="air-note">• ${esc(w)}</div>`).join('') : '<span class="air-note">Показателей с сохраняющимися отклонениями нет.</span>', foot: '' })}</div>
    <div class="col-6">${Panel({ title: 'Ограничения', kicker: 'Достоверность и пробелы', body: (sr.limitations || []).map((l) => `<div class="air-note">• ${esc(l)}</div>`).join(''), foot: 'Отчёт формируется детерминированным аналитическим слоем SALUS без LLM и не является медицинским заключением.' })}</div>
  </div>` : '';
  const lead = `За период ${rangeText(from, to)}: ${ov.cards?.find((c) => c.slug === 'steps')?.value != null ? `в среднем ${fmtInt(ov.cards.find((c) => c.slug === 'steps').value)} шагов в день` : 'данные шагов отсутствуют'}, сон — ${sl.totals ? fmtDuration(sl.totals.avgTotalAsleepMin) : '—'} (${sl.totals ? `${sl.totals.nights} ночей` : 'нет данных'}), тренировок — ${(wl.workouts || []).length}.`;
  return `${SectionHeader({
    index: '14', title: 'Отчёты', en: 'Reports', lead: 'Редакционный физиологический отчёт за период. Экспорт — печать в PDF или CSV через API.',
    side: `<button class="btn primary no-print" id="print-report">Печать / PDF</button><a class="btn no-print" href="/api/export.csv?type=steps&from=${from}&to=${to}">Экспорт шагов CSV</a>`,
  })}
  <div class="panel" style="padding:36px 40px">
    <div class="page-kicker">Физиологический отчёт · ${esc(d.edition || '')} · сформирован ${esc((d.generatedAt || '').slice(0, 16).replace('T', ' '))}</div>
    <h1 class="editorial-title">Неделя в системе</h1>
    <p class="editorial-lead" style="margin-top:14px">${esc(lead)}</p>
    <hr class="editorial-rule">
    <div class="stat-grid" style="border-radius:0;border-left:0;border-right:0">${cards}</div>

    <div class="grid loose" style="margin-top:28px">
      <div class="col-8 prose">
        <h2 style="font-family:var(--font-serif);font-weight:600;font-size:26px;margin:0 0 10px">Главные изменения</h2>
        ${(changes.length ? changes : []).map((c) => `<p>${esc(c.title)}: ${fmt(c.current, 2)} ${esc(c.unit)} против ${c.previous != null ? fmt(c.previous, 2) + ' ' + esc(c.unit) : '—'} в предыдущем периоде (${c.deltaPct > 0 ? '+' : ''}${fmt(c.deltaPct, 1)}%).</p>`).join('') || '<p>Сравнимых данных за предыдущий период недостаточно.</p>'}
        <p>${esc((d.disclaimer || ''))}</p>
      </div>
      <div class="col-4">
        ${Panel({ title: 'Сон', kicker: 'Сводка сна', cls: 'plain', body: sl.totals ? `<div class="air-note">Ночей: ${sl.totals.nights}<br>Средний сон: ${fmtDuration(sl.totals.avgTotalAsleepMin)}<br>Эффективность: ${fmt(sl.totals.avgEfficiencyPct, 0)}%<br>Deep ${fmt(sl.totals.avgDeepMin, 0)} · Core ${fmt(sl.totals.avgCoreMin, 0)} · REM ${fmt(sl.totals.avgRemMin, 0)} мин</div>` : EmptyState('Нет данных сна') })}
      </div>
    </div>

    ${sysReportHtml}
    <hr class="editorial-rule">
    <h2 style="font-family:var(--font-serif);font-weight:600;font-size:22px;margin:0 0 12px">Тренировки</h2>
    ${DataTable([
      { key: 'date', label: 'Дата' }, { key: 'title', label: 'Тип' },
      { key: 'durationMin', label: 'Мин', num: true, render: (r) => fmtInt(r.durationMin) },
      { key: 'distanceKm', label: 'Км', num: true, render: (r) => r.distanceKm != null ? fmt(r.distanceKm, 2) : '—' },
      { key: 'avgHeartRate', label: 'Ср. пульс', num: true, render: (r) => r.avgHeartRate != null ? Math.round(r.avgHeartRate) : '—' },
    ], wt)}

    <hr class="editorial-rule">
    <h3 class="panel-title">Изменения за 7 дней по данным периода</h3>
    <div style="margin-top:10px">${InsightBlock(ov.insights || [])}</div>
    <div class="air-note" style="margin-top:24px">Покрытие данных: ${ov.coverage?.daysWithAnyData || 0} из ${ov.totalDays || 0} дней. ${esc(d.disclaimer || '')}</div>
  </div>`;
}

/* ================= 15 Data Lab ================= */
function mean(vals) { return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null; }
function std(vals) { if (vals.length < 2) return 0; const m = mean(vals); return Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length); }
function transformSeries(series, norm) {
  const vals = series.map((p) => p.value).filter((v) => v != null);
  const m = mean(vals), s = std(vals), lo = Math.min(...vals), hi = Math.max(...vals);
  return series.map((p) => {
    if (p.value == null) return { ...p, value: null };
    let v = p.value;
    if (norm === 'z') v = s ? (v - m) / s : 0;
    else if (norm === 'minmax') v = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    return { ...p, value: v };
  });
}
function movingAverage(series, w) {
  if (!w) return series;
  return series.map((p, i) => {
    if (p.value == null) return { ...p, value: null };
    const vals = [];
    for (let k = i - w + 1; k <= i; k++) if (k >= 0 && series[k].value != null) vals.push(series[k].value);
    return vals.length >= Math.min(w, 2) ? { ...p, value: mean(vals) } : { ...p, value: null };
  });
}
function pearson(points) {
  const n = points.length;
  if (n < 3) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const mx = mean(xs), my = mean(ys);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; }
  if (!dx || !dy) return null;
  return num / Math.sqrt(dx * dy);
}
function jsHistogram(vals, bins = 12) {
  const v = vals.filter((x) => x != null);
  if (!v.length) return [];
  const lo = Math.min(...v), hi = Math.max(...v);
  if (hi - lo < 1e-9) return [{ from: lo, to: hi, count: v.length }];
  const step = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ from: round(lo + i * step, 2), to: round(lo + (i + 1) * step, 2), count: 0 }));
  for (const x of v) out[Math.min(bins - 1, Math.floor((x - lo) / step))].count += 1;
  return out;
}

export async function labPage({ q, navigate }) {
  const { from, to, days } = period(q, 90);
  const cat = await api('/api/catalog');
  const avail = cat.items.filter((it) => it.available && it.slug !== 'sleep');
  if (!avail.length) return onboarding();
  const aSlug = q.get('a') || (avail.find((x) => x.slug === 'steps')?.slug || avail[0].slug);
  const bSlug = q.get('b') || (avail.find((x) => x.slug === 'restingHeartRate' && x.slug !== aSlug)?.slug || avail.find((x) => x.slug !== aSlug)?.slug || aSlug);
  const norm = q.get('norm') || 'raw';
  const ma = parseInt(q.get('ma') || '0', 10) || 0;
  const lag = parseInt(q.get('lag') || '0', 10) || 0;
  const mA = avail.find((x) => x.slug === aSlug) || avail[0];
  const mB = avail.find((x) => x.slug === bSlug) || mAvail2(avail, aSlug);

  const [resA, resB] = await Promise.all([
    api(`/api/metrics/${aSlug}?from=${from}&to=${to}&interval=day`),
    api(`/api/metrics/${bSlug}?from=${from}&to=${to}&interval=day`),
  ]);
  let hourly = null;
  if (days <= 92) hourly = await api(`/api/metrics/${aSlug}?from=${from}&to=${to}&interval=hour`).catch(() => null);

  const sA = movingAverage(transformSeries(resA.series, norm), ma);
  const sB = movingAverage(transformSeries(resB.series, norm), ma);
  const mapB = new Map(sB.map((p) => [p.bucket, p.value]));
  const points = sA.map((p) => {
    let bVal = null;
    if (lag === 0) bVal = mapB.get(p.bucket) ?? null;
    else { const src = addDays(p.bucket, -lag); bVal = mapB.get(src) ?? null; }
    return { bucket: p.bucket, value: p.value, min: null, max: null, count: p.value == null ? 0 : 1, value2: bVal };
  });
  const sameUnit = mA.unit === mB.unit;
  const comparable = norm !== 'raw' || sameUnit;
  const pairs = [];
  if (comparable) for (const p of points) if (p.value != null && p.value2 != null) pairs.push([round(p.value, 3), round(p.value2, 3), p.bucket]);
  const r = comparable ? pearson(pairs.map((p) => [p[0], p[1]])) : null;

  const opts = avail.map((x) => `<option value="${x.slug}" ${x.slug === aSlug ? 'selected' : ''}>${esc(x.title)} (${esc(x.unit)})</option>`).join('');
  const optsB = avail.map((x) => `<option value="${x.slug}" ${x.slug === bSlug ? 'selected' : ''}>${esc(x.title)} (${esc(x.unit)})</option>`).join('');
  const sel = (name, value, options) => `<option value="${value}" ${String(value) === String(q.get(name) || '') ? 'selected' : ''}>${options}</option>`;

  let overlayBlock = '';
  if (!comparable) {
    overlayBlock = `<div class="state-block"><span class="state-title">Несовместимые единицы на одной шкале</span><span>${esc(mA.title)} (${esc(mA.unit)}) и ${esc(mB.title)} (${esc(mB.unit)}) нельзя накладывать без нормализации. Выберите z-score или min–max.</span></div>`;
  } else {
    overlayBlock = C.lineChart({
      points, unit: norm === 'raw' ? mA.unit : '', label: 'Наложение метрик', height: 300, width: 960, nd: norm === 'raw' ? (mA.precision ?? 1) : 2,
      secondSeries: true, zero: norm !== 'raw',
    });
  }

  const weekdayBuckets = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const wk = weekdayBuckets.map(() => []);
  sA.forEach((p) => { if (p.value != null) { const d = new Date(p.bucket + 'T00:00:00'); wk[(d.getDay() + 6) % 7].push(p.value); } });
  const weekdayPoints = weekdayBuckets.map((nm, i) => ({ bucket: nm, value: wk[i].length ? round(mean(wk[i]), 2) : null }));

  let hourBlock = '';
  if (hourly && hourly.series?.length) {
    const byH = Array.from({ length: 24 }, () => []);
    for (const p of hourly.series) if (p.value != null) { const h = parseInt(p.bucket.slice(11, 13), 10); if (!Number.isNaN(h)) byH[h].push(p.value); }
    const hPoints = byH.map((arr, h) => ({ bucket: `${pad2(h)}:00`, value: arr.length ? round(mean(arr), 2) : null }));
    hourBlock = ChartPanel({ title: `${mA.title}: группировка по часам суток`, kicker: 'Время суток · по часам', chart: C.barChart({ points: hPoints, unit: mA.unit, nd: 1, height: 220, width: 620, label: 'По часам суток' }), foot: 'Все значения за период сгруппированы по часу дня. При периоде > 92 дней не строится.' });
  }

  const saved = (() => { try { return JSON.parse(localStorage.getItem('salus_lab_views') || '[]'); } catch (e) { return []; } })();
  const savedHtml = saved.length ? `<div class="chip-row">${saved.map((v) => `<a class="chip" href="${esc(v.href)}">${esc(v.name)}</a>`).join('')}</div>` : '<span class="muted">Сохранённых представлений нет</span>';

  return `${SectionHeader({ index: '15', title: 'Лаборатория данных', en: 'Research', lead: 'Свободное исследование доступных метрик: наложение, нормализация, скользящие средние, лаги, распределения и группировки. Все операции обозначены явно.', side: headSideRange(from, to) })}
  <div class="panel" style="margin-bottom:20px">
    <form id="lab-form" class="form-row" data-from="${from}" data-to="${to}">
      <label class="field">Метрика A<select class="input" name="a">${opts}</select></label>
      <label class="field">Метрика B<select class="input" name="b">${optsB}</select></label>
      <label class="field">Нормализация<select class="input" name="norm">
        <option value="raw" ${norm === 'raw' ? 'selected' : ''}>raw — исходные единицы</option>
        <option value="z" ${norm === 'z' ? 'selected' : ''}>z-score по периоду</option>
        <option value="minmax" ${norm === 'minmax' ? 'selected' : ''}>min–max 0…1</option>
      </select></label>
      <label class="field">Скользящее среднее<select class="input" name="ma">
        <option value="0" ${ma === 0 ? 'selected' : ''}>нет</option>
        <option value="7" ${ma === 7 ? 'selected' : ''}>7 дней</option>
        <option value="14" ${ma === 14 ? 'selected' : ''}>14 дней</option>
        <option value="28" ${ma === 28 ? 'selected' : ''}>28 дней</option>
      </select></label>
      <label class="field">Лаг B к A<select class="input" name="lag">
        ${[0, 1, 2, 3, 4, 5, 6, 7].map((l) => `<option value="${l}" ${lag === l ? 'selected' : ''}>${l === 0 ? 'нет' : l + ' дн.'}</option>`).join('')}
      </select></label>
      <input type="hidden" name="from" value="${from}"><input type="hidden" name="to" value="${to}">
      <button class="btn primary" type="submit">Применить</button>
      <button class="btn" type="button" data-lab-save>Сохранить представление</button>
    </form>
    <div class="panel-foot" style="margin-top:14px">Текущие операции: <span class="mono">${norm === 'raw' ? 'исходные значения' : norm === 'z' ? 'z-нормализация по периоду' : 'min–max нормализация'}</span>${ma ? ` · скользящее среднее ${ma} дн.` : ''}${lag ? ` · лаг B ${lag} дн.` : ''}. Единицы A: ${esc(mA.unit)} · B: ${esc(mB.unit)}.</div>
  </div>
  <div class="grid loose">
    <div class="col-8">
      ${Panel({ title: 'Наложение временных рядов', kicker: 'Совмещение рядов', note: `${esc(mA.title)}${comparable ? ' · ' + esc(mB.title) : ''}`, body: overlayBlock, foot: comparable ? ChartLegend([{ label: `A: ${mA.title}`, sw: 'line' }, { label: `B: ${mB.title}${lag ? ` (сдвиг ${lag} дн.)` : ''}`, sw: 'dash' }]) + (norm === 'raw' ? ' Единицы совпадают.' : ' Показаны нормализованные значения — исходные масштабы не сопоставляются напрямую.') : '' })}
      ${Panel({ title: 'Распределение метрики A', kicker: 'Гистограмма', cls: 'mt-16', body: C.histogram({ bins: jsHistogram(sA.map((p) => p.value), 12), unit: norm === 'raw' ? mA.unit : norm, nd: 2, height: 220, width: 760 }), foot: 'Гистограмма значений после выбранного преобразования.' })}
    </div>
    <div class="col-4 stack">
      ${Panel({ title: 'Связь A и B', kicker: 'Рассеяние · коэффициент Пирсона r', body: `<div class="stat-grid" style="border-radius:0;border-left:0;border-right:0"><div><div class="l">r</div><div class="v">${comparable && r != null ? fmt(r, 3) : '—'}</div></div><div><div class="l">n</div><div class="v">${comparable ? pairs.length : '—'}</div></div><div><div class="l">ла́г</div><div class="v">${lag} дн.</div></div></div><div class="mt-16">${comparable && pairs.length >= 3 ? C.scatterChart({ points: pairs, xLabel: `A: ${mA.title}`, yLabel: `B: ${mB.title}`, height: 260, width: 400, fit: true, unitX: norm === 'raw' ? mA.unit : norm, unitY: norm === 'raw' ? mB.unit : norm }) : EmptyState('Недостаточно пар', comparable ? 'Нужно ≥ 3 общих дня с данными' : 'Метрики несопоставимы без нормализации')}</div>`, foot: 'Pearson r на дневных значениях; n — число общих дней. Корреляция не означает причинность.' })}
      ${Panel({ title: 'Экспорт', kicker: 'Экспорт', body: `<div class="row"><a class="btn" href="/api/export.csv?type=${aSlug}&from=${from}&to=${to}&interval=day" download>CSV метрики A</a><a class="btn" href="/api/export.csv?type=${bSlug}&from=${from}&to=${to}&interval=day" download>CSV метрики B</a></div><div class="panel-foot" style="margin-top:10px">Сохраняются дневные значения за выбранный период.</div>` })}
      ${Panel({ title: 'Сохранённые представления', kicker: 'Локально в браузере', body: savedHtml })}
    </div>
    <div class="col-6">
      ${Panel({ title: 'Метрика A по дням недели', kicker: 'Группировка по дням недели', body: C.barChart({ points: weekdayPoints, unit: norm === 'raw' ? mA.unit : norm, nd: 2, height: 230, width: 620, label: 'По дням недели' }), foot: 'Среднее значение A по дню недели за период.' })}
    </div>
    <div class="col-6">${hourBlock || Panel({ title: 'Группировка по часам суток', kicker: 'Время суток', body: EmptyState('Недоступно', 'Для периода > 92 дней или отсутствующих почасовых данных группировка не строится') })}</div>
  </div>`;
}
function mAvail2(arr, aSlug) { return arr.find((x) => x.slug !== aSlug) || arr[0]; }

/* ================= 16 Settings ================= */
function humanWarning(w) {
  if (w === 'ecg_not_supported') return 'ЭКГ-файлы в архиве не отображаются';
  if (String(w).startsWith('gpx_missing')) return 'Нет GPX для части маршрутов';
  return String(w);
}
function fmtStamp(iso) {
  if (!iso) return { date: '—', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: String(iso).slice(0, 10), time: String(iso).slice(11, 16) };
  return { date: `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`, time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}
function fmtDateShort(iso) { return iso ? iso.split('-').reverse().join('.') : '—'; }

export async function settingsPage() {
  const [settings, datasets, imports] = await Promise.all([
    api('/api/settings'), api('/api/datasets'), api('/api/imports'),
  ]);
  const ds = datasets.datasets || [];
  const active = ds.find((d) => d.active);
  const statusMap = {
    succeeded: ['Завершён', 'solid'], failed: ['Ошибка', 'hatch'], interrupted: ['Прерван', 'dash'],
    running: ['Выполняется', 'dash'], queued: ['В очереди', 'dash'],
  };
  const importList = imports.imports || [];
  const importRows = importList.map((it) => {
    const [stLabel, stCls] = statusMap[it.status] || [it.status, 'dash'];
    const st = fmtStamp(it.createdAt);
    const recs = it.counts?.recordsStored ?? it.counts?.recordsTotal ?? null;
    const per = it.period ? `${fmtDateShort(it.period.from)} — ${fmtDateShort(it.period.to)}` : '—';
    const warns = (it.warnings || []).map((w) => `<span class="warn-tag" title="${esc(w)}">${esc(humanWarning(w))}</span>`).join('');
    const err = it.error ? `<div class="import-error">${esc(it.error.code)}: ${esc(it.error.message || '')}</div>` : '';
    const extra = [];
    if (it.counts?.workouts) extra.push(`${fmtInt(it.counts.workouts)} тр.`);
    if (it.counts?.sleepNights) extra.push(`${fmtInt(it.counts.sleepNights)} ночей`);
    if (it.counts?.routes) extra.push(`${fmtInt(it.counts.routes)} маршр.`);
    return `<div class="import-row">
      <div class="import-side"><span class="badge ${stCls}">${esc(stLabel)}</span><span class="mono import-date">${esc(st.date)}</span><span class="mono import-time">${esc(st.time)}</span></div>
      <div class="import-main">
        <div class="import-file"><span class="mono">${esc(it.sourceFile || '—')}</span>${recs != null ? `<span class="muted"> · ${fmtInt(recs)} записей</span>` : ''}</div>
        <div class="import-meta">${esc(per)}${extra.length ? ` · ${esc(extra.join(' · '))}` : ''}</div>
        ${warns ? `<div class="import-warnings">${warns}</div>` : ''}${err}
      </div>
      <div class="import-id mono" title="ID импорта: ${esc(it.id)}">${esc(String(it.id).slice(0, 12))}…</div>
    </div>`;
  }).join('');

  const activeCounts = active?.counts || {};
  const recs = active ? (activeCounts.recordsStored ?? activeCounts.recordsTotal ?? activeCounts.records ?? 0) : 0;
  const activeStamp = fmtStamp(active?.finishedAt);
  const activeBlock = active ? `<div class="dataset-hero">
      <div class="dataset-top">
        <div><div class="dataset-label">Записей в активном наборе</div><div class="dataset-number">${fmtInt(recs)}</div></div>
        <span class="badge solid">активен</span>
      </div>
      <div class="dataset-info">
        <div><span class="l">Период</span><span class="v">${esc(active.period ? `${fmtDateShort(active.period.from)} — ${fmtDateShort(active.period.to)}` : '—')}</span></div>
        <div><span class="l">Импортирован</span><span class="v">${esc(activeStamp.date)} · ${esc(activeStamp.time)}</span></div>
        <div class="wide"><span class="l">Идентификатор</span><span class="v mono">${esc(active.id)}</span></div>
      </div>
      <div class="dataset-stats">
        <div><span class="v">${fmtInt(activeCounts.workouts ?? 0)}</span><span class="l">тренировок</span></div>
        <div><span class="v">${fmtInt(activeCounts.sleepNights ?? 0)}</span><span class="l">ночей сна</span></div>
        <div><span class="v">${fmtInt(activeCounts.routes ?? 0)}</span><span class="l">маршрутов</span></div>
        <div><span class="v">${fmtInt(activeCounts.duplicates ?? 0)}</span><span class="l">дублей</span></div>
      </div>
    </div>` : EmptyState('Нет активного набора', 'Загрузите export.zip — после импорта он появится здесь');

  const genRows = ds.map((d) => {
    const isActive = !!d.active, isPrev = !!d.previous, avail = d.available !== false;
    const stLabel = isActive ? 'активен' : isPrev ? 'откат' : 'архив';
    const stCls = isActive ? 'solid' : isPrev ? '' : 'dash';
    const stamp = fmtStamp(d.finishedAt);
    const dRecs = d.counts?.recordsStored ?? d.counts?.recordsTotal ?? d.counts?.records ?? 0;
    const action = isActive
      ? '<span class="gen-current">текущий набор</span>'
      : (avail ? `<button class="btn" data-activate="${esc(d.id)}">Сделать активным</button>` : '<span class="badge dash" title="Файл поколения удалён; запись осталась в истории импортов">файл удалён</span>');
    return `<div class="gen-row ${isActive ? 'is-active' : ''} ${(!avail && !isActive) ? 'is-stale' : ''}">
      <div class="gen-main">
        <div class="row" style="gap:8px;align-items:center"><span class="badge ${stCls}">${stLabel}</span><span class="mono gen-id">${esc(d.id)}</span></div>
        <div class="gen-meta">${esc(d.period ? `${fmtDateShort(d.period.from)} — ${fmtDateShort(d.period.to)}` : '—')} · ${fmtInt(dRecs)} записей · импорт ${esc(stamp.date)} ${esc(stamp.time)}</div>
      </div>
      <div class="gen-action">${action}</div>
    </div>`;
  }).join('');

  return `${SectionHeader({ index: '16', title: 'Настройки и источники', en: 'Settings', lead: 'Локальный импорт Apple Health, параметры расчётов и состояние набора данных.', side: '' })}
  <div class="grid loose">
    <div class="col-7 stack">
      ${Panel({
        title: 'Импорт архива Apple Health', kicker: 'POST /api/imports', note: 'Архив не покидает машину и удаляется после разбора. Активный набор не меняется до успешного завершения.',
        body: `<form id="upload-form">
          <label class="drop-zone" id="drop-zone" for="file-input">
            <input id="file-input" type="file" name="file" accept=".zip,.xml" class="sr-only" required>
            <span class="drop-arrow" aria-hidden="true">↑</span>
            <span class="drop-texts"><span class="drop-title" id="file-name">Выберите export.zip или перетащите файл сюда</span><span class="drop-sub">Формат: export.zip из Apple Health или export.xml · ограничения размера нет</span></span>
          </label>
          <div class="row between" style="margin-top:14px;gap:12px">
            <span class="air-note">Исходный архив удаляется после разбора · локально, без облака</span>
            <button class="btn primary" type="submit" id="upload-submit">Загрузить и импортировать</button>
          </div>
        </form>
        <div id="upload-progress" class="upload-progress">Готово к импорту. Файл ещё не выбран.</div>
        <details class="method" style="margin-top:12px"><summary>Импорт через терминал (curl)</summary><div class="code-line" style="margin-top:8px">curl -F file=@export.zip http://127.0.0.1:8080/api/imports</div></details>`,
      })}
      ${Panel({
        title: 'История импортов', kicker: 'Журнал операций', cls: 'mt-16',
        note: `Всего операций: ${importList.length} · показаны последние ${Math.min(importList.length, 50)}`,
        body: importRows ? `<div class="import-list">${importRows}</div>` : EmptyState('Импортов ещё не было', 'Загрузите export.zip — первая запись появится в журнале'),
      })}
    </div>
    <div class="col-5 stack">
      ${Panel({
        title: 'Активный набор', kicker: 'Набор данных', body: activeBlock, cls: 'dataset-panel',
        foot: active ? `${fmtDateShort(active.period?.from)} — ${fmtDateShort(active.period?.to)} · данные сгруппированы по часовому поясу ${esc(settings.tz)}.` : '',
      })}
      ${Panel({
        title: 'Поколения данных', kicker: 'Откат без повторного импорта', cls: 'mt-16',
        body: genRows ? `<div class="gen-list">${genRows}</div>` : EmptyState('Поколений пока нет'),
        foot: 'Хранятся текущее и предыдущее поколения. Архивные записи остаются только в истории импортов и не занимают диск.',
      })}
    </div>

    <div class="col-6">
      ${Panel({
        title: 'Параметры расчётов', kicker: 'PUT /api/settings',
        body: `<form id="settings-form" class="form-row">
          <label class="field">HR max, bpm<input class="input" type="number" name="hrMax" min="80" max="230" step="1" value="${settings.hrMax ?? ''}" placeholder="не задан"></label>
          <label class="field">Цель сна, мин<input class="input" type="number" name="sleepTargetMin" min="300" max="720" step="10" value="${settings.sleepTargetMin ?? 480}"></label>
          <button class="btn primary" type="submit">Сохранить</button>
        </form>
        <div class="panel-foot" style="margin-top:12px">HR max включает пульсовые зоны (50–60–70–80–90–100% от максимума). Без значения зоны скрыты. Цель сна используется для Sleep Balance и дефицита сна; это ориентир отображения, не медицинская норма.</div>
        <div id="settings-status" class="panel-foot mt-8"></div>`,
      })}
    </div>
    <div class="col-6">
      ${Panel({
        title: 'Система и приватность', kicker: 'Только локально',
        body: `<div class="air-note" style="line-height:1.8">
          <div>Версия: ${esc(settings.version)} · TZ: ${esc(settings.tz)} · тема: <span id="theme-label">${esc(settings.theme || 'dark')}</span></div>
          <div>Сервис слушает только loopback 127.0.0.1:8080; аутентификация не предусмотрена для однопользовательского локального запуска.</div>
          <div>Нет телеметрии и исходящих запросов. Ответы API: Cache-Control: no-store.</div>
          <div>Полный сброс: docker compose down -v (удаляет volume salus-data), затем повторный импорт.</div>
          <div>Расчётные индексы SALUS (Индекс восстановления и др.) — не медицинские показатели и не показатели Apple.</div>
        </div>
        <div class="hr"></div>
        <div class="motion-setting">
          <span class="panel-kicker" style="margin-bottom:2px">Интенсивность движения</span>
          <div class="seg" role="group" aria-label="Интенсивность анимации">
            ${[['full', 'Полная'], ['reduced', 'Сокращённая'], ['off', 'Отключена']].map(([val, label]) => `<button type="button" data-motion-set="${val}" class="${(document.documentElement.dataset.motion || 'full') === val ? 'active' : ''}" aria-pressed="${(document.documentElement.dataset.motion || 'full') === val}">${label}</button>`).join('')}
          </div>
          <div class="air-note">Настройка действует только на интерфейс и сохраняется в браузере. Системная настройка «уменьшить движение» учитывается автоматически. Данные и расчёты не зависят от анимации.</div>
        </div>`,
      })}
    </div>
  </div>`;
}

/* ================= Gallery is a separate page ================= */
export const pagesMap = {
  overview: overviewPage,
  day: dayPage,
  cardiovascular: cardioPage,
  sleep: sleepPage,
  recovery: recoveryPage,
  activity: activityPage,
  workouts: workoutsPage,
  respiratory: respiratoryPage,
  body: bodyPage,
  mobility: mobilityPage,
  environment: environmentPage,
  trends: trendsPage,
  correlations: correlationsPage,
  timeline: timelinePage,
  reports: reportsPage,
  lab: labPage,
  settings: settingsPage,
};
