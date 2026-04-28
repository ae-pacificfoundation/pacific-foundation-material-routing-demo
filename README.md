# Pacific Foundation Material Routing Decision Tool

Standalone estimator web app plus deterministic TypeScript rules engine for material-order routing.

## Run

```bash
/Users/araneversman/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/start-server.mjs
```

Open `http://localhost:4173`.

The starter launches a detached local server so it survives terminal stream disconnects. Runtime files live in `.server/`:

- `.server/server.pid`: current server process id
- `.server/server.log`: server output and errors

Useful commands:

```bash
/Users/araneversman/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/status-server.mjs
/Users/araneversman/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/stop-server.mjs
```


## Test

```bash
/Users/araneversman/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test tests/*.test.ts
```

## Structure

- `src/engine.ts`: source rules engine for future reuse.
- `src/engine.js`: browser-compatible module used by the UI.
- `src/config/tax-rules.json`: editable tax assumptions, thresholds, source URLs, and documentation requirements.
- `src/config/yards.json`: editable yard list, handling costs, and default transfer costs.
- `src/main.js`: browser UI wiring and decision packet export.

The tool estimates compliant landed cost. It does not provide tax advice or final exemption determinations.
