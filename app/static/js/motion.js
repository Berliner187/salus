/* SALUS kinetic interface layer — vanilla JS + CSS + Web Animations API.
   No external animation library. All data motion is derived from existing
   chart markup; numbers never change card width (tabular-nums + min-width). */

const DUR = { instant: 100, micro: 150, fast: 220, normal: 320, complex: 520, cinematic: 820 };
const EASE = {
  out: 'cubic-bezier(0.16, 1, 0.3, 1)',
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
  emph: 'cubic-bezier(0.22, 1, 0.36, 1)',
};
export const SPRINGS = {
  snappy: { stiffness: 450, damping: 30, mass: 0.8 },
  balanced: { stiffness: 260, damping: 26, mass: 1 },
  soft: { stiffness: 160, damping: 22, mass: 1 },
};
const MODES = ['full', 'reduced', 'off'];
const STORAGE_KEY = 'salus_motion';

let mode = 'full';
let activeAnims = new Set();
let numberState = new Map();
let revealObserver = null;
let observerRoot = null;
let pinnedBucket = null;
let hoverBucket = null;
let syncRaf = 0;
let globalBound = false;
let initialized = false;
let modelSprings = {};

function prefersReduced() {
  try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
}

/* Spring physics sampled into a CSS linear() easing when supported. */
function simulateSpring({ stiffness, damping, mass }) {
  const pts = [];
  let x = 0, v = 0;
  const dt = 1 / 240;
  const steps = 200; // ~0.83 s
  for (let i = 0; i <= steps; i++) {
    if (i % 8 === 0) pts.push(Math.min(1.05, Math.max(-0.05, x)));
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
  }
  pts.push(1);
  return pts;
}

function installSpringVars() {
  const supportsLinear = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)');
  if (!supportsLinear) return;
  for (const [name, params] of Object.entries(SPRINGS)) {
    const pts = simulateSpring(params);
    const easing = `linear(${pts.map((p) => p.toFixed(3)).join(', ')})`;
    modelSprings[name] = easing;
    document.documentElement.style.setProperty(`--spring-${name}`, easing);
  }
}

export function getMode() { return mode; }
export function setMode(next, persist = true) {
  if (!MODES.includes(next)) next = 'full';
  mode = next;
  document.documentElement.dataset.motion = mode;
  if (persist) { try { localStorage.setItem(STORAGE_KEY, mode); } catch (e) { /* noop */ } }
  updateMotionButtons();
  if (mode !== 'full') revealAll();
}
function updateMotionButtons() {
  document.querySelectorAll('[data-motion-set]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-motion-set') === mode));
}

function dur(name) {
  const base = DUR[name] ?? DUR.normal;
  if (mode === 'off') return 0;
  if (mode === 'reduced') return Math.max(40, Math.round(base * 0.45));
  return base;
}
function canAnimate() { return mode !== 'off' && typeof Element !== 'undefined' && Element.prototype.animate; }
function register(anim) {
  if (!anim) return anim;
  activeAnims.add(anim);
  const drop = () => activeAnims.delete(anim);
  try { anim.finished.then(drop).catch(drop); } catch (e) { drop(); }
  return anim;
}
export function cancelAnimations() {
  for (const a of activeAnims) { try { a.cancel(); } catch (e) { /* noop */ } }
  activeAnims.clear();
  if (revealObserver) { try { revealObserver.disconnect(); } catch (e) { /* noop */ } revealObserver = null; }
}

export function initMotion() {
  if (initialized) return;
  initialized = true;
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) { /* noop */ }
  mode = MODES.includes(saved) ? saved : (prefersReduced() ? 'reduced' : 'full');
  document.documentElement.dataset.motion = mode;
  installSpringVars();
  bindGlobal();
}

