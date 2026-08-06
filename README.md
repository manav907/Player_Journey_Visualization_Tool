# Player Journey Visualization Tool

Explore player movement, combat, loot, and death patterns across match replays and heatmaps.

## Tech Stack

- Vue 3 + TypeScript
- Vue Router
- Vite
- Element Plus
- TanStack Table
- Canvas 2D rendering
- Python ETL with PyArrow

## Repo Layout

- `src/` - frontend app
- `public/data/` - generated replay JSON loaded by the app
- `scripts/etl.py` - parquet-to-JSON export
- `tests/` - data validation and replay-behavior tests
- `data/telemetry/` - raw match telemetry
- `src/assets/minimaps/` - map images used by the replay and heatmap views

## Requirements

- Node.js 20+ recommended
- Python 3.11+ recommended

## Setup

1. Install frontend dependencies.

```bash
npm install
```

2. Install ETL dependencies.

```bash
python -m pip install -r requirements.txt
```

3. Generate replay JSON from the raw Parquet files.

```bash
python scripts/etl.py --input data/telemetry --output public/data/matches.json
```

Notes:

- The ETL exports all matches by default.
- Use `--limit-matches` only for quick local testing.
- The app first tries to load `public/data/matches.json`.
- If that file is missing, it falls back to `public/data/sample-match.json`.

## Local Development

Start the Vite dev server:

```bash
npm run dev
```

Open:

- `http://localhost:5173/`

Main routes:

- `/#/matches` - match selection
- `/#/matches/:matchId` - replay view
- `/#/heatmap` - event heatmaps
- `/#/player-stats` - per-player aggregated stats

## Local Production Preview

Build the production bundle:

```bash
npm run build
```

Serve the built app locally:

```bash
npm run preview -- --host 127.0.0.1 --port 4173
```

Open:

- `http://127.0.0.1:4173/`

Important:

- The production output is written to `dist/`.
- Do not open `dist/index.html` directly with `file://`.
- The app loads replay data via `fetch('/data/...')`, so it must be served over HTTP.

## Static Hosting Deployment

After building, the app can be hosted as a plain static site.

```bash
npm run build
```

Then either:

- upload the built `dist/` folder, or a zip of its contents, to any static hosting service that accepts drag-and-drop static site deployments
- serve `dist/` locally over HTTP

Example local static hosting command after build:

```bash
python -m http.server 4173 --directory dist
```

Then open:

- `http://127.0.0.1:4173/`

Notes:

- The app uses hash routing, so routes like `/#/matches` and `/#/player-stats` do not require SPA rewrite rules.
- If a host expects the site root rather than a parent folder, upload the contents of `dist/` as the site root.

## Tests

Run the telemetry and replay data tests after installing the Python dependencies.

```bash
python -m unittest discover -s tests
```

## Environment Variables

No environment variables are required by the current implementation.

## Notes

- World coordinates are converted to minimap pixel coordinates during ETL.
- Playback uses normalized sequence time for usability; raw source timestamps are preserved as `rawT`.
- Date filtering uses source-data day folders (for example `February_10` to `February_14`), not generated match `date` export labels.
- Event attribution is limited by the dataset. `Kill`, `Killed`, `BotKill`, and `BotKilled` identify the reporting entity and event location, but they do not provide full attacker-victim reconstruction by themselves.
