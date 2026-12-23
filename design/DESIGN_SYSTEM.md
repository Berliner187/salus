# SALUS — Design System

**Версия:** 1.0
**Файл:** `design/DESIGN_SYSTEM.md`
**Токены:** `design/tokens.json`

## 1. Цветовая система (Dark-first)
Есть только монохромные токены: `background`, `surface`, `surfaceRaised`, `surfaceActive`, `border`, `borderStrong`, `grid`, `textPrimary`, `textSecondary`, `textMuted`, `dataPrimary`, `dataSecondary`, `dataTertiary`, `inverse`. Светлая тема — инверсия с сохранением контрастности. Запрещены цветные акценты, градиенты и свечения в аналитических экранах.

| Токен | Dark | Light |
|---|---|---|
| background | #0C0C0C | #F4F4F2 |
| surface | #141414 | #FFFFFF |
| surface-raised | #1C1C1C | #EAEAE8 |
| surface-active | #262626 | #DDDDDA |
| border | #343434 | #CFCFCB |
| border-strong | #505050 | #A0A09C |
| grid | #2A2A2A | #DADAD6 |
| text-primary | #F2F2F0 | #111111 |
| text-secondary | #B8B8B8 | #474747 |
| text-muted | #929292 | #5C5C5C |
| data-primary | #F2F2F0 | #111111 |
| data-secondary | #AAAAAA | #555555 |
| data-tertiary | #666666 | #999999 |
| inverse | #0C0C0C | #FFFFFF |

Правило контраста: обычный текст ≥ 4.5:1, крупный текст/графические элементы ≥ 3:1 в обеих темах.

## 2. Типографика
Шрифты: Manrope / IBM Plex Mono / Literata с системными fallback-шрифтами. Полные значения — в `tokens.json`.

Правила:
- Tabular numbers для всех изменяющихся показателей (`font-variant-numeric: tabular-nums`).
- Единицы измерения визуально отделяются от чисел.
- Десятичная точность соответствует точности исходных данных.
- Крупные показатели читаются за 1–2 секунды.
- H1 не более одного на экран; микротипография — для secundary/источник/время.

## 3. Пространственная система
- Базовая единица: 4 px. Шкала: `4/8/12/16/24/32/40/48/64/80/96`.
- Радиусы: 0 (диаграммы/editorial), 4 (технические), 8 (интерактивные), 12 (контейнеры), 16 (крупные панели). Прочее скругление запрещено.
- Desktop: 12 колонок (container 1440 px, padding 32 px). Tablet: 8 колонок. Mobile: 4 колонки.
- Не превращать весь интерфейс в одинаковые скруглённые карточки; у каждого раздела своя визуальная доминанта.

## 4. Семантика состояния
Состояние кодируется несколькими способами: цвета строго независимы от смысла; стрелки/штриховки/маркеры/подпись. `no data` — пунктир и `—`, не ноль.

## 5. Архитектура интерфейса
16 разделов: Overview, Cardiovascular, Sleep, Recovery, Activity, Workouts, Respiratory, Body, Mobility, Environment, Trends, Correlations, Timeline, Reports, Data Lab, Settings. Навигация — сверху, нумерованная (01–16), заголовки разделов в верхней панели.

## 6. Компонентная система (реализованные)
MetricValue · MetricCard · MetricInline · MetricComparison · MetricDelta · MetricRange · BaselineBand · TrendIndicator · StatusIndicator · DataSourceLabel · DataQualityIndicator · ChartContainer · ChartLegend · ChartTooltip · ChartCrosshair · ChartAnnotation · TimeRangeSelector · DateNavigator · MetricSelector · ComparisonSelector · UnitSelector · SectionHeader · EditorialHeader · ReportBlock · InsightBlock · EventMarker · DataTable · EmptyState · LoadingState · ErrorState · PermissionState · SyncStatus · ExportControl · RadialClock · Heatmap · Hypnogram · Sparkline · LineChart · RangeBand · StackedBar · Histogram · BulletChart · ScatterPlot · Waterfall · RouteMap · ElevationProfile · SmallMultiples · SlopeChart · DataCoverage · CircadianDial · HumanStateAtlas.

Каждый компонент поддерживает `default / hover / focus / active / disabled / loading / empty / error / partial`.

## 7. Правила графиков
См. §15 спецификации. Оси и единицы однозначны; усечённые оси видны; нельзя соединять пропуски; нельзя сглаживать до несуществующих экстремумов; downsampling сохраняет экстремумы; данные несовместимых метрик на одной шкале не смешиваются; ключевые графики имеют табличное представление; временные пояса/переходы учитываются явно.

## 8. Аналитические периоды
Today · Yesterday · 24 часа · 7/14/30/90 дней · 6 месяцев · 1 год · All time · Custom. Granularity адаптируется (raw / min / hr / day / week / month). Сравнения: предыдущий период, персональная норма, скользящее среднее, аналогичные дни недели, произвольный период.

## 9. Персональная норма
Рассчитывается отдельно для каждого показателя. Параметры метода, окна и минимальной выборки документируются (`ANALYTICS_METHODOLOGY.md`). Отсутствие достаточной истории → «Формирование персонального диапазона». Норма рассчитывается для воспроизводимости на конкретной истории — она не является медицинской нормой.

## 10. Data Lab
Свободный анализ: выбор метрик, наложение рядов, нормализация (raw/z-score/min-max), скользящие средние, распределения, корреляции, лаг-анализ, фильтры, группировка по времени суток и дням недели, аннотации, экспорт CSV, сохранение представлений в localStorage. Все операции явно обозначены.

## 11. Интерактивность и движение
- Hover — точные значения. Click — детализация. Brush — диапазон. Zoom — масштаб. Crosshair синхронизируется между связанными графиками. Сброс фильтров и масштаба.
- Анимации: 120–180 ms micro, 200–300 ms state, 300–500 ms сложные графики. Поддерживается `prefers-reduced-motion`.
- Никогда не анимировать так, чтобы данные выглядели непрерывно-измеряемыми, когда таковых нет.

## 12. Доступность
WCAG 2.2 AA: контраст, клавиатура, видимый focus, aria-labels, масштабирование текста, текстовые альтернативы графикам, reduced motion, достаточный размер интерактивных областей.

## 13. Приватность
Не отправлять медицинские данные внешним сервисам. В демо-галерее синтетические данные явно помечены. Разделять факты/расчёты/интерпретации.

## 14. Обязательные артефакты
BRAND_IDENTITY.md · DESIGN_PHILOSOPHY.md · DESIGN_SYSTEM.md · tokens.json · METRIC_CATALOG.md · DATA_AVAILABILITY.md · VISUALIZATION_CATALOG.md · ANALYTICS_METHODOLOGY.md · SVG-версии логотипа и знака · Демонстрационная галерея в `/#/gallery` · Реализованные экраны · Отчёт о проверках (README).
