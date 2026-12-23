import { api } from './api.js?v=4';
import * as P from './pages.js?v=4';
import * as U from './ui.js?v=4';
import * as M from './motion.js?v=4';
import * as PR from './processing.js?v=1';

/* 16 sections, grouped per the interface specification.
   Routes and numbering are preserved (01–16). */
const NAV_GROUPS = [
  { title: 'Обзор', items: [
    ['/overview', '01', 'Обзор', 'Overview', 'overview'],
  ]},
  { title: 'Физиология', items: [
    ['/cardiovascular', '02', 'Сердце', 'Cardiovascular', 'heart'],
    ['/sleep', '03', 'Сон', 'Sleep', 'sleep'],
    ['/recovery', '04', 'Восстановление', 'Recovery', 'recovery'],
    ['/respiratory', '07', 'Дыхание', 'Respiratory', 'respiratory'],
    ['/body', '08', 'Тело', 'Body', 'body'],
  ]},
  { title: 'Поведение', items: [
    ['/activity', '05', 'Активность', 'Activity', 'activity'],
    ['/workouts', '06', 'Тренировки', 'Workouts', 'workout'],
    ['/mobility', '09', 'Мобильность', 'Mobility', 'mobility'],
    ['/environment', '10', 'Среда', 'Environment', 'environment'],
  ]},
  { title: 'Исследование', items: [
    ['/trends', '11', 'Тренды', 'Trends', 'trends'],
    ['/correlations', '12', 'Связи', 'Correlations', 'correlations'],
    ['/timeline', '13', 'Хронология', 'Timeline', 'timeline'],
    ['/reports', '14', 'Отчёты', 'Reports', 'reports'],
    ['/lab', '15', 'Лаборатория', 'Research', 'lab'],
  ]},
  { title: 'Система', items: [
    ['/settings', '16', 'Настройки', 'Settings', 'settings'],
  ]},
];
const NAV = NAV_GROUPS.flatMap((g) => g.items);

const ICONS = {
  overview: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  sleep: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  recovery: '<path d="M4 14h3l2-6 4 10 2-4h5"/>',
  respiratory: '<path d="M12 4v7"/><path d="M8 11c-3 0-4 2-4 5 0 2 1 4 3 4 2 0 3-2 3-5v-4"/><path d="M16 11c3 0 4 2 4 5 0 2-1 4-3 4-2 0-3-2-3-5v-4"/>',
  body: '<circle cx="12" cy="5" r="2"/><path d="M12 8v7M8 11h8M9 21l3-6 3 6"/>',
  activity: '<path d="M3 17l5-6 4 3 5-7 4 4"/>',
  workout: '<path d="M6 7v10M18 7v10M4 9h2v6H4zM18 9h2v6h-2zM6 12h12"/>',
  mobility: '<circle cx="13" cy="4" r="2"/><path d="M9 21l2-6-3-3 3-4 4 2 3 4M8 21h3M16 21h3"/>',
  environment: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  trends: '<path d="M3 17l6-6 4 4 8-9"/><path d="M17 6h4v4"/>',
  correlations: '<circle cx="6" cy="7" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="17" r="2"/><path d="M8 7.5l8-.5M7 9l4 6M17 8l-4 7"/>',
  timeline: '<path d="M12 3v18"/><circle cx="12" cy="6" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="18" r="1.5"/><path d="M6 6h3M15 12h3M6 18h4"/>',
  reports: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
  lab: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M8 14h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
};

let datasetInfo = null;
let renderSeq = 0;
let lastPath = null;
let procTimer = 0;
const STAGE_MIN_MS = { full: 820, reduced: 380, off: 160 };
function stageMinMs() { return STAGE_MIN_MS[M.getMode()] ?? 820; }
let currentPeriod = null;
let tlSelectedTs = null;
let tlWindowDays = 1;
const visitedPaths = new Set();
const PERIOD_KEY = 'salus_period';
const COMPARE_KEY = 'salus_compare';
const SIDEBAR_KEY = 'salus_sidebar';

