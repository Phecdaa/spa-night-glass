# Contributing to Spa Night Glass

Thanks for your interest in improving **Spa Night Glass**! Contributions, bug reports, visual polish, and Web Audio tuning are very welcome.

## Design Principles

Before submitting a PR, please keep these core principles in mind:

1. **Zero External Dependencies** — Keep the patcher, telemetry hook, CSS, JS, and Web Audio synthesis 100% self-contained using Node.js built-ins and standard browser APIs.
2. **100% Offline & Private** — No remote fonts, CDNs, analytics, or external network requests.
3. **Readability First** — Every atmospheric layer must preserve code and chat legibility (`pointer-events: none`, subtle opacity, and Home → Chat dimming).
4. **Fail-Open Safety** — Any injected hook or lifecycle script must fail silently without ever breaking Antigravity.

## Local Development Workflow

1. Fork and clone the repository to a permanent folder.
2. Run the patcher once (close Antigravity first or pass `-ForceRestart`):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\apply-spa-glass.ps1"
   ```
3. Edit `bundle/spa-glass.css` or `bundle/spa-glass.js`, then press **`Ctrl+R`** inside Antigravity to hot-reload your changes instantly — no re-patch needed.
4. If you edit `scripts/patch-asar.cjs` or `plugin/eau-rouge-mist/*`, re-run `apply-spa-glass.ps1` to test the updated hook/plugin.

## Verification Checklist Before Opening a PR

Run these quick checks from the repo root:

```powershell
node --check scripts/patch-asar.cjs
node --check bundle/spa-glass.js
node --check plugin/eau-rouge-mist/hooks/telemetry-hook.cjs
powershell -NoProfile -ExecutionPolicy Bypass -File ".\apply-spa-glass.ps1" -DryRun
```

Make sure no local backup files (`backups/`) or personal settings (`spa-glass-settings.json`) are staged before committing.
