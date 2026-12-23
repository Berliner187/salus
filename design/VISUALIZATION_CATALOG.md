# SALUS — Visualization Catalog

Статусы: `ready` — реализован и используется · `partial` — реализован с ограничениями · `planned` — отложено/частное.

| Компонент | Назначение | Статус |
|---|---|---|
| Sparkline | Компактная динамика карточки | ready |
| Line Chart | Временные ряды | ready |
| Area Chart | Накопительные показатели, elevation | ready |
| Multi-series Chart | Сравнение сигналов | ready |
| Range Band | Диапазоны и неопределённость | ready |
| Bar Chart | Дискретные измерения | ready |
| Stacked Bar | Состав показателя (стадии сна, зоны) | ready |
| Diverging Bar | Отклонения от нормы | partial |
| Bullet Chart | Факт относительно цели | ready |
| Histogram | Распределения (HR, SpO₂) | ready |
| Box Plot | Медиана, квартили | planned |
| Dot Plot | Отдельные измерения (SpO₂, АД) | ready |
| Scatter Plot | Взаимосвязь (Correlations) | ready |
| Hexbin Plot | Плотные облака (Data Lab) | planned |
| Correlation Matrix | Перекрёстные оценки | partial |
| Calendar Heatmap | Регулярность | ready |
| Hourly Heatmap | Суточные паттерны | ready |
| Radial Clock | 24-часовая циркадия | ready |
| Radial Histogram | Распределение по циклу | planned |
| Hypnogram | Стадии сна с синхронизацией | ready |
| Event Timeline | Дискретные события (Timeline) | ready |
| Signal Waveform | ЭКГ/исходные сигнал | planned (ЭКГ не поддерживается) |
| Decay Curve | Восстановление ЧСС после нагрузки | planned |
| Waterfall Chart | Вклад компонентов Recovery | ready |
| Horizon Chart | Компактные длинные ряды | planned |
| Small Multiples | Сравнение метрик/периодов | ready |
| Slope Chart | Изменение между периодами | planned |
| Ridgeline Plot | Сравнение распределений | planned |
| Quantile Band | Персональные диапазоны | ready |
| Polar Plot | Периодические данные | planned |
| Route Map | Маршруты тренировок (offline-схема) | ready |
| Elevation Profile | Рельеф маршрута | ready |
| Annotated Chart | Показатели с событиями | partial |
| Data Coverage Chart | Полнота измерений | ready |
| Circadian Dial | Круговой суточный профиль | ready |
| Human State Atlas | RAD-структура состояния | ready |
| Baseline Band | Персональный диапазон | ready |
| Bullet Chart | Факт / цель | ready |
| Slope/TimeCompare | Сравнение периодов (Trends) | partial |

## Правила
- Графики переиспользуются между разделами.
- Не используется сложная визуализация, если простая передаёт точнее.
- Семантические токены и штриховки из `DESIGN_SYSTEM.md`.
- Все ключевые графики доступны в табличном виде (через кнопку/двойной клик).

## v2.0 — аналитические композиции (реализовано)
| Компонент | Назначение | Статус |
|---|---|---|
| Deviation Fingerprint | Отклонения текущего окна против предыдущего | ready |
| Physiological Seismograph | Синхронизированные дневные z-дорожки и эпизоды | ready |
| Recovery River | Нагрузка, сон, HRV, пульс, восстановление на общей оси | ready |
| State Calendar | Календарь 4-квадратных символов + отчёт дня | ready |
| Physiological Constellation | Граф ассоциаций метрик с раскрытием scatter | ready |
| Biological Barcode | Полосовая визуализация длинного периода | ready |
| Load-Recovery Phase Space | Траектория «активность–HRV» по дням | ready |
| Circadian Overlay | Полярное наложение суточных профилей | ready |
| Evidence Stack | Подтверждающие / противоречащие / нейтральные / недостающие сигналы | ready |
| Change Point Atlas | Таблица структурных сдвигов (эвристика) | ready |
| Lag Matrix | Матрица лагов 0–3 дня | ready |
| Historical Echo | Карточки похожих исторических периодов | ready |
| Baseline Topography | Топографические контуры распределений | planned (P4) |
| State Trajectory | Многомерная проекция состояния | planned (P4) |

## v3.0 — паттерны редакционного интерфейса (реализовано)
Соответствие «элемент → данные»:

| Паттерн | Элемент | Данные |
|---|---|---|
| Instrument Gauge | Сегментированная 180°-шкала; заполненные сегменты — `value/max`, пунктирный маркер — медиана истории, дуга — персональный диапазон | `domains.recovery` (score, baseline median/low/high), эффективность сна (0–100) |
| Personal Range | Горизонтальная ось, полоса `baseline.low…high`, пунктир — медиана, треугольный маркер — текущее значение | baseline 28 дн. (median ± 1.4826·MAD), значение домена |
| Deviation Ruler | Линейная шкала ±2,5 z, полоса ±1, треугольник — текущий z, круг — предыдущий | `valueZ` / `deviationZ`, `fingerprint.previous` |
| Circadian Dial | Угол 00–24 ч, радиальные сегменты — среднее по часу | `activity.hourly` (шаги), `radialClock` |
| Sleep Timing Bands | Строка = ночь, ось 18:00→18:00, деление — середина окна | `sleep.nights` (bedtime, wakeTime, totalAsleepMin) |
| Distribution Fingerprint | Гистограмма, полоса персонального диапазона, пунктир медианы, насечки измерений | дневные значения показателя за окно |
| Signal Strips | Общая временная ось, отдельные масштабы дорожек, полоса — baseline | `river.days` (HRV, пульс), серии метрик |
| Trend Glyph | Нормированная мини-линия с конечной точкой | последние значения серии |
| Comparative Silhouette | Наложение нормированных профилей (сплошной/пунктир/точки) | текущий и предыдущий периоды, будни/выходные |
| Evidence Stack | Группы сигналов: подтверждающие / противоречащие / нейтральные / недостающие; строка — значение, z и мини-ряд | `hypotheses.*.support/contradict/neutral/missing` |
| Research Spread | Широкоформатная карточка гипотезы: вывод, период, доказательства, альтернативы, ограничения, метод | `hypotheses.main` и `triggered` |
| Volume Scale / Hour Distribution | Сегментная линейная шкала объёма и 24 столбца по часам | шаги за день, `activity.hourly` |

Все значения берутся из API; отсутствие данных показывается пунктиром и «—», а не нулём. Искусственные кривые (ЭКГ, дыхательные волны) не используются.
