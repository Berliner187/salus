/* SALUS — Typographic Processing Sequence v1.0
   Fixed typographic identity per section; no spinners, no fake progress. */

export const TYPOGRAPHY = {
  overview: { num: '01', latin: 'Corpus humanum', pattern: 'A', ru: 'Обзор' },
  cardiovascular: { num: '02', latin: 'Pulsus vitae', pattern: 'A', ru: 'Сердце' },
  sleep: { num: '03', latin: 'Somnus', pattern: 'A', ru: 'Сон' },
  recovery: { num: '04', latin: 'Restitutio', pattern: 'A', ru: 'Восстановление' },
  activity: { num: '05', latin: 'Motus', pattern: 'B', ru: 'Активность' },
  workouts: { num: '06', latin: 'Exercitatio', pattern: 'B', ru: 'Тренировки' },
  respiratory: { num: '07', latin: 'Respiratio', pattern: 'A', ru: 'Дыхание' },
  body: { num: '08', latin: 'Corpus', pattern: 'A', ru: 'Тело' },
  mobility: { num: '09', latin: 'Mobilitas', pattern: 'B', ru: 'Мобильность' },
  environment: { num: '10', latin: 'Circumstantia', pattern: 'B', ru: 'Окружающая среда' },
  trends: { num: '11', latin: 'Tempus', pattern: 'C', ru: 'Тренды' },
  correlations: { num: '12', latin: 'Nexus', pattern: 'C', ru: 'Связи' },
  timeline: { num: '13', latin: 'Historia corporis', pattern: 'C', ru: 'Хронология' },
  reports: { num: '14', latin: 'Compendium', pattern: 'C', ru: 'Отчёты' },
  lab: { num: '15', latin: 'Ex signis scientia', pattern: 'D', ru: 'Лаборатория' },
  settings: { num: '16', latin: 'Systema', pattern: 'D', ru: 'Настройки' },
  workout: { num: '06', latin: 'Exercitatio', pattern: 'B', ru: 'Тренировка' },
  day: { num: '01', latin: 'Dies', pattern: 'C', ru: 'Отчёт дня' },
};

export function sectionKey(path) {
  if (!path) return 'overview';
  if (path.startsWith('/workouts/')) return 'workout';
  const key = path.replace(/^\/+/, '').split('/')[0];
  return TYPOGRAPHY[key] ? key : 'overview';
}