function loadSavedPeriod() {
  try {
    const raw = localStorage.getItem(PERIOD_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && /^\d{4}-\d{2}-\d{2}$/.test(p.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(p.to || '') && p.from <= p.to) return p;
  } catch (e) { /* noop */ }
  return null;
}
function savePeriodState(from, to, preset) {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Moscow';
    localStorage.setItem(PERIOD_KEY, JSON.stringify({ from, to, preset: preset || 'custom', compare: currentCompare(), tz, agg: 'auto', savedAt: new Date().toISOString() }));
  } catch (e) { /* noop */ }
}
function currentCompare() {
  try { return localStorage.getItem(COMPARE_KEY) === 'none' ? 'none' : 'previous'; } catch (e) { return 'previous'; }
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- sidebar ---------- */
function buildNav() {
  const el = document.getElementById('nav');
  if (!el) return;
  el.innerHTML = NAV_GROUPS.map((g) => `<div class="side-group" role="group" aria-label="${escHtml(g.title)}">
    <div class="side-group-title">${escHtml(g.title)}</div>
    ${g.items.map(([href, n, title, en, icon]) => `<a class="side-link" href="${href}" data-nav="${href}" data-title="${escHtml(title)}" title="${escHtml(title)} · ${escHtml(en)}">
      <span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon] || ''}</svg></span>
      <span class="nav-label"><span class="nav-num">${n}</span>${escHtml(title)}</span>
    </a>`).join('')}
  </div>`).join('') + `<span class="side-indicator" id="side-indicator" aria-hidden="true"></span>`;
}

function activePath(path) {
  if (path === '/' || path === '') return '/overview';
  if (path.startsWith('/workouts')) return '/workouts';
  if (path.startsWith('/day')) return '/overview';
  return '/' + path.split('/')[1];
}
function navMeta(path) {
  const cur = activePath(path);
  const item = NAV.find((n) => n[0] === cur);
  if (path.startsWith('/workouts/')) return { path: '/workouts', num: '06', title: 'Тренировка', en: 'Workout detail' };
  if (path.startsWith('/day')) return { path: '/overview', num: '01', title: 'Отчёт дня', en: 'Day report' };
  return item ? { path: item[0], num: item[1], title: item[2], en: item[3] } : { path: '/overview', num: '01', title: 'Обзор', en: 'Overview' };
}
function updateNav(path) {
  const cur = activePath(path);
  document.querySelectorAll('#nav a[data-nav]').forEach((a) => {
    const on = a.getAttribute('data-nav') === cur;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const meta = navMeta(path);
  const crumb = document.getElementById('header-crumb');
  const name = document.getElementById('header-name');
  if (crumb) crumb.textContent = `SALUS / ${meta.title.toUpperCase()}`;
  if (name) name.textContent = meta.title;
  const sec = path.startsWith('/workouts/') ? 'workouts' : path.startsWith('/day') ? 'day' : path.slice(1).split('/')[0];
  document.title = `${sec === 'overview' ? 'Обзор' : meta.title} — SALUS`;
  const activeLink = document.querySelector('#nav a[data-nav].active');
  if (activeLink) M.moveIndicator(activeLink, !document.body.dataset.booted);
}

function setSidebar(collapsed) {
  document.documentElement.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
  const btn = document.getElementById('sidebar-toggle');
  if (btn) {
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.setAttribute('aria-label', collapsed ? 'Развернуть меню' : 'Свернуть меню');
    btn.title = collapsed ? 'Развернуть меню' : 'Свернуть меню';
  }
  try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded'); } catch (e) { /* noop */ }
}
function toggleSidebar() {
  setSidebar(document.documentElement.dataset.sidebar !== 'collapsed');
  M.repositionIndicator();
  setTimeout(() => M.repositionIndicator(), 360);
}

/* Keyboard navigation for the sidebar: arrows move between sections. */
function setupSidebarKeyboard() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.addEventListener('keydown', (e) => {
    const links = [...nav.querySelectorAll('a[data-nav]')];
    const i = links.indexOf(document.activeElement);
    if (i < 0) return;
    let next = null;
    if (e.key === 'ArrowDown') next = links[Math.min(links.length - 1, i + 1)];
    else if (e.key === 'ArrowUp') next = links[Math.max(0, i - 1)];
    else if (e.key === 'Home') next = links[0];
    else if (e.key === 'End') next = links[links.length - 1];
    if (next) { e.preventDefault(); next.focus(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    if (e.key === '[') { e.preventDefault(); toggleSidebar(); }
    if (e.key === 'g' || e.key === 'п') { sidebarChord = true; setTimeout(() => { sidebarChord = false; }, 900); return; }
    if (sidebarChord) {
      sidebarChord = false;
      const hit = NAV.find((n) => n[1] === e.key || n[1] === e.key.padStart(2, '0'));
      if (hit) { e.preventDefault(); navigate(hit[0]); }
    }
  });
}
let sidebarChord = false;

function applyTheme(t, { animate = true } = {}) {
  const run = () => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('salus_theme', t); } catch (e) { /* noop */ }
    const b = document.getElementById('theme-toggle');
    if (b) b.setAttribute('aria-label', t === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
    const lbl = document.getElementById('theme-label');
    if (lbl) lbl.textContent = t;
  };
  if (animate) M.transitionTheme(run); else run();
}
function toggleTheme() {
  const cur = document.documentElement.dataset.theme || 'dark';
  const next = cur === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: next }) }).catch(() => {});
}

