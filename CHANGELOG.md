# Changelog

All notable changes to **Spa Night Glass** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-21

### Added
- **Behind-the-Glass Paddock Scene**: 2-layer misty Ardennes pine hills, drifting valley mist, lattice stadium floodlight towers, Start/Finish pitwall gantry, 3 AI-reactive marshal LED panels, wet Spa red/yellow kerb reflections, and paddock glass mullions cached on an offscreen canvas.
- **Living Rain & Passing F1 Cars**: Diagonal wind-swelled rain streaks, clinging glass droplets reacting to cursor touch and headlight/taillight bokeh, slow gravity rivulets, and solo or 2-car staggered passing F1 cars with 4 Hz blinking FIA rain lights and wet spray.
- **Adaptive 60 FPS Spa-Francorchamps Radar**: 512-sample arc-length spline supporting `0–20` drivers, corner braking, slipstream/DRS, critically-damped lateral overtaking, tapered comet tails, and sector hover glow with automatic Home-to-Chat dimming.
- **Rain-Glass Touch & Cockpit FX**: Mist-clearing glass cursor halo with click ripples, 14-segment composer Rev-LED strip with purple upshift flash, carbon brake thermal underglow, live throttle micro-trace, sparse titanium sparks, and scroll slipstream edge reflections.
- **Procedural Web Audio Engine (Muted by Default)**: Zero-dependency Web Audio synthesizer with master limiter, `Warm V6` and `Classic V10` 3-phase valley-echo F1 passes, distant circuit hum, wind-swelled rain + patter + droplet taps + `Wet`-only thunder, paddock HVAC ambience, and AI-state Pit Radio chimes.
- **Tabbed Compact Cockpit Deck (`SPA` Pill)**: `Scene`, `Audio`, and `FX` tabs with quick `Audio` and `Calm / Pause` header toggles, persistent settings mirrored to `spa-glass-settings.json`, auto-pause on tab hide, and `prefers-reduced-motion` support.
- **Companion Theme & Lifecycle Plugin (`eau-rouge-mist`)**: Ardennes Pine / Tungsten Amber dark palette plus a fail-open lifecycle telemetry hook.
- **Safe Zero-Dependency ASAR Patcher & 1-Click Scripts**: `apply-spa-glass.ps1`, `restore-antigravity.ps1` (with `-RemovePlugin` and version-mismatch guard), and `scripts/patch-asar.cjs` with `vm.Script` pre-compile and SHA-256 integrity verification.
