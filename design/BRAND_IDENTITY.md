# SALUS — Brand Identity

**Версия:** 1.0
**Дескриптор:** Human Health Intelligence
**Альтернативные фразы:** The Living System · Anatomy of Everyday Life · Human State Analysis · Biological Intelligence · Quantified Human · Physiology in Motion

## 1. Знак

Графический знак — «Двойной цикл»: два пересекающихся физиологических цикла (две встречные полудуги), заключённые в радиальную шкалу из 24 делений. Внутри — ядро-точка. Знак читается как абстрактная S, орбитальная геометрия и циклический процесс одновременно.

Запрещены: медицинский крест, сердце, силуэт бегуна, типовой ЭКГ-зигзаг.

### Файлы
- `app/static/assets/mark.svg` — знак, ink на прозрачном (тёмная тема: `currentColor` не используется, заливка `#F2F2F0`; для светлой — `mark-light.svg`).
- `app/static/assets/mark-light.svg` — знак для светлой темы.
- `app/static/assets/mark-inverse.svg` — инверсная монохромная версия.
- `app/static/assets/logo-horizontal.svg` — горизонтальная композиция: знак + SALUS + дескриптор.
- `app/static/assets/logo-horizontal-light.svg` — светлая версия.
- `app/static/assets/logo-compact.svg` — компактная композиция (знак над словом).
- `app/static/assets/app-icon.svg` — иконка приложения 512×512, инверсная (paper на ink).
- `app/static/assets/favicon.svg` — favicon 32×32.
- `app/static/assets/watermark.svg` — знак-водяной знак (низкая контрастность, 8%).

Единственные рабочие копии — `app/static/assets/`; в `design/` они не дублируются.

## 2. Правила использования
- Минимальный размер знака: 16 × 16 px. На 16 px деления шкалы упрощаются (остаётся внешнее кольцо и две дуги).
- Охранное поле: не менее 25% ширины знака со всех сторон.
- Знак не поворачивать, не растягивать, не заливать градиентами, не кодировать цветом.
- На фотографиях и шуме знак не используется.
- Допустимые пары: ink на paper, paper на ink, а также text-secondary на surface — не ниже 4.5:1 для текста и 3:1 для знака.

## 3. Типографика бренда
- Интерфейс: **Manrope** (400/500/600).
- Данные и технические обозначения: **IBM Plex Mono** (400/500).
- Редакционные заголовки и отчёты: **Literata** (500/600).
- Системные fallback: `-apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` и `ui-monospace, "SF Mono", Menlo, Consolas, monospace`, `Georgia, "Times New Roman", serif`.
- Написание названия: только `SALUS` прописными в логотипе и `Salus` в тексте.

## 4. Тон
Научный, спокойный, точный. Факты отделены от расчётных индексов и интерпретаций. Никаких маркетинговых лозунгов в аналитических экранах, никаких диагнозов и обещаний.