async function refreshDatasetMeta() {
  try {
    const d = await api('/api/dataset');
    datasetInfo = d.dataset || null;
  } catch (e) {
    datasetInfo = null;
  }
  const el = document.getElementById('dataset-meta');
  const statusEl = document.getElementById('import-status');
  const statusText = document.getElementById('import-status-text');
  const fmtD = (d) => d ? d.split('-').reverse().join('.') : '—';
  if (el) {
    if (datasetInfo) {
      const p = datasetInfo.period || {};
      el.innerHTML = `${Number(datasetInfo.records || 0).toLocaleString('ru-RU')} записей<br>${fmtD(p.from)} — ${fmtD(p.to)}`;
    } else {
      el.textContent = 'нет активного набора';
    }
  }
  if (statusEl && statusText) {
    if (datasetInfo) {
      statusEl.classList.remove('is-empty');
      const dt = (datasetInfo.importedAt || '').slice(0, 10);
      statusText.textContent = `импорт ${fmtD(dt)}`;
      statusEl.title = `Последний успешный импорт: ${fmtD(dt)} · ${Number(datasetInfo.records || 0).toLocaleString('ru-RU')} записей`;
    } else {
      statusEl.classList.add('is-empty');
      statusText.textContent = 'нет данных';
      statusEl.title = 'Нет активного набора';
    }
  }
}

/* ---------- period ---------- */
function todayIso() { return P.isoDate(new Date()); }
function shiftIso(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return P.isoDate(d); }
function daysBetween(from, to) { return Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000) + 1; }

function setPeriod(from, to, preset) {
  const p = new URLSearchParams(location.search);
  p.set('from', from);
  p.set('to', to);
  p.delete('night');
  savePeriodState(from, to, preset || derivePreset(from, to));
  navigate(`${location.pathname}?${p.toString()}`);
}

function applyPreset(val) {
  if (val === 'custom') {
    document.getElementById('custom-from')?.focus();
    return;
  }
  const today = todayIso();
  let from = today, to = today;
  if (val === 'today' || val === '24h') { from = today; to = today; }
  else if (val === 'yesterday') { from = shiftIso(today, -1); to = shiftIso(today, -1); }
  else if (val === 'all') {
    from = datasetInfo?.period?.from || shiftIso(today, -3649);
    to = datasetInfo?.period?.to || today;
  } else {
    const n = parseInt(val, 10) || 30;
    from = shiftIso(today, -(n - 1));
    to = today;
  }
  setPeriod(from, to);
}

function syncPeriodUI(q) {
  const sel = document.getElementById('period-preset');
  const cf = document.getElementById('custom-from');
  const ct = document.getElementById('custom-to');
  if (!sel) return;
  let from = q.get('from'), to = q.get('to');
  const today = todayIso();
  if (!from || !to) { to = today; from = shiftIso(today, -29); }
  if (cf) cf.value = from;
  if (ct) ct.value = to;
  sel.value = derivePreset(from, to);
  const cmp = document.getElementById('compare-select');
  if (cmp) cmp.value = currentCompare();
  document.documentElement.dataset.compare = currentCompare();
}

