# SALUS — Kinetic Interface & Motion Design System · отчёт

Дата: 23.12.2026. Реализовано поверх существующего vanilla-JS интерфейса (ES-модули, inline SVG). Тяжёлые библиотеки анимации (GSAP, Framer Motion и т. п.) не подключались.

## 1. Motion-токены
`app/static/css/tokens.css`:
- Длительности: `instant 100 ms`, `micro 150 ms`, `fast 220 ms`, `normal 320 ms`, `complex 520 ms`, `cinematic 820 ms`, `stagger 36 ms`.
- Easing: `--ease-out: cubic-bezier(0.16, 1, 0.3, 1)`, `--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)`, `--ease-emph: cubic-bezier(0.22, 1, 0.36, 1)`.
- Spring-модель: Snappy (450/30/0.8), Balanced (260/26/1), Soft (160/22/1). В `motion.js` пружины интегрируются в числовую `linear()`-кривую (CSS `linear(...)`) и подставляются в CSS-переменные `--spring-*`; при отсутствии поддержки используется cubic-bezier-приближение.
- Режимы интенсивности: `html[data-motion="full|reduced|off"]`; системный `prefers-reduced-motion` учитывается при первом запуске. Настройка доступна в «Настройки → Интенсивность движения», сохраняется в `localStorage` (`salus_motion`).

## 2. Реализованные компоненты
| Компонент (эквивалент из ТЗ) | Реализация |
|---|---|
| MotionProvider | `initMotion()`, `setMode()`, `getMode()`, `MOTION_TOKENS` в `app/static/js/motion.js`; инициализация в `app.js`, ранняя установка `data-motion` в `index.html` |
| SharedIndicator | `.side-indicator` в `#nav`; `moveIndicator()` перемещает плашку активного раздела через `transform/height` с пружинным easing; обновляется при навигации, сворачивании и resize |
| PageTransition | `choreograph()`: поочерёдное появление заголовка → наблюдения → плиток → сетки (`--i` + stagger 36 ms, сдвиг 8–16 px, opacity); при повторном визите и обновлении периода — сокращённый fade; оболочка и шапка не перемонтируются |
| StaggerGroup | CSS `.page-enter > *` + `--stagger`; `setupReveal()` через IntersectionObserver для вторичных блоков (`.grid > div`), однократное срабатывание, без scroll hijacking |
| AnimatedNumber | `animateNumbers()`: rAF-интерполяция с `tabular-nums` и фиксацией `min-width`; для крупного KPI (`observation-index .num`) — odometer-переход отдельных цифр (`odometer()`), после завершения DOM возвращается к точному значению |
| AnimatedChart | `animateCharts()`: рисование `path.data-line` через stroke-dashoffset, рост столбцов `scaleY`, появление точек/контейнеров; отмена устаревших анимаций (`cancelAnimations()`), бюджеты: 14 линий, 80 столбцов, 40 точек, 24 SVG на страницу |
| SpringButton / microinteractions | CSS-состояния idle/hover/pressed/focus/selected/loading/disabled: Pressed `scale(0.97)`, release через spring-переход; hover — фон/граница/подъём; focus-visible — контур; `.chip`, `.obs-tile`, `.btn`, `.side-link`, переключатели темы/сайдбара |
| ExpandablePanel | `details.method` с анимацией раскрытия `reveal-soft` и поворотом маркера |
| MotionTooltip | `.chart-tooltip`: opacity + translateY/scale переход; существующая логика позиционирования сохранена |
| SkeletonTransition | Геометрический skeleton в 12-колоночной сетке; при смене периода предыдущий контент остаётся видимым (`is-refreshing`: приглушение + тонкая полоса прогресса) до замены; при смене раздела — skeleton, затем плавная замена |
| Cross-domain sync | Hover/click по `rect.hit[data-bucket]` в линейных графиках подсвечивает тот же день во всех графиках страницы (`.is-synced`); клик фиксирует выбранную дату, событие `salus:select-date` |
| Theme transition | `transitionTheme()`: View Transition API (плавная смена темы) с fallback на мгновенное переключение |
| Shared elements | Плиткам обзора назначены `view-transition-name` (`vt-heart`, `vt-sleep`, …); API готов к использованию, но переходы между разделами намеренно выполнены через CSS-хореографию, чтобы не получить пустой snapshot новых данных при анимации графиков (см. ограничения) |

