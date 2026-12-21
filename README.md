# Spa Night Glass

A lightweight, directly injected full-window atmospheric layer for **Antigravity** on Windows — coding behind the rain-streaked glass of a dark paddock overlooking **Circuit de Spa-Francorchamps**.

Zero pixel art, zero separate sidecar tabs, zero external npm dependencies, and 100% readable code and chat columns.

---

## Highlights

- **Behind-the-Glass Paddock Scene** — 2-layer misty Ardennes pine hills with drifting valley mist, slender lattice stadium floodlight towers, Start/Finish pitwall gantry, 3 AI-reactive marshal LED panels, iconic Spa red/yellow wet asphalt kerb reflections positioned safely below the composer, and thin paddock window mullions.
- **Living Rain & Passing F1 Cars** — Diagonal exterior rain streaks, clinging glass droplets that catch passing headlight/taillight bokeh, slow gravity rivulets, and solo or 2-car staggered passing F1 cars with **4 Hz blinking FIA rain lights** and billowing rooster-tail spray.
- **Minimalist Live Spa-Francorchamps Radar** — 512-sample arc-length spline with silky adaptive 60 FPS motion, `0–20` drivers (default `5`), corner braking, slipstream/DRS, critically-damped lateral overtaking, tapered comet trails, and interactive sector hover glow. Automatically dims ~60% and tucks into the upper-right negative space in Chat.
- **Rain-Glass Touch & Mist Halo Cursor** — Zero noisy ribbon trails: moving the pointer softly casts a warm mist-clearing glass reflection halo, gently nudges/illuminates nearby clinging droplets, and emits a subtle glass ripple on click. Fades completely away when still.
- **Harmonized Cockpit Typing & Scroll FX** — `2px` 14-segment Rev-LED strip (with purple upshift pulse on `Enter`), subtle carbon brake thermal underglow, live throttle telemetry micro-trace, sparse titanium sparks, and scroll slipstream edge reflections.
- **Extended Procedural Paddock Audio (Default Muted)** — Zero-dependency Web Audio API engine with master limiter (`DynamicsCompressorNode`), **5.5–8s 3-phase F1 passes** echoing through a stereo Ardennes valley delay bus, **`Warm V6` / `Classic V10`** engine modes, subtle distant circuit hum (scales with `Drivers > 0`), wind-swelled rain + continuous patter + droplet taps + `Wet`-only distant thunder, warm paddock HVAC bed, and soft AI-state **Pit Radio Chimes**.
- **Tabbed Compact Cockpit Deck (`Scene` | `Audio` | `FX`)** — Crisp dark-glass popover anchored cleanly in the bottom-right corner with quick `Audio` & `Calm` header controls, amber progress-fill sliders, and persistent settings mirrored to `spa-glass-settings.json` (debounced 400 ms).
- **Static-Layer Caching & Auto-Pause** — Horizon, towers, gantry, kerbs, mullions, and sill are cached on an offscreen `<canvas>` for low CPU/GPU overhead; pauses automatically when hidden or in `Calm` mode, and respects `prefers-reduced-motion`.

---

## Requirements

- **Windows** with **Antigravity Desktop** installed (`%LOCALAPPDATA%\Programs\Antigravity`).
- **Node.js** available on `PATH` (used only by the local zero-dependency ASAR patcher).

---

## Quick Install (1-Click)

1. Clone or download this repository to a **permanent folder** (for example, `C:\Users\<you>\.gemini\spa-night-glass`).
   > **Important:** Do not delete or move the folder after applying, because Antigravity loads `bundle/spa-glass.css` and `bundle/spa-glass.js` directly from it.
2. Close **Antigravity**, then run in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\apply-spa-glass.ps1"
```

- Automatically backs up your untouched `resources\app.asar` into `backups\`.
- Installs or updates the lightweight companion theme + telemetry hook plugin (`plugin\eau-rouge-mist`) at `%USERPROFILE%\.gemini\config\plugins\eau-rouge-mist` (pass `-SkipPlugin` to opt out).
- Safely patches `dist/utils.js` with a small delimited, fail-open loader hook and verifies SHA-256 integrity + JS syntax before swapping.
- Pass `-ForceRestart` to close and relaunch Antigravity automatically, or `-DryRun` to test without modifying Antigravity.

3. Launch **Antigravity** and press **`Settings → Appearance → Preset → Eau Rouge Mist`** (optional recommended dark palette).

---

## Updating & Restoring

- **After editing `bundle/spa-glass.css` or `bundle/spa-glass.js`:** Press **`Ctrl+R`** in Antigravity — no re-patch required.
- **After an Antigravity auto-update:** Re-run `apply-spa-glass.ps1`. It detects the new unpatched `app.asar`, creates a fresh versioned backup, and re-applies the hook idempotently while keeping your `spa-glass-settings.json` intact.
- **1-Click Restore to Stock Antigravity:**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\restore-antigravity.ps1"
```

  Includes a version-mismatch guard to prevent accidentally downgrading `app.asar` after an update (pass `-Force` only if you intentionally want to override). Pass `-RemovePlugin` to also remove the companion `eau-rouge-mist` plugin from `%USERPROFILE%\.gemini\config\plugins\eau-rouge-mist`.

---

## Controls (`SPA` Pill — Bottom-Right)

| Tab | Controls |
| --- | --- |
| **Scene** | `Track Time` (`Overcast` / `Dusk` / `Night`), `Track Condition` (`Dry` / `Inter` / `Wet`), `Drivers on Track` (`0–20`) |
| **Audio** | Audio status/mute button (`Muted` / `Armed` / `Live`), `Engine Character` (`Warm V6` / `Classic V10`), `Rain on Glass`, `F1 Valley Flyby`, `Pitlane & Radio` |
| **FX** | `Rain-Glass Cursor`, `Cockpit Typing FX`, `Scroll Slipstream`, `Spa Radar`, `Floodlights & AI Sync` |

Quick header buttons toggle **Audio** and **`Calm / Pause`** (freezes canvas motion while letting ambient audio continue).

---

## Privacy & Security

- **100% Local & Offline:** Zero external network requests, zero analytics/tracking, and zero third-party npm dependencies. All visuals, SVG icons, and Web Audio synthesis are generated locally on your machine.
- **Verified & Reversible Patching:** Before swapping `resources\app.asar`, `scripts/patch-asar.cjs` pre-compiles the patched JS (`vm.Script`), recalculates ASAR SHA-256 block integrity hashes, and verifies archive size and checksums.
- **Fail-Open Design:** Both the renderer loader and the companion lifecycle hook fail open so Antigravity continues working normally even if a file is missing or edited.

---

## Disclaimer

Spa Night Glass is an **unofficial community modification** and is not affiliated with, endorsed by, or supported by Google or Antigravity. It locally patches `resources\app.asar` on your machine; while `apply-spa-glass.ps1` automatically creates a verified pristine backup and `restore-antigravity.ps1` provides 1-click rollback, modifying application binaries is done **at your own risk**.

---

## License

[MIT](LICENSE)