function derivePreset(from, to) {
  const today = todayIso();
  if (from === to && to === today) return 'today';
  if (from === to && to === shiftIso(today, -1)) return 'yesterday';
  const days = daysBetween(from, to);
  if ([7, 14, 30, 90, 180, 365].includes(days) && to === today) return String(days);
  if (datasetInfo?.period?.from && from === datasetInfo.period.from && to === (datasetInfo.period.to || today)) return 'all';
  return 'custom';
}
function syncNavLinks(from, to) {
  const qs = `?from=${from}&to=${to}`;
  document.querySelectorAll('#nav a').forEach((a) => {
    const base = a.getAttribute('data-nav');
    if (base) a.setAttribute('href', base + qs);
  });
  const brand = document.querySelector('a.brand');
  if (brand) brand.setAttribute('href', '/overview' + qs);
}
function resolveGlobalPeriod(q) {
  let from = q.get('from');
  let to = q.get('to');
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(new Date(d + 'T00:00:00').getTime());
  if (!(ok(from) && ok(to) && from <= to)) {
    const saved = loadSavedPeriod();
    if (saved) { from = saved.from; to = saved.to; }
    else { to = todayIso(); from = shiftIso(to, -29); }
  }
  return { from, to };
}

function parsePath() {
  let path = location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') path = '/overview';
  return { path, q: new URLSearchParams(location.search) };
}

async function renderRoute() {
  const seq = ++renderSeq;
  clearTimeout(procTimer);
  const { path, q } = parsePath();
  const main = document.getElementById('view');
  const changedPath = lastPath !== path;
  const prevPeriod = currentPeriod ? { ...currentPeriod } : null;
  const hadContent = !!main.querySelector('.page-head, .state-block, .empty-big, .observation-band');
  lastPath = path;
  const gp = resolveGlobalPeriod(q);
  if (q.get('from') !== gp.from || q.get('to') !== gp.to) {
    q.set('from', gp.from);
    q.set('to', gp.to);
    history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
  }
  currentPeriod = { from: gp.from, to: gp.to };
  savePeriodState(gp.from, gp.to, derivePreset(gp.from, gp.to));
  updateNav(path);
  syncNavLinks(gp.from, gp.to);
  syncPeriodUI(q);
  PR.clearStage(main);
  main.classList.remove('is-leaving');
  const periodChanged = !!prevPeriod && (prevPeriod.from !== gp.from || prevPeriod.to !== gp.to);
  const periodRefresh = !changedPath && hadContent && periodChanged;

  let stageStart = 0;
  if (changedPath) {
    window.scrollTo(0, 0);
    // The typographic stage is first shown immediately and kept for a short
    // minimum duration so the reveal has time to play; navigation itself is
    // never blocked and a newer route cancels this one.
    stageStart = performance.now();
    PR.showStage(main, path, { period: gp });
  } else if (hadContent) {
    if (periodRefresh) {
      // Do not replace the screen: keep the previous period labelled explicitly.
      PR.showPeriodRefresh(main, prevPeriod, gp);
    } else {
      PR.showUpdating(main, 'Обновляем представление');
    }
  } else {
    stageStart = performance.now();
    PR.showStage(main, path, { period: gp });
  }

  try {
    let html;
    if (path.startsWith('/workouts/')) {
      const id = decodeURIComponent(path.slice('/workouts/'.length));
      html = await P.workoutDetailPage({ q, id, navigate });
    } else {
      const name = path.slice(1).split('/')[0];
      const fn = P.pagesMap[name] || (name === 'overview' ? P.overviewPage : null);
      if (!fn) { navigate('/overview', true); return; }
      html = await fn({ q, navigate });
    }
    if (seq !== renderSeq) return;
    clearTimeout(procTimer);
    if (stageStart) {
      const remaining = stageMinMs() - (performance.now() - stageStart);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
        if (seq !== renderSeq) return;
      }
    }
    PR.handoff(main, html);
    syncPeriodUI(q);
    const firstVisit = !visitedPaths.has(path);
    visitedPaths.add(path);
    const revisit = !changedPath || !firstVisit || periodRefresh;
    M.choreograph(main, { revisit });
    M.ensureIndicator();
  } catch (err) {
    if (seq !== renderSeq) return;
    clearTimeout(procTimer);
    PR.clearStage(main);
    main.classList.remove('is-refreshing', 'is-leaving');
    main.removeAttribute('aria-busy');
    main.innerHTML = `${U.SectionHeader({ index: '!', title: 'Не удалось загрузить раздел', en: 'Error' })}
      <div class="state-block error" role="alert"><span class="state-title">Ошибка запроса</span><span>${escHtml(err.message || String(err))}${err.code ? ` (${escHtml(err.code)})` : ''}</span><button class="btn" id="retry-btn">Повторить</button><a class="btn" href="/settings">Настройки</a></div>`;
    M.ensureIndicator();
  }
}

