# Studio bridge

Node 22.13+ with native HTTP, fetch and SQLite. In `bridge/`, run `npm install && npm run build && npm start`. The default origin is `http://127.0.0.1:8787`. The CLI stores presets and terminal jobs (including source, transcript, and output) locally in `studio.sqlite`; the waiting queue is in memory. `createBridge()` uses an isolated in-memory database by default. `PORT` and `QUEUE_CONCURRENCY` override 8787 and 2.

Without `UPSTREAM_BASE_URL`, jobs use deterministic offline simulation. To proxy, set that variable to the service origin **without** `/api`. The default `UPSTREAM_ENGINE` is `bilinote`; set `MODEL_ID` and `PROVIDER_ID` to identifiers configured at that service or pass `model_name` and `provider_id` on the job. For `media2doc`, provide a filename already staged in upstream storage or a `prefetched_transcript`. The bridge does not upload browser files. Configure the selected upstream itself for model access. Proxy errors fail the job rather than generating a simulated article.

- `GET /api/health` returns `status`, `mode`, and `queue` counters.
- `GET /api/presets` returns an array. `POST /api/presets` accepts `{name, style, prompt}`; delete with `DELETE /api/presets/:id`.
- `POST /api/jobs` accepts a `GenerateNoteRequest` (or `source_url_or_file`, optional `preset_id`) and returns the queued job with HTTP 202. Send `{jobs: [...]}` for an ordered batch of up to 100. `GET /api/jobs` lists jobs and `GET /api/jobs/:id` returns one.
- `GET /api/jobs/:id/events` streams named SSE events: `log` and job snapshots (`progress`, `completed`, `failed`, `cancelled`). Close EventSource on any terminal event. `POST /api/jobs/:id/cancel` stops local processing and polling; cancellation maps to `stage: failed, error: cancelled`. Already submitted upstream work may continue.

The same routes accept `/api/bridge` in place of `/api`. Use `npm test -- --run` for loopback integration tests, including stub HTTP upstreams. No external services are required.
