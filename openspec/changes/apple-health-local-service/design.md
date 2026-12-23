# Design — Salus: локальный сервис Apple Health

Статус: черновик для реализации. Open decisions: D1–D5 (см. `proposal.md`).

## 1. Архитектура

```
+---------------------------------------+
|  Контейнер salus (python:3.12-slim)  |
|                                       |
|  FastAPI + StaticFiles                |
|   ├── /api/*   -> controllers -> DB   |
|   ├── /        -> SPA (HTML+SVG)      |
|   ├── importer -> zipstream/iterparse |
|   └── DB: DuckDB (file)               |
+------------------+--------------------+
                   |
        named volume salus-data
               /data/datasets/*.duckdb
               /data/tmp/ (удаляется)
```

- **Стек.** Python 3.12 + FastAPI + Uvicorn. DuckDB встраиваемая БД (файловой формат, без сервера). Статический фронтенд — чистый HTML/CSS/JS без фреймворка, без внешних CDN. Графики — SVG во встроенном коде (независимо от библиотек) или uPlot, но в чек-листе — без внешних ресурсов.
- **Причины выбора.**
  - DuckDB: аналитический скан 5–10 млн строк без запуска Postgres; single-writer/read-many через один процесс; file-based — простой backup/restore и rollback; нет отдельного сервиса.
  - FastAPI: быстрый старт, типовая валидация, OpenAPI-доступная документация для отладки. Минимализм для одного сервиса.
  - SPA на чистых SVG: контроль ЧБ-стиля, ни одной цветной зависимости, без сборщика.
- **Альтернатива.** Postgres container: путь для горизонтального масштаба и multi-user — не подходит для одного пользователя с одним volume; отложено.
- **Альтернатива.** Node/NestJS + SQLite: равноценен; выбран Python, т.к. импорт/парсинг XML и единичные преобразования проще на Python (`lxml.iterparse`).

## 2. Поток данных

```
                export.zip
                     |
                     v
 [upload controller] --стриминг на диск-tmp--> [validator: zip/xml проверка]
                     |                                | (успех)
                     |                                v
                     |                  [importer: stream -> batches]
                     |                                |
                     |                                v
                     |                 [DuckDB staging tables]
                     |                                |
                     |                                v
                     |    [normalization + dedupe + sleep merge + aggregates]
                     |                                |
                     |                                v
                     |    [atomic generations swap] -> [active marker]
                     |                                |
                     v                                v
        [import report GET]   [API controllers read] <---|
                               [SPA renders]
```

- Импорт — асинхронный фоновый `asyncio.Task`, поток сохраняется в tmp; API не блокируется.
- Staging — отдельная БД-генерация: `datasets/<generation>.duckdb`; after double-check — `datasets/active` pointer file или table `datasets(active=true)`.
- После переключения активный набор читается всеми контроллерами; старый файл хранится для rollback (максимум 2 поколения).

## 3. Хранилище (DuckDB)

```
records        (id, type, source, unit, start_utc, end_utc, start_offset, value_num, value_text, raw_value, device?)
workouts       (id, type, start, end, duration_min, distance_km, energy_kcal, avg_hr, max_hr, avg_pace, workout_event_json?)
workout_routes (workout_id, idx, lat, lon, ele, epoch?)
activity_summary(date, move_goal, exercise_goal, stand_goal, move_kcal, exercise_min, stand_hours)
activity_daily(date, steps, active_kcal, basal_kcal, distance_km, exercise_min, stand_hours, flights) -- derived
sleep_nights   (date, bedtime, wake, total_asleep_min, deep_min, core_min, rem_min, awake_min, inbed_min, efficiency_pct, source_count)
```

- Источник истины — `records`/`workouts` и производные `activity_daily`, `sleep_nights`.
- `activity_daily` и `sleep_nights` пересчитываются после импорта; по запросу `GET /api/metrics/*` можно читать raw или производные.
- Нормализация:
  - Pulse (bpm) — хранится в `unit=count/min`, чтение в bpm.
  - HRV (SDNN ms) — `millisecond`.
  - Weight (kg) — `kg`.
  - Distance (km) — `km`.
  - Energy kcal — `kcal`.
  - Sleep: минут.
  - Steps: count.
  - SpO2? мало используемо — `%`.