/* ---------------- number transitions ---------------- */
function parseNumeric(text) {
  const t = String(text ?? '').trim();
  const m = t.match(/^([−-]?)(\d[\d\s\u00a0\u202f]*)(?:[.,](\d+))?$/);
  if (!m) return null;
  const sign = m[1] ? -1 : 1;
  const intPart = m[2].replace(/[\s\u00a0\u202f]/g, '');
  const dec = m[3] || '';
  const num = sign * Number(intPart + (dec ? '.' + dec : ''));
  if (!Number.isFinite(num)) return null;
  return { num, decimals: dec.length, signed: !!m[1] };
}
function formatLike(value, parsed) {
  const abs = Math.abs(value);
  let [ip, dp] = abs.toFixed(parsed.decimals).split('.');
  ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const s = parsed.decimals ? `${ip},${dp}` : ip;
  return `${value < 0 ? '−' : ''}${s}`;
}

const NUMBER_SELECTORS = [
  '.observation-index .num',
  '.obs-tile-value .v',
  '.domain-card-value .v',
  '.metric-value',
  '.recovery-score .v',
  '.derived-value',
  '.head-stat .v',
].join(',');

function simpleCount(el, from, to, parsed, targetText) {
  const width = el.getBoundingClientRect().width;
  if (width > 0) el.style.minWidth = `${Math.ceil(width)}px`;
  el.classList.add('num-anim');
  const duration = mode === 'reduced' ? 120 : 520;
  const start = performance.now();
  const tick = (now) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = from + (to - from) * eased;
    el.textContent = formatLike(val, parsed);
    if (t < 1) requestAnimationFrame(tick);
    else {
      el.textContent = targetText;
      el.style.minWidth = '';
      el.classList.remove('num-anim');
    }
  };
  requestAnimationFrame(tick);
}