export function getTypography(path) {
  return TYPOGRAPHY[sectionKey(path)] || TYPOGRAPHY.overview;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const pad2 = (n) => String(n).padStart(2, '0');

export function periodText(p) {
  if (!p || !p.from || !p.to) return '—';
  const f = p.from.split('-'), t = p.to.split('-');
  return `${f[2]}.${f[1]}.${f[0].slice(2)} — ${t[2]}.${t[1]}.${t[0].slice(2)}`;
}

function titleLines(latin, cls = '') {
  const words = String(latin).toUpperCase().split(/\s+/).filter(Boolean);
  return `<h1 class="proc-title ${cls}" aria-label="${esc(latin)}">${words.map((w, i) => `<span class="proc-line"><span style="--li:${i}">${esc(w)}</span></span>`).join('')}</h1>`;
}

function gridHtml() {
  const vlines = Array.from({ length: 12 }, (_, i) => `<i class="proc-grid-vline" style="left:${((i / 12) * 100).toFixed(4)}%;--gi:${i}"></i>`).join('');
  const xLabels = [0, 3, 6, 9, 12].map((n) => `<span style="left:${((n / 12) * 100).toFixed(2)}%">${pad2(n)}</span>`).join('');
  const yLabels = [0, 25, 50, 75, 100].map((n, i) => `<span class="y" style="top:${n}%">${pad2(i * 25)}</span>`).join('');
  return `<div class="proc-grid" aria-hidden="true">${vlines}</div><div class="proc-grid-axis" aria-hidden="true">${xLabels}${yLabels}</div>`;
}

export function stageHtml(path, { period = null } = {}) {
  const info = getTypography(path);
  const num = info.num;
  const metaRows = [
    ['Операция', 'Обрабатываем данные'],
    ['Раздел', info.ru],
    ['Период', periodText(period)],
    ['Режим', 'SALUS / PROCESSING'],
  ];
  let main = '';
  if (info.pattern === 'A') {
    main = `${titleLines(info.latin)}<div class="proc-caption">${esc(info.ru)} · наблюдение и расчёт</div>`;
  } else if (info.pattern === 'B') {
    main = `${titleLines(info.latin)}<div class="proc-scanner" aria-hidden="true"></div><div class="proc-scan-meta" aria-hidden="true">Scanning selected period<br>${esc(periodText(period))}</div>`;
  } else if (info.pattern === 'C') {
    main = `<div class="proc-archive-num" aria-hidden="true">${esc(num)}</div>
      <div class="proc-archive-side">
        ${titleLines(info.latin)}
        <div class="proc-meta">${metaRows.map(([k, v], i) => `<div style="--mi:${i}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      </div>`;
  } else {
    main = `<div class="proc-assemble">${titleLines(info.latin, 'proc-assemble-title')}<div class="proc-assemble-meta">${esc(info.ru)} · загрузка раздела</div></div>`;
  }
  const aria = info.pattern === 'A' ? `сайт:${info.latin}` : info.latin;
  return `<div class="processing-stage" data-pattern="${info.pattern}" data-section="${esc(sectionKey(path))}" role="status" aria-live="polite" aria-label="Обрабатываем данные — ${esc(info.ru)}">
    <div class="proc-top"><span class="proc-index">${esc(num)} / ${esc(info.ru.toUpperCase())}</span><span class="proc-coord">SALUS · HUMAN HEALTH INTELLIGENCE</span></div>
    ${gridHtml()}
    <div class="proc-main">${main}</div>
    <div class="proc-foot">
      <span class="proc-op"><span class="proc-indicator" aria-hidden="true"><i></i></span>Обрабатываем данные</span>
      <span class="proc-brand">SALUS / PROCESSING · ${esc(num)}</span>
    </div>
  </div>`;
}

/* Insert the stage into the workspace (shell, sidebar and header stay interactive). */
export function showStage(main, path, { period = null } = {}) {
  clearStage(main);
  main.innerHTML = stageHtml(path, { period });
  main.setAttribute('aria-busy', 'true');
  return main.querySelector('.processing-stage');
}

export function hasStage(main) {
  return !!main.querySelector('.processing-stage:not(.proc-out)');
}

/* Give way to the ready content immediately; stage exits as a short overlay. */
export function handoff(main, html) {
  const stage = main.querySelector('.processing-stage:not(.proc-out)');
  let clone = null;
  if (stage) {
    const rect = stage.getBoundingClientRect();
    clone = stage.cloneNode(true);
    clone.classList.add('proc-out');
    clone.setAttribute('aria-hidden', 'true');
    clone.removeAttribute('role');
    clone.style.height = `${Math.max(240, Math.round(rect.height))}px`;
    clone.querySelectorAll('.proc-title .proc-line > span, .proc-assemble .proc-line > span').forEach((el) => {
      el.style.transform = 'none';
      el.style.opacity = '1';
    });
  }
  main.innerHTML = html;
  main.classList.remove('is-refreshing', 'is-leaving');
  main.removeAttribute('aria-busy');
  if (clone) {
    main.appendChild(clone);
    setTimeout(() => { try { clone.remove(); } catch (e) { /* noop */ } }, 210);
  }
  return !!stage;
}

export function clearStage(main) {
  if (!main) return;
  main.querySelectorAll('.processing-stage, .refresh-banner').forEach((el) => el.remove());
}

/* Period update: previous content stays visible with an explicit typographic note. */
export function refreshBannerHtml(prevPeriod, nextPeriod) {
  const oldText = prevPeriod ? periodText(prevPeriod) : 'предыдущий период';
  return `<div class="refresh-banner" role="status" aria-live="polite" aria-label="Обновление периода. На экране данные за ${esc(oldText)}. Запрошен период ${esc(periodText(nextPeriod))}">
    <span class="rb-label">Обновление периода</span>
    <span class="rb-new">запрошен ${esc(periodText(nextPeriod))}</span>
    <span class="rb-line" aria-hidden="true"></span>
    <span class="rb-old">на экране данные за ${esc(oldText)}</span>
  </div>`;
}

export function showPeriodRefresh(main, prevPeriod, nextPeriod) {
  main.querySelectorAll('.refresh-banner').forEach((el) => el.remove());
  main.insertAdjacentHTML('afterbegin', refreshBannerHtml(prevPeriod, nextPeriod));
  main.classList.add('is-refreshing');
  main.setAttribute('aria-busy', 'true');
  return main.querySelector('.refresh-banner');
}

export function showUpdating(main, text = 'Обновляем данные') {
  main.querySelectorAll('.refresh-banner').forEach((el) => el.remove());
  main.insertAdjacentHTML('afterbegin', `<div class="refresh-banner" role="status" aria-live="polite">
    <span class="rb-label">${esc(text)}</span>
    <span class="rb-line" aria-hidden="true"></span>
    <span class="rb-old">на экране предыдущий результат</span>
  </div>`);
  main.classList.add('is-refreshing');
  main.setAttribute('aria-busy', 'true');
}

export function clearPeriodRefresh(main) {
  if (!main) return;
  main.querySelectorAll('.refresh-banner').forEach((el) => el.remove());
  main.classList.remove('is-refreshing');
}
