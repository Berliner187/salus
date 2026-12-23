# Spec — analytics-api: REST API для данных здоровья

Владеет: именем возможности `analytics-api`. Ссылки: `API-S*`.

## R1. Общие правила
- `API-S1`. Ответ: JSON UTF-8; все timestamps — ISO 8601 с смещением `TZ` (дефолт `Europe/Moscow`); запросы с `from`/`to` (`YYYY-MM-DD`, `from ≤ to`), TZ-совместимые с сервисом.
- `API-S2` (инвалидный диапазон). `from > to`, невалидная дата, изящный формат → `400 {error:{code:"invalid_range",message}}`; данные не меняются.
- `API-S3` (пустые данные). Импорта нет или в указанном диапазоне нет записей → `200` с пустыми данными и `{dataset:null}` или `{counts, series:[]}`, без `404/500`.

## R2. Состояние набора
- `API-S4`. `GET /api/health` → `200 {status:"ok", uptimeSec}` (линукс-здоровье контейнера, без данных).
- `API-S5`. `GET /api/dataset` → `200 {importId, generation, importedAt, period:{from,to}, counts:{records, workouts, activitySummaries, routes}}`; если импорта нет — `200 {dataset:null}`.

## R3. Каталог метрик
- `API-S6`. `GET /api/types?from=&to=` → список известных типов с отчётом: `{type, title, unit, category:"cumulative|discrete|sleep|workout|body|activity", count, from, to}`; повторный вызов не делает запрос к сети/внешним сервисам.

## R4. Метрики
- `API-S7`. `GET /api/metrics/{type}?from&to&interval=hour|day|week&agg=auto|sum|avg|min|max|range` — возвращает `{type, unit, interval, series:[{bucket, value, min, max, count}], from, to, totals:{...}}`:
  - cumulative-метки (шаги, энергия, дистанция, минуты упражнений, этажи): `agg=auto → sum`; пустые bucket → `value=0`;
  - discrete-метки (пульс, вес, VO₂max, % жира): `agg=auto → avg`; пустые bucket → `value:null`; `min/max` указаны для дней с данными;
  - вес за день: `agg=auto → last`; HR-диапазон: для `range` возвращает `{avg, min, max, sampleCount}`;
  - недопустимый `interval` или `agg` для типа → `400 {code:"invalid_agg"}`.
- `API-S8`. `GET /api/metrics/{type}` без данных в диапазоне → `200 {series:[], totals:null}`; неизвестный `type` → `404 {code:"unknown_type"}`.

## R5. Сон
- `API-S9`. `GET /api/sleep?from&to` → `{nights:[{date, bedtime, wakeTime, totalAsleepMin, stages:{deep, core, rem, asleepUnspecified, awake, inBed}, efficiencyPct, sourceCount}], total:{nights, avgTotalAsleepMin, avgEfficiencyPct}}`; ночь относится к дате пробуждения; `efficiencyPct = (всего — пробуждения в постели) / totalInBed * 100`.

## R6. Активность
- `API-S10`. `GET /api/activity?from&to` → `{days:[{date, steps, activeKcal, basalKcal, distanceKm, exerciseMin, standHours, flights, moveGoal, exerciseGoal, standGoal}], totals:{steps, activeKcal, distanceKm, exerciseMin, flights}, avgDaily:{...}}`; `moveGoal`/`exerciseGoal`/`standGoal` null, если нет ActivitySummary.

## R7. Тренировки
- `API-S11`. `GET /api/workouts?from&to&type=` → `{workouts:[{id, type, title, start, end, durationMin, distanceKm, energyKcal, avgHeartRate, maxHeartRate, routeAvailable, routePoints?}]}`; фильтр по `type` по equality (`HKWorkoutActivityType…` → русский `title`).
- `API-S12`. `GET /api/workouts/{id}` → `{id, type, title, start, end, durationMin, distanceKm, paceMinPerKm, energyKcal, avgHeartRate, maxHeartRate, hrSeries:[{t,bpm}], route:[{lat,lon,ele,t}], bbox:{minLat,maxLat,minLon,maxLon}}`; неизвестный id → `404`.

## R8. Сводка
- `API-S13`. `GET /api/summary?from&to` → `{period:{from,to}, previousPeriod:{from,to}, cards:[{id:"steps"|"restingHR"|"sleep"|"activeEnergy"|"workouts"|"weight"|"hrv", value, unit, deltaPct, daysWithData, totalDays}]}`; каждый пункт расчёт по `GET /api/metrics` для целевого и предыдущего равного периода; deltaPct `null`, если предыдущий период неполон (< 50% дней).

## R9. Сырые записи
- `API-S14`. `GET /api/records?type=<type>&from&to&limit=<≤200>&cursor=` → `{items:[{id, type, source, unit, start, end, value, rawValue, rawUnit}], nextCursor}`; без `type` → `400 {code:"missing_type"}`.

## R10. Ошибки и контракты
- `API-S15`. Ошибки: `400 invalid_range | invalid_interval | invalid_agg | missing_type | invalid_cursor`, `404 unknown_type | unknown_workout | unknown_dataset`, `413 too_large`, `422 not_health_export | invalid_xml`. Форма: `{error:{code,message,details?}}`; 422/413/400 не меняют активный набор.
- `API-S16`. HTTP-заголовок ответов `Cache-Control: no-store`; нельзя кешировать на CDN.

## R11. Границы проверки
- `API-S17`. Все endpoint покрыты smoke-тестами на фикстурах (см. tasks): `health`, `dataset`, `types`, `metrics/steps`, `metrics/heartRate`, `metrics/weight`, `sleep`, `activity`, `workouts`, `workouts/{id}`, `summary`, `records`.
