# Desktop packaging harness

This directory contains a zero-secret packaging harness for **SuperAI Media2Article Studio**.
The Python launcher is the smallest supported desktop path: it serves the already-built
`dist/` folder and uses `pywebview` when available. Without pywebview it uses only the
Python standard library and opens the local static fallback in the default browser.

## Local smoke test

```bash
(cd /work && npm run build)
python3 -I -m unittest discover -s /work/desktop -v
python3 -I /work/desktop/pywebview_launcher.py --dist-dir /work/dist --port 0
```

The bridge remains a separate local process (`cd bridge && npm start`). Do not bind the
bridge or launcher to a public interface unless an explicit deployment security review
has approved it.

## Electron builds

`electron-config.json` is an electron-builder configuration for Windows NSIS `.exe` and
macOS `.dmg` artifacts. A production Electron host must provide `desktop/electron-main.js`
(or replace `extraMetadata.main` with the project's approved host) and load only the
local built assets. Example packaging commands, after installing Electron and
`electron-builder` as development dependencies, are:

```bash
npx electron-builder --config desktop/electron-config.json --win
npx electron-builder --config desktop/electron-config.json --mac
```

Builds are intentionally unsigned in this harness. Configure signing in the CI secret
store, never in this repository or in JSON. Keep API keys, cookies, provider tokens,
certificates, and private hostnames out of source, artifacts, and logs. Runtime
configuration belongs in the local Settings UI or the user's environment.

## Release checklist

1. Run root and bridge build/test suites.
2. Confirm `dist/index.html` exists and contains no credentials.
3. Run the desktop unittest suite.
4. Use platform-native code-signing/notarization secrets supplied by CI.
5. Test a packaged app with Demo Mode before testing an authorized local upstream.
