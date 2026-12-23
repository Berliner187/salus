import * as C from './charts.js?v=4';
import * as U from './ui.js?v=4';

const { esc, fmt } = C;

function seedRand(seed = 42) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
const rnd = seedRand(7);
function isoDay(offset) { const d = new Date(); d.setDate(d.getDate() + offset); return C.esc ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''; }

function makeDays(n = 60) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const wave = Math.sin(i / 5) * 1800 + 9000 + rnd() * 1500;
    out.push({ bucket: key, value: Math.max(500, Math.round(wave)), min: null, max: null, count: 1 });
  }
  return out;
}

function setupTheme() {
  const btn = document.getElementById('gallery-theme');
  const mark = document.getElementById('gallery-mark');
  const sync = () => {
    const t = document.documentElement.dataset.theme || 'dark';
    if (mark) mark.src = `/static/assets/${t === 'dark' ? 'mark.svg' : 'mark-light.svg'}`;
    if (btn) btn.textContent = t === 'dark' ? '◐ светлая' : '◐ тёмная';
  };
  btn?.addEventListener('click', () => {
    const next = (document.documentElement.dataset.theme || 'dark') === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('salus_theme', next); } catch (e) { /* noop */ }
    sync();
  });
  sync();
}

function tooltipSetup() {
  const tip = document.createElement('div');
  tip.className = 'chart-tooltip';
  document.body.appendChild(tip);
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!el) { tip.classList.remove('on'); return; }
    try {
      const data = JSON.parse(decodeURIComponent(el.getAttribute('data-tip')));
      tip.innerHTML = `<b>${esc(data.title || '')}</b>${(data.lines || []).length ? '<br>' + data.lines.map(esc).join('<br>') : ''}`;
      tip.classList.add('on');
      const r = tip.getBoundingClientRect();
      let x = e.clientX + 14, y = e.clientY + 14;
      if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
      if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
      tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
    } catch (err) { /* noop */ }
  });
}

function block(title, kicker, body, note = '') {
  return `<section class="panel" style="grid-column:span 6">${kicker ? `<div class="panel-kicker">${esc(kicker)}</div>` : ''}<h2 class="panel-title">${esc(title)}</h2>${body}${note ? `<div class="panel-foot">${esc(note)}</div>` : ''}</section>`;
}

