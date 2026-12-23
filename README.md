# SALUS

**Human Health Intelligence** — a local-first service for reading your Apple Health export. It imports the `export.zip` you download from the Health app, stores it in DuckDB, and serves a set of monochrome dashboards and a REST API. Everything runs on your machine; nothing leaves it.

![SALUS overview dashboard](assets/screenshots/overview.jpg)

## Quick start

Requirements: Docker (OrbStack on macOS, or any Docker with linux/arm64).

```bash
docker compose up -d --build
curl http://127.0.0.1:8080/api/health
```

Open `http://127.0.0.1:8080/overview`. The port is published on `127.0.0.1` only.

### Import your data

Export everything in the Health app: profile → "Export All Health Data". Then:

```bash
curl -F file=@~/Downloads/export.zip http://127.0.0.1:8080/api/imports
# → 202 {"importId":"imp_…","status":"queued"}

curl http://127.0.0.1:8080/api/imports/imp_…   # status, progress, report
```

The same thing works from the UI: **Settings → Import archive**. After `succeeded`, the dashboards pick up the data automatically. The source archive is deleted once parsed — only the parsed dataset is kept. Re-importing the same archive is a no-op (idempotent by SHA-256), so you can retry safely.

Reset everything: `docker compose down -v && docker compose up -d --build`.

## What it does

- **Import** — streaming parsing of `export.xml` (lxml iterparse): Workout, WorkoutStatistics, ActivitySummary, GPX routes; unit normalization; deduplication; sleep-source merging (picks the most detailed — Watch stages); atomic generation swap (active + rollback); idempotent imports.
- **16 sections + a daily report** (`/day?date=…`) grouped in a collapsible left sidebar (Overview · Physiology · Behaviour · Research · System): Overview, Heart, Sleep, Recovery, Activity, Workouts, Respiratory, Body, Mobility, Environment, Trends, Correlations, Timeline, Reports, Laboratory, Settings. A sticky header holds the current section, global period and dates, comparison period, last import status and theme toggle; the workspace uses the full width on a 12-column grid. Details and remaining limitations: `design/REDESIGN_REPORT.md`.
- **Physiological State Engine** (`app/engine.py`) — seven-domain profile of your current state, hypotheses A–G with evidence levels, historical analogues, a seismic graph, Recovery River, Change Point Atlas, Lag Matrix, Constellation, Phase Space, State Calendar, Biological Barcode, Circadian Overlay, and per-metric data quality. See `design/PHYSIOLOGICAL_ENGINE.md`.
- **A global period** — chosen in the header, stored in the URL and in localStorage, inherited by every section. Priority: URL → saved → last 30 days.
- **Visualizations** — range bands, median ± 1.4826·MAD baselines, calendar and hourly heatmaps, radial clock, stacked bars, histogram, dot plots (SpO₂ without interpolation), scatter, waterfall decomposition of Recovery, bullet charts, GPX route without external maps, elevation profiles.
- **Themes** — dark-first with a light inversion (tokens only, grays only), toggled in the header and remembered in localStorage and `/api/settings`.
- **A REST API** for every section plus raw data: 28 endpoints including `/api/overview`, `/api/sleep`, `/api/workouts`, `/api/report`, `/api/export.csv`. Interactive docs at `/api/docs`.

![Component gallery](assets/screenshots/gallery.jpg)

## Project layout

```
app/
  main.py        FastAPI: routes, upload handling, SPA
  importer.py    export.zip / export.xml / GPX parsing, sleep merge, DuckDB build
  analytics.py   aggregation, overview, recovery, correlations, daily report
  catalog.py     metric catalog, unit normalization
  store.py       state.json, generations, settings, import lock
  engine.py      Physiological State Engine v2.0
  config.py      env configuration
  static/        index.html, gallery.html, css/, js/, local woff2 fonts
design/          design system docs and tokens — see below
openspec/        SDD spec: intent, proposal, specs, design, tasks
tests/           pytest suite and a synthetic fixture generator
Dockerfile, docker-compose.yml, requirements.txt
```

`design/` is the design system: brand identity, philosophy, tokens, metric catalog, visualization catalog, analytics methodology, a QA report, and `REDESIGN_REPORT.md` (interface redesign, calculation fixes, remaining limitations). `openspec/` holds the full specification of the feature set (intent → proposal → specs → tasks) — worth reading if you want to understand what was deliberately built and what was deliberately not.

## Configuration

| Variable        | Default          | Purpose                                        |
|-----------------|------------------|------------------------------------------------|
| `PORT`          | `8080`           | Port inside the container                       |
| `DATA_DIR`      | `/data`          | state, settings, dataset generations           |
| `TZ`            | `Europe/Moscow`  | Timezone used for day grouping and responses    |
| `MAX_UPLOAD_MB` | `0`              | Upload size limit; `0` = unlimited (local app)   |
| `HR_MAX`        | empty            | Max heart rate — enables HR zones               |
| `HR_ZONES`      | empty            | Legacy variable, not used in calculations       |

`HR_MAX` and the sleep target are also set from the UI (Settings).

## Testing

The suite covers 23 scenarios: import, validation errors, sleep, workouts, API smoke tests, settings/zones, generations, rollback, cleanup. Run it in Docker (no local Python deps needed):

```bash
docker run --rm -v "$PWD/tests:/app/tests:ro" -e TZ=Europe/Moscow salus-salus \
  sh -c "pip install -q pytest httpx && pytest -q tests"
```

To generate a synthetic fixture (all data is fabricated — no real health data ships with the repo):

```bash
python3 tests/fixtures/gen_fixture.py --out /tmp/salus-export.zip --days 75
```

## Privacy

- Port is published on `127.0.0.1` only; the service has no credentials of its own and no external requests — no telemetry, no CDN assets, fonts and icons are local files.
- Every API response is `Cache-Control: no-store`.
- The source archive and intermediate files are deleted after parsing. The only thing kept is the parsed dataset in `DATA_DIR`.

## Interface and motion reports

- `design/REDESIGN_REPORT.md` — interface redesign, calculation fixes.
- `design/MOTION_REPORT.md` — kinetic interface, motion tokens, performance notes.
- `design/PROCESSING_REPORT.md` — typographic processing sequence for section loading.

## Known limitations

- Verified against a synthetic 75-day fixture (~17k records). A real 1–2 GB export has not been run through the full pipeline.
- ECG, AFib history, heart-rate notifications, respiratory disturbances, medications/symptoms and reproductive health are not displayed. Import reports `ecg_not_supported` when ECG files are present.
- HR zones are computed as a share of measurements (%), not exact time in zone — they appear only when `HR_MAX` is set.
- Data Lab does not yet implement event annotation on charts; hexbin/ridge/slope chart types are still `planned` (see `design/VISUALIZATION_CATALOG.md`).
- One user, no authentication, loopback only. Mobile layout adapts but the target screen is a desktop.
- Derived indices (Recovery Index, Readiness, Sleep Balance, …) are the SALUS methodology — not medical measurements and not Apple's metrics.

## License

MIT — see [LICENSE](LICENSE).

## Notes for contributors

- The UI and import report are currently in Russian.
- Screenshots in this README come from a running local instance with fabricated data.
