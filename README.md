<div align="center">

<img src="assets/hero-banner.jpg" alt="Spa Night Glass — Atmospheric Circuit de Spa-Francorchamps layer for Antigravity" width="100%" />

# Spa Night Glass

**Code behind the rain-streaked glass of a dark F1 paddock overlooking Circuit de Spa-Francorchamps.**

A lightweight, directly injected full-window atmospheric & procedural audio layer for **Antigravity Desktop** on Windows — with zero external dependencies, zero sidecar tabs, and 100% readable code and chat columns.

[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0C1310?style=flat-square&logo=windows&logoColor=F0C36D&labelColor=141917&color=D8A24A)](https://github.com/Phecdaa/spa-night-glass)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-3FA36B?style=flat-square&labelColor=141917)](https://github.com/Phecdaa/spa-night-glass)
[![Release v1.0.0](https://img.shields.io/badge/Release-v1.0.0-D8A24A?style=flat-square&labelColor=141917)](https://github.com/Phecdaa/spa-night-glass/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-9ACBB2?style=flat-square&labelColor=141917)](LICENSE)

[Preview](#live-preview) · [Features](#features) · [Quick Install](#quick-install-1-click) · [Controls](#controls-spa-cockpit-deck) · [Architecture](#how-it-works) · [FAQ](#faq) · [Restore](#updating--restoring)

</div>

---

## Live Preview

<div align="center">
  <img src="assets/cockpit-preview.png" alt="Spa Night Glass live preview showing rain, floodlights, live Spa-Francorchamps radar, and the bottom-right SPA Cockpit Deck" width="100%" />
  <br />
  <sub><em>Live capture of <code>spa-glass.css</code> + <code>spa-glass.js</code> composited over the bundled <strong>Eau Rouge Mist</strong> theme — showing AI-reactive marshal LEDs (<code>PUSH LAP · WORKING</code>), live 512-sample Spa radar, diagonal rain, wet kerb reflections, and the compact <code>SPA</code> Cockpit Deck.</em></sub>
</div>

---

## Why Spa Night Glass?

| Pillar | How It Works |
| --- | --- |
| **100% Readable UI** | Dual transparent `<canvas>` layers composite via `mix-blend-mode: screen` with `pointer-events: none` and automatic ~60% Home → Chat dimming so code and conversations stay razor sharp. |
| **Zero Dependencies** | Pure HTML5 Canvas, Web Audio API synthesis, and Node.js built-ins. Zero `npm install`, zero CDN calls, zero external audio files. |
| **Low Overhead** | Static horizon elements (hills, towers, gantry, mullions, sill) render once to an offscreen cache; animations auto-pause when hidden, in `Calm` mode, or under `prefers-reduced-motion`. |
| **Safe & Reversible** | Automatically backs up your pristine `app.asar`, pre-compiles patched JS via `vm.Script`, verifies SHA-256 block hashes before swapping, and restores cleanly in one command. |

---

## Features

- **Behind-the-Glass Paddock Scene** — 2-layer misty Ardennes pine hills with drifting valley mist, slender lattice stadium floodlight towers, Start/Finish pitwall gantry, 3 AI-reactive marshal LED panels, iconic Spa red/yellow wet asphalt kerb reflections positioned safely below the composer, and thin paddock window mullions.
- **Living Rain & Passing F1 Cars** — Diagonal wind-swelled rain streaks, clinging glass droplets that catch passing headlight/taillight bokeh, slow gravity rivulets, and solo or 2-car staggered passing F1 cars with **4 Hz blinking FIA rain lights** and billowing rooster-tail spray.
- **Minimalist Live Spa-Francorchamps Radar** — 512-sample arc-length spline with adaptive 60 FPS motion, `0–20` drivers (default `5`), corner braking, slipstream/DRS, critically-damped lateral overtaking, tapered comet trails, and interactive sector hover glow. Automatically dims and tucks into the upper-right negative space in Chat.
- **Rain-Glass Touch & Mist Halo Cursor** — Zero noisy ribbon trails: moving the pointer softly casts a warm mist-clearing glass halo, gently nudges/illuminates nearby clinging droplets, and emits a subtle glass ripple on click. Fades cleanly away when still.
- **Harmonized Cockpit Typing & Scroll FX** — `2px` 14-segment Rev-LED strip (with purple upshift pulse on `Enter`), subtle carbon brake thermal underglow, live throttle telemetry micro-trace, sparse titanium sparks, and scroll slipstream edge reflections.
- **Procedural Web Audio Engine (Muted by Default)** — Master limiter (`DynamicsCompressorNode`), **5.5–8s 3-phase F1 passes** echoing through a stereo Ardennes valley delay bus, **`Warm V6` / `Classic V10`** engine modes, subtle distant circuit hum (scales with `Drivers > 0`), wind-swelled rain + continuous patter + droplet taps + `Wet`-only distant thunder, warm paddock HVAC bed, and soft AI-state **Pit Radio Chimes**.
- **AI-Reactive Pitwall Sync** — Bundled `eau-rouge-mist` plugin streams Antigravity lifecycle states (`IDLE`, `WORKING`, `WAITING_FOR_REVIEW`, `DONE`, `ERROR`) to floodlights, marshal LEDs, radar pace, and subtle pit-radio chimes.
- **Tabbed Compact Cockpit Deck (`Scene` | `Audio` | `FX`)** — Crisp dark-glass popover anchored in the bottom-right corner with quick `Audio` & `Calm` header buttons, amber progress-fill sliders, and persistent settings mirrored to `spa-glass-settings.json`.

---

## Requirements

- **Windows 10 / 11** with **Antigravity Desktop** installed (`%LOCALAPPDATA%\Programs\Antigravity`).
- **Node.js** available on `PATH` (used only by the local zero-dependency ASAR patcher and lifecycle telemetry hook).

---

## Quick Install (1-Click)

1. **Clone or download** this repository to a **permanent folder** (for example, `C:\Users\<you>\.gemini\spa-night-glass`):
   ```powershell
   git clone https://github.com/Phecdaa/spa-night-glass.git
   cd spa-night-glass
   ```
   > **Important:** Do not delete or move the folder after applying, because Antigravity loads `bundle/spa-glass.css` and `bundle/spa-glass.js` directly from it.

2. **Close Antigravity**, then run the installer in PowerShell:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\apply-spa-glass.ps1"
   ```

   | Flag | Description |
   | --- | --- |
   | `-ForceRestart` | Automatically closes running Antigravity processes, applies the patch, and relaunches Antigravity. |
   | `-DryRun` | Tests ASAR patching and SHA-256 verification without modifying your Antigravity installation. |
   | `-SkipPlugin` | Skips installing/updating the bundled `eau-rouge-mist` dark theme & telemetry plugin. |
   | `-AntigravityDir <path>` | Custom Antigravity install directory if not in `%LOCALAPPDATA%\Programs\Antigravity`. |

3. **Launch Antigravity** and select **`Settings → Appearance → Preset → Eau Rouge Mist`** (recommended matching dark theme). Click the **`SPA`** pill in the bottom-right corner to tune weather, drivers, audio, and FX.

---

## Controls (`SPA` Cockpit Deck)

| Tab | Controls |
| --- | --- |
| **Scene** | `Track Time` (`Overcast` / `Dusk` / `Night`), `Track Condition` (`Dry` / `Inter` / `Wet`), `Drivers on Track` (`0–20`) |
| **Audio** | Audio toggle (`Muted` / `Armed` / `Live`), `Engine Character` (`Warm V6` / `Classic V10`), `Rain on Glass`, `F1 Valley Flyby`, `Pitlane & Radio` |
| **FX** | `Rain-Glass Cursor`, `Cockpit Typing FX`, `Scroll Slipstream`, `Spa Radar`, `Floodlights & AI Sync` |

Quick header buttons toggle **Audio** and **`Calm / Pause`** (freezes canvas motion while letting ambient audio continue).

---

## How It Works

```mermaid
flowchart LR
  A["apply-spa-glass.ps1"] -->|"1. Pristine backup"| B["backups/app.asar.*.bak"]
  A -->|"2. SHA-256 + vm.Script verify"| C["scripts/patch-asar.cjs"]
  A -->|"3. Install/update theme & hook"| D["plugin/eau-rouge-mist"]
  C -->|"Fail-open loader hook"| E["Antigravity resources/app.asar"]
  E -->|"Hot-loads on Ctrl+R"| F["bundle/spa-glass.css + spa-glass.js"]
  D -->|"agent-telemetry.json"| E
```

---

## Updating & Restoring

- **After editing `bundle/spa-glass.css` or `bundle/spa-glass.js`:** Press **`Ctrl+R`** in Antigravity — no re-patch required.
- **After an Antigravity auto-update:** Re-run `apply-spa-glass.ps1`. It detects the new unpatched `app.asar`, creates a fresh versioned backup, and re-applies the hook idempotently while preserving `spa-glass-settings.json`.
- **1-Click Restore to Stock Antigravity:**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File ".\restore-antigravity.ps1"
  ```
  Pass `-RemovePlugin` for a full clean uninstall that also removes `%USERPROFILE%\.gemini\config\plugins\eau-rouge-mist`. A built-in version-mismatch guard prevents accidentally downgrading `app.asar` after an update (pass `-Force` only to override).

---

## FAQ

<details>
<summary><strong>Why is audio muted when I first install it?</strong></summary>
<br />
Audio starts muted by design so it never surprises you in a quiet workspace. Click the <strong>SPA</strong> pill (bottom-right) and toggle Audio in the header or under the <strong>Audio</strong> tab. Once unmuted, Chromium unlocks Web Audio on your next click or keypress.
</details>

<details>
<summary><strong>What happens when Antigravity updates automatically?</strong></summary>
<br />
Antigravity updates replace <code>resources\app.asar</code> cleanly, returning the app to stock. Simply run <code>apply-spa-glass.ps1</code> again to back up the new version and re-enable Spa Night Glass with all your saved settings intact.
</details>

<details>
<summary><strong>Does it impact coding performance or battery life?</strong></summary>
<br />
Static background layers are cached once on an offscreen canvas, animations automatically pause when Antigravity is minimized/hidden or in <strong>Calm</strong> mode, and OS <code>prefers-reduced-motion</code> is respected automatically.
</details>

<details>
<summary><strong>Can I move the folder later?</strong></summary>
<br />
Yes — move the folder to the new permanent location, then re-run <code>apply-spa-glass.ps1</code> so the injected hook updates its bundle path idempotently.
</details>

---

## Privacy & Security

- **100% Local & Offline:** Zero external network requests, zero analytics/tracking, and zero third-party npm dependencies. All visuals, SVG icons, and Web Audio synthesis run locally on your machine.
- **Verified & Reversible Patching:** Before swapping `resources\app.asar`, `scripts/patch-asar.cjs` pre-compiles patched JS (`vm.Script`), recalculates ASAR SHA-256 block integrity hashes, and verifies archive size and checksums.
- **Fail-Open Design:** Both the renderer loader and the companion lifecycle hook fail open so Antigravity continues working normally even if a file is missing or modified.

---

## Contributing

Contributions, visual polish, and audio tuning are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for the hot-reload workflow and [CHANGELOG.md](CHANGELOG.md) for release history.

---

## Disclaimer

Spa Night Glass is an **unofficial community modification** and is not affiliated with, endorsed by, or supported by Google or Antigravity. It locally patches `resources\app.asar` on your machine; while `apply-spa-glass.ps1` automatically creates a verified pristine backup and `restore-antigravity.ps1` provides 1-click rollback, modifying application binaries is done **at your own risk**.

---

## License

Released under the [MIT License](LICENSE).