function navigate(url, replace = false) {
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  renderRoute();
}

/* ---------- tooltip ---------- */
function setupTooltip() {
  const tip = document.createElement('div');
  tip.className = 'chart-tooltip';
  tip.setAttribute('role', 'status');
  document.body.appendChild(tip);
  document.addEventListener('pointermove', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!el) { tip.classList.remove('on'); return; }
    try {
      const data = JSON.parse(decodeURIComponent(el.getAttribute('data-tip')));
      tip.innerHTML = `<b>${escHtml(data.title || '')}</b>${(data.lines || []).length ? '<br>' + data.lines.map(escHtml).join('<br>') : ''}`;
      tip.classList.add('on');
      const r = tip.getBoundingClientRect();
      let x = e.clientX + 14, y = e.clientY + 14;
      if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
      if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - 14;
      tip.style.left = Math.max(4, x) + 'px';
      tip.style.top = Math.max(4, y) + 'px';
    } catch (err) {
      tip.classList.remove('on');
    }
  });
  document.addEventListener('pointerdown', () => tip.classList.remove('on'));
}

/* ---------- imports UI ---------- */
async function handleUpload(form) {
  const out = document.getElementById('upload-progress');
  const fd = new FormData(form);
  const file = fd.get('file');
  if (!file || !file.name) { out.textContent = 'Выберите файл export.zip'; return; }
  out.className = 'upload-progress is-busy';
  out.textContent = 'Загрузка файла…';
  const btn = form.querySelector('button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/imports', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const id = data.importId;
    if (data.duplicate) { out.className = 'upload-progress is-done'; out.textContent = `Этот архив уже импортирован (${id}).`; await refreshDatasetMeta(); renderRoute(); return; }
    out.className = 'upload-progress is-busy';
    out.textContent = `Импорт ${id} поставлен в очередь…`;
    const poll = setInterval(async () => {
      try {
        const it = await api(`/api/imports/${id}`);
        const p = it.progress || {};
        if (it.status === 'running' || it.status === 'queued') {
          out.textContent = `Импорт ${id}: ${it.status} · ${p.phase || ''} · записей ${Number(p.records || it.counts?.recordsTotal || 0).toLocaleString('ru-RU')}`;
        } else if (it.status === 'succeeded') {
          clearInterval(poll);
          out.className = 'upload-progress is-done';
          out.textContent = `Импорт завершён: ${Number(it.counts?.recordsTotal || 0).toLocaleString('ru-RU')} записей, тренировок ${it.counts?.workouts || 0}, ночей ${it.counts?.sleepNights || 0}.`;
          await refreshDatasetMeta();
          renderRoute();
        } else {
          clearInterval(poll);
          out.className = 'upload-progress is-error';
          out.textContent = `Импорт ${it.status}: ${it.error?.message || ''}`;
          if (btn) btn.disabled = false;
        }
      } catch (e) {
        clearInterval(poll);
        out.textContent = `Ошибка опроса статуса: ${e.message}`;
        if (btn) btn.disabled = false;
      }
    }, 1500);
  } catch (err) {
    out.className = 'upload-progress is-error';
    out.textContent = `Ошибка загрузки: ${err.message}`;
    if (btn) btn.disabled = false;
  }
}