function odometer(el, from, to, targetText) {
  const roundedTo = Math.round(to);
  const roundedFrom = Math.max(0, Math.round(from));
  if (roundedTo < 0 || String(roundedTo).length > 5 || parsedHasDecimal(el, targetText)) {
    simpleCount(el, from, to, parseNumeric(targetText), targetText);
    return;
  }
  const toStr = String(roundedTo);
  const fromStr = String(roundedFrom).padStart(toStr.length, '0').slice(-toStr.length);
  const width = el.getBoundingClientRect().width;
  if (width > 0) el.style.minWidth = `${Math.ceil(width)}px`;
  el.setAttribute('aria-label', targetText);
  const chars = [...toStr];
  el.innerHTML = chars.map((ch, i) => {
    if (!/\d/.test(ch)) return `<span class="od-char" aria-hidden="true">${ch}</span>`;
    const fd = Number(fromStr[i] ?? 0);
    const strip = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<span>${d}</span>`).join('');
    return `<span class="od-digit" aria-hidden="true"><span class="od-strip" style="transform:translateY(-${fd * 0.9}em)">${strip}</span></span>`;
  }).join('');
  el.classList.add('odometer');
  const finish = () => {
    if (!el.isConnected) return;
    el.textContent = targetText;
    el.style.minWidth = '';
    el.classList.remove('odometer');
  };
  requestAnimationFrame(() => {
    el.querySelectorAll('.od-strip').forEach((strip, idx) => {
      const ch = chars[idx];
      if (!/\d/.test(ch || '')) return;
      strip.style.transform = `translateY(-${Number(ch) * 0.9}em)`;
    });
  });
  const wait = (mode === 'reduced' ? 160 : 560);
  setTimeout(finish, wait);
}
function parsedHasDecimal(el, targetText) { return /[.,]/.test(targetText); }

export function animateNumbers(root) {
  const nodes = [...root.querySelectorAll(NUMBER_SELECTORS)];
  const pathKey = location.pathname;
  nodes.forEach((el, idx) => {
    if (el.closest('[data-no-count]')) return;
    const targetText = (el.textContent || '').trim();
    const parsed = parseNumeric(targetText);
    if (!parsed || targetText.length > 14) return;
    const key = `${pathKey}|${idx}`;
    const prev = numberState.get(key);
    numberState.set(key, parsed.num);
    const isBig = !!el.closest('.observation-index');
    const from = prev == null ? 0 : prev;
    if (!canAnimate() || mode === 'off' || Math.abs(from - parsed.num) < 1e-9) {
      el.textContent = targetText;
      return;
    }
    if (isBig && parsed.decimals === 0 && !parsed.signed) odometer(el, from, parsed.num, targetText);
    else simpleCount(el, from, parsed.num, parsed, targetText);
  });
}

/* ---------------- chart motion ---------------- */
const BAR_SELECTORS = '.data-bar, .wf-bar, .waterfall-bar';

export function animateCharts(root) {
  const svgs = [...root.querySelectorAll('svg.chart')];
  if (!canAnimate() || mode === 'off') return;
  let lineBudget = 14;
  let barBudget = 80;
  svgs.slice(0, 24).forEach((svg, si) => {
    const delay = si * (mode === 'reduced' ? 0 : 24);
    // Container fade keeps large heatmaps cheap.
    register(svg.animate(
      [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: dur('complex'), delay, easing: EASE.emph, fill: 'both' }
    ));
    // Line draw-in (first primary path per chart, secondary shortly after).
    const paths = [...svg.querySelectorAll('path.data-line')].filter((p) => p.getAttribute('d'));
    paths.forEach((p, pi) => {
      if (lineBudget <= 0) return;
      lineBudget -= 1;
      let len = 0;
      try { len = p.getTotalLength(); } catch (e) { len = 0; }
      if (!len || len > 12000) return;
      const anim = register(p.animate(
        [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }],
        { duration: dur('cinematic'), delay: delay + pi * 80, easing: EASE.out, fill: 'both' }
      ));
      anim.finished.then(() => { try { anim.cancel(); p.style.strokeDasharray = ''; } catch (e) { /* noop */ } }).catch(() => {});
    });
    // Bars: short staggered grow from zero baseline.
    const bars = [...svg.querySelectorAll(BAR_SELECTORS)].slice(0, 48);
    if (bars.length) {
      bars.forEach((b, bi) => {
        if (barBudget <= 0) return;
        barBudget -= 1;
        register(b.animate(
          [{ transform: 'scaleY(0)', opacity: 0.35 }, { transform: 'scaleY(1)', opacity: 1 }],
          { duration: dur('complex'), delay: delay + Math.min(bi, 20) * 14, easing: EASE.emph, fill: 'both' }
        ));
      });
    } else {
      // Dots and radial/waterfall marks: subtle sequential reveal, capped.
      const dots = [...svg.querySelectorAll('.data-dot')].slice(0, 40);
      dots.forEach((d, di) => register(d.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: dur('normal'), delay: delay + di * 8, easing: EASE.out, fill: 'both' }
      )));
    }
  });
}

/* ---------------- scroll reveal ---------------- */
function revealAll() {
  document.querySelectorAll('[data-reveal]').forEach((el) => {
    el.classList.add('is-visible');
    el.style.removeProperty('--ri');
  });
}
export function setupReveal(root, { skip = false } = {}) {
  if (revealObserver) { try { revealObserver.disconnect(); } catch (e) { /* noop */ } revealObserver = null; }
  const blocks = [...root.querySelectorAll('.grid > div')].filter((el) => !el.closest('.observation-band'));
  if (!blocks.length) return;
  if (skip || mode !== 'full' || !('IntersectionObserver' in window)) { blocks.forEach((el) => el.classList.add('is-visible')); return; }
  blocks.forEach((el, i) => {
    if (el.classList.contains('is-visible')) return;
    el.setAttribute('data-reveal', '');
    el.style.setProperty('--ri', String(i % 4));
  });
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver && revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
  blocks.forEach((el) => { if (!el.classList.contains('is-visible')) revealObserver.observe(el); });
}

/* ---------------- page choreography ---------------- */
export function choreograph(main, { revisit = false } = {}) {
  cancelAnimations();
  main.classList.remove('page-enter', 'no-choreography');
  if (mode !== 'off') {
    void main.offsetWidth;
    main.classList.add('page-enter');
    if (revisit || mode === 'reduced') main.classList.add('no-choreography');
    [...main.children].forEach((child, i) => child.style.setProperty('--i', String(Math.min(i, 8))));
  }
  animateNumbers(main);
  animateCharts(main);
  setupReveal(main, { skip: revisit });
  updateMotionButtons();
  ensureIndicator();
}

/* ---------------- active sidebar indicator ---------------- */
let indicatorTimer = 0;
export function moveIndicator(link, instant = false) {
  const nav = document.getElementById('nav');
  const ind = document.getElementById('side-indicator');
  if (!nav || !ind || !link) { if (ind) ind.classList.remove('is-ready'); return; }
  const navRect = nav.getBoundingClientRect();
  const r = link.getBoundingClientRect();
  const top = r.top - navRect.top + nav.scrollTop;
  if (instant) { ind.classList.add('no-motion'); }
  ind.style.transform = `translateY(${Math.round(top)}px)`;
  ind.style.height = `${Math.round(r.height)}px`;
  ind.classList.add('is-ready');
  if (instant) requestAnimationFrame(() => ind.classList.remove('no-motion'));
}
export function ensureIndicator() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  clearTimeout(indicatorTimer);
  indicatorTimer = setTimeout(() => {
    const active = nav.querySelector('a[data-nav].active');
    moveIndicator(active, true);
  }, 30);
}
export function repositionIndicator() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const active = nav.querySelector('a[data-nav].active');
  moveIndicator(active, true);
}

/* ---------------- theme transition ---------------- */
export function transitionTheme(apply) {
  if (typeof document.startViewTransition === 'function' && mode === 'full' && !prefersReduced()) {
    try { document.startViewTransition(apply); return; } catch (e) { /* fallback */ }
  }
  apply();
}

/* ---------------- cross-domain sync highlight ---------------- */
function applySyncHighlight(bucket) {
  document.querySelectorAll('.chart .hit.is-synced').forEach((el) => el.classList.remove('is-synced'));
  if (!bucket) return;
  document.querySelectorAll('.chart .hit[data-bucket]').forEach((el) => {
    if (el.getAttribute('data-bucket') === bucket) el.classList.add('is-synced');
  });
}
function scheduleSync() {
  if (syncRaf) return;
  syncRaf = requestAnimationFrame(() => { syncRaf = 0; applySyncHighlight(pinnedBucket || hoverBucket); });
}
function bindGlobal() {
  if (globalBound) return;
  globalBound = true;
  document.addEventListener('pointermove', (e) => {
    const hit = e.target && e.target.closest ? e.target.closest('.chart .hit[data-bucket]') : null;
    if (!hit) { if (hoverBucket) { hoverBucket = null; scheduleSync(); } return; }
    const b = hit.getAttribute('data-bucket');
    if (b !== hoverBucket) { hoverBucket = b; scheduleSync(); }
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (hoverBucket && !pinnedBucket) { hoverBucket = null; scheduleSync(); } }, true);
  document.addEventListener('click', (e) => {
    const motionBtn = e.target.closest && e.target.closest('[data-motion-set]');
    if (motionBtn) { setMode(motionBtn.getAttribute('data-motion-set')); return; }
    const hit = e.target.closest && e.target.closest('.chart .hit[data-bucket]');
    if (hit) {
      const b = hit.getAttribute('data-bucket');
      pinnedBucket = pinnedBucket === b ? null : b;
      hoverBucket = b;
      scheduleSync();
      window.dispatchEvent(new CustomEvent('salus:select-date', { detail: { bucket: pinnedBucket } }));
    }
  });
  window.addEventListener('resize', () => { clearTimeout(indicatorTimer); indicatorTimer = setTimeout(repositionIndicator, 80); });
}

export const MOTION_TOKENS = { durations: DUR, easing: EASE, springs: SPRINGS, stagger: 36 };
