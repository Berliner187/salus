# Spec — design-system: SALUS (Anatomical Modernism)

Владеет: визуальной системой SALUS. Полные артефакты — `design/` (BRAND_IDENTITY, DESIGN_PHILOSOPHY, DESIGN_SYSTEM, tokens.json, METRIC_CATALOG, DATA_AVAILABILITY, VISUALIZATION_CATALOG, ANALYTICS_METHODOLOGY, QA_REPORT, assets/*.svg). Реализация — `app/static/` (css/tokens.css, css/app.css, js/charts.js, js/ui.js, js/pages.js, js/gallery.js, gallery.html).

Этот документ дополняет и уточняет ранее написанный `specs/dashboards/spec.md` (он описывал светлую ЧБ-систему и 6 разделов); при расхождении приоритет имеет дизайн-система ниже.

## DS1. Темы и токены
- DS1-S1. Dark-first: тема по умолчанию тёмная (`#0C0C0C` background), светлая — инверсия тех же токенов. Переключение в шапке, выбор сохраняется в `localStorage` и `PUT /api/settings {theme}`.
- DS1-S2. Только ахроматические цвета: все вычисленные `color`/`background-color`/`border-color` имеют r=g=b; цветные акценты и градиенты запрещены. Проверено на Обзоре: `nonGrayColors = []`.
- DS1-S3. Контраст: текст ≥ 4.5:1, крупный текст и графические элементы ≥ 3:1 в обеих темах.

## DS2. Типографика и пространство
- DS2-S1. Manrope (UI), IBM Plex Mono (данные), Literata (editorial) — локальные woff2, без CDN; fallback-стеки заданы.
- DS2-S2. Tabular numerals для чисел; единицы визуально отделены; отсутствующее значение — `—`, не `0`.
- DS2-S3. Базовая единица 4 px, шкала 4…96; радиусы 0/4/8/12/16; сетка 12/8/4 колонок; контейнер 1440 px.
- DS2-S4. Адаптив: на 1440 и 390 нет горизонтального скролла; один `<h1>` на страницу.

## DS3. Разделы
- DS3-S1. 16 разделов: Overview, Cardiovascular, Sleep, Recovery, Activity, Workouts, Respiratory, Body, Mobility, Environment, Trends, Correlations, Timeline, Reports, Data Lab, Settings. Каждый — самостоятельная композиция с доминантой (Human State Atlas, гипнограмма, Circadian Dial, waterfall, маршрут и т.д.).
- DS3-S2. Раздел без данных показывает состояние «нет данных» и не выдаёт нули/фиктивные значения.
- DS3-S3. Раздел Settings покрывает импорт, историю, поколения/откат, HR max, цель сна, приватность.

## DS4. Визуализации и честность данных
- DS4-S1. Реализованные компоненты перечислены в `design/VISUALIZATION_CATALOG.md` со статусами ready/partial/planned; planned-компоненты не выдаются за готовые.
- DS4-S2. Пропуски не соединяются линиями; SpO₂ показывается точками; столбцы начинаются с нуля; редкие измерения не интерполируются; downsampling сохраняет последнюю точку.
- DS4-S3. Категории различимы штриховкой/текстурой/толщиной, не только серым оттенком. Состояния также сопровождаются стрелкой/подписью.
- DS4-S4. Baseline = rolling median ± 1.4826·MAD (окно 28 дней, минимум 14 точек); при недостатке — «Формирование персонального диапазона».
- DS4-S5. Расчётные индексы (Recovery Index, Readiness, Sleep Balance, Load) сопровождаются формулой, версией, весами, минимальной историей и оговоркой «не медицинский показатель». Формулы — в `design/ANALYTICS_METHODOLOGY.md`.
- DS4-S6. Экспорт: CSV через `/api/export.csv`, печать/PDF отчёта через `@media print`.

## DS5. Доступность и движение
- DS5-S1. `focus-visible`, семантические заголовки/таблицы, `role="img"` и `aria-label` у графиков, текстовые значения в таблицах.
- DS5-S2. `prefers-reduced-motion` отключает анимации; hover-подсказки дают точные значения через `data-tip`.

## DS6. Приватность и демо-данные
- DS6-S1. Галерея `/gallery` использует только синтетические данные с явной маркировкой `SYNTHETIC FIXTURE DATA`.
- DS6-S2. Внешние запросы из UI отсутствуют; шрифты/иконки/логотипы локальные.

## Проверка
См. `design/QA_REPORT.md`: 15 pytest-сценариев, обход 16 разделов в браузере (0 ошибок консоли), монохромность и отсутствие overflow на 1440/390, обе темы, Gallery (20 SVG, 27 панелей).