- Время: сохраняется в UTC вместе с исходным TZ-offset (`+0300` → `+03:00`); `date` группируется в TZ сервиса (`TZ` env).

## 4. API layer

- JSON, success/failure envelope (см. spec R4/R10 API).
- Никакого SSE/WebSockets — read-only, обычный GET.
- Кэширование в памяти: `TTL=5s` для `/api/types`, `/api/dataset`; `/api/metrics`, `/api/sleep`, `/api/activity` — кэш на 60s в словаре с ключом `(type, from, to, interval, agg, dataset_gen)`; кэш сбрасывается при смене активного набора.
- Параметры: `from`/`to` (по умолчанию 30 дней), `interval`, `agg`.
- Auth: нет (loopback; trust boundary документирован).

## 5. Frontend (ЧБ)

- Шаблон: `index.html`, `static/css/app.css`, `static/js/{app,charts,pages}.js`.
- Tokens: `ink #0A0A0A`, `paper #FAFAFA`, `mid #6B6B6B`, `soft #B8B8B8`, `line #E2E2E2`, фон карточек `#FFFFFF`, border-left `1px #E2E2E2`, bg body `#FAFAFA`.
- Grid: 8px base; padding page 24–32px, cards 20px, gaps 16–32px.
- Typography: system-ui stack; цифры tabular-nums; заголовки 18/20px, body 14px, meta 12px.
- Charts: SVG paths; столбцы/линии с серыми толщинами 1–3px; patterns (**hatch**, **dots**, **dashes**) for 3+ series; no color.
- Layout: header sticky (top bar с логотип + выбор периода + import status), sidebar (section nav), main content grid; 3→2→1 col responsive.

## 6. Компоненты импорта
- **Zip stream.** Читаем `export.xml` streaming (`lxml.iterparse`), не загружаем в память целиком.
- **Validation.** Zip CRC, отсутствие политики zip-бомбы (cap uncompressed size vs. MAX_UPLOAD_MB * 3?).
- **Batching.** 1000 записей в транзакцию → батч insert.
- **Idempotency.** SHA-256 хэш на импорт; `duplicate=true` если такой импорт уже есть.
- **Atomicity.** Новый файл БД строится с нуля; после успешной валидации — `datasets/active.meta` обновляется.
- **Cleanup.** tmp dir очищается после каждой стадии и при рестарте; активный набор сохраняется.

## 7. Ошибки и откат

| Сценарий | Поведение |
| --- | --- |
| Архив не распознан | `422`, набор не меняется |
| XML битый | `422 invalid_xml`, набор не меняется |
| Ошибка внутри DuckDB | статус `failed`, набор не меняется |
| Рестарт воркер | статус `interrupted` (после старта), набор прежний |
| Повторный импорт | SHA-256 → `200 duplicate=true` |

Rollback: после импорта создаётся «откатное» предыдущее поколение. Можно `POST /api/datasets/{id}/activate`.

## 8. Компромиссы
- **Read-side raw vs derived.** Сырые записи только для `/api/records` — пагинация, без полной выгрузки.
- **Производительность графиков.** Считаем daily aggregates при импорте; график "неделю"/"2 недели" — из daily (не из сырых), годовой режим — из daily (~365 точек).
- **Отсутствие chart-library.** Плюс — надёжность и ЧБ; минус — время написать компоненты; мини-split из HTML для типичных задач.

## 9. Открытые вопросы для реализации
- Зоны пульса: какие параметры и как пользователь задаёт — для UI vs API.
- Router: `/workouts/:id`? — отдельными разделами, без SSR.
- Charts library (например, `uPlot`) — можно использовать, подключая локально (без внешних CDNs).

## 10. Риски и способы

| Риск | Как смягчить |
| --- | --- |
| Чрезмерный XML memory | Lxml iterparse + батчи |
| Zip bomb | max uncompressed size limit |
| Большой sleep overlap | dedupe по key + стадии (R3) |
| Пропущенный источник | отчёт — `missing` warnings |
| Прерванный import | interrupted + набор прежний |
| Ключевое: приватность | local only + no telemetry + no-store cache + no upload |
| Не удалось разобрать GPX | `routes` empty + warning |