## 3. Технологии
- **CSS transitions/animations** — оболочка, сайдбар, кнопки, плитки, microinteractions, reveal, skeleton, тема (View Transition).
- **Web Animations API** — графики (линии, столбцы, точки, контейнеры), SVG-появления; отменяемые объекты `Animation`.
- **requestAnimationFrame** — числовые переходы и odometer (с проверкой `isConnected` и отменой при перерисовке).
- **IntersectionObserver** — однократное появление вторичных блоков.
- **View Transition API** — переключение темы (и подготовленные `view-transition-name` для плиток).
- **CSS `linear()`** — пружинные easing-функции (с fallback).
- Внешних анимационных библиотек нет.

## 4. Профилирование и проверки
- Замер стоимости подготовки раздела в браузере (активный набор, период 90 дн., включает сетевые запросы и сборку HTML): `overview` — ~648 ms / 429 КБ HTML, `recovery` — ~307 ms / 139 КБ, `respiratory` — ~509 ms / 325 КБ, `sleep` — ~544 ms / 261 КБ. Основное время — ожидание API и генерация SVG/строк, не анимации.
- Количество активных WAAPI-анимаций на обзоре после навигации: ~138; установлены лимиты на линии/столбцы/точки/SVG, а анимации отменяются при следующем рендере.
- Анимируются преимущественно `transform` и `opacity`; `grid-template-columns` сайдбара — единственное layout-свойство (короткий переход 320 ms).
- Проверено: 16 пунктов навигации, активный индикатор, сворачивание до 64 px, отсутствие горизонтального переполнения на 1280/1440/1920/2560, тёмная/светлая темы, все страницы рендерятся без исключений, `pytest` — 23 passed.
- **Ограничение профилирования**: встроенная браузерная панель приостанавливает `requestAnimationFrame` у фоновой вкладки, поэтому формальный FPS-трейс (частота кадров в ms) не снят; оценка основана на замерах длительности рендера, числе анимаций и использовании transform/opacity. На целевом десктопе требуется отдельный Performance-профиль в DevTools.

## 5. Доступность
- `prefers-reduced-motion` и настройка «Полная / Сокращённая / Отключённая»; при `reduced` длительности уменьшаются и отключаются сдвиги/подъёмы, при `off` все анимации и переходы обнуляются, reveal-блоки сразу видимы.
- Анимация не является единственным носителем информации: все значения и подписи присутствуют в DOM/aria-label; промежуточные значения odometer не считаются измерениями, после анимации устанавливается точное значение.
- Клавиатурная навигация по сайдбару и фокус-стили сохранены.

## 6. Известные ограничения
- Морфинг графиков при смене периода не выполняется (ряды перерисовываются с crossfade/обновлением); для несопоставимых рядов это соответствует ТЗ, для сопоставимых — упрощение.
- Синхронный crosshair реализован как общая подсветка дня в линейных графиках (hit-области), а не как непрерывная линия через все кастомные SVG (атлас, сейсмограф, штрихкод).
- Shared-element переходы между страницами не включены: используется CSS-хореография и View Transition для темы; `view-transition-name` плиток подготовлены для будущего включения.
- Heatmap-сетки анимируются появлением контейнера, а не поячеечным stagger (сотни ячеек — риск для производительности).
- Пружинная кривая через `linear()` поддерживается современными Chromium/Safari; в старых браузерах — cubic-bezier fallback.


## 7. Typographic Processing Sequence (дополнение)
Поверх motion-системы добавлен компонент загрузки `ProcessingStage` и типографические состояния для всех разделов (см. `design/PROCESSING_REPORT.md`): фиксированные латинские заголовки, 4 паттерна композиции (Editorial Reveal, Signal Scanner, Archive Index, Kinetic Assembly), порог показа 150 ms, сохранение предыдущих данных при смене периода с баннером периода, нейтральный статус «Обрабатываем данные», поддержка `prefers-reduced-motion` и обеих тем.