function renderTimelineRelated() {
  const box = document.getElementById('tl-related');
  const dataEl = document.getElementById('timeline-data');
  if (!box || !dataEl || !tlSelectedTs) return;
  let events = [];
  try { events = JSON.parse(dataEl.textContent || '[]'); } catch (e) { events = []; }
  const center = new Date(tlSelectedTs).getTime();
  if (Number.isNaN(center)) return;
  const winMs = tlWindowDays * 86400000;
  const related = events
    .filter((e) => { const t = new Date(e.ts || '').getTime(); return !Number.isNaN(t) && Math.abs(t - center) <= winMs; })
    .sort((a, b) => (a.ts || '') < (b.ts || '') ? -1 : 1);
  const kindLabel = { workout: 'Тренировка', sleep: 'Сон', measurement: 'Измерение', episode: 'Эпизод' };
  const selected = events.find((e) => e.ts === tlSelectedTs);
  box.innerHTML = `<div class="panel-kicker">Окно ±${tlWindowDays === 1 ? '24 часа' : tlWindowDays + ' дн.'} · центр: ${escHtml((tlSelectedTs || '').replace('T', ' ').slice(0, 16))}${selected ? ' · ' + escHtml(selected.title) : ''}</div>
    <div class="tl-items">${related.map((e) => `<div class="tl-item ${e.ts === tlSelectedTs ? 'is-center' : ''}">
      <span class="mono muted" style="font-size:10px;min-width:110px">${escHtml((e.ts || '').replace('T', ' ').slice(0, 16))}</span>
      <span class="badge ${e.kind === 'episode' ? 'hatch' : ''}">${escHtml(kindLabel[e.kind] || e.kind)}</span>
      <span>${e.href ? `<a href="${e.href}">${escHtml(e.title)}</a>` : escHtml(e.title)}</span>
      <span class="muted">${escHtml(e.subtitle || '')}</span>
    </div>`).join('') || '<span class="air-note">В этом окне событий нет.</span>'}</div>
    <div class="panel-foot">Показана последовательность событий рядом с выбранным; она не доказывает причинно-следственную связь.</div>`;
}