function render() {
  const root = document.getElementById('gallery-root');
  const days = makeDays(60);
  const from = days[0].bucket, to = days[days.length - 1].bucket;
  const withBaseline = days.map((p, i) => ({ ...p }));
  const baseline = { method: 'rolling median ± 1.4826·MAD', windowDays: 28, minPoints: 14, forming: false, points: days.slice(20).map((p, i) => ({ bucket: p.bucket, median: 9000 + Math.sin(i / 6) * 400, low: 7600 + Math.sin(i / 6) * 400, high: 10400 + Math.sin(i / 6) * 400 })) };
  const hrDays = days.map((p, i) => ({ bucket: p.bucket, value: 62 + Math.sin(i / 4) * 6, min: 50 + Math.sin(i / 4) * 6, max: 96 + Math.sin(i / 3) * 12, count: 100 }));
  const stacked = days.slice(-24).map((p, i) => ({ bucket: p.bucket, values: { deep: 80 + rnd() * 20, core: 230 + rnd() * 30, rem: 90 + rnd() * 20, awake: 10 + rnd() * 10 } }));
  const hist = Array.from({ length: 12 }, (_, i) => ({ from: 40 + i * 5, to: 45 + i * 5, count: Math.round(2 + rnd() * 18 * Math.exp(-((i - 6) ** 2) / 8)) }));
  const scatter = days.slice(0, 45).map((p, i) => [Math.round(p.value / 100), Math.round(320 + (p.value / 100 - 90) * 1.8 + rnd() * 40 - 20), p.bucket]);
  const heatCells = [];
  for (let d = 1; d <= 7; d++) for (let h = 0; h < 24; h++) heatCells.push({ weekday: d, hour: h, value: 55 + 14 * Math.sin(((h - 9) / 24) * Math.PI * 2) + rnd() * 8, count: 4 });
  const stepsHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: h >= 7 && h <= 22 ? 200 + 500 * Math.exp(-((h - 13) ** 2) / 20) + rnd() * 60 : 20 }));
  const hrHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: 60 + 14 * Math.sin(((h - 8) / 24) * Math.PI * 2) }));
  const stages = [
    { start: `${to}T23:10:00+03:00`, end: `${to}T23:45:00+03:00`, stage: 'core' },
    { start: `${to}T23:45:00+03:00`, end: `${to}T00:40:00+03:00`, stage: 'deep' },
    { start: `${to}T00:40:00+03:00`, end: `${to}T01:20:00+03:00`, stage: 'core' },
    { start: `${to}T01:20:00+03:00`, end: `${to}T01:50:00+03:00`, stage: 'rem' },
    { start: `${to}T01:50:00+03:00`, end: `${to}T02:00:00+03:00`, stage: 'awake' },
    { start: `${to}T02:00:00+03:00`, end: `${to}T02:50:00+03:00`, stage: 'core' },
    { start: `${to}T02:50:00+03:00`, end: `${to}T03:40:00+03:00`, stage: 'deep' },
    { start: `${to}T03:40:00+03:00`, end: `${to}T04:30:00+03:00`, stage: 'rem' },
    { start: `${to}T04:30:00+03:00`, end: `${to}T05:50:00+03:00`, stage: 'core' },
    { start: `${to}T05:50:00+03:00`, end: `${to}T06:30:00+03:00`, stage: 'rem' },
  ];
  const route = Array.from({ length: 80 }, (_, i) => ({ lat: 55.75 + Math.sin(i / 10) * 0.012 + i * 0.0002, lon: 37.61 + Math.cos(i / 12) * 0.02 + i * 0.0002, ele: 130 + Math.sin(i / 7) * 12 + i * 0.1, distKm: i * 0.11, t: null }));
  const elevation = route.map((p) => ({ distKm: p.distKm, ele: p.ele }));
  const components = [
    { label: 'HRV (7 дн.)', value: 48.2, unit: 'мс', baselineMedian: 44, z: 1.12, weight: 20, contribution: 22.4, available: true },
    { label: 'Пульс в покое', value: 59, unit: 'bpm', baselineMedian: 62, z: -0.8, weight: -15, contribution: 12.0, available: true },
    { label: 'Сон', value: 442, unit: 'мин', baselineMedian: 430, z: 0.35, weight: 15, contribution: 5.3, available: true },
    { label: 'Температура запястья', value: null, unit: '°C', baselineMedian: null, z: null, weight: -10, contribution: null, available: false },
    { label: 'Нагрузка', value: 88, unit: 'у.е.', baselineMedian: 82, z: 0.4, weight: -5, contribution: -2.0, available: true },
  ];
  const domains = [
    { title: 'Сердце', titleEn: 'Heart', value: 58, unit: 'bpm', z: -0.8, available: true },
    { title: 'Сон', titleEn: 'Sleep', value: 438, unit: 'min', z: 0.3, available: true },
    { title: 'Восстановление', titleEn: 'Recovery', value: 72, unit: '/100', z: 1.1, available: true },
    { title: 'Активность', titleEn: 'Activity', value: 9600, unit: 'steps', z: 0.6, available: true },
    { title: 'Дыхание', titleEn: 'Respiratory', value: 14.8, unit: 'br/min', z: 0.1, available: true },
    { title: 'Тело', titleEn: 'Body', value: null, unit: 'kg', z: null, available: false },
  ];
  const dots = days.slice(0, 30).flatMap((p, i) => Array.from({ length: 4 }, (_, k) => ({ t: `${p.bucket}T${String(6 + k * 5).padStart(2, '0')}:00:00+03:00`, v: 95 + rnd() * 3.5 })));

  root.innerHTML = `
  <div class="page-head">
    <div>
      <div class="page-kicker">SALUS · Design System v1.0 · Anatomical Modernism</div>
      <h1 class="page-title">Галерея компонентов <span class="en">синтетические данные</span></h1>
      <p class="page-sub">Демонстрация токенов, типографики, компонентов и библиотеки визуализаций. Все данные на странице — синтетические (не персональные).</p>
    </div>
    <div class="page-head-side"><span class="badge hatch">SYNTHETIC</span><button class="btn" id="gallery-print">Печать</button></div>
  </div>

  <h2 class="panel-title" style="margin:8px 0 12px">01 · Brand &amp; Logo</h2>
  <div class="grid" style="margin-bottom:24px">
    ${block('Горизонтальная композиция', 'Logo', '<img src="/static/assets/logo-horizontal.svg" alt="SALUS" style="max-width:420px;width:100%;background:#0C0C0C;padding:12px;border-radius:4px">')}
    ${block('Светлая композиция', 'Logo light', '<img src="/static/assets/logo-horizontal-light.svg" alt="SALUS light" style="max-width:420px;width:100%;background:#F4F4F2;padding:12px;border-radius:4px">')}
    ${block('Знак · 16 / 32 / 64 px', 'Mark', `<div class="row" style="align-items:flex-end"><img src="/static/assets/mark.svg" width="16" height="16" alt="16"><img src="/static/assets/mark.svg" width="32" height="32" alt="32"><img src="/static/assets/mark.svg" width="64" height="64" alt="64"><img src="/static/assets/app-icon.svg" width="64" height="64" alt="app icon" style="border-radius:14px"><img src="/static/assets/mark-inverse.svg" width="64" height="64" alt="inverse"></div>`)}
    ${block('Иконка и watermark', 'Assets', '<div class="row"><img src="/static/assets/app-icon.svg" width="96" height="96" alt="icon" style="border-radius:22px"><img src="/static/assets/watermark.svg" width="96" height="96" alt="watermark"></div>')}
  </div>

  <h2 class="panel-title" style="margin:8px 0 12px">02 · Tokens &amp; Typography</h2>
  <div class="grid" style="margin-bottom:24px">
    ${block('Цветовые токены (текущая тема)', 'Monochrome only', `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">${['--bg', '--surface', '--surface-raised', '--surface-active', '--border', '--border-strong', '--text', '--text-secondary', '--text-muted', '--data-1', '--data-2', '--data-3'].map((v) => `<div><div style="height:44px;background:var(${v});border:1px solid var(--border-strong)"></div><div class="mono" style="font-size:9px;margin-top:4px">${v}</div></div>`).join('')}</div>`, 'Светлая тема — инверсия тех же токенов, переключается кнопкой в шапке.')}
    ${block('Типографика', 'Manrope · IBM Plex Mono · Literata', `<div class="metric-hero" style="font-size:64px">64 120</div><div class="metric-hero" style="font-size:48px">7 ч 18 мин</div><div style="font-size:32px;font-weight:600;margin-top:8px">H1 Semibold 32–48</div><div style="font-size:24px;font-weight:500">H2 Medium 24–32</div><div style="font-size:16px">Body — 14–16 Regular. Единицы отделены: <span class="metric-unit">bpm</span></div><div class="page-kicker">LABEL 11–12 MEDIUM</div><div class="mono" style="font-size:10px">MICRO 10–11 · 2026-01-01</div><div class="serif editorial-lead" style="margin-top:10px">Literata — редакционные заголовки и отчёты.</div>`)}
  </div>

  <h2 class="panel-title" style="margin:8px 0 12px">03 · UI Components</h2>
  <div class="grid" style="margin-bottom:24px">
    ${block('Метрики и состояния', 'Metric cards / badges', `<div class="metric-strip" style="grid-template-columns:repeat(2,1fr);border-radius:8px">
      ${U.MetricCard({ title: 'Пульс в покое', en: 'Resting HR', value: 58, unit: 'bpm', nd: 0, deltaPct: -3.2, invert: true, spark: days.map((d, i) => ({ bucket: d.bucket, value: 60 + Math.sin(i / 5) * 3 })), coverage: '60/60 дн.' })}
      ${U.MetricCard({ title: 'Сон', en: 'Sleep', value: 438, kind: 'duration', nd: 0, deltaPct: 4.5, spark: days.map((d, i) => ({ bucket: d.bucket, value: 400 + Math.sin(i / 4) * 50 })), coverage: '58/60 ночей' })}
      ${U.MetricCard({ title: 'Данные отсутствуют', en: 'Missing', value: null, unit: 'мс', deltaPct: null, coverage: '0/60 дн.' })}
      ${U.MetricCard({ title: 'Температура', en: 'Wrist temp', value: 36.1, unit: '°C', nd: 1, deltaPct: 0, spark: null, coverage: '4/60 дн.' })}
    </div><div class="row" style="margin-top:14px">${U.Badge('ready', 'solid')}${U.Badge('partial', 'hatch')}${U.Badge('нет данных', 'dash')}${U.Status('активен')}${U.Status('формируется', 'muted')}${U.Status('нет записей', 'dashed')}${U.MetricDelta(12.4)}${U.MetricDelta(-4.2)}${U.MetricDelta(null)}</div>
    <div class="row" style="margin-top:14px"><button class="btn primary">Primary</button><button class="btn">Default</button><button class="btn ghost">Ghost</button><button class="btn" disabled>Disabled</button></div>`)}
    ${block('Состояния и таблица', 'States / data table', `<div class="stack tight">${U.EmptyState('Нет данных за период', 'Показатель отсутствует в архиве')}<div class="state-block error"><span class="state-title">Ошибка запроса</span><span>HTTP 500 · internal_error</span></div></div><div style="margin-top:14px">${U.DataTable([{ key: 'd', label: 'Дата' }, { key: 'v', label: 'Шаги', num: true }, { key: 'h', label: 'Пульс', num: true }], [{ d: '22.12.2026', v: '9 420', h: '58' }, { d: '21.12.2026', v: '11 038', h: '59' }, { d: '20.12.2026', v: '—', h: '61' }])}</div>`)}
  </div>

  <h2 class="panel-title" style="margin:8px 0 12px">04 · Visualization Library <span class="badge hatch" style="margin-left:8px">synthetic data</span></h2>
  <div class="grid" style="margin-bottom:24px">
    ${block('Line Chart + Baseline Band', 'Baseline Observatory', C.lineChart({ points: withBaseline, unit: 'шагов', baseline, height: 240, width: 620, label: 'Шаги', nd: 0 }), 'Пунктир — медиана; полоса — персональный диапазон. Пропуски не соединяются.')}
    ${block('Range Band', 'Heart Rate', C.lineChart({ points: hrDays, unit: 'bpm', band: true, height: 240, width: 620, nd: 0, zero: false }), 'Полоса min–max, линия — среднее.')}
    ${block('Bar Chart', 'Daily bars', C.barChart({ points: days.slice(-30), unit: 'шагов', height: 240, width: 620, nd: 0 }), 'Столбцы от нуля.')}
    ${block('Stacked Bars', 'Stage composition', C.stackedBars({ points: stacked, keys: ['deep', 'core', 'rem', 'awake'], keysLabels: { deep: 'Deep', core: 'Core', rem: 'REM', awake: 'Awake' }, unit: 'мин', height: 240, width: 620 }), 'Различимость штриховкой и текстурой, не цветом.')}
    ${block('Histogram', 'HRV distribution', C.histogram({ bins: hist, unit: 'мс', height: 230, width: 620 }))}
    ${block('Dot Plot', 'SpO₂ — редкие измерения', C.dotPlot({ points: dots, unit: '%', height: 230, width: 620, nd: 1 }), 'Точки не интерполируются в линию.')}
    ${block('Scatter + fit', 'Correlation', C.scatterChart({ points: scatter, xLabel: 'Шаги / 100', yLabel: 'HRV, мс', height: 300, width: 620, fit: true }), 'Показаны r, n и ограничения интерпретации в разделе Correlations.')}
    ${block('Waterfall', 'Recovery decomposition', C.waterfall({ base: 50, components, score: 72, width: 620, height: 280 }), 'Вклад компонентов: сплошной — положительный, штриховка — отрицательный.')}
    ${block('Bullet Chart', 'Efficiency vs target', C.bulletChart({ value: 87, target: 85, max: 100, title: 'Эффективность сна', unit: '%', width: 620, height: 96 }))}
    ${block('Calendar Heatmap', 'Regularity', C.calendarHeatmap({ days: Object.fromEntries(days.map((p) => [p.bucket, p.value])), from, to, unit: 'шагов', nd: 0, width: 620 }))}
    ${block('Hourly Heatmap', 'Weekday × hour', C.hourlyHeatmap({ cells: heatCells, unit: 'bpm', nd: 0, width: 620, height: 220 }))}
    ${block('Radial Clock', '24-hour steps', C.radialClock({ data: stepsHour, unit: 'шагов', width: 400, height: 400, centerValue: '8 940', centerLabel: 'шагов/день' }))}
    ${block('Circadian Dial', 'Multi-track 24h', C.circadianDial({ sleepStages: stages, stepsByHour: stepsHour, hrByHour: hrHour, workouts: [{ start: `${to}T18:30:00+03:00`, durationMin: 45, title: 'Бег' }], width: 460, height: 460 }))}
    ${block('Hypnogram', 'Sleep architecture', C.hypnogram({ stages, from: stages[0].start, to: stages[stages.length - 1].end, width: 620, height: 230 }))}
    ${block('Route Map (offline)', 'Workout route', C.routeMap({ points: route, width: 520, height: 380 }), 'Схема по GPX: сетка, масштаб, север. Внешние карты не используются.')}
    ${block('Elevation Profile', 'Route elevation', C.elevationProfile({ points: elevation, width: 620, height: 180 }))}
    ${block('Human State Atlas', 'Overview composition', C.humanStateAtlas({ domains, width: 480, height: 480 }), 'Длина сектора — |z| отклонения от персональной медианы; пустой пунктир — нет данных.')}
    ${block('Data Coverage', 'Completeness strip', C.dataCoverage({ days: days.filter((_, i) => i % 9 !== 4).map((p) => p.bucket), from, to, width: 620, height: 36 }), 'Штриховые пустые ячейки — дни без записей.')}
  </div>

  <div class="panel">
    <div class="panel-kicker">Planned · не входит в текущую реализацию</div>
    <h2 class="panel-title">Отложенные визуализации</h2>
    <p class="secondary" style="max-width:900px">Box Plot, Violin Plot, Hexbin Plot, Horizon Chart, Slope Chart, Ridgeline Plot, Polar Plot, Radial Histogram, Signal Waveform (ЭКГ не поддерживается), Decay Curve, Full Correlation Matrix. Они перечислены в <span class="mono">design/VISUALIZATION_CATALOG.md</span> со статусом <span class="mono">planned</span> и не выдаются за реализованные.</p>
  </div>`;
  document.getElementById('gallery-print')?.addEventListener('click', () => window.print());
}

setupTheme();
tooltipSetup();
render();
