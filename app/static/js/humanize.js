/* Human-readable analytics layer.
   Converts engine statistics into plain Russian and explicitly separates:
   direction of change, position within the personal range, possible
   physiological interpretation, and confidence of the observation.
   A statistical deviation is never presented as a medical assessment. */

export const nf = (v, nd = 1) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('ru-RU', { minimumFractionDigits: nd, maximumFractionDigits: nd });
};

export const signed = (v, nd = 1) => (v == null || Number.isNaN(Number(v)) ? '—' : `${Number(v) > 0 ? '+' : Number(v) < 0 ? '−' : ''}${nf(Math.abs(Number(v)), nd)}`);

export function humanDuration(min) {
  if (min == null || Number.isNaN(Number(min))) return '—';
  const t = Math.round(Number(min));
  const h = Math.floor(Math.abs(t) / 60);
  const m = Math.abs(t) % 60;
  return `${t < 0 ? '−' : ''}${h} ч ${String(m).padStart(2, '0')} мин`;
}

export function clock(min) {
  if (min == null || Number.isNaN(Number(min))) return '—';
  let m = Math.round(Number(min)) % 1440;
  if (m < 0) m += 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/* 1. Direction relative to the personal baseline */
export function zPhrase(z) {
  if (z == null) return 'пока недостаточно измерений для сравнения';
  if (z <= -1) return 'заметно ниже привычного уровня';
  if (z <= -0.4) return 'ниже привычного уровня';
  if (z >= 1) return 'заметно выше привычного уровня';
  if (z >= 0.4) return 'выше привычного уровня';
  return 'в пределах привычного уровня';
}

export function zShort(z) {
  if (z == null) return 'нет базы';
  if (z <= -1) return 'заметно ниже';
  if (z <= -0.4) return 'ниже';
  if (z >= 1) return 'заметно выше';
  if (z >= 0.4) return 'выше';
  return 'как обычно';
}

export function directionWord(dir) {
  return { up: 'выше обычного', down: 'ниже обычного', stable: 'в пределах обычного', unknown: 'недостаточно данных' }[dir] || 'нет оценки';
}

export function dirGlyph(dir) {
  return dir === 'up' ? '▲' : dir === 'down' ? '▼' : dir === 'stable' ? '–' : '·';
}

/* 2. Position inside the personal range [low, high] (median ± 1.4826·MAD) */
export function rangePhrase(value, baseline, opts = {}) {
  if (value == null || !baseline || baseline.low == null || baseline.high == null) return 'персональный диапазон ещё формируется';
  const nd = opts.nd ?? 1;
  const unit = opts.unit ? ` ${opts.unit}` : '';
  const band = `${nf(baseline.low, nd)}–${nf(baseline.high, nd)}${unit}`;
  const span = baseline.high - baseline.low;
  const tol = span * 0.08;
  if (value < baseline.low - tol) return `ниже вашего обычного диапазона (${band})`;
  if (value > baseline.high + tol) return `выше вашего обычного диапазона (${band})`;
  return `внутри вашего обычного диапазона (${band})`;
}

export function rangePosition(value, baseline) {
  if (value == null || !baseline || baseline.low == null || baseline.high == null) return null;
  const span = Math.max(baseline.high - baseline.low, 1e-9);
  return (value - baseline.low) / span;
}

/* 3. Variability and trends */
export function cvPhrase(cv) {
  if (cv == null) return 'недостаточно измерений для оценки разброса';
  return `относительный разброс измерений составляет ${nf(cv, 1)}%.`;
}

export function slopePhrase(slope, unit, days = 30, rising = 'растёт', falling = 'снижается') {
  if (slope == null) return 'для оценки тренда пока недостаточно данных';
  const abs = Math.abs(slope);
  if (abs < 0.01) return `показатель стабилен (±${nf(abs, 2)} ${unit} / ${days} дн.)`;
  return `показатель постепенно ${slope > 0 ? rising : falling} (${signed(slope, 2)} ${unit} / ${days} дн.)`;
}

export function deltaPhrase(pct, { invert = false } = {}) {
  if (pct == null) return 'нет сравнения с предыдущим периодом';
  const dir = pct > 0 ? 'вырос' : pct < 0 ? 'снизился' : 'не изменился';
  return `${dir} на ${nf(Math.abs(pct), 1)}% к предыдущему периоду`;
}

/* 4. Confidence of the observation */
export function sampleConfidence({ n = null, need = null, days = null, totalDays = null, unit = 'значений' } = {}) {
  if (n == null) return { level: 'недостаточно', text: 'Недостаточно измерений для оценки достоверности.' };
  if (need != null && n < need) {
    return { level: 'низкая', text: `Низкая достоверность: ${n} ${unit}, для устойчивой оценки нужно ≥ ${need}.` };
  }
  if (days != null && totalDays != null) {
    const cov = totalDays ? Math.round((days / totalDays) * 100) : null;
    const level = cov != null && cov >= 70 ? 'достаточная' : cov != null && cov >= 40 ? 'умеренная' : 'низкая';
    return { level, text: `${level === 'достаточная' ? 'Достаточная' : level === 'умеренная' ? 'Умеренная' : 'Низкая'} достоверность: данные в ${days} из ${totalDays} дн.${cov != null ? ` (${cov}%)` : ''}${n != null ? `, n = ${n}` : ''}.` };
  }
  return { level: n >= 14 ? 'достаточная' : n >= 8 ? 'умеренная' : 'низкая', text: `${n >= 14 ? 'Достаточная' : n >= 8 ? 'Умеренная' : 'Низкая'} достоверность: n = ${n}.` };
}

export function baselineConfidence(baseline, unit = '') {
  if (!baseline) return { level: 'нет базы', text: 'Персональный диапазон ещё не сформирован: пока недостаточно измерений для сравнения.' };
  const n = baseline.n;
  if (n == null) return { level: 'нет базы', text: 'Персональный диапазон ещё не сформирован.' };
  const level = n >= 20 ? 'высокая' : n >= 12 ? 'средняя' : 'низкая';
  const label = level === 'высокая' ? 'Высокая' : level === 'средняя' ? 'Средняя' : 'Низкая';
  return { level, text: `${label} опора на базу: ${n} ${unit || 'значений'} за 28 дн. до окна.` };
}

/* Confidence wording for hypothesis levels */
export const LEVEL_HUMAN = {
  insufficient: 'пока недостаточно измерений для сравнения',
  none: 'признаки не выявлены',
  preliminary: 'предварительное наблюдение',
  sustained: 'устойчивое наблюдение',
  repeated: 'повторяющаяся историческая закономерность',
};

export function levelExplanation(h) {
  if (!h) return '';
  const supports = h.support?.length || 0;
  const contradicts = h.contradict?.length || 0;
  const persist = h.persistenceDays || 0;
  return `Уровень «${LEVEL_HUMAN[h.level] || h.levelLabel}»: подтверждающих сигналов ${supports}, противоречащих ${contradicts}, отклонение сохраняется ${persist} дн.`;
}

export function evidenceRowsText(h) {
  if (!h) return [];
  return (h.support || []).slice(0, 4).map((r) => `${r.label}: ${zShort(r.z)} (z ${signed(r.z, 2)})`);
}

/* Plain-language domain text with an explicit caution */
export const CAUTION_STAT = 'Статистическое отклонение — не диагноз и не медицинская оценка.';
export const CAUTION_CAUSE = 'Совпадение во времени не доказывает причинно-следственную связь.';