/* ---------- global events ---------- */
function setupEvents() {
  document.addEventListener('click', (e) => {
    const sbToggle = e.target.closest('#sidebar-toggle');
    if (sbToggle) { toggleSidebar(); return; }
    const themeBtn = e.target.closest('#theme-toggle');
    if (themeBtn) { toggleTheme(); return; }
    const lagCell = e.target.closest('[data-lag-cell]');
    if (lagCell) {
      const dataEl = document.getElementById('lag-data');
      const box = document.getElementById('lag-detail');
      if (dataEl && box) {
        try {
          const lm = JSON.parse(dataEl.textContent || '{}');
          const idx = Number(lagCell.getAttribute('data-lag-cell'));
          const c = (lm.cells || [])[idx];
          if (c) {
            const ma = (lm.metrics || []).find((m) => m.key === c.a) || { label: c.a };
            const mb = (lm.metrics || []).find((m) => m.key === c.b) || { label: c.b };
            document.querySelectorAll('[data-lag-cell]').forEach((el) => el.classList.toggle('sel', el === lagCell));
            box.innerHTML = c.available ? `<div class="metric-inline"><span class="name">${escHtml(ma.label)} → ${escHtml(mb.label)}</span><span class="val mono">r ${c.r > 0 ? '+' : ''}${c.r}</span></div>
              <div class="metric-inline"><span class="name">Лучший лаг</span><span class="val mono">${c.lag} дн.</span></div>
              <div class="metric-inline"><span class="name">Размер выборки</span><span class="val mono">n = ${c.n} пар</span></div>
              <div class="air-note" style="margin-top:8px">A — значение в день t, B — значение через ${c.lag} дн. после A. ${c.r < 0 ? 'Отрицательная связь (штриховка).' : 'Положительная связь.'} Ассоциация не означает причинность; выбор лучшего лага повышает риск случайной находки.</div>` : `<span class="air-note">Для пары ${escHtml(ma.label)} → ${escHtml(mb.label)} недостаточно общих дней (нужно n ≥ 14).</span>`;
          }
        } catch (err) { /* noop */ }
      }
      return;
    }
    const conset = e.target.closest('[data-conset-edge]');
    if (conset) {
      const idx = conset.getAttribute('data-conset-edge');
      const target = document.getElementById(`conset-detail-${idx}`);
      const wasHidden = target ? target.hidden : true;
      document.querySelectorAll('.conset-detail').forEach((el) => { el.hidden = true; });
      if (target && wasHidden) { target.hidden = false; target.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      return;
    }
    const tlWin = e.target.closest('[data-tl-window]');
    if (tlWin) {
      tlWindowDays = Number(tlWin.getAttribute('data-tl-window')) || 1;
      document.querySelectorAll('[data-tl-window]').forEach((b) => b.classList.toggle('active', b === tlWin));
      renderTimelineRelated();
      return;
    }
    const tlEv = e.target.closest('[data-tl-ts]');
    if (tlEv && !e.target.closest('a')) {
      tlSelectedTs = tlEv.getAttribute('data-tl-ts');
      document.querySelectorAll('.tl-event').forEach((el) => el.classList.toggle('selected', el === tlEv));
      renderTimelineRelated();
      return;
    }
    const retry = e.target.closest('#retry-btn');
    if (retry) { renderRoute(); return; }
    const printBtn = e.target.closest('#print-report');
    if (printBtn) { window.print(); return; }
    const apply = e.target.closest('#apply-period');
    if (apply) {
      const f = document.getElementById('custom-from')?.value;
      const t = document.getElementById('custom-to')?.value;
      if (f && t && f <= t) setPeriod(f, t);
      return;
    }
    const saveView = e.target.closest('[data-lab-save]');
    if (saveView) {
      const form = document.getElementById('lab-form');
      if (form) {
        const fd = new FormData(form);
        const p = new URLSearchParams();
        for (const [k, v] of fd.entries()) if (k !== 'from' && k !== 'to' && v !== '') p.set(k, v);
        if (fd.get('from')) p.set('from', fd.get('from'));
        if (fd.get('to')) p.set('to', fd.get('to'));
        const href = `/lab?${p.toString()}`;
        const name = `${fd.get('a')} × ${fd.get('b')} · ${fd.get('norm')}${fd.get('ma') !== '0' ? ' · MA' + fd.get('ma') : ''}${fd.get('lag') !== '0' ? ' · lag' + fd.get('lag') : ''}`;
        try {
          const arr = JSON.parse(localStorage.getItem('salus_lab_views') || '[]').filter((v) => v.href !== href);
          arr.unshift({ name, href });
          localStorage.setItem('salus_lab_views', JSON.stringify(arr.slice(0, 12)));
        } catch (err) { /* noop */ }
        renderRoute();
      }
      return;
    }
    const activateBtn = e.target.closest('[data-activate]');
    if (activateBtn) {
      const id = activateBtn.getAttribute('data-activate');
      activateBtn.disabled = true;
      api(`/api/datasets/${encodeURIComponent(id)}/activate`, { method: 'POST' })
        .then(async () => { await refreshDatasetMeta(); renderRoute(); })
        .catch((err) => { activateBtn.textContent = 'Ошибка: ' + err.message; activateBtn.disabled = false; });
      return;
    }
    const row = e.target.closest('[data-href]');
    if (row && !e.target.closest('a,button')) {
      e.preventDefault();
      navigate(row.getAttribute('data-href'));
      return;
    }
    const a = e.target.closest('a');
    if (!a) return;
    const href = a.getAttribute('href');
    if (!href || !href.startsWith('/')) return;
    if (href.startsWith('/api/') || href.startsWith('/gallery') || href.startsWith('/static/')) return;
    if (a.hasAttribute('download') || a.target === '_blank') return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const u = new URL(href, location.origin);
    if (currentPeriod) {
      if (!u.searchParams.get('from') || !u.searchParams.get('to')) {
        u.searchParams.set('from', currentPeriod.from);
        u.searchParams.set('to', currentPeriod.to);
      }
    }
    navigate(u.pathname + (u.search ? '?' + u.searchParams.toString() : ''));
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'file-input') {
      const f = e.target.files && e.target.files[0];
      const nameEl = document.getElementById('file-name');
      const zone = document.getElementById('drop-zone');
      const out = document.getElementById('upload-progress');
      if (f) {
        const mb = (f.size / 1048576).toFixed(1).replace('.', ',');
        if (nameEl) nameEl.textContent = `${f.name} · ${mb} МБ`;
        zone?.classList.add('has-file');
        if (out) { out.className = 'upload-progress'; out.textContent = 'Файл выбран. Нажмите «Загрузить и импортировать».'; }
      } else {
        if (nameEl) nameEl.textContent = 'Выберите export.zip или перетащите файл сюда';
        zone?.classList.remove('has-file');
      }
      return;
    }
    if (e.target.id === 'period-preset') applyPreset(e.target.value);
    if (e.target.id === 'compare-select') {
      try { localStorage.setItem(COMPARE_KEY, e.target.value); } catch (err) { /* noop */ }
      document.documentElement.dataset.compare = e.target.value;
      savePeriodState(currentPeriod?.from, currentPeriod?.to, 'custom');
      renderRoute();
    }
    if (e.target.id === 'custom-from' || e.target.id === 'custom-to') {
      const f = document.getElementById('custom-from')?.value;
      const t = document.getElementById('custom-to')?.value;
      if (f && t && f <= t) setPeriod(f, t);
    }
    if (e.target.id === 'night-select') {
      const p = new URLSearchParams(location.search);
      p.set('night', e.target.value);
      navigate(`${location.pathname}?${p.toString()}`);
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'settings-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const hr = fd.get('hrMax');
      const st = fd.get('sleepTargetMin');
      const status = document.getElementById('settings-status');
      try {
        await api('/api/settings', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hrMax: hr === '' ? null : Number(hr), sleepTargetMin: st === '' ? null : Number(st) }),
        });
        if (status) status.textContent = 'Сохранено. Пульсовые зоны и цель сна обновлены.';
        renderRoute();
      } catch (err) {
        if (status) status.textContent = `Ошибка: ${err.message}`;
      }
      return;
    }
    if (e.target.id === 'upload-form') {
      e.preventDefault();
      handleUpload(e.target);
      return;
    }
    if (e.target.id === 'tl-note-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const d = fd.get('date') || '';
      const text = String(fd.get('text') || '').trim();
      if (!d || !text) return;
      try {
        const notes = JSON.parse(localStorage.getItem('salus_notes') || '{}');
        notes[d] = text;
        localStorage.setItem('salus_notes', JSON.stringify(notes));
      } catch (err) { /* noop */ }
      e.target.reset();
      renderRoute();
      return;
    }
    if (e.target.id === 'lab-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const p = new URLSearchParams();
      for (const [k, v] of fd.entries()) if (v !== '') p.set(k, v);
      navigate(`${location.pathname}?${p.toString()}`);
      return;
    }
  });

  document.addEventListener('dragover', (e) => { const z = e.target.closest && e.target.closest('#drop-zone'); if (z) { e.preventDefault(); z.classList.add('dragover'); } });
  document.addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('#drop-zone'); if (z) z.classList.remove('dragover'); });
  document.addEventListener('drop', (e) => {
    const z = e.target.closest && e.target.closest('#drop-zone');
    if (!z) return;
    e.preventDefault();
    z.classList.remove('dragover');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    const inp = document.getElementById('file-input');
    if (f && inp) {
      try { const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); } catch (err) { /* noop */ }
    }
  });

  window.addEventListener('popstate', () => renderRoute());
}

async function boot() {
  let theme = 'dark';
  try { theme = localStorage.getItem('salus_theme') || 'dark'; } catch (e) { /* noop */ }
  M.initMotion();
  applyTheme(theme, { animate: false });
  setSidebar(document.documentElement.dataset.sidebar === 'collapsed');
  buildNav();
  setupSidebarKeyboard();
  setupTooltip();
  setupEvents();
  await refreshDatasetMeta();
  await renderRoute();
}

boot();
