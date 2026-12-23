# Spec — deployment: локальный запуск в Docker (OrbStack Mac)

Владеет: именем возможности `deployment`. Ссылки: `DEP-S*`.

## R1. Запуск
- `DEP-S1`. Из корня проекта `docker compose up -d --build` поднимает один сервис `salus` на macOS + OrbStack (Apple Silicon, linux/arm64, нативный build).
- `DEP-S2`. После `healthy`-состояния healthcheck: `curl http://127.0.0.1:8080/api/health` → `200 {status:"ok"}`. Compose задаёт `healthcheck` и `restart: unless-stopped`.
- `DEP-S3`. Для разработки `docker compose up` (foreground) и `docker compose down` — управляются штатной командой; `down -v` удаляет volume (ожидаемо, документировано).

## R2. Сеть и конфигурация
- `DEP-S4`. Порт публикуется только на Loopback: `127.0.0.1:8080:8080`. Из локальной сети порт недоступен; в контейнере сервис слушает `0.0.0.0:8080`.
- `DEP-S5`. Контейнер работает без доступа в интернет: нет внешних запросов (шрифты, CDN, telemetry, health news); сеть-only через `127.0.0.1`, внешний egress отсутствует (проверка по отсутствии исходящих соединений).
- `DEP-S6`. Конфигурация через env (значения по умолчанию): `PORT=8080`, `DATA_DIR=/data`, `TZ=Europe/Moscow`, `MAX_UPLOAD_MB=4096`, `HR_ZONES`, `HR_MAX`; без `.env` всё поднимается с дефолтами.

## R3. Данные и откат
- `DEP-S7`. Именованный volume `salus-data` хранит `datasets/*.duckdb` + временные; переживает `docker compose down`/`up` и пересоздание контейнера; очистка volume — только `down -v`.
- `DEP-S8`. Рестарт контейнера: active generation отображается без повторного импорта; незавершённый импорт после старта → статус `interrupted` (см. IMP-S14).
- `DEP-S9`. Резервные поколения: текущее + предыдущее (см. IMP-S15); `POST /api/datasets/{id}/activate` работает после рестарта.

## R4. Приватность и операция
- `DEP-S10`. Данные не покидают машину: нет телеметрии, нет внешних вызовов, нет доступа к интернету; API ответы с `Cache-Control: no-store`.
- `DEP-S11`. Лог в stdout (structured), без значений метрик (IMP-S18); логи содержат `event, level, ts, durationMs, counts, errorCode`.
- `DEP-S12`. README: команда сборки/запуска, приём архива (curl), адреса дашбордов и API, бэкап volume, полный сброс данных.

## R5. Восстановление/диагностика
- `DEP-S13`. Если порт занят — compose падает с понятным сообщением (проверка `docker compose logs salus`), README описывает решение.
- `DEP-S14`. Если архив повреждён или xml не parse — контейнер не падает; активный набор прежний (IMP-S13), healthcheck остаётся `healthy`.

## R6. Известные ограничения
- `DEP-S15`. Один пользователь, одно устройство, без auth — осознанное решение (trust boundary: только loopback, вся ответственность за доступ — за пользователем).
- `DEP-S16`. Кнопка «Сброс» не реализуется (только `down -v` + повторный импорт); в README явно написано.
