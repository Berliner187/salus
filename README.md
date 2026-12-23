# SALUS — Human Health Intelligence

Локальный сервис для чтения экспорта Apple Health (`export.zip`): REST API, локальное хранилище DuckDB и монохромные дашборды в стиле **Anatomical Modernism**. Запускается одним контейнером в Docker (OrbStack на macOS / Apple Silicon), данные не покидают машину.

- Дизайн-система: `design/`
- Спецификация (SDD): `openspec/changes/apple-health-local-service/`
- Отчёт о проверках: `design/QA_REPORT.md`
- Галерея компонентов (синтетические данные): `http://127.0.0.1:8080/gallery`

## Быстрый старт

Требования: Docker + OrbStack (или любой Docker с linux/arm64).

```bash
docker compose up -d --build
curl http://127.0.0.1:8080/api/health
open http://127.0.0.1:8080/overview
```

Импорт архива (выгрузка: «Здоровье» → профиль → «Экспортировать все данные о здоровье»):

```bash
curl -F file=@~/Downloads/export.zip http://127.0.0.1:8080/api/imports
# → 202 {"importId":"imp_…","status":"queued"}
curl http://127.0.0.1:8080/api/imports/imp_…   # статус, прогресс, отчёт
```

Также можно загрузить файл в UI: **Настройки → Импорт архива**. После `succeeded` откройте дашборды. Исходный архив удаляется после разбора; сервис хранит только разобранный набор.

Сброс всех данных: `docker compose down -v && docker compose up -d --build`.

## Что умеет

- **Импорт**: потоковый разбор `export.xml` (lxml iterparse), `Workout`, `WorkoutStatistics`, `ActivitySummary`, GPX-маршруты; нормализация единиц; дедупликация; слияние источников сна (выбор наиболее детального — стадии Watch); атомарная смена поколений (активное + откатное); идемпотентность по SHA-256; очистка архива и временных файлов.
- **API**: `/api/system`, `/api/hypotheses`, `/api/data-quality`, `/api/change-points`, `/api/barcode`, `/api/day`, `/api/health`, `/api/dataset`, `/api/catalog`, `/api/metrics/{type}`, `/api/overview`, `/api/cardio`, `/api/sleep`, `/api/sleep/night`, `/api/activity`, `/api/workouts`, `/api/workouts/{id}`, `/api/recovery`, `/api/respiratory`, `/api/body`, `/api/mobility`, `/api/environment`, `/api/trends`, `/api/correlations`, `/api/timeline`, `/api/report`, `/api/records`, `/api/export.csv`, `/api/settings`, `/api/imports`, `/api/datasets`. Swagger: `/api/docs`.
- **16 разделов + отчёт дня** (`/day?date=…`): Обзор (аналитический центр v2), Сердце, Сон, Восстановление, Активность, Тренировки, Дыхание, Тело, Мобильность, Среда, Тренды, Связи, Хронология, Отчёты, Data Lab, Настройки.
- **Physiological State Engine v2.0** (`app/engine.py`): многомерный профиль из 7 доменов, гипотезы A–G с уровнями доказательности, исторические аналоги, сейсмограф, Recovery River, Change Point Atlas, Lag Matrix, Constellation, Phase Space, State Calendar, Biological Barcode, Circadian Overlay, качество данных по метрикам. Методология — `design/PHYSIOLOGICAL_ENGINE.md`.
- **Глобальный период**: выбор в шапке сохраняется в URL и localStorage, наследуется всеми разделами и переходами; приоритет URL → сохранённое → 30 дней.
- **Визуализации**: Human State Atlas, Circadian Dial, гипнограмма с сигналами ночи, range band, baseline-полосы (median ± 1.4826·MAD), календарные и почасовые heatmap, radial clock, stacked bars, histogram, dot plot (SpO₂ без интерполяции), scatter, waterfall (декомпозиция Recovery), bullet, маршрут по GPX без внешних карт, профиль высоты, coverage.
- **Темы**: dark-first + light (инверсия токенов), только оттенки серого; переключение в шапке, запоминается в localStorage и `/api/settings`.
- **Приватность**: порт опубликован только на `127.0.0.1:8080`, нет телеметрии и внешних запросов, API отвечает `Cache-Control: no-store`, в логах нет значений показателей.

## Структура проекта

```
app/
  main.py        FastAPI: маршруты, загрузка архива, SPA
  importer.py    разбор export.zip/export.xml/GPX, sleep-merge, сборка DuckDB
  analytics.py   агрегации, overview, recovery, correlations, report
  catalog.py     каталог метрик, нормализация единиц
  store.py       state.json, поколения, настройки, импорт-лок
  engine.py      Physiological State Engine v2.0: домены, гипотезы, аналоги, композиции, качество данных
  config.py      env-конфигурация
  static/        index.html, gallery.html, css/, js/ (charts.js, ui.js, pages.js, app.js), fonts/ (локальные woff2)
design/          BRAND_IDENTITY, DESIGN_PHILOSOPHY, DESIGN_SYSTEM, tokens.json,
                 METRIC_CATALOG, DATA_AVAILABILITY, VISUALIZATION_CATALOG, ANALYTICS_METHODOLOGY, assets/*.svg, QA_REPORT
openspec/        спецификация изменения (intent, proposal, specs, design, tasks)
tests/           pytest-тесты и генератор синтетической фикстуры
Dockerfile, docker-compose.yml, requirements.txt
```

## Конфигурация (env)

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `8080` | порт внутри контейнера |
| `DATA_DIR` | `/data` | state, settings, поколения DuckDB |
| `TZ` | `Europe/Moscow` | часовой пояс группировки дней и ответов |
| `MAX_UPLOAD_MB` | `0` | лимит размера загружаемого файла; `0` — без ограничения (локально) |
| `HR_MAX` | пусто | максимальный пульс (включает пульсовые зоны) |
| `HR_ZONES` | пусто | legacy-переменная, не используется при расчёте |
| `HR_MAX`/цель сна также задаются в UI: Настройки | | |

## Тесты и фикстура

Синтетическая выгрузка (все данные вымышленные):

```bash
python3 tests/fixtures/gen_fixture.py --out /tmp/salus-export.zip --days 75
```

Автотесты (15 сценариев: импорт, ошибки, сон, тренировки, API, настройки/зоны, поколения, откат, очистка):

```bash
docker run --rm -v "$PWD/tests:/app/tests:ro" -e TZ=Europe/Moscow salus-salus \
  sh -c "pip install -q pytest httpx && pytest -q tests"
```

## Известные ограничения

- Проверено на синтетической выгрузке (75 дней, ~17 тыс. записей); реальный экспорт 1–2 ГБ на этой машине не прогонялся.
- ЭКГ, AFib history, уведомления о пульсе, нарушения дыхания, лекарства/симптомы, репродуктивное здоровье не отображаются (в отчёте импорта — предупреждение `ecg_not_supported`, если файлы ЭКГ есть).
- Зоны пульса рассчитываются как доля измерений (%), а не точное время; появляются только при заданном `HR_MAX`.
- Data Lab: аннотации событий на графике не реализованы; hexbin/ridge/slope-графики в статусе `planned` (`design/VISUALIZATION_CATALOG.md`).
- Один пользователь, без аутентификации (только loopback). Мобильная вёрстка адаптивная, но целевой экран — десктоп.
- Расчётные индексы (Recovery Index, Readiness, Sleep Balance и др.) — методика SALUS, не медицинские показатели и не показатели Apple.
