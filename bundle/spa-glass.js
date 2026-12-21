/* ==========================================================================
   Spa Night Glass — Direct-Injected Atmospheric F1 Pitwall Engine
   Zero dependencies | Pooled HTML5 Canvas (Adaptive 60 FPS) | Web Audio API
   Circuit de Spa-Francorchamps live telemetry, CFD streamlines, cockpit FX
   ========================================================================== */
(function SpaNightGlass() {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.top && window.self && window.top !== window.self) return;
  if (window.__SPA_GLASS_MOUNTED__) return;
  window.__SPA_GLASS_MOUNTED__ = true;

  // --------------------------------------------------------------------------
  // 1. Settings & Debounced Persistence (localStorage + main-process mirror)
  // --------------------------------------------------------------------------
  const STORAGE_KEY = "spa-night-glass.settings.v1";
  const SYNC_PREFIX = "__SPA_GLASS_SYNC__:";

  const DEFAULT_SETTINGS = {
    time: "night", // "overcast" | "dusk" | "night"
    weather: "inter", // "dry" | "inter" | "wet"
    drivers: 5, // 0..20
    engineMode: "v6", // "v6" | "v10"
    muted: true,
    volRain: 0.55,
    volFlyby: 0.45,
    volPitlane: 0.35,
    fxCfd: true,
    fxTyping: true,
    fxScroll: true,
    fxRadar: true,
    fxFloodlights: true,
    calm: false,
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function sanitizeSettings(raw) {
    const out = Object.assign({}, DEFAULT_SETTINGS);
    if (!raw || typeof raw !== "object") return out;
    if (raw.time === "overcast" || raw.time === "dusk" || raw.time === "night") out.time = raw.time;
    if (raw.weather === "dry" || raw.weather === "inter" || raw.weather === "wet") out.weather = raw.weather;
    if (typeof raw.drivers === "number" && isFinite(raw.drivers)) out.drivers = clamp(Math.round(raw.drivers), 0, 20);
    if (raw.engineMode === "v6" || raw.engineMode === "v10") out.engineMode = raw.engineMode;
    if (typeof raw.muted === "boolean") out.muted = raw.muted;
    if (typeof raw.volRain === "number" && isFinite(raw.volRain)) out.volRain = clamp(raw.volRain, 0, 1);
    if (typeof raw.volFlyby === "number" && isFinite(raw.volFlyby)) out.volFlyby = clamp(raw.volFlyby, 0, 1);
    if (typeof raw.volPitlane === "number" && isFinite(raw.volPitlane)) out.volPitlane = clamp(raw.volPitlane, 0, 1);
    if (typeof raw.fxCfd === "boolean") out.fxCfd = raw.fxCfd;
    if (typeof raw.fxTyping === "boolean") out.fxTyping = raw.fxTyping;
    if (typeof raw.fxScroll === "boolean") out.fxScroll = raw.fxScroll;
    if (typeof raw.fxRadar === "boolean") out.fxRadar = raw.fxRadar;
    if (typeof raw.fxFloodlights === "boolean") out.fxFloodlights = raw.fxFloodlights;
    if (typeof raw.calm === "boolean") out.calm = raw.calm;
    return out;
  }

  function loadInitialSettings() {
    const boot = window.__SPA_GLASS_BOOTSTRAP__;
    if (boot && boot.settings && typeof boot.settings === "object") {
      return sanitizeSettings(boot.settings);
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return sanitizeSettings(JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  const settings = loadInitialSettings();
  let lastSyncedJson = JSON.stringify(settings);
  let syncTimer = null;

  function applyRootAttributes() {
    const root = document.documentElement;
    if (!root) return;
    root.setAttribute("data-spa-glass", "on");
    root.setAttribute("data-spa-time", settings.time);
    root.setAttribute("data-spa-weather", settings.weather);
  }

  function persistSettings() {
    const serialized = JSON.stringify(settings);
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch (_) {}
    if (serialized === lastSyncedJson) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      const latest = JSON.stringify(settings);
      if (latest === lastSyncedJson) return;
      lastSyncedJson = latest;
      try {
        console.debug(SYNC_PREFIX + latest);
      } catch (_) {}
    }, 350);
  }

  let hubRoot = null;
  let hubBtn = null;
  let hubDot = null;
  let popoverEl = null;
  let statusEl = null;
  let muteBtn = null;
  let quickAudioBtn = null;
  let calmBtn = null;
  let popoverOpen = false;
  let activeTab = "scene";
  let audioArmed = false;

  // --------------------------------------------------------------------------
  // 2. Hybrid AI State Machine (Telemetry Hook + DOM MutationObserver)
  // --------------------------------------------------------------------------
  const AI_LABELS = {
    IDLE: "TRACK CLEAR · STANDBY",
    WORKING: "PUSH LAP · WORKING",
    WAITING_FOR_REVIEW: "YELLOW FLAG · REVIEW",
    DONE: "PURPLE SECTOR · DONE",
    ERROR: "RED FLAG · ERROR",
  };

  let aiState = "IDLE";
  let lastHookState = "IDLE";
  let lastHookAt = 0;
  let lastHookPendingAt = 0;
  let lastHookPendingTool = null;
  let purpleFlashUntil = 0;
  let prevEffectiveState = "IDLE";

  // Pre-allocated RGB targets for smooth floodlight transitions
  const colorState = { r: 216, g: 162, b: 74, a: 0.22 };

  const TIME_PALETTES = {
    night: {
      tint: [18, 42, 32, 0.14],
      horizon: [216, 162, 74, 0.08],
      floodBoost: 1.0,
      rainRgb: [210, 228, 220],
      rainAlphaScale: 1.0,
      trackRgb: [228, 236, 230],
    },
    dusk: {
      tint: [155, 96, 48, 0.18],
      horizon: [240, 168, 92, 0.12],
      floodBoost: 0.92,
      rainRgb: [236, 216, 188],
      rainAlphaScale: 0.92,
      trackRgb: [240, 228, 206],
    },
    overcast: {
      tint: [96, 124, 126, 0.22],
      horizon: [168, 192, 196, 0.11],
      floodBoost: 0.78,
      rainRgb: [214, 230, 232],
      rainAlphaScale: 0.88,
      trackRgb: [224, 236, 238],
    },
  };

  const STATE_COLORS = {
    IDLE: [216, 162, 74, 0.22],
    WORKING: [63, 185, 118, 0.27],
    WAITING_FOR_REVIEW: [228, 168, 44, 0.25],
    DONE: [155, 107, 255, 0.28],
    ERROR: [214, 78, 78, 0.26],
  };

  let lastChimeAt = 0;

  function setAiState(next, fromHook) {
    const valid = next === "WORKING" || next === "WAITING_FOR_REVIEW" || next === "DONE" || next === "ERROR" ? next : "IDLE";
    if (fromHook) {
      lastHookState = valid;
      lastHookAt = Date.now();
    }
    const changed = valid !== prevEffectiveState;
    if (valid === "DONE" && prevEffectiveState !== "DONE") {
      purpleFlashUntil = performance.now() + 2500;
    }
    aiState = valid;
    prevEffectiveState = valid;
    if (changed && (valid === "WAITING_FOR_REVIEW" || valid === "DONE" || valid === "ERROR")) {
      const nowMs = Date.now();
      if (nowMs - lastChimeAt > 2500) {
        lastChimeAt = nowMs;
        const kind = valid === "WAITING_FOR_REVIEW" ? "review" : valid === "DONE" ? "done" : "error";
        try { playPitRadioChime(kind); } catch (_) {}
      }
    }
    updateStatusUI();
  }

  function ingestTelemetry(payload) {
    if (!payload || typeof payload !== "object") return;
    const rawState = String(payload.state || "IDLE").toUpperCase();
    lastHookPendingAt = Number(payload.pendingAt || 0);
    lastHookPendingTool = payload.pendingTool || null;
    const updatedAt = Number(payload.updatedAt || Date.now());
    // Ignore stale DONE older than 5s on cold load
    if (rawState === "DONE" && Date.now() - updatedAt > 5000) {
      setAiState("IDLE", true);
      return;
    }
    setAiState(rawState, true);
  }

  window.__SPA_GLASS_ON_TELEMETRY__ = ingestTelemetry;

  if (window.__SPA_GLASS_BOOTSTRAP__ && window.__SPA_GLASS_BOOTSTRAP__.telemetry) {
    ingestTelemetry(window.__SPA_GLASS_BOOTSTRAP__.telemetry);
  }

  // Debounced DOM MutationObserver fallback
  let domCheckTimer = null;
  let domObserver = null;

  function probeDomAiState() {
    const now = Date.now();
    // Stale pending tool call likely awaits user approval
    if (lastHookState === "WORKING" && lastHookPendingTool && lastHookPendingAt > 0 && now - lastHookPendingAt > 8000) {
      if (aiState !== "WAITING_FOR_REVIEW") setAiState("WAITING_FOR_REVIEW", false);
      return;
    }
    // Auto-decay stale WORKING state if no hook event arrived in 90s and no stop button is visible
    if (aiState === "WORKING" && lastHookAt > 0 && now - lastHookAt > 90000) {
      let hasStop = false;
      try {
        const stopBtn = document.querySelector(
          'button[aria-label*="Stop" i], button[aria-label*="Cancel generation" i], button[data-testid*="stop" i], button[title*="Stop generating" i]'
        );
        hasStop = Boolean(stopBtn && stopBtn.offsetParent !== null);
      } catch (_) {}
      if (!hasStop) {
        setAiState("IDLE", false);
        return;
      }
    }
    // Give authoritative hook telemetry priority for 12s after an update
    if (now - lastHookAt < 12000 && lastHookAt > 0) return;

    let detected = "IDLE";
    try {
      const stopBtn = document.querySelector(
        'button[aria-label*="Stop" i], button[aria-label*="Cancel generation" i], button[data-testid*="stop" i], button[title*="Stop generating" i]'
      );
      if (stopBtn && stopBtn.offsetParent !== null) {
        detected = "WORKING";
      } else {
        const reviewBanner = document.querySelector(
          '[data-testid*="approval" i], [data-testid*="permission" i], [aria-label*="Approve" i]'
        );
        if (reviewBanner && reviewBanner.offsetParent !== null) {
          detected = "WAITING_FOR_REVIEW";
        }
      }
    } catch (_) {}
    if (detected !== aiState) {
      setAiState(detected, false);
    }
  }

  function startDomObserver() {
    if (domObserver || typeof MutationObserver !== "function" || !document.body) return;
    domObserver = new MutationObserver(() => {
      if (domCheckTimer) return;
      domCheckTimer = setTimeout(() => {
        domCheckTimer = null;
        probeDomAiState();
        attachComposerIfNeeded();
      }, 250);
    });
    try {
      domObserver.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
  }

  // --------------------------------------------------------------------------
  // 3. Dual Transparent Full-Window Canvases (screen-blended over opaque UI)
  // --------------------------------------------------------------------------
  const ambientCanvas = document.createElement("canvas");
  ambientCanvas.id = "spa-glass-ambient-canvas";
  ambientCanvas.setAttribute("aria-hidden", "true");
  const ambientCtx = ambientCanvas.getContext("2d", { alpha: true });

  const fxCanvas = document.createElement("canvas");
  fxCanvas.id = "spa-glass-fx-canvas";
  fxCanvas.setAttribute("aria-hidden", "true");
  const fxCtx = fxCanvas.getContext("2d", { alpha: true });

  // Offscreen static backdrop cache (hills, towers, gantry frame, fence, mullions, sill)
  const staticLayerCanvas = document.createElement("canvas");
  const staticLayerCtx = staticLayerCanvas.getContext("2d", { alpha: true });
  let staticCacheKey = "";
  let kerbGradRed = null;
  let kerbGradYellow = null;

  const slipLeft = document.createElement("div");
  slipLeft.id = "spa-glass-slipstream-left";
  slipLeft.setAttribute("aria-hidden", "true");

  const slipRight = document.createElement("div");
  slipRight.id = "spa-glass-slipstream-right";
  slipRight.setAttribute("aria-hidden", "true");

  function mountBaseLayers() {
    const parent = document.body || document.documentElement;
    // Always append at end of body so layers sit above opaque React containers
    parent.appendChild(ambientCanvas);
    parent.appendChild(slipLeft);
    parent.appendChild(slipRight);
    parent.appendChild(fxCanvas);
    if (hubRoot && hubRoot.parentNode === parent) {
      parent.appendChild(hubRoot);
    }
  }

  let vw = Math.max(window.innerWidth || 0, (document.documentElement && document.documentElement.clientWidth) || 0, 1280);
  let vh = Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0, 720);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeCanvas() {
    vw = Math.max(window.innerWidth || 0, (document.documentElement && document.documentElement.clientWidth) || 0, 1280);
    vh = Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0, 720);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.floor(vw * dpr));
    const ph = Math.max(1, Math.floor(vh * dpr));
    ambientCanvas.width = pw;
    ambientCanvas.height = ph;
    ambientCanvas.style.width = vw + "px";
    ambientCanvas.style.height = vh + "px";
    ambientCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    fxCanvas.width = pw;
    fxCanvas.height = ph;
    fxCanvas.style.width = vw + "px";
    fxCanvas.style.height = vh + "px";
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    staticLayerCanvas.width = pw;
    staticLayerCanvas.height = ph;
    staticLayerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    staticCacheKey = "";

    // Precompute wet kerb gradients once per resize (safe below composer box)
    const kTop = vh * 0.934;
    const kBot = vh * 0.988;
    kerbGradRed = ambientCtx.createLinearGradient(0, kTop, 0, kBot);
    kerbGradRed.addColorStop(0, "rgba(201, 74, 74, 0.14)");
    kerbGradRed.addColorStop(0.6, "rgba(201, 74, 74, 0.065)");
    kerbGradRed.addColorStop(1, "rgba(0,0,0,0)");
    kerbGradYellow = ambientCtx.createLinearGradient(0, kTop, 0, kBot);
    kerbGradYellow.addColorStop(0, "rgba(216, 162, 74, 0.14)");
    kerbGradYellow.addColorStop(0.6, "rgba(216, 162, 74, 0.065)");
    kerbGradYellow.addColorStop(1, "rgba(0,0,0,0)");

    if (settings.calm) renderFrame(performance.now(), 0.016, true);
  }

  // --------------------------------------------------------------------------
  // 4. Precision Spa-Francorchamps Spline & Silky 60 FPS Multi-Driver Physics
  // --------------------------------------------------------------------------
  // F1-broadcast accurate clockwise silhouette (La Source -> Eau Rouge/Raidillon
  // -> Kemmel -> Les Combes -> Malmedy -> Bruxelles -> Speaker's -> Pouhon
  // -> Fagnes/Campus -> Stavelot -> Blanchimont -> Bus Stop -> Start/Finish)
  const SPA_CONTROL_POINTS = [
    [0.24, 0.77], // Start/Finish straight entry
    [0.16, 0.70], // Start/Finish braking zone
    [0.10, 0.62], // La Source hairpin entry
    [0.09, 0.56], // La Source tight apex
    [0.15, 0.57], // Exit down pit straight
    [0.24, 0.64], // Approach Eau Rouge
    [0.31, 0.66], // Eau Rouge bottom compression
    [0.36, 0.57], // Raidillon uphill left
    [0.40, 0.45], // Raidillon crest
    [0.49, 0.31], // Kemmel Straight mid
    [0.58, 0.19], // Kemmel Straight braking
    [0.64, 0.15], // Les Combes right
    [0.68, 0.19], // Les Combes left
    [0.68, 0.25], // Malmedy right
    [0.63, 0.31], // Rivage / Bruxelles entry
    [0.72, 0.35], // Bruxelles hairpin apex
    [0.74, 0.43], // Bruxelles exit
    [0.66, 0.44], // Speaker's Corner (No-Name)
    [0.57, 0.48], // Approach Pouhon
    [0.50, 0.58], // Pouhon double-left apex 1
    [0.53, 0.66], // Pouhon double-left apex 2
    [0.63, 0.65], // Straight to Fagnes
    [0.74, 0.59], // Fagnes chicane right
    [0.79, 0.63], // Campus left
    [0.86, 0.66], // Approach Stavelot
    [0.91, 0.72], // Stavelot 1 apex
    [0.88, 0.79], // Paul Frere / Stavelot 2 exit
    [0.77, 0.84], // Blanchimont sweep 1
    [0.61, 0.84], // Blanchimont sweep 2 (flat out)
    [0.45, 0.81], // Braking into Bus Stop
    [0.38, 0.76], // Bus Stop chicane right
    [0.34, 0.83], // Bus Stop chicane left
    [0.29, 0.80], // Exit onto Start/Finish
  ];

  const TRACK_SAMPLES = 512;
  const trackX = new Float32Array(TRACK_SAMPLES);
  const trackY = new Float32Array(TRACK_SAMPLES);
  const trackNX = new Float32Array(TRACK_SAMPLES);
  const trackNY = new Float32Array(TRACK_SAMPLES);
  const trackSpeed = new Float32Array(TRACK_SAMPLES);
  const trackSector = new Uint8Array(TRACK_SAMPLES); // 0, 1, 2
  const trackCurv = new Float32Array(TRACK_SAMPLES);

  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }

  (function buildSpaTrack() {
    const n = SPA_CONTROL_POINTS.length;
    const sub = 32;
    const denseCount = n * sub;
    const dx = new Float32Array(denseCount);
    const dy = new Float32Array(denseCount);
    const dist = new Float32Array(denseCount + 1);
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const p0 = SPA_CONTROL_POINTS[(i - 1 + n) % n];
      const p1 = SPA_CONTROL_POINTS[i];
      const p2 = SPA_CONTROL_POINTS[(i + 1) % n];
      const p3 = SPA_CONTROL_POINTS[(i + 2) % n];
      for (let s = 0; s < sub; s++) {
        const t = s / sub;
        dx[idx] = catmullRom(p0[0], p1[0], p2[0], p3[0], t);
        dy[idx] = catmullRom(p0[1], p1[1], p2[1], p3[1], t);
        idx += 1;
      }
    }
    let totalLen = 0;
    dist[0] = 0;
    for (let i = 1; i <= denseCount; i++) {
      const a = (i - 1) % denseCount;
      const b = i % denseCount;
      totalLen += Math.hypot(dx[b] - dx[a], dy[b] - dy[a]);
      dist[i] = totalLen;
    }

    // Resample uniformly by arc length
    let di = 0;
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const target = (i / TRACK_SAMPLES) * totalLen;
      while (di < denseCount - 1 && dist[di + 1] < target) di++;
      const span = Math.max(1e-6, dist[di + 1] - dist[di]);
      const f = clamp((target - dist[di]) / span, 0, 1);
      const a = di % denseCount;
      const b = (di + 1) % denseCount;
      trackX[i] = lerp(dx[a], dx[b], f);
      trackY[i] = lerp(dy[a], dy[b], f);
    }

    // Normalize bounding box cleanly to [0..1]
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      if (trackX[i] < minX) minX = trackX[i];
      if (trackX[i] > maxX) maxX = trackX[i];
      if (trackY[i] < minY) minY = trackY[i];
      if (trackY[i] > maxY) maxY = trackY[i];
    }
    const spanX = Math.max(1e-4, maxX - minX);
    const spanY = Math.max(1e-4, maxY - minY);
    const scale = Math.max(spanX, spanY);
    const ox = (scale - spanX) * 0.5;
    const oy = (scale - spanY) * 0.5;
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      trackX[i] = (trackX[i] - minX + ox) / scale;
      trackY[i] = (trackY[i] - minY + oy) / scale;
    }

    // Tangents, normals, curvature, and S1/S2/S3 sectors
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const prev = (i - 3 + TRACK_SAMPLES) % TRACK_SAMPLES;
      const next = (i + 3) % TRACK_SAMPLES;
      const vx = trackX[next] - trackX[prev];
      const vy = trackY[next] - trackY[prev];
      const len = Math.max(1e-6, Math.hypot(vx, vy));
      trackNX[i] = -vy / len;
      trackNY[i] = vx / len;

      const pA = (i - 10 + TRACK_SAMPLES) % TRACK_SAMPLES;
      const pB = (i + 10) % TRACK_SAMPLES;
      const dx1 = trackX[i] - trackX[pA];
      const dy1 = trackY[i] - trackY[pA];
      const dx2 = trackX[pB] - trackX[i];
      const dy2 = trackY[pB] - trackY[i];
      const l1 = Math.max(1e-6, Math.hypot(dx1, dy1));
      const l2 = Math.max(1e-6, Math.hypot(dx2, dy2));
      trackCurv[i] = Math.abs(dx1 * dy2 - dy1 * dx2) / (l1 * l2);

      const u = i / TRACK_SAMPLES;
      if (u < 0.27) trackSector[i] = 0;
      else if (u < 0.72) trackSector[i] = 1;
      else trackSector[i] = 2;
    }

    // Raw speed profile then Gaussian-like 11-tap smoothing for silky braking/accel
    const rawSpd = new Float32Array(TRACK_SAMPLES);
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      let maxCurv = 0;
      for (let k = -6; k <= 12; k++) {
        const c = trackCurv[(i + k + TRACK_SAMPLES) % TRACK_SAMPLES];
        if (c > maxCurv) maxCurv = c;
      }
      rawSpd[i] = clamp(1.0 - maxCurv * 1.15, 0.42, 1.0);
    }
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      let sum = 0, wSum = 0;
      for (let k = -7; k <= 7; k++) {
        const w = Math.exp(-(k * k) / 18);
        sum += rawSpd[(i + k + TRACK_SAMPLES) % TRACK_SAMPLES] * w;
        wSum += w;
      }
      trackSpeed[i] = sum / wSum;
    }
  })();

  const _tmpSample = { x: 0, y: 0, nx: 0, ny: 0, speed: 1 };
  function sampleTrack(s, out) {
    let w = s % 1;
    if (w < 0) w += 1;
    const fIdx = w * TRACK_SAMPLES;
    const i0 = Math.floor(fIdx) % TRACK_SAMPLES;
    const i1 = (i0 + 1) % TRACK_SAMPLES;
    const f = fIdx - Math.floor(fIdx);
    const nx = lerp(trackNX[i0], trackNX[i1], f);
    const ny = lerp(trackNY[i0], trackNY[i1], f);
    const nLen = Math.max(1e-6, Math.hypot(nx, ny));
    out.x = lerp(trackX[i0], trackX[i1], f);
    out.y = lerp(trackY[i0], trackY[i1], f);
    out.nx = nx / nLen;
    out.ny = ny / nLen;
    out.speed = lerp(trackSpeed[i0], trackSpeed[i1], f);
    return out;
  }

  const CAR_COLORS = [
    "#F0C36D", // Tungsten Amber
    "#4EC082", // British Racing Green
    "#DCE3DD", // Mist Silver
    "#D96459", // Muted Crimson
    "#6FA8C9", // Slate Cyan
    "#D8A24A", // Warm Brass
    "#8EC9B0", // Pale Emerald
    "#C98A5C", // Copper
    "#9B6BFF", // Purple Sector
    "#9ACBB2", // Mint Pine
  ];

  const MAX_CARS = 20;
  const TRAIL_HIST = 28;
  const cars = new Array(MAX_CARS);
  for (let i = 0; i < MAX_CARS; i++) {
    cars[i] = {
      s: (i / MAX_CARS) % 1,
      speed: 0.036,
      basePace: 0.90 + (i % 7) * 0.035 + Math.sin(i * 2.17) * 0.018,
      cornerSkill: 0.93 + (i % 5) * 0.025,
      lateral: 0,
      latVel: 0,
      targetLateral: 0,
      laneBias: ((i % 3) - 1) * 0.16,
      color: CAR_COLORS[i % CAR_COLORS.length],
      histS: new Float32Array(TRAIL_HIST),
      histLat: new Float32Array(TRAIL_HIST),
      histHead: 0,
      histCount: 0,
      histAccum: 0,
    };
  }

  let hoveredSector = -1;
  let trackBox = { x: 0, y: 0, size: 320, opacity: 0.34 };
  let isHomeView = true;
  let currentViewDim = 1.0;
  let viewCheckTimer = 0;

  function detectHomeView() {
    try {
      const candidates = document.querySelectorAll('pre, [data-message-author-role], [class*="prose"]');
      let visibleMsgs = 0;
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (!el || el.offsetParent === null) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 10 && r.height > 10) {
          visibleMsgs += 1;
          break;
        }
      }
      const scrollEl = findPrimaryScrollContainer();
      const tallScroll = scrollEl ? scrollEl.scrollHeight > vh * 1.35 : false;
      isHomeView = visibleMsgs === 0 && !tallScroll;
    } catch (_) {
      isHomeView = true;
    }
  }

  let trackInited = false;
  function computeTrackPlacement(dt) {
    let tx, ty, ts, to;
    if (isHomeView) {
      ts = clamp(Math.min(vw * 0.44, vh * 0.56), 260, 500);
      tx = vw * 0.5 - ts * 0.5;
      ty = vh * 0.42 - ts * 0.5;
      to = 0.33;
    } else {
      ts = clamp(Math.min(vw * 0.22, vh * 0.31), 185, 265);
      tx = vw - ts - 28;
      ty = vh * 0.11;
      to = 0.16;
    }
    if (!trackInited || dt <= 0) {
      trackBox.x = tx;
      trackBox.y = ty;
      trackBox.size = ts;
      trackBox.opacity = to;
      trackInited = true;
    } else {
      const k = Math.min(1, dt * 4.5);
      trackBox.x = lerp(trackBox.x, tx, k);
      trackBox.y = lerp(trackBox.y, ty, k);
      trackBox.size = lerp(trackBox.size, ts, k);
      trackBox.opacity = lerp(trackBox.opacity, to, k);
    }
  }

  function updateCars(dt) {
    const activeCount = settings.drivers;
    if (activeCount <= 0) return;
    const isWorking = aiState === "WORKING";
    const isYellow = aiState === "WAITING_FOR_REVIEW";
    const paceMul = isWorking ? 1.22 : isYellow ? 0.64 : aiState === "ERROR" ? 0.74 : 0.94;
    const baseLoopSpeed = 0.041 * paceMul;

    for (let i = 0; i < activeCount; i++) {
      const car = cars[i];
      sampleTrack(car.s, _tmpSample);
      const localSpd = _tmpSample.speed;
      const cornerFactor = lerp(car.cornerSkill, 1.0, localSpd);
      let targetV = baseLoopSpeed * car.basePace * localSpd * cornerFactor;

      // Smooth continuous slipstream/DRS & lateral overtake weighting (zero binary pops)
      let overtakeWeight = 0;
      let sideDir = i % 2 === 0 ? 1 : -1;
      for (let j = 0; j < activeCount; j++) {
        if (i === j) continue;
        const other = cars[j];
        let gap = other.s - car.s;
        if (gap < -0.5) gap += 1;
        if (gap > 0.5) gap -= 1;

        if (gap > 0.001 && gap < 0.056) {
          const prox = smoothstep(0.056, 0.012, gap);
          const straightW = smoothstep(0.72, 0.90, localSpd);
          if (straightW > 0.05 && car.basePace > other.basePace * 0.96) {
            targetV *= 1 + straightW * prox * (isWorking ? 0.20 : 0.13);
          }
          if (prox > overtakeWeight) {
            overtakeWeight = prox;
            sideDir = other.lateral >= 0 ? -1 : 1;
          }
        }
      }

      const targetLat = lerp(car.laneBias * 3.2, sideDir * 7.5, overtakeWeight);
      // Critically-damped spring for ultra-smooth lateral peeling & merging
      const acc = (targetLat - car.lateral) * 28.0 - car.latVel * 9.8;
      car.latVel += acc * dt;
      car.lateral += car.latVel * dt;

      // Smooth longitudinal speed transition
      car.speed = lerp(car.speed, targetV, Math.min(1, dt * 4.2));
      car.s = (car.s + car.speed * dt) % 1;
      if (car.s < 0) car.s += 1;

      // Record spline-space history smoothly (independent of screen resize)
      car.histAccum += dt;
      if (car.histCount === 0 || car.histAccum >= 0.022) {
        car.histAccum = 0;
        car.histS[car.histHead] = car.s;
        car.histLat[car.histHead] = car.lateral;
        car.histHead = (car.histHead + 1) % TRAIL_HIST;
        if (car.histCount < TRAIL_HIST) car.histCount += 1;
      }
    }
  }

  function updateSectorHover(px, py) {
    if (!settings.fxRadar) {
      hoveredSector = -1;
      return;
    }
    const { x, y, size } = trackBox;
    if (px < x - 48 || px > x + size + 48 || py < y - 48 || py > y + size + 48) {
      hoveredSector = -1;
      return;
    }
    let bestD2 = 38 * 38;
    let bestSec = -1;
    for (let i = 0; i < TRACK_SAMPLES; i += 3) {
      const tx = x + trackX[i] * size;
      const ty = y + trackY[i] * size;
      const ddx = px - tx;
      const ddy = py - ty;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSec = trackSector[i];
      }
    }
    hoveredSector = bestSec;
  }

  function drawSpaRadar(now, dt) {
    if (!settings.fxRadar) return;
    computeTrackPlacement(dt);
    const { x, y, size, opacity } = trackBox;
    const viewDim = currentViewDim;
    const pal = TIME_PALETTES[settings.time] || TIME_PALETTES.night;
    const tr = pal.trackRgb[0], tg = pal.trackRgb[1], tb = pal.trackRgb[2];
    const purpleActive = now < purpleFlashUntil;

    ambientCtx.save();
    ambientCtx.lineCap = "round";
    ambientCtx.lineJoin = "round";

    // Build smooth Spa circuit path once
    ambientCtx.beginPath();
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const px = x + trackX[i] * size;
      const py = y + trackY[i] * size;
      if (i === 0) ambientCtx.moveTo(px, py);
      else ambientCtx.lineTo(px, py);
    }
    ambientCtx.closePath();

    // Soft outer halo for crisp legibility over dark UI
    ambientCtx.strokeStyle = `rgba(${tr},${tg},${tb},${(0.09 * viewDim).toFixed(3)})`;
    ambientCtx.lineWidth = 4.8;
    ambientCtx.stroke();

    // Pure minimalist vector circuit outline (zero text labels/badges)
    ambientCtx.strokeStyle = `rgba(${tr},${tg},${tb},${opacity.toFixed(3)})`;
    ambientCtx.lineWidth = isHomeView ? 1.75 : 1.35;
    ambientCtx.stroke();

    // Minimalist sector highlight along the line on hover (or DONE purple flash)
    for (let sec = 0; sec < 3; sec++) {
      const isHover = hoveredSector === sec;
      const isPurple = purpleActive && sec === 1;
      if (!isHover && !isPurple) continue;

      ambientCtx.beginPath();
      let started = false;
      for (let i = 0; i < TRACK_SAMPLES; i++) {
        if (trackSector[i] !== sec) {
          started = false;
          continue;
        }
        const px = x + trackX[i] * size;
        const py = y + trackY[i] * size;
        if (!started) {
          ambientCtx.moveTo(px, py);
          started = true;
        } else {
          ambientCtx.lineTo(px, py);
        }
      }
      if (isPurple) {
        ambientCtx.strokeStyle = `rgba(155, 107, 255, ${(0.72 * viewDim).toFixed(3)})`;
        ambientCtx.lineWidth = 2.8;
        ambientCtx.stroke();
      } else if (isHover) {
        ambientCtx.strokeStyle = `rgba(240, 195, 109, ${(0.78 * viewDim).toFixed(3)})`;
        ambientCtx.lineWidth = 2.6;
        ambientCtx.stroke();
      }
    }

    // Minimalist Start / Finish hairline tick
    const sfX = x + trackX[0] * size;
    const sfY = y + trackY[0] * size;
    ambientCtx.beginPath();
    ambientCtx.moveTo(sfX - trackNX[0] * 5.5, sfY - trackNY[0] * 5.5);
    ambientCtx.lineTo(sfX + trackNX[0] * 5.5, sfY + trackNY[0] * 5.5);
    ambientCtx.strokeStyle = `rgba(240, 195, 109, ${(opacity * 1.65).toFixed(3)})`;
    ambientCtx.lineWidth = 1.6;
    ambientCtx.stroke();

    // Render live cars with smooth spline-sampled tapered comet trails
    const activeCount = settings.drivers;
    const tailPeakAlpha = lerp(0.24, 0.56, viewDim);
    for (let i = 0; i < activeCount; i++) {
      const car = cars[i];
      sampleTrack(car.s, _tmpSample);
      const cx = x + _tmpSample.x * size + _tmpSample.nx * car.lateral;
      const cy = y + _tmpSample.y * size + _tmpSample.ny * car.lateral;

      // Analytical tapered fading comet tail from spline-space history
      const hc = car.histCount;
      if (hc >= 2) {
        let prevX = 0, prevY = 0;
        for (let t = 0; t < hc; t++) {
          const ri = (car.histHead - hc + t + TRAIL_HIST) % TRAIL_HIST;
          sampleTrack(car.histS[ri], _tmpSample);
          const hx = x + _tmpSample.x * size + _tmpSample.nx * car.histLat[ri];
          const hy = y + _tmpSample.y * size + _tmpSample.ny * car.histLat[ri];
          if (t > 0) {
            // Skip wraparound jump safety
            if (Math.hypot(hx - prevX, hy - prevY) < size * 0.25) {
              const f = t / hc;
              ambientCtx.strokeStyle = car.color;
              ambientCtx.globalAlpha = f * f * tailPeakAlpha;
              ambientCtx.lineWidth = 0.55 + f * 1.5;
              ambientCtx.beginPath();
              ambientCtx.moveTo(prevX, prevY);
              ambientCtx.lineTo(hx, hy);
              ambientCtx.stroke();
            }
          }
          prevX = hx;
          prevY = hy;
        }
        // Connect last history point smoothly to live head
        if (Math.hypot(cx - prevX, cy - prevY) < size * 0.25) {
          ambientCtx.strokeStyle = car.color;
          ambientCtx.globalAlpha = tailPeakAlpha;
          ambientCtx.lineWidth = 2.05;
          ambientCtx.beginPath();
          ambientCtx.moveTo(prevX, prevY);
          ambientCtx.lineTo(cx, cy);
          ambientCtx.stroke();
        }
      }

      // Soft halo + crisp glowing car dot
      ambientCtx.globalAlpha = lerp(0.18, 0.34, viewDim);
      ambientCtx.fillStyle = car.color;
      ambientCtx.beginPath();
      ambientCtx.arc(cx, cy, 6.8, 0, Math.PI * 2);
      ambientCtx.fill();

      ambientCtx.globalAlpha = lerp(0.58, 0.94, viewDim);
      ambientCtx.beginPath();
      ambientCtx.arc(cx, cy, 2.3, 0, Math.PI * 2);
      ambientCtx.fill();
    }

    ambientCtx.restore();
  }

  // --------------------------------------------------------------------------
  // 5. Behind-the-Glass Trackside Atmosphere, Droplets, Horizon & 2-Car Flybys
  // --------------------------------------------------------------------------
  const MAX_RAIN = 160;
  const rainPool = new Array(MAX_RAIN);
  for (let i = 0; i < MAX_RAIN; i++) {
    rainPool[i] = {
      x: Math.random(),
      y: Math.random(),
      len: 16 + Math.random() * 28,
      speed: 0.46 + Math.random() * 0.58,
      alpha: 0.18 + Math.random() * 0.18,
      depth: 0.65 + Math.random() * 0.72,
    };
  }

  // Deterministic Ardennes pine treeline ridge (precomputed once — zero flicker)
  const TREE_SAMPLES = 96;
  const pineRidge = new Float32Array(TREE_SAMPLES);
  // Deterministic 2-layer Ardennes pine hills (precomputed once — zero flicker)
  const farRidge = new Float32Array(TREE_SAMPLES);
  (function buildHorizonProfile() {
    for (let i = 0; i < TREE_SAMPLES; i++) {
      const u = i / (TREE_SAMPLES - 1);
      const farHill = Math.sin(u * Math.PI * 1.6 + 0.3) * 0.032 + Math.cos(u * Math.PI * 3.4 + 1.1) * 0.015;
      farRidge[i] = 0.755 - farHill;
      const hill = Math.sin(u * Math.PI * 2.1 + 0.5) * 0.020 + Math.sin(u * Math.PI * 4.8) * 0.010;
      const pine = Math.abs(Math.sin(i * 1.97 + 0.3)) * 0.026 + Math.abs(Math.cos(i * 3.11)) * 0.015;
      pineRidge[i] = 0.838 - hill - pine;
    }
  })();

  // Pooled clinging glass rain droplets & slow gravity rivulets
  const MAX_GLASS_DROPS = 56;
  const glassDrops = new Array(MAX_GLASS_DROPS);
  for (let i = 0; i < MAX_GLASS_DROPS; i++) {
    const edgeBias = Math.random() < 0.62 ? (Math.random() < 0.5 ? Math.random() * 0.28 : 0.72 + Math.random() * 0.28) : Math.random();
    glassDrops[i] = {
      x: edgeBias,
      y: Math.random() * 0.94,
      r: 1.6 + Math.random() * 3.4,
      alpha: 0.16 + Math.random() * 0.18,
      ox: 0,
      oy: 0,
      glow: 0,
    };
  }

  const MAX_RIVULETS = 10;
  const rivulets = new Array(MAX_RIVULETS);
  for (let i = 0; i < MAX_RIVULETS; i++) {
    rivulets[i] = {
      x: Math.random() < 0.5 ? 0.04 + Math.random() * 0.26 : 0.70 + Math.random() * 0.26,
      y: Math.random() * 0.85,
      vy: 0.010 + Math.random() * 0.016,
      r: 2.0 + Math.random() * 1.8,
      wobble: Math.random() * 10,
      tailLen: 0.05 + Math.random() * 0.09,
    };
  }

  // Dual-slot passing F1 cars synced to extended 5.5–8s Ardennes valley audio
  // Audio runs 0..1; visual window traverses glass during [0.24..0.72] (~2.8–3.6s)
  const flybys = [
    { active: false, delay: 0, progress: 0, audioDur: 6.2, dir: 1, yFrac: 0.78, profile: "push", cx: -999, cy: 0, env: 0, visActive: false },
    { active: false, delay: 0, progress: 0, audioDur: 6.2, dir: 1, yFrac: 0.79, profile: "push", cx: -999, cy: 0, env: 0, visActive: false },
  ];
  let nextFlybyAt = performance.now() + 5500;

  function pickPassProfile() {
    const r = Math.random();
    if (aiState === "WORKING") {
      return r < 0.55 ? "push" : r < 0.85 ? "braking" : "cruise";
    }
    return r < 0.38 ? "cruise" : r < 0.74 ? "push" : "braking";
  }

  function triggerFlyby(now, forceNow) {
    const dir = Math.random() > 0.35 ? 1 : -1;
    const profile = pickPassProfile();
    const audioDur = profile === "push"
      ? 5.8 + Math.random() * 0.8
      : profile === "braking"
        ? 6.2 + Math.random() * 1.0
        : 6.8 + Math.random() * 1.2;
    const yBase = 0.74 + Math.random() * 0.095;

    const f0 = flybys[0];
    f0.active = true;
    f0.delay = 0;
    f0.progress = 0;
    f0.audioDur = audioDur;
    f0.dir = dir;
    f0.yFrac = yBase;
    f0.profile = profile;
    f0.env = 0;
    f0.visActive = false;

    // ~35% chance (~50% when AI WORKING) of a dramatic 2-car staggered chase
    const twoCarChance = aiState === "WORKING" ? 0.5 : 0.35;
    const isChase = !forceNow && Math.random() < twoCarChance;
    const f1 = flybys[1];
    if (isChase) {
      f1.active = true;
      f1.delay = 0.75 + Math.random() * 0.60;
      f1.progress = 0;
      f1.audioDur = audioDur * (0.94 + Math.random() * 0.12);
      f1.dir = dir;
      f1.yFrac = yBase + (Math.random() - 0.5) * 0.025;
      f1.profile = profile;
      f1.env = 0;
      f1.visActive = false;
    } else {
      f1.active = false;
      f1.env = 0;
      f1.visActive = false;
    }

    const minWait = aiState === "WORKING" ? 9500 : 14500;
    const maxWait = aiState === "WORKING" ? 16000 : 25000;
    nextFlybyAt = now + minWait + Math.random() * (maxWait - minWait);

    playDopplerFlyby(dir, audioDur, profile, 1.0);
    if (chaseAudioTimer) { clearTimeout(chaseAudioTimer); chaseAudioTimer = null; }
    if (isChase) {
      chaseAudioTimer = setTimeout(() => {
        chaseAudioTimer = null;
        playDopplerFlyby(dir, f1.audioDur, profile, 0.89);
      }, Math.round(f1.delay * 1000));
    }
  }

  function drawAtmosphere(now, dt) {
    const pal = TIME_PALETTES[settings.time] || TIME_PALETTES.night;
    const viewDim = currentViewDim;
    const purpleActive = now < purpleFlashUntil;
    const effectiveState = purpleActive ? "DONE" : aiState;
    const target = settings.fxFloodlights
      ? (STATE_COLORS[effectiveState] || STATE_COLORS.IDLE)
      : STATE_COLORS.IDLE;

    let pulse = 1.0;
    if (settings.fxFloodlights && effectiveState === "WAITING_FOR_REVIEW") {
      pulse = 0.74 + Math.sin(now * 0.0022) * 0.26;
    } else if (settings.fxFloodlights && effectiveState === "WORKING") {
      pulse = 0.94 + Math.sin(now * 0.0016) * 0.08;
    }

    const k = dt > 0 ? Math.min(1, dt * 2.4) : 1;
    colorState.r = lerp(colorState.r, target[0], k);
    colorState.g = lerp(colorState.g, target[1], k);
    colorState.b = lerp(colorState.b, target[2], k);
    colorState.a = lerp(colorState.a, target[3] * pal.floodBoost * pulse, k);

    const br = Math.round(colorState.r);
    const bg = Math.round(colorState.g);
    const bb = Math.round(colorState.b);

    // 1) Subtle transparent Track Time atmospheric screen wash
    const tint = pal.tint;
    const topGrad = ambientCtx.createLinearGradient(0, 0, 0, vh * 0.82);
    topGrad.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},${(tint[3] * viewDim).toFixed(3)})`);
    topGrad.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = topGrad;
    ambientCtx.fillRect(0, 0, vw, vh);

    // 2) Subtle glass corner condensation vignette (behind-the-glass enclosure)
    const vigGrad = ambientCtx.createRadialGradient(
      vw * 0.5, vh * 0.48, Math.min(vw, vh) * 0.36,
      vw * 0.5, vh * 0.48, Math.max(vw, vh) * 0.74
    );
    vigGrad.addColorStop(0, "rgba(0,0,0,0)");
    vigGrad.addColorStop(1, `rgba(${pal.rainRgb[0]},${pal.rainRgb[1]},${pal.rainRgb[2]},${(0.08 * viewDim).toFixed(3)})`);
    ambientCtx.fillStyle = vigGrad;
    ambientCtx.fillRect(0, 0, vw, vh);

    // 3) Soft Ardennes mist band near center horizon
    const hz = pal.horizon;
    const mistGrad = ambientCtx.createRadialGradient(vw * 0.5, vh * 0.44, vw * 0.04, vw * 0.5, vh * 0.44, vw * 0.62);
    mistGrad.addColorStop(0, `rgba(${br},${bg},${bb},${(colorState.a * 0.38 * viewDim).toFixed(3)})`);
    mistGrad.addColorStop(0.55, `rgba(${hz[0]},${hz[1]},${hz[2]},${(hz[3] * viewDim).toFixed(3)})`);
    mistGrad.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = mistGrad;
    ambientCtx.fillRect(0, 0, vw, vh);

    // 4) Volumetric diagonal stadium floodlight beams + corner lamp blooms
    const sway = Math.sin(now * 0.00025) * 0.03;
    const beamA = clamp(colorState.a * viewDim, 0.04, 0.28);

    ambientCtx.save();
    ambientCtx.beginPath();
    ambientCtx.moveTo(-40, -20);
    ambientCtx.lineTo(vw * 0.16, -20);
    ambientCtx.lineTo(vw * (0.50 + sway), vh * 0.88);
    ambientCtx.lineTo(vw * (0.10 + sway), vh * 0.88);
    ambientCtx.closePath();
    const g1 = ambientCtx.createLinearGradient(0, 0, vw * 0.36, vh * 0.82);
    g1.addColorStop(0, `rgba(${br},${bg},${bb},${(beamA * 0.96).toFixed(3)})`);
    g1.addColorStop(0.45, `rgba(${br},${bg},${bb},${(beamA * 0.38).toFixed(3)})`);
    g1.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = g1;
    ambientCtx.fill();

    const s1 = ambientCtx.createRadialGradient(vw * 0.05, 0, 8, vw * 0.05, 0, vw * 0.22);
    s1.addColorStop(0, `rgba(244, 214, 152, ${(beamA * 0.82).toFixed(3)})`);
    s1.addColorStop(0.4, `rgba(${br},${bg},${bb},${(beamA * 0.32).toFixed(3)})`);
    s1.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = s1;
    ambientCtx.fillRect(0, 0, vw * 0.35, vh * 0.35);

    ambientCtx.beginPath();
    ambientCtx.moveTo(vw * 0.84, -20);
    ambientCtx.lineTo(vw + 40, -20);
    ambientCtx.lineTo(vw * (0.90 - sway), vh * 0.86);
    ambientCtx.lineTo(vw * (0.52 - sway), vh * 0.86);
    ambientCtx.closePath();
    const g2 = ambientCtx.createLinearGradient(vw, 0, vw * 0.64, vh * 0.8);
    g2.addColorStop(0, `rgba(240,195,109,${(beamA * 0.88).toFixed(3)})`);
    g2.addColorStop(0.45, `rgba(${br},${bg},${bb},${(beamA * 0.32).toFixed(3)})`);
    g2.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = g2;
    ambientCtx.fill();

    const s2 = ambientCtx.createRadialGradient(vw * 0.95, 0, 8, vw * 0.95, 0, vw * 0.22);
    s2.addColorStop(0, `rgba(244, 214, 152, ${(beamA * 0.78).toFixed(3)})`);
    s2.addColorStop(0.4, `rgba(${br},${bg},${bb},${(beamA * 0.28).toFixed(3)})`);
    s2.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = s2;
    ambientCtx.fillRect(vw * 0.65, 0, vw * 0.35, vh * 0.35);

    ambientCtx.beginPath();
    ambientCtx.moveTo(vw * 0.36, -10);
    ambientCtx.lineTo(vw * 0.64, -10);
    ambientCtx.lineTo(vw * (0.74 - sway * 0.5), vh * 0.62);
    ambientCtx.lineTo(vw * (0.26 + sway * 0.5), vh * 0.62);
    ambientCtx.closePath();
    const g3 = ambientCtx.createLinearGradient(vw * 0.5, 0, vw * 0.5, vh * 0.62);
    g3.addColorStop(0, `rgba(${br},${bg},${bb},${(beamA * 0.38).toFixed(3)})`);
    g3.addColorStop(1, "rgba(0,0,0,0)");
    ambientCtx.fillStyle = g3;
    ambientCtx.fill();
    ambientCtx.restore();

    // 5) Static cached horizon layers (far ridge, pine treeline, towers, gantry, fence, mullions, sill)
    const sKey = `${vw}x${vh}|${settings.time}|${br},${bg},${bb}`;
    if (staticCacheKey !== sKey) {
      staticCacheKey = sKey;
      const sctx = staticLayerCtx;
      sctx.clearRect(0, 0, vw, vh);

      // Subtle corner condensation vignette
      const vigGrad = sctx.createRadialGradient(
        vw * 0.5, vh * 0.48, Math.min(vw, vh) * 0.36,
        vw * 0.5, vh * 0.48, Math.max(vw, vh) * 0.74
      );
      vigGrad.addColorStop(0, "rgba(0,0,0,0)");
      vigGrad.addColorStop(1, `rgba(${pal.rainRgb[0]},${pal.rainRgb[1]},${pal.rainRgb[2]},0.085)`);
      sctx.fillStyle = vigGrad;
      sctx.fillRect(0, 0, vw, vh);

      // Far misty Ardennes hillside layer
      sctx.beginPath();
      sctx.moveTo(0, vh * 0.90);
      for (let i = 0; i < TREE_SAMPLES; i++) {
        sctx.lineTo((i / (TREE_SAMPLES - 1)) * vw, farRidge[i] * vh);
      }
      sctx.lineTo(vw, vh * 0.90);
      sctx.closePath();
      const farGrad = sctx.createLinearGradient(0, vh * 0.68, 0, vh * 0.90);
      farGrad.addColorStop(0, `rgba(${br},${bg},${bb},0.065)`);
      farGrad.addColorStop(1, "rgba(22, 36, 30, 0.08)");
      sctx.fillStyle = farGrad;
      sctx.fill();

      // Near Ardennes pine treeline silhouette
      sctx.beginPath();
      sctx.moveTo(0, vh * 0.92);
      for (let i = 0; i < TREE_SAMPLES; i++) {
        sctx.lineTo((i / (TREE_SAMPLES - 1)) * vw, pineRidge[i] * vh);
      }
      sctx.lineTo(vw, vh * 0.92);
      sctx.closePath();
      const ridgeGrad = sctx.createLinearGradient(0, vh * 0.74, 0, vh * 0.93);
      ridgeGrad.addColorStop(0, `rgba(${br},${bg},${bb},0.095)`);
      ridgeGrad.addColorStop(1, "rgba(26, 44, 35, 0.13)");
      sctx.fillStyle = ridgeGrad;
      sctx.fill();

      // Slender Spa lattice stadium floodlight towers
      const drawTower = (baseX, topX, baseY, topY) => {
        sctx.strokeStyle = "rgba(220, 227, 221, 0.075)";
        sctx.lineWidth = 1.0;
        sctx.beginPath();
        sctx.moveTo(baseX - 9, baseY);
        sctx.lineTo(topX - 4, topY);
        sctx.moveTo(baseX + 9, baseY);
        sctx.lineTo(topX + 4, topY);
        sctx.stroke();
        for (let b = 1; b < 5; b++) {
          const t = b / 5;
          const y = lerp(baseY, topY, t);
          sctx.beginPath();
          sctx.moveTo(lerp(baseX - 9, topX - 4, t), y);
          sctx.lineTo(lerp(baseX + 9, topX + 4, t), y);
          sctx.stroke();
        }
        sctx.fillStyle = "rgba(248, 222, 166, 0.22)";
        sctx.fillRect(topX - 18, topY - 4, 36, 4);
        const tb = sctx.createRadialGradient(topX, topY - 2, 2, topX, topY - 2, 46);
        tb.addColorStop(0, "rgba(248, 222, 166, 0.24)");
        tb.addColorStop(1, "rgba(0,0,0,0)");
        sctx.fillStyle = tb;
        sctx.fillRect(topX - 48, topY - 48, 96, 96);
      };
      drawTower(vw * 0.085, vw * 0.115, vh * 0.85, vh * 0.56);
      drawTower(vw * 0.915, vw * 0.885, vh * 0.85, vh * 0.56);

      // Distant Start/Finish pitwall gantry frame
      const wallY = vh * 0.875;
      const gL = vw * 0.36;
      const gR = vw * 0.64;
      const gTop = vh * 0.808;
      sctx.strokeStyle = "rgba(220, 227, 221, 0.085)";
      sctx.lineWidth = 1.0;
      sctx.beginPath();
      sctx.moveTo(gL, wallY); sctx.lineTo(gL, gTop);
      sctx.moveTo(gR, wallY); sctx.lineTo(gR, gTop);
      sctx.moveTo(gL - 6, gTop); sctx.lineTo(gR + 6, gTop);
      sctx.moveTo(gL - 6, gTop + 6); sctx.lineTo(gR + 6, gTop + 6);
      sctx.stroke();

      // Pitwall rail + catch-fence posts + amber bollards
      sctx.strokeStyle = "rgba(220, 227, 221, 0.09)";
      sctx.beginPath();
      sctx.moveTo(0, wallY); sctx.lineTo(vw, wallY);
      sctx.stroke();
      sctx.strokeStyle = "rgba(220, 227, 221, 0.048)";
      sctx.beginPath();
      sctx.moveTo(0, wallY - 38); sctx.lineTo(vw, wallY - 38);
      sctx.stroke();
      const postStep = Math.max(84, vw / 14);
      for (let px = postStep * 0.5; px < vw; px += postStep) {
        sctx.beginPath();
        sctx.moveTo(px, wallY + 2); sctx.lineTo(px, wallY - 40);
        sctx.stroke();
        sctx.fillStyle = "rgba(240, 195, 109, 0.18)";
        sctx.fillRect(px - 1, wallY - 2, 2, 2);
      }

      // Soft wet-asphalt bottom reflection sheen
      const roadGrad = sctx.createLinearGradient(0, vh * 0.89, 0, vh);
      roadGrad.addColorStop(0, "rgba(0,0,0,0)");
      roadGrad.addColorStop(0.55, `rgba(${br},${bg},${bb},0.09)`);
      roadGrad.addColorStop(1, "rgba(216, 162, 74, 0.06)");
      sctx.fillStyle = roadGrad;
      sctx.fillRect(0, vh * 0.89, vw, vh * 0.11);

      // Paddock window glass mullions + bottom glass sill
      const mullions = [vw * 0.19, vw * 0.84];
      for (let i = 0; i < mullions.length; i++) {
        const mx = mullions[i];
        sctx.fillStyle = "rgba(18, 28, 24, 0.22)";
        sctx.fillRect(mx - 4, 0, 8, vh);
        sctx.strokeStyle = "rgba(236, 214, 168, 0.11)";
        sctx.lineWidth = 1.1;
        sctx.beginPath();
        sctx.moveTo(mx + 0.5, 0); sctx.lineTo(mx + 0.5, vh);
        sctx.stroke();
      }
      const sillY = vh * 0.968;
      sctx.fillStyle = "rgba(28, 42, 36, 0.16)";
      sctx.fillRect(0, sillY, vw, vh - sillY);
      sctx.strokeStyle = "rgba(240, 195, 109, 0.14)";
      sctx.lineWidth = 1.0;
      sctx.beginPath();
      sctx.moveTo(0, sillY); sctx.lineTo(vw, sillY);
      sctx.stroke();
    }

    // Blit cached static paddock layer in one GPU draw call
    ambientCtx.save();
    ambientCtx.globalAlpha = viewDim;
    ambientCtx.drawImage(staticLayerCanvas, 0, 0, vw, vh);
    ambientCtx.restore();

    // 5b) Drifting valley mist bands gliding slowly between hillside layers
    for (let m = 0; m < 3; m++) {
      const mY = vh * (0.76 + m * 0.032);
      const mX = vw * (0.25 + m * 0.25) + Math.sin(now * (0.00014 + m * 0.00004) + m * 2.1) * vw * 0.09;
      const mRx = vw * (0.28 + m * 0.05);
      const mg = ambientCtx.createRadialGradient(mX, mY, 12, mX, mY, mRx);
      mg.addColorStop(0, `rgba(208, 224, 218, ${((0.062 - m * 0.012) * viewDim).toFixed(3)})`);
      mg.addColorStop(0.55, `rgba(${br},${bg},${bb},${(0.028 * viewDim).toFixed(3)})`);
      mg.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = mg;
      ambientCtx.fillRect(mX - mRx, mY - 52, mRx * 2, 104);
    }

    // 5c) Dynamic AI-reactive gantry pods & 3 trackside marshal LED panels
    const wallY = vh * 0.875;
    const gL = vw * 0.36;
    const gR = vw * 0.64;
    const gTop = vh * 0.808;
    const ledRgb =
      effectiveState === "WORKING" ? [63, 195, 122] :
      effectiveState === "WAITING_FOR_REVIEW" ? [232, 174, 44] :
      effectiveState === "DONE" ? [155, 107, 255] :
      effectiveState === "ERROR" ? [224, 72, 72] :
      [224, 168, 76];
    const ledPulse =
      effectiveState === "WAITING_FOR_REVIEW" ? (0.58 + Math.sin(now * 0.005) * 0.42) :
      effectiveState === "WORKING" ? (0.85 + Math.sin(now * 0.0028) * 0.15) :
      0.78;
    for (let p = 0; p < 5; p++) {
      const lx = lerp(gL + 42, gR - 42, p / 4);
      const podColor = effectiveState === "IDLE" ? (p === 2 ? [214, 78, 78] : [224, 168, 76]) : ledRgb;
      ambientCtx.fillStyle = `rgba(${podColor[0]},${podColor[1]},${podColor[2]},${(0.34 * ledPulse * viewDim).toFixed(3)})`;
      ambientCtx.fillRect(lx - 4, gTop + 1.5, 8, 3);
    }
    const marshalXs = [vw * 0.21, vw * 0.50, vw * 0.79];
    for (let i = 0; i < marshalXs.length; i++) {
      const mx = marshalXs[i];
      const my = wallY - 22;
      const mg = ambientCtx.createRadialGradient(mx, my, 1, mx, my, 24);
      mg.addColorStop(0, `rgba(${ledRgb[0]},${ledRgb[1]},${ledRgb[2]},${(0.36 * ledPulse * viewDim).toFixed(3)})`);
      mg.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = mg;
      ambientCtx.fillRect(mx - 26, my - 26, 52, 52);
      ambientCtx.fillStyle = `rgba(${ledRgb[0]},${ledRgb[1]},${ledRgb[2]},${(0.68 * ledPulse * viewDim).toFixed(3)})`;
      ambientCtx.fillRect(mx - 4, my - 3, 8, 6);
    }

    // 6) Cached Spa red-and-yellow wet kerb reflections shifted cleanly below composer
    if (kerbGradRed && kerbGradYellow) {
      const kerbCount = 20;
      const kerbW = vw / kerbCount;
      const kTop = vh * 0.934;
      const kH = vh * 0.054;
      ambientCtx.save();
      for (let i = 0; i < kerbCount; i++) {
        const kx = i * kerbW;
        const ripple = 0.78 + Math.sin(now * 0.0022 + i * 0.9) * 0.22;
        ambientCtx.globalAlpha = ripple * viewDim;
        ambientCtx.fillStyle = i % 2 === 0 ? kerbGradRed : kerbGradYellow;
        ambientCtx.fillRect(kx + 4, kTop, kerbW - 8, kH);
      }
      ambientCtx.restore();
    }

    // 7) Passing F1 Cars (extended 5.5–8s audio, visual traverses glass at [0.24..0.72])
    let anyFlybyActive = false;
    let leadCarX = -999, leadCarY = 0, leadCarEnv = 0;
    const fiaBlink = Math.sin(now * 0.0251) > -0.15 ? 1.0 : 0.28;
    const wetBoost = (settings.weather === "wet" ? 1.4 : settings.weather === "inter" ? 1.12 : 0.72) * viewDim;

    for (let slot = 0; slot < flybys.length; slot++) {
      const f = flybys[slot];
      if (!f.active) continue;
      if (f.delay > 0) {
        f.delay -= dt;
        anyFlybyActive = true;
        continue;
      }
      f.progress += dt / f.audioDur;
      if (f.progress >= 1) {
        f.active = false;
        f.env = 0;
        f.visActive = false;
        continue;
      }
      anyFlybyActive = true;

      // Subtle entry/exit distant glow before and after crossing the window
      if (f.progress < 0.24) {
        f.visActive = false;
        const approachEnv = (f.progress / 0.24) * 0.35;
        const edgeX = f.dir === 1 ? vw * 0.02 : vw * 0.98;
        const ag = ambientCtx.createRadialGradient(edgeX, f.yFrac * vh, 10, edgeX, f.yFrac * vh, 180);
        ag.addColorStop(0, `rgba(244, 212, 146, ${(approachEnv * wetBoost).toFixed(3)})`);
        ag.addColorStop(1, "rgba(0,0,0,0)");
        ambientCtx.fillStyle = ag;
        ambientCtx.fillRect(edgeX - 190, f.yFrac * vh - 120, 380, 240);
        continue;
      }
      if (f.progress > 0.74) {
        f.visActive = false;
        const exitEnv = ((1 - f.progress) / 0.26) * 0.30;
        const edgeX = f.dir === 1 ? vw * 0.98 : vw * 0.02;
        const eg = ambientCtx.createRadialGradient(edgeX, f.yFrac * vh, 10, edgeX, f.yFrac * vh, 160);
        eg.addColorStop(0, `rgba(228, 76, 76, ${(exitEnv * wetBoost * fiaBlink).toFixed(3)})`);
        eg.addColorStop(1, "rgba(0,0,0,0)");
        ambientCtx.fillStyle = eg;
        ambientCtx.fillRect(edgeX - 170, f.yFrac * vh - 110, 340, 220);
        continue;
      }

      f.visActive = true;
      const vp = clamp((f.progress - 0.24) / 0.50, 0, 1);
      const p = f.dir === 1 ? vp : 1 - vp;
      const cx = lerp(-0.18 * vw, 1.18 * vw, p);
      const cy = f.yFrac * vh;
      const env = Math.sin(vp * Math.PI);
      f.cx = cx;
      f.cy = cy;
      f.env = env;
      if (env > leadCarEnv) {
        leadCarX = cx;
        leadCarY = cy;
        leadCarEnv = env;
      }

      // Billowing rooster-tail water spray mist behind rear tires
      if (settings.weather !== "dry") {
        const sprayScale = settings.weather === "wet" ? 1.0 : 0.56;
        for (let m = 0; m < 3; m++) {
          const sx = cx - f.dir * (95 + m * 78);
          const sy = cy - 4 - m * 8;
          const sr = (95 + m * 38) * sprayScale;
          const sg = ambientCtx.createRadialGradient(sx, sy, 8, sx, sy, sr);
          sg.addColorStop(0, `rgba(216, 228, 224, ${((0.14 - m * 0.032) * env * wetBoost * sprayScale).toFixed(3)})`);
          sg.addColorStop(0.55, `rgba(${br},${bg},${bb},${((0.06 - m * 0.014) * env * wetBoost * sprayScale).toFixed(3)})`);
          sg.addColorStop(1, "rgba(0,0,0,0)");
          ambientCtx.fillStyle = sg;
          ambientCtx.fillRect(sx - sr, sy - sr * 0.6, sr * 2, sr * 1.2);
        }
      }

      // Warm out-of-focus headlight bokeh flare ahead
      const headX = cx + f.dir * 86;
      const hGrad = ambientCtx.createRadialGradient(headX, cy, 4, headX, cy, 175);
      hGrad.addColorStop(0, `rgba(248, 222, 166, ${(0.25 * env * wetBoost).toFixed(3)})`);
      hGrad.addColorStop(0.42, `rgba(216, 162, 74, ${(0.10 * env * wetBoost).toFixed(3)})`);
      hGrad.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = hGrad;
      ambientCtx.fillRect(headX - 185, cy - 105, 370, 210);

      // Wet-asphalt vertical headlight reflection right at bottom edge
      const rhGrad = ambientCtx.createRadialGradient(headX, vh * 0.94, 4, headX, vh * 0.94, 125);
      rhGrad.addColorStop(0, `rgba(244, 210, 140, ${(0.18 * env * wetBoost).toFixed(3)})`);
      rhGrad.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = rhGrad;
      ambientCtx.fillRect(headX - 135, vh * 0.84, 270, vh * 0.16);

      // Blinking 4 Hz crimson FIA rear rain-light LED + soft smear
      const tailX = cx - f.dir * 92;
      const tGrad = ambientCtx.createRadialGradient(tailX, cy + 3, 2, tailX, cy + 3, 138);
      tGrad.addColorStop(0, `rgba(240, 74, 74, ${(0.35 * env * wetBoost * fiaBlink).toFixed(3)})`);
      tGrad.addColorStop(0.35, `rgba(201, 74, 74, ${(0.13 * env * wetBoost * (0.65 + 0.35 * fiaBlink)).toFixed(3)})`);
      tGrad.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = tGrad;
      ambientCtx.fillRect(tailX - 145, cy - 72, 290, 144);

      const rtGrad = ambientCtx.createRadialGradient(tailX, vh * 0.95, 2, tailX, vh * 0.95, 100);
      rtGrad.addColorStop(0, `rgba(232, 68, 68, ${(0.18 * env * wetBoost * fiaBlink).toFixed(3)})`);
      rtGrad.addColorStop(1, "rgba(0,0,0,0)");
      ambientCtx.fillStyle = rtGrad;
      ambientCtx.fillRect(tailX - 110, vh * 0.85, 220, vh * 0.15);
    }

    if (!anyFlybyActive && now >= nextFlybyAt && !settings.calm) {
      triggerFlyby(now, false);
    }

    // 7b) Mullion edge dynamic pass glare (base mullions & sill live in cached staticLayerCanvas)
    if (leadCarEnv > 0.02) {
      ambientCtx.save();
      const mullions = [vw * 0.19, vw * 0.84];
      for (let i = 0; i < mullions.length; i++) {
        const mx = mullions[i];
        const dx = Math.abs(mx - leadCarX);
        if (dx < 210) {
          const flare = (1 - dx / 210) * leadCarEnv * 0.28 * viewDim;
          ambientCtx.strokeStyle = `rgba(244, 214, 152, ${flare.toFixed(3)})`;
          ambientCtx.lineWidth = 1.4;
          ambientCtx.beginPath();
          ambientCtx.moveTo(mx + 0.5, 0);
          ambientCtx.lineTo(mx + 0.5, vh);
          ambientCtx.stroke();
        }
      }
      ambientCtx.restore();
    }

    // 8) Diagonal falling rain outside the glass (breathing slightly with wind wave)
    const dropCount = settings.weather === "wet" ? 160 : settings.weather === "inter" ? 82 : 0;
    if (dropCount > 0) {
      const rr = pal.rainRgb[0], rg = pal.rainRgb[1], rb = pal.rainRgb[2];
      const windGust = Math.sin(now * 0.0005) * 0.035;
      const baseTilt = (settings.weather === "wet" ? 0.25 : 0.17) + windGust;
      const scrollTilt = settings.fxScroll ? clamp(scrollVel * 0.00055, -0.35, 0.35) : 0;
      const slope = baseTilt + scrollTilt;
      const speedMul = settings.weather === "wet" ? 1.28 : 0.88;

      ambientCtx.save();
      ambientCtx.lineCap = "round";
      for (let i = 0; i < dropCount; i++) {
        const d = rainPool[i];
        d.y += d.speed * speedMul * dt * d.depth;
        d.x += slope * d.speed * speedMul * dt * 0.55;
        if (d.y > 1.06) {
          d.y = -0.05;
          d.x = Math.random();
        }
        if (d.x > 1.06) d.x -= 1.12;
        if (d.x < -0.06) d.x += 1.12;

        const px = d.x * vw;
        const py = d.y * vh;
        const len = d.len * (settings.weather === "wet" ? 1.22 : 0.94);
        const alpha = clamp(d.alpha * pal.rainAlphaScale * viewDim, 0.07, 0.40);
        ambientCtx.strokeStyle = `rgba(${rr},${rg},${rb},${alpha.toFixed(3)})`;
        ambientCtx.lineWidth = settings.weather === "wet" ? 1.25 : 1.0;
        ambientCtx.beginPath();
        ambientCtx.moveTo(px, py);
        ambientCtx.lineTo(px + slope * len, py + len);
        ambientCtx.stroke();
      }
      ambientCtx.restore();
    }

    // 9) Clinging rain droplets & slow gravity rivulets on the paddock glass
    //    Reacts physically to Rain-Glass Touch cursor + passing F1 car bokeh
    const gDropCount = settings.weather === "wet" ? MAX_GLASS_DROPS : settings.weather === "inter" ? 28 : 0;
    const rivCount = settings.weather === "wet" ? MAX_RIVULETS : settings.weather === "inter" ? 4 : 0;
    if (gDropCount > 0 || rivCount > 0) {
      ambientCtx.save();
      const touchActive = settings.fxCfd && ptrGlow > 0.015;
      const damp = dt > 0 ? Math.min(1, dt * 6.0) : 1;
      for (let i = 0; i < gDropCount; i++) {
        const gd = glassDrops[i];
        const basePx = gd.x * vw;
        const basePy = gd.y * vh;
        let tOx = 0, tOy = 0, tGlow = 0;
        if (touchActive) {
          const dxp = basePx - ptrX;
          const dyp = basePy - ptrY;
          const dist = Math.hypot(dxp, dyp);
          if (dist < 95 && dist > 0.5) {
            const w = (1 - dist / 95) * ptrGlow;
            const push = w * 13;
            tOx = (dxp / dist) * push;
            tOy = (dyp / dist) * push;
            tGlow = w * 0.68;
          }
        }
        gd.ox = lerp(gd.ox, tOx, damp);
        gd.oy = lerp(gd.oy, tOy, damp);
        gd.glow = lerp(gd.glow, tGlow, damp);

        const px = basePx + gd.ox;
        const py = basePy + gd.oy;
        let glint = gd.glow;
        let gR = gd.glow > 0.08 ? 248 : 232;
        let gG = gd.glow > 0.08 ? 216 : 224;
        let gB = gd.glow > 0.08 ? 148 : 204;
        if (leadCarEnv > 0.02) {
          const dx = px - leadCarX;
          if (Math.abs(dx) < 260) {
            glint = Math.max(glint, (1 - Math.abs(dx) / 260) * leadCarEnv * 0.55);
            if (dx < 0) { gR = 238; gG = 92; gB = 88; }
            else { gR = 248; gG = 216; gB = 148; }
          }
        }
        const baseA = (gd.alpha + glint * 0.58) * viewDim;
        ambientCtx.fillStyle = `rgba(${gR},${gG},${gB},${(baseA * 0.36).toFixed(3)})`;
        ambientCtx.beginPath();
        ambientCtx.arc(px, py, gd.r, 0, Math.PI * 2);
        ambientCtx.fill();
        ambientCtx.strokeStyle = `rgba(${gR},${gG},${gB},${(baseA * 0.94).toFixed(3)})`;
        ambientCtx.lineWidth = gd.glow > 0.12 ? 1.1 : 0.85;
        ambientCtx.beginPath();
        ambientCtx.arc(px, py, gd.r * 0.92, -Math.PI * 0.82, -Math.PI * 0.18);
        ambientCtx.stroke();
      }

      // Slow gravity rivulets trickling downward with faint evaporating wet trail
      for (let i = 0; i < rivCount; i++) {
        const rv = rivulets[i];
        if (dt > 0) {
          rv.y += rv.vy * dt * (settings.weather === "wet" ? 1.2 : 0.78);
          rv.wobble += dt * 1.6;
          if (rv.y > 1.08) {
            rv.y = -0.06;
            rv.x = Math.random() < 0.5 ? 0.04 + Math.random() * 0.28 : 0.68 + Math.random() * 0.28;
          }
        }
        const px = rv.x * vw + Math.sin(rv.wobble) * 3.5;
        const py = rv.y * vh;
        const tailPx = rv.tailLen * vh;

        const rGrad = ambientCtx.createLinearGradient(px, py - tailPx, px, py);
        rGrad.addColorStop(0, "rgba(216,228,224,0)");
        rGrad.addColorStop(1, `rgba(220,232,226,${(0.24 * viewDim).toFixed(3)})`);
        ambientCtx.strokeStyle = rGrad;
        ambientCtx.lineWidth = rv.r * 0.7;
        ambientCtx.lineCap = "round";
        ambientCtx.beginPath();
        ambientCtx.moveTo(px - Math.sin(rv.wobble - 0.6) * 2.2, py - tailPx);
        ambientCtx.quadraticCurveTo(px + Math.sin(rv.wobble) * 2.0, py - tailPx * 0.45, px, py);
        ambientCtx.stroke();

        // Bead at bottom of rivulet
        ambientCtx.fillStyle = `rgba(240, 224, 192, ${(0.36 * viewDim).toFixed(3)})`;
        ambientCtx.beginPath();
        ambientCtx.arc(px, py, rv.r, 0, Math.PI * 2);
        ambientCtx.fill();
      }
      ambientCtx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // 6. Rain-Glass Touch & Mist Halo Cursor (Zero Ribbon Clutter)
  // --------------------------------------------------------------------------
  let ptrX = -200, ptrY = -200;
  let ptrMoveAt = 0;
  let ptrGlow = 0;
  const MAX_RIPPLES = 4;
  const ripplePool = new Array(MAX_RIPPLES);
  for (let i = 0; i < MAX_RIPPLES; i++) {
    ripplePool[i] = { active: false, x: 0, y: 0, age: 0, maxAge: 0.44 };
  }
  let rippleHead = 0;

  function recordGlassTouch(x, y, now) {
    ptrX = x;
    ptrY = y;
    ptrMoveAt = now;
    ptrGlow = Math.min(1, ptrGlow + 0.42);
  }

  function spawnGlassRipple(x, y) {
    if (!settings.fxCfd) return;
    const r = ripplePool[rippleHead];
    rippleHead = (rippleHead + 1) % MAX_RIPPLES;
    r.active = true;
    r.x = x;
    r.y = y;
    r.age = 0;
    r.maxAge = 0.44;
  }

  function drawRainGlassTouch(now, dt) {
    if (!settings.fxCfd) {
      ptrGlow = 0;
      return;
    }
    const idleMs = Math.max(0, now - ptrMoveAt);
    if (idleMs > 90) {
      ptrGlow = Math.max(0, ptrGlow - dt * 1.25); // fades cleanly over ~0.8s at rest
    }

    const viewDim = currentViewDim;
    if (ptrGlow > 0.008 && ptrX >= -100 && ptrY >= -100) {
      const radius = 88;
      const g = fxCtx.createRadialGradient(ptrX, ptrY, 4, ptrX, ptrY, radius);
      g.addColorStop(0, `rgba(248, 222, 166, ${(0.14 * ptrGlow * viewDim).toFixed(3)})`);
      g.addColorStop(0.42, `rgba(216, 162, 74, ${(0.065 * ptrGlow * viewDim).toFixed(3)})`);
      g.addColorStop(0.75, `rgba(196, 222, 212, ${(0.025 * ptrGlow * viewDim).toFixed(3)})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      fxCtx.fillStyle = g;
      fxCtx.fillRect(ptrX - radius, ptrY - radius, radius * 2, radius * 2);
    }

    // Subtle expanding glass ripple ring on click
    fxCtx.save();
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const rp = ripplePool[i];
      if (!rp.active) continue;
      rp.age += dt;
      if (rp.age >= rp.maxAge) {
        rp.active = false;
        continue;
      }
      const p = rp.age / rp.maxAge;
      const ease = 1 - (1 - p) * (1 - p);
      const rad = 6 + ease * 38;
      const a = (1 - p) * (1 - p) * 0.28 * viewDim;
      fxCtx.strokeStyle = `rgba(240, 195, 109, ${a.toFixed(3)})`;
      fxCtx.lineWidth = 1.25 - p * 0.55;
      fxCtx.beginPath();
      fxCtx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
      fxCtx.stroke();
    }
    fxCtx.restore();
  }

  // --------------------------------------------------------------------------
  // 7. Harmonized 5-Part Cockpit Typing & Scroll FX (Pooled Sparks)
  // --------------------------------------------------------------------------
  const MAX_SPARKS = 24;
  const sparkPool = new Array(MAX_SPARKS);
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkPool[i] = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.6 };
  }
  let sparkCursor = 0;
  let keyCounter = 0;
  let rpm = 0; // 0..1
  let brakeHeat = 0; // 0..1
  let upshiftUntil = 0;
  let burstRate = 0; // smoothed keys/sec
  let lastKeyAt = 0;

  let composerHost = null;
  let revStripEl = null;
  let revLedEls = [];
  let brakeGlowEl = null;
  let traceCanvas = null;
  let traceCtx = null;
  const TRACE_SAMPLES = 48;
  const traceBuf = new Float32Array(TRACE_SAMPLES);
  let traceHead = 0;
  let traceImpulse = 0;

  function spawnSparkFromComposer() {
    if (!composerHost) return;
    const rect = composerHost.getBoundingClientRect();
    if (rect.width < 40) return;
    const s = sparkPool[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    s.active = true;
    s.x = rect.left + rect.width * (0.18 + Math.random() * 0.64);
    s.y = rect.top + 2;
    s.vx = (Math.random() - 0.5) * 26;
    s.vy = -(16 + Math.random() * 28);
    s.life = 0;
    s.maxLife = 0.45 + Math.random() * 0.35;
  }

  function updateAndDrawSparks(dt) {
    if (!settings.fxTyping) return;
    fxCtx.save();
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparkPool[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 12 * dt; // gentle lazy deceleration
      const a = (1 - s.life / s.maxLife) * 0.68;
      fxCtx.fillStyle = `rgba(240, 195, 109, ${a.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(s.x, s.y, 1.5, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();
  }

  function findComposerHost() {
    const candidates = document.querySelectorAll('textarea, [contenteditable="true"]');
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!el || el.offsetParent === null) continue;
      if (el.closest("#spa-glass-hub-root")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 180 || r.height < 18) continue;
      const score = r.width + (r.top > vh * 0.3 ? 300 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best) return null;
    // Walk up 1–3 levels to find the rounded pill/box wrapping the input
    let host = best;
    for (let depth = 0; depth < 3; depth++) {
      const p = host.parentElement;
      if (!p || p === document.body) break;
      const pr = p.getBoundingClientRect();
      if (pr.height > 260 || pr.width > vw * 0.92) break;
      host = p;
      const cs = window.getComputedStyle(p);
      if (parseFloat(cs.borderTopLeftRadius) >= 8 || parseFloat(cs.borderTopWidth) >= 1) {
        break;
      }
    }
    return host;
  }

  function detachComposerFx() {
    if (composerHost) {
      composerHost.classList.remove("spa-composer-host");
      composerHost.style.removeProperty("--spa-brake-heat");
    }
    if (revStripEl && revStripEl.parentNode) revStripEl.parentNode.removeChild(revStripEl);
    if (brakeGlowEl && brakeGlowEl.parentNode) brakeGlowEl.parentNode.removeChild(brakeGlowEl);
    if (traceCanvas && traceCanvas.parentNode) traceCanvas.parentNode.removeChild(traceCanvas);
    revStripEl = null;
    revLedEls = [];
    brakeGlowEl = null;
    traceCanvas = null;
    traceCtx = null;
    composerHost = null;
  }

  function attachComposerIfNeeded() {
    if (!settings.fxTyping) {
      if (composerHost) detachComposerFx();
      return;
    }
    const target = findComposerHost();
    if (!target) {
      if (composerHost && !document.body.contains(composerHost)) detachComposerFx();
      return;
    }
    if (composerHost === target && revStripEl && target.contains(revStripEl)) return;
    detachComposerFx();
    composerHost = target;
    composerHost.classList.add("spa-composer-host");

    // 1) Rev-LED Hairline Strip (14 micro-LEDs)
    revStripEl = document.createElement("div");
    revStripEl.className = "spa-rev-strip";
    revStripEl.setAttribute("aria-hidden", "true");
    revLedEls = [];
    for (let i = 0; i < 14; i++) {
      const led = document.createElement("span");
      led.className = "spa-rev-led";
      revStripEl.appendChild(led);
      revLedEls.push(led);
    }
    composerHost.appendChild(revStripEl);

    // 2) Subtle Carbon Brake Underglow
    brakeGlowEl = document.createElement("div");
    brakeGlowEl.className = "spa-brake-glow";
    brakeGlowEl.setAttribute("aria-hidden", "true");
    composerHost.appendChild(brakeGlowEl);

    // 3) Live Throttle Telemetry Micro-Trace
    traceCanvas = document.createElement("canvas");
    traceCanvas.className = "spa-throttle-trace";
    traceCanvas.width = 240;
    traceCanvas.height = 14;
    traceCanvas.setAttribute("aria-hidden", "true");
    traceCtx = traceCanvas.getContext("2d");
    composerHost.appendChild(traceCanvas);
  }

  function onKeyDown(ev) {
    if (!settings.fxTyping) return;
    const t = ev.target;
    if (!t || (t.tagName !== "TEXTAREA" && !t.isContentEditable)) return;
    if (t.closest && t.closest("#spa-glass-hub-root")) return;

    const now = performance.now();
    const dtMs = lastKeyAt > 0 ? now - lastKeyAt : 400;
    lastKeyAt = now;

    if (ev.key === "Enter" && !ev.shiftKey) {
      upshiftUntil = now + 260;
      rpm = Math.min(1, rpm + 0.25);
      traceImpulse = 0.95;
      return;
    }

    const instRate = clamp(1000 / Math.max(45, dtMs), 0, 14);
    burstRate = lerp(burstRate, instRate, 0.35);
    rpm = clamp(rpm + 0.14, 0, 1);
    traceImpulse = clamp(0.42 + instRate * 0.045, 0.35, 1.0);

    // Sparse Titanium Skid-Block Sparks (1 spark every 4–6 keystrokes)
    keyCounter += 1;
    if (keyCounter >= 4 + (keyCounter % 3)) {
      keyCounter = 0;
      spawnSparkFromComposer();
    }
  }

  function updateCockpitTypingVisuals(now, dt) {
    if (!composerHost || !settings.fxTyping) return;
    rpm = Math.max(0, rpm - dt * 0.68);
    burstRate = Math.max(0, burstRate - dt * 3.8);
    const heatTarget = burstRate > 5.2 ? clamp((burstRate - 5.2) / 6.5, 0, 0.62) : 0;
    brakeHeat = lerp(brakeHeat, heatTarget, Math.min(1, dt * 2.4));

    const upshift = now < upshiftUntil;
    const litCount = upshift ? 14 : Math.round(rpm * 14);
    for (let i = 0; i < revLedEls.length; i++) {
      const el = revLedEls[i];
      if (!el) continue;
      if (upshift) {
        el.className = "spa-rev-led is-upshift";
      } else if (i < litCount) {
        if (i < 6) el.className = "spa-rev-led is-green";
        else if (i < 11) el.className = "spa-rev-led is-amber";
        else el.className = "spa-rev-led is-red";
      } else {
        el.className = "spa-rev-led";
      }
    }

    if (brakeGlowEl) {
      composerHost.style.setProperty("--spa-brake-heat", brakeHeat.toFixed(3));
    }

    if (traceCtx && traceCanvas) {
      traceBuf[traceHead] = traceImpulse;
      traceHead = (traceHead + 1) % TRACE_SAMPLES;
      traceImpulse = Math.max(0, traceImpulse - dt * 3.4);

      const w = traceCanvas.width;
      const h = traceCanvas.height;
      traceCtx.clearRect(0, 0, w, h);
      traceCtx.beginPath();
      let anySignal = false;
      for (let i = 0; i < TRACE_SAMPLES; i++) {
        const v = traceBuf[(traceHead + i) % TRACE_SAMPLES];
        if (v > 0.01) anySignal = true;
        const px = (i / (TRACE_SAMPLES - 1)) * w;
        const py = h - 1.5 - v * (h - 3.5);
        if (i === 0) traceCtx.moveTo(px, py);
        else traceCtx.lineTo(px, py);
      }
      if (anySignal) {
        traceCtx.strokeStyle = upshift ? "rgba(155,107,255,0.8)" : "rgba(216,162,74,0.65)";
        traceCtx.lineWidth = 1.1;
        traceCtx.stroke();
      }
    }
  }

  // Scroll Slipstream velocity coupling
  let scrollVel = 0;
  let lastScrollTop = 0;
  let lastScrollAt = 0;

  function findPrimaryScrollContainer() {
    const els = document.querySelectorAll('main, [role="main"], [class*="overflow-y-auto"]');
    let best = null;
    let bestArea = 0;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!el || el.closest("#spa-glass-hub-root")) continue;
      if (el.scrollHeight <= el.clientHeight + 40) continue;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best;
  }

  function onWheelOrScroll(ev) {
    if (!settings.fxScroll) return;
    const now = performance.now();
    if (ev.type === "wheel" && typeof ev.deltaY === "number") {
      scrollVel = clamp(scrollVel + ev.deltaY * 1.4, -750, 750);
    } else {
      const target = ev.target === document ? document.documentElement : ev.target;
      const st = target && typeof target.scrollTop === "number" ? target.scrollTop : window.scrollY || 0;
      const dtS = Math.max(0.012, (now - lastScrollAt) / 1000);
      if (lastScrollAt > 0) {
        const dv = (st - lastScrollTop) / dtS;
        scrollVel = clamp(lerp(scrollVel, dv, 0.5), -750, 750);
      }
      lastScrollTop = st;
      lastScrollAt = now;
    }
  }

  function updateScrollSlipstream(dt) {
    scrollVel = lerp(scrollVel, 0, Math.min(1, dt * 6.5));
    if (Math.abs(scrollVel) < 1) scrollVel = 0;
    const strength = settings.fxScroll ? clamp(Math.abs(scrollVel) / 680, 0, 0.12) : 0;
    const shiftY = clamp(scrollVel * 0.04, -18, 18);
    slipLeft.style.opacity = strength.toFixed(3);
    slipRight.style.opacity = strength.toFixed(3);
    slipLeft.style.transform = `translateY(${shiftY.toFixed(1)}px)`;
    slipRight.style.transform = `translateY(${shiftY.toFixed(1)}px)`;
  }

  // --------------------------------------------------------------------------
  // 8. Cozy, Living Procedural Web Audio Engine (Default MUTED)
  //    Extended 5.5–8s Ardennes Valley Echo F1 passes + distant circuit hum +
  //    wind-swelled rain + continuous patter + glass taps + Wet thunder +
  //    warm HVAC paddock bed + AI-reactive Pit Radio Chimes
  // --------------------------------------------------------------------------
  let audioCtx = null;
  let limiterNode = null;
  let masterGain = null;
  let rainGain = null;
  let rainLP = null;
  let patterGain = null;
  let patterSrc = null;
  let pitGain = null;
  let distantHumGain = null;
  let distantHumNoise = null;
  let distantHumOsc1 = null;
  let distantHumOsc2 = null;
  let distantLfo1 = null;
  let distantLfo2 = null;
  let echoIn = null;
  let echoDelayL = null;
  let echoDelayR = null;
  let rainNoiseNode = null;
  let gustLfo = null;
  let gustGain = null;
  let pitNoiseNode = null;
  let pitOsc1 = null;
  let pitOsc2 = null;
  let noiseBuffer = null;
  let patterBuffer = null;
  let dropletTimer = null;
  let thunderTimer = null;
  let chimeTimer = null;
  let chaseAudioTimer = null;

  function createNoiseBuffer(ctxAudio) {
    const len = ctxAudio.sampleRate * 4;
    const buf = ctxAudio.createBuffer(1, len, ctxAudio.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink/brown noise for cozy non-fatiguing rain & paddock beds
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }
    return buf;
  }

  function createPatterBuffer(ctxAudio) {
    const len = ctxAudio.sampleRate * 4;
    const buf = ctxAudio.createBuffer(1, len, ctxAudio.sampleRate);
    const data = buf.getChannelData(0);
    let pEnv = 0;
    for (let i = 0; i < len; i++) {
      if (Math.random() < 0.0020) pEnv = 0.45 + Math.random() * 0.55;
      pEnv *= 0.985;
      data[i] = (Math.random() * 2 - 1) * pEnv * 0.22;
    }
    return buf;
  }

  function stopAudioSchedulers() {
    if (dropletTimer) { clearTimeout(dropletTimer); dropletTimer = null; }
    if (thunderTimer) { clearTimeout(thunderTimer); thunderTimer = null; }
    if (chimeTimer) { clearTimeout(chimeTimer); chimeTimer = null; }
    if (chaseAudioTimer) { clearTimeout(chaseAudioTimer); chaseAudioTimer = null; }
  }

  function scheduleDropletTap() {
    if (dropletTimer) { clearTimeout(dropletTimer); dropletTimer = null; }
    if (settings.muted || !audioCtx || audioCtx.state !== "running") return;
    if (settings.weather !== "dry" && settings.volRain > 0.01 && noiseBuffer && masterGain) {
      try {
        const now = audioCtx.currentTime;
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = audioCtx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 880 + Math.random() * 1400;
        bp.Q.value = 3.8 + Math.random() * 2.2;
        const g = audioCtx.createGain();
        const amp = settings.volRain * (settings.weather === "wet" ? 0.075 : 0.045) * (0.6 + Math.random() * 0.8);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(amp, now + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.042 + Math.random() * 0.03);
        const pan = typeof audioCtx.createStereoPanner === "function" ? audioCtx.createStereoPanner() : null;
        src.connect(bp);
        bp.connect(g);
        if (pan) {
          pan.pan.value = Math.random() * 1.6 - 0.8;
          g.connect(pan);
          pan.connect(masterGain);
        } else {
          g.connect(masterGain);
        }
        const offset = Math.random() * 3.5;
        src.start(now, offset, 0.09);
      } catch (_) {}
    }
    const nextMs = settings.weather === "wet" ? 130 + Math.random() * 280 : 320 + Math.random() * 680;
    dropletTimer = setTimeout(scheduleDropletTap, nextMs);
  }

  function scheduleDistantThunder() {
    if (thunderTimer) { clearTimeout(thunderTimer); thunderTimer = null; }
    if (settings.muted || !audioCtx || audioCtx.state !== "running") return;
    const waitMs = 26000 + Math.random() * 28000;
    thunderTimer = setTimeout(() => {
      if (!settings.muted && settings.weather === "wet" && settings.volRain > 0.05 && audioCtx && audioCtx.state === "running" && noiseBuffer && masterGain) {
        try {
          const now = audioCtx.currentTime;
          const dur = 4.2 + Math.random() * 2.0;
          const src = audioCtx.createBufferSource();
          src.buffer = noiseBuffer;
          src.loop = true;
          const lp = audioCtx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(92, now);
          lp.frequency.exponentialRampToValueAtTime(38, now + dur);
          const g = audioCtx.createGain();
          const peak = settings.volRain * 0.14;
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(peak, now + 0.9);
          g.gain.exponentialRampToValueAtTime(peak * 0.55, now + 2.2);
          g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
          src.connect(lp);
          lp.connect(g);
          g.connect(masterGain);
          src.start(now, Math.random() * 2, dur + 0.1);
        } catch (_) {}
      }
      scheduleDistantThunder();
    }, waitMs);
  }

  function schedulePitwallChime() {
    if (chimeTimer) { clearTimeout(chimeTimer); chimeTimer = null; }
    if (settings.muted || !audioCtx || audioCtx.state !== "running") return;
    const waitMs = 18000 + Math.random() * 22000;
    chimeTimer = setTimeout(() => {
      if (!settings.muted && settings.volPitlane > 0.08 && audioCtx && audioCtx.state === "running" && masterGain) {
        try {
          const now = audioCtx.currentTime;
          const lp = audioCtx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 1100;
          lp.connect(masterGain);
          const freqs = Math.random() < 0.5 ? [740, 988] : [659, 880];
          freqs.forEach((f, idx) => {
            const osc = audioCtx.createOscillator();
            osc.type = "sine";
            osc.frequency.value = f;
            const g = audioCtx.createGain();
            const t0 = now + idx * 0.11;
            const amp = settings.volPitlane * 0.011;
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(amp, t0 + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
            osc.connect(g);
            g.connect(lp);
            osc.start(t0);
            osc.stop(t0 + 0.22);
          });
        } catch (_) {}
      }
      schedulePitwallChime();
    }, waitMs);
  }

  function startAudioSchedulers() {
    if (!dropletTimer) scheduleDropletTap();
    if (!thunderTimer) scheduleDistantThunder();
    if (!chimeTimer) schedulePitwallChime();
  }

  function ensureAudioStarted() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") {
        audioCtx.resume().then(() => {
          updateAudioMix();
          if (!settings.muted) startAudioSchedulers();
        }).catch(() => {});
      } else {
        updateAudioMix();
        if (!settings.muted) startAudioSchedulers();
      }
      audioArmed = false;
      syncMuteBtn();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    audioArmed = false;
    // Soft master limiter to prevent clipping during stacked rain + 2-car flyby + thunder
    if (typeof audioCtx.createDynamicsCompressor === "function") {
      limiterNode = audioCtx.createDynamicsCompressor();
      limiterNode.threshold.value = -10;
      limiterNode.knee.value = 12;
      limiterNode.ratio.value = 6;
      limiterNode.attack.value = 0.005;
      limiterNode.release.value = 0.12;
      limiterNode.connect(audioCtx.destination);
    }
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(limiterNode || audioCtx.destination);

    noiseBuffer = createNoiseBuffer(audioCtx);
    patterBuffer = createPatterBuffer(audioCtx);

    // Stereo Ardennes Valley Echo Bus (warm low-pass forest reflection delays)
    echoIn = audioCtx.createGain();
    echoIn.gain.value = 1.0;

    echoDelayL = audioCtx.createDelay(1.0);
    echoDelayL.delayTime.value = 0.28;
    const echoLpL = audioCtx.createBiquadFilter();
    echoLpL.type = "lowpass";
    echoLpL.frequency.value = 420;
    const echoGainL = audioCtx.createGain();
    echoGainL.gain.value = 0.36;
    const echoFbL = audioCtx.createGain();
    echoFbL.gain.value = 0.24; // safe gentle tail decay (never self-oscillates)
    const echoPanL = typeof audioCtx.createStereoPanner === "function" ? audioCtx.createStereoPanner() : null;
    echoIn.connect(echoDelayL);
    echoDelayL.connect(echoLpL);
    echoLpL.connect(echoFbL);
    echoFbL.connect(echoDelayL);
    echoLpL.connect(echoGainL);
    if (echoPanL) {
      echoPanL.pan.value = -0.55;
      echoGainL.connect(echoPanL);
      echoPanL.connect(masterGain);
    } else {
      echoGainL.connect(masterGain);
    }

    echoDelayR = audioCtx.createDelay(1.0);
    echoDelayR.delayTime.value = 0.47;
    const echoLpR = audioCtx.createBiquadFilter();
    echoLpR.type = "lowpass";
    echoLpR.frequency.value = 360;
    const echoGainR = audioCtx.createGain();
    echoGainR.gain.value = 0.26;
    const echoPanR = typeof audioCtx.createStereoPanner === "function" ? audioCtx.createStereoPanner() : null;
    echoIn.connect(echoDelayR);
    echoDelayR.connect(echoLpR);
    echoLpR.connect(echoGainR);
    if (echoPanR) {
      echoPanR.pan.value = 0.55;
      echoGainR.connect(echoPanR);
      echoPanR.connect(masterGain);
    } else {
      echoGainR.connect(masterGain);
    }

    // Organic breathing rain wash with slow wind-gust LFO
    rainNoiseNode = audioCtx.createBufferSource();
    rainNoiseNode.buffer = noiseBuffer;
    rainNoiseNode.loop = true;
    rainLP = audioCtx.createBiquadFilter();
    rainLP.type = "lowpass";
    rainLP.frequency.value = 920;
    const rainBP = audioCtx.createBiquadFilter();
    rainBP.type = "bandpass";
    rainBP.frequency.value = 540;
    rainBP.Q.value = 0.45;
    rainGain = audioCtx.createGain();
    rainGain.gain.value = 0;

    gustLfo = audioCtx.createOscillator();
    gustLfo.type = "sine";
    gustLfo.frequency.value = 0.08;
    gustGain = audioCtx.createGain();
    gustGain.gain.value = 260;
    gustLfo.connect(gustGain);
    gustGain.connect(rainLP.frequency);
    gustLfo.start();

    rainNoiseNode.connect(rainLP);
    rainLP.connect(rainBP);
    rainBP.connect(rainGain);
    rainGain.connect(masterGain);
    rainNoiseNode.start();

    // Seamless continuous raindrop patter texture (from Eau Rouge heritage)
    patterSrc = audioCtx.createBufferSource();
    patterSrc.buffer = patterBuffer;
    patterSrc.loop = true;
    const patBP = audioCtx.createBiquadFilter();
    patBP.type = "bandpass";
    patBP.frequency.value = 1900;
    patBP.Q.value = 1.2;
    patterGain = audioCtx.createGain();
    patterGain.gain.value = 0;
    patterSrc.connect(patBP);
    patBP.connect(patterGain);
    patterGain.connect(masterGain);
    patterSrc.start();

    // Whisper-quiet distant circuit hum (scales with volFlyby & drivers > 0)
    distantHumGain = audioCtx.createGain();
    distantHumGain.gain.value = 0;
    distantHumNoise = audioCtx.createBufferSource();
    distantHumNoise.buffer = noiseBuffer;
    distantHumNoise.loop = true;
    const dNoiseLP = audioCtx.createBiquadFilter();
    dNoiseLP.type = "lowpass";
    dNoiseLP.frequency.value = 225;
    distantHumNoise.connect(dNoiseLP);
    dNoiseLP.connect(distantHumGain);
    distantHumNoise.start();

    const dBP = audioCtx.createBiquadFilter();
    dBP.type = "bandpass";
    dBP.frequency.value = 210;
    dBP.Q.value = 1.8;
    distantHumOsc1 = audioCtx.createOscillator();
    distantHumOsc1.type = "triangle";
    distantHumOsc1.frequency.value = 92;
    distantHumOsc2 = audioCtx.createOscillator();
    distantHumOsc2.type = "triangle";
    distantHumOsc2.frequency.value = 138;
    const dOscG = audioCtx.createGain();
    dOscG.gain.value = 0.045;
    distantHumOsc1.connect(dBP);
    distantHumOsc2.connect(dBP);
    dBP.connect(dOscG);
    dOscG.connect(distantHumGain);
    distantHumOsc1.start();
    distantHumOsc2.start();

    distantLfo1 = audioCtx.createOscillator();
    distantLfo1.type = "sine";
    distantLfo1.frequency.value = 0.055;
    const dLfoG1 = audioCtx.createGain();
    dLfoG1.gain.value = 12;
    distantLfo1.connect(dLfoG1);
    dLfoG1.connect(distantHumOsc1.frequency);
    distantLfo1.start();

    distantLfo2 = audioCtx.createOscillator();
    distantLfo2.type = "sine";
    distantLfo2.frequency.value = 0.095;
    const dLfoG2 = audioCtx.createGain();
    dLfoG2.gain.value = 35;
    distantLfo2.connect(dLfoG2);
    dLfoG2.connect(dBP.frequency);
    distantLfo2.start();

    distantHumGain.connect(masterGain);
    distantHumGain.connect(echoIn);

    // Warm indoor paddock room/HVAC ambience
    pitGain = audioCtx.createGain();
    pitGain.gain.value = 0;
    pitNoiseNode = audioCtx.createBufferSource();
    pitNoiseNode.buffer = noiseBuffer;
    pitNoiseNode.loop = true;
    const hvacLP = audioCtx.createBiquadFilter();
    hvacLP.type = "lowpass";
    hvacLP.frequency.value = 140;
    const hvacGain = audioCtx.createGain();
    hvacGain.gain.value = 0.55;
    pitNoiseNode.connect(hvacLP);
    hvacLP.connect(hvacGain);
    hvacGain.connect(pitGain);
    pitNoiseNode.start();

    const pitLP = audioCtx.createBiquadFilter();
    pitLP.type = "lowpass";
    pitLP.frequency.value = 165;
    pitOsc1 = audioCtx.createOscillator();
    pitOsc1.type = "sine";
    pitOsc1.frequency.value = 54;
    pitOsc2 = audioCtx.createOscillator();
    pitOsc2.type = "triangle";
    pitOsc2.frequency.value = 108;
    const pitOscGain = audioCtx.createGain();
    pitOscGain.gain.value = 0.08;
    pitOsc1.connect(pitLP);
    pitOsc2.connect(pitLP);
    pitLP.connect(pitOscGain);
    pitOscGain.connect(pitGain);
    pitGain.connect(masterGain);
    pitOsc1.start();
    pitOsc2.start();

    updateAudioMix();
    if (!settings.muted) startAudioSchedulers();
    syncMuteBtn();
  }

  function updateAudioMix() {
    if (!audioCtx || !masterGain || !rainGain || !pitGain) return;
    const now = audioCtx.currentTime;
    const weatherMul = settings.weather === "wet" ? 1.0 : settings.weather === "inter" ? 0.56 : 0.08;
    masterGain.gain.setTargetAtTime(settings.muted ? 0 : 0.9, now, 0.14);
    rainGain.gain.setTargetAtTime(settings.volRain * weatherMul * 0.86, now, 0.25);
    if (patterGain) {
      const patMul = settings.weather === "dry" ? 0 : settings.weather === "wet" ? 0.075 : 0.042;
      patterGain.gain.setTargetAtTime(settings.volRain * patMul, now, 0.25);
    }
    pitGain.gain.setTargetAtTime(settings.volPitlane * 0.52, now, 0.25);
    if (distantHumGain) {
      const humTarget = settings.drivers > 0 && settings.volFlyby > 0.01 ? settings.volFlyby * 0.095 : 0;
      distantHumGain.gain.setTargetAtTime(humTarget, now, 0.45);
    }
    if (rainLP) {
      rainLP.frequency.setTargetAtTime(settings.weather === "wet" ? 1120 : 820, now, 0.4);
    }
    if (settings.muted) stopAudioSchedulers();
    else if (audioCtx.state === "running") startAudioSchedulers();
  }

  function playPitRadioChime(kind) {
    if (settings.muted || settings.volPitlane <= 0.02 || !audioCtx || !masterGain) return;
    if (audioCtx.state !== "running") return;
    try {
      const now = audioCtx.currentTime;
      const vol = settings.volPitlane * 0.036;
      const lp = audioCtx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1150;
      lp.connect(masterGain);

      const seq =
        kind === "review"
          ? [
              { freq: 660, at: 0, dur: 0.13 },
              { freq: 880, at: 0.15, dur: 0.18 },
            ]
          : kind === "done"
            ? [
                { freq: 523.25, at: 0, dur: 0.14 },
                { freq: 659.25, at: 0.12, dur: 0.15 },
                { freq: 783.99, at: 0.24, dur: 0.30 },
              ]
            : [
                { freq: 340, at: 0, dur: 0.18 },
                { freq: 270, at: 0.19, dur: 0.24 },
              ];

      for (let i = 0; i < seq.length; i++) {
        const note = seq[i];
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(note.freq, now + note.at);
        g.gain.setValueAtTime(0.0001, now + note.at);
        g.gain.linearRampToValueAtTime(vol, now + note.at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + note.at + note.dur);
        osc.connect(g);
        g.connect(lp);
        osc.start(now + note.at);
        osc.stop(now + note.at + note.dur + 0.03);
      }
    } catch (_) {}
  }

  function playDopplerFlyby(dir, durationSec, profile, pitchScale) {
    if (settings.muted || settings.volFlyby <= 0.01 || !audioCtx || !masterGain || !noiseBuffer) return;
    if (audioCtx.state !== "running") return;
    try {
      const now = audioCtx.currentTime;
      const dur = Math.max(5.5, durationSec || 6.4);
      const tApproachEnd = now + dur * 0.36;
      const tHoldEnd = now + dur * 0.56;
      const peakMid = now + dur * 0.46;
      const isV10 = settings.engineMode === "v10";
      const ps = pitchScale || 1.0;

      // Asymmetric long Ardennes valley envelope: slow approach -> glass hold -> long echo fade
      const env = audioCtx.createGain();
      const peakAmp = settings.volFlyby * (isV10 ? 0.125 : 0.155);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(peakAmp, tApproachEnd);
      env.gain.linearRampToValueAtTime(peakAmp * 0.92, tHoldEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const panner = typeof audioCtx.createStereoPanner === "function" ? audioCtx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(dir === 1 ? -0.92 : 0.92, now);
        panner.pan.linearRampToValueAtTime(dir === 1 ? 0.92 : -0.92, now + dur);
        env.connect(panner);
        panner.connect(masterGain);
      } else {
        env.connect(masterGain);
      }
      // Lush valley wall echo send
      if (echoIn) {
        const echoSend = audioCtx.createGain();
        echoSend.gain.value = 0.55;
        env.connect(echoSend);
        echoSend.connect(echoIn);
      }

      // Warm thick-glass low-pass filter sweep
      const engLP = audioCtx.createBiquadFilter();
      engLP.type = "lowpass";
      engLP.Q.value = isV10 ? 1.85 : 1.35;
      const lpLow = isV10 ? 260 : 210;
      const lpHigh = isV10 ? 900 : 640;
      engLP.frequency.setValueAtTime(lpLow, now);
      engLP.frequency.exponentialRampToValueAtTime(lpHigh, peakMid);
      engLP.frequency.exponentialRampToValueAtTime(lpLow * 0.92, now + dur);
      engLP.connect(env);

      const baseF = (isV10 ? 205 : 132) * ps * (profile === "cruise" ? 0.84 : 1.0);
      const voices = isV10
        ? [
            { mul: 1.0, type: "sawtooth", gain: 0.42 },
            { mul: 1.5, type: "triangle", gain: 0.28 },
            { mul: 2.0, type: "sine", gain: 0.18 },
          ]
        : [
            { mul: 0.5, type: "sine", gain: 0.36 },
            { mul: 1.0, type: "sawtooth", gain: 0.48 },
            { mul: 2.8, type: "sine", gain: 0.085 },
          ];

      const shiftCut = audioCtx.createGain();
      shiftCut.gain.setValueAtTime(1.0, now);
      shiftCut.connect(engLP);

      // 3-phase pitch contour: Approach climb -> Glass peak -> Receding valley Doppler
      voices.forEach((v) => {
        const osc = audioCtx.createOscillator();
        osc.type = v.type;
        const vg = audioCtx.createGain();
        vg.gain.value = v.gain;
        const f0 = baseF * v.mul;

        if (profile === "push") {
          const s1 = now + dur * 0.22;
          const s2 = now + dur * 0.38;
          const s3 = now + dur * 0.68;
          osc.frequency.setValueAtTime(f0 * 0.78, now);
          osc.frequency.linearRampToValueAtTime(f0 * 1.18, s1 - 0.03);
          osc.frequency.setValueAtTime(f0 * 0.92, s1 + 0.025);
          osc.frequency.linearRampToValueAtTime(f0 * 1.28, s2 - 0.03);
          osc.frequency.setValueAtTime(f0 * 0.98, s2 + 0.025);
          osc.frequency.linearRampToValueAtTime(f0 * 1.16, s3 - 0.03);
          osc.frequency.setValueAtTime(f0 * 0.86, s3 + 0.03);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.66, now + dur);
          if (v.mul === 1.0) {
            [s1, s2, s3].forEach((st) => {
              shiftCut.gain.setValueAtTime(0.32, st - 0.02);
              shiftCut.gain.linearRampToValueAtTime(1.0, st + 0.05);
            });
          }
        } else if (profile === "braking") {
          const d1 = now + dur * 0.50;
          const d2 = now + dur * 0.62;
          const d3 = now + dur * 0.73;
          osc.frequency.setValueAtTime(f0 * 0.82, now);
          osc.frequency.linearRampToValueAtTime(f0 * 1.26, now + dur * 0.38);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.82, d1);
          osc.frequency.setValueAtTime(f0 * 1.04, d1 + 0.03);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, d2);
          osc.frequency.setValueAtTime(f0 * 0.92, d2 + 0.03);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.64, d3);
          osc.frequency.setValueAtTime(f0 * 0.82, d3 + 0.03);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.56, now + dur);
        } else {
          // Cruise: long soothing climb then falling Doppler into the pines
          osc.frequency.setValueAtTime(f0 * 0.78, now);
          osc.frequency.linearRampToValueAtTime(f0 * 1.16, peakMid);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.68, now + dur);
        }

        osc.connect(vg);
        vg.connect(shiftCut);
        osc.start(now);
        osc.stop(now + dur + 0.08);
      });

      // Soft low-passed off-throttle exhaust burbles echoing on braking passes
      if (profile === "braking") {
        for (let b = 0; b < 4; b++) {
          const bt = now + dur * (0.50 + b * 0.085) + Math.random() * 0.04;
          const pop = audioCtx.createBufferSource();
          pop.buffer = noiseBuffer;
          const popLP = audioCtx.createBiquadFilter();
          popLP.type = "lowpass";
          popLP.frequency.value = 330;
          const popG = audioCtx.createGain();
          popG.gain.setValueAtTime(0.0001, bt);
          popG.gain.exponentialRampToValueAtTime(0.48, bt + 0.012);
          popG.gain.exponentialRampToValueAtTime(0.0001, bt + 0.09);
          pop.connect(popLP);
          popLP.connect(popG);
          popG.connect(env);
          pop.start(bt, Math.random() * 2, 0.12);
        }
      }

      // Stereo wet-tire spray roar peaking during the glass-pass window [0.22..0.78]
      const hiss = audioCtx.createBufferSource();
      hiss.buffer = noiseBuffer;
      const hissLP = audioCtx.createBiquadFilter();
      hissLP.type = "bandpass";
      hissLP.frequency.setValueAtTime(340, now + dur * 0.22);
      hissLP.frequency.linearRampToValueAtTime(580, peakMid);
      hissLP.frequency.linearRampToValueAtTime(300, now + dur * 0.78);
      hissLP.Q.value = 0.75;
      const hissGain = audioCtx.createGain();
      const wetLevel = settings.weather === "wet" ? 1.45 : settings.weather === "inter" ? 0.85 : 0.25;
      hissGain.gain.setValueAtTime(0.0001, now);
      hissGain.gain.linearRampToValueAtTime(wetLevel, peakMid);
      hissGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.84);
      hiss.connect(hissLP);
      hissLP.connect(hissGain);
      hissGain.connect(env);
      hiss.start(now, Math.random() * 1.5, dur + 0.08);
    } catch (_) {}
  }

  function teardownAudio() {
    stopAudioSchedulers();
    const nodes = [
      rainNoiseNode, patterSrc, gustLfo,
      distantHumNoise, distantHumOsc1, distantHumOsc2, distantLfo1, distantLfo2,
      pitNoiseNode, pitOsc1, pitOsc2,
    ];
    for (let i = 0; i < nodes.length; i++) {
      try { if (nodes[i]) { nodes[i].stop(); nodes[i].disconnect(); } } catch (_) {}
    }
    try { if (echoIn) echoIn.disconnect(); } catch (_) {}
    try { if (echoDelayL) echoDelayL.disconnect(); } catch (_) {}
    try { if (echoDelayR) echoDelayR.disconnect(); } catch (_) {}
    try { if (limiterNode) limiterNode.disconnect(); } catch (_) {}
    try { if (audioCtx) { audioCtx.close().catch(() => {}); } } catch (_) {}
    rainNoiseNode = null;
    patterSrc = null;
    patterGain = null;
    gustLfo = null;
    gustGain = null;
    distantHumNoise = null;
    distantHumOsc1 = null;
    distantHumOsc2 = null;
    distantLfo1 = null;
    distantLfo2 = null;
    distantHumGain = null;
    echoIn = null;
    echoDelayL = null;
    echoDelayR = null;
    pitNoiseNode = null;
    pitOsc1 = null;
    pitOsc2 = null;
    rainLP = null;
    audioCtx = null;
    limiterNode = null;
    masterGain = null;
    rainGain = null;
    pitGain = null;
  }

  // --------------------------------------------------------------------------
  // 9. Tabbed Compact Cockpit Deck (Scene | Audio | FX) & Overlap Avoidance
  // --------------------------------------------------------------------------
  const SVG_NS = "http://www.w3.org/2000/svg";
  function makeSvgIcon(pathD, size) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size || 13));
    svg.setAttribute("height", String(size || 13));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const paths = Array.isArray(pathD) ? pathD : [pathD];
    for (let i = 0; i < paths.length; i++) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", paths[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  const ICONS = {
    spa: "M4 16 C4 11, 8 13, 10 9 C12 5, 16 5, 17 8 C18 11, 14 12, 14 15 C14 17, 19 16, 20 14",
    scene: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
    audioOn: ["M11 5 6 9H2v6h4l5 4V5Z", "M15.5 8.5a5 5 0 0 1 0 7", "M18.8 5.2a9 9 0 0 1 0 13.6"],
    audioOff: ["M11 5 6 9H2v6h4l5 4V5Z", "m22 9-6 6", "m16 9 6 6"],
    fx: ["M12 3l1.8 4.6L18.5 9.4l-4.7 1.8L12 16l-1.8-4.8L5.5 9.4l4.7-1.8L12 3Z"],
  };

  function updateStatusUI() {
    if (hubDot) hubDot.setAttribute("data-state", aiState);
    if (statusEl) statusEl.textContent = AI_LABELS[aiState] || AI_LABELS.IDLE;
  }

  function createSegGroup(items, activeVal, onSelect, extraClass) {
    const wrap = document.createElement("div");
    wrap.className = "sng-seg" + (extraClass ? " " + extraClass : "");
    const buttons = [];
    items.forEach((item) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sng-seg-btn" + (item.value === activeVal ? " is-active" : "");
      b.textContent = item.label;
      b.addEventListener("click", () => {
        buttons.forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        onSelect(item.value);
      });
      buttons.push(b);
      wrap.appendChild(b);
    });
    return wrap;
  }

  function createSlider(labelText, min, max, step, val, formatFn, onChange) {
    const row = document.createElement("div");
    row.className = "sng-slider-row";
    const top = document.createElement("div");
    top.className = "sng-label-row";
    const lbl = document.createElement("span");
    lbl.textContent = labelText;
    const valSpan = document.createElement("span");
    valSpan.className = "sng-val";
    valSpan.textContent = formatFn(val);
    top.appendChild(lbl);
    top.appendChild(valSpan);

    const input = document.createElement("input");
    input.type = "range";
    input.className = "sng-range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(val);

    const setPct = (v) => {
      const pct = clamp(((v - min) / Math.max(1e-6, max - min)) * 100, 0, 100);
      input.style.setProperty("--sng-pct", pct.toFixed(1) + "%");
    };
    setPct(val);

    input.addEventListener("input", () => {
      const num = parseFloat(input.value);
      valSpan.textContent = formatFn(num);
      setPct(num);
      onChange(num);
    });

    row.appendChild(top);
    row.appendChild(input);
    return row;
  }

  function createToggle(labelText, descText, initial, onToggle) {
    const row = document.createElement("div");
    row.className = "sng-toggle-row" + (initial ? " is-on" : "");
    const info = document.createElement("div");
    info.className = "sng-toggle-info";
    const nameEl = document.createElement("div");
    nameEl.className = "sng-toggle-name";
    nameEl.textContent = labelText;
    const descEl = document.createElement("div");
    descEl.className = "sng-toggle-desc";
    descEl.textContent = descText;
    info.appendChild(nameEl);
    info.appendChild(descEl);

    const sw = document.createElement("div");
    sw.className = "sng-switch";
    row.appendChild(info);
    row.appendChild(sw);
    row.addEventListener("click", () => {
      const next = !row.classList.contains("is-on");
      row.classList.toggle("is-on", next);
      onToggle(next);
    });
    return row;
  }

  function syncMuteBtn() {
    const isLive = !settings.muted && audioCtx && audioCtx.state === "running";
    const isArmed = !settings.muted && !isLive;
    if (muteBtn) {
      muteBtn.classList.toggle("is-live", Boolean(isLive));
      muteBtn.classList.toggle("is-armed", Boolean(isArmed));
      muteBtn.textContent = isLive
        ? "Paddock Audio Live — Mute"
        : isArmed
          ? "Audio Armed — Click to Start"
          : "Audio Muted — Unmute";
    }
    if (quickAudioBtn) {
      quickAudioBtn.classList.toggle("is-live", Boolean(isLive));
      quickAudioBtn.classList.toggle("is-armed", Boolean(isArmed));
      while (quickAudioBtn.firstChild) quickAudioBtn.removeChild(quickAudioBtn.firstChild);
      quickAudioBtn.appendChild(makeSvgIcon(settings.muted ? ICONS.audioOff : ICONS.audioOn, 13));
      quickAudioBtn.setAttribute("title", isLive ? "Mute Audio" : isArmed ? "Click to Start Audio" : "Unmute Audio");
    }
  }

  function handleAudioToggle() {
    if (audioArmed && !settings.muted) {
      ensureAudioStarted();
      syncMuteBtn();
      return;
    }
    settings.muted = !settings.muted;
    if (!settings.muted) ensureAudioStarted();
    else {
      audioArmed = false;
      updateAudioMix();
    }
    syncMuteBtn();
    persistSettings();
  }

  function syncCalmBtn() {
    if (!calmBtn) return;
    calmBtn.classList.toggle("is-active", settings.calm);
    calmBtn.textContent = settings.calm ? "Play" : "Calm";
  }

  function buildControlHub() {
    if (document.getElementById("spa-glass-hub-root")) return;
    hubRoot = document.createElement("div");
    hubRoot.id = "spa-glass-hub-root";

    hubBtn = document.createElement("button");
    hubBtn.id = "spa-glass-hub-btn";
    hubBtn.type = "button";
    hubBtn.setAttribute("aria-label", "Spa Night Glass Controls");

    hubDot = document.createElement("span");
    hubDot.id = "spa-glass-hub-dot";
    hubDot.setAttribute("data-state", aiState);

    const btnText = document.createElement("span");
    btnText.textContent = "Spa";
    hubBtn.appendChild(hubDot);
    hubBtn.appendChild(btnText);

    popoverEl = document.createElement("div");
    popoverEl.id = "spa-glass-popover";

    // Header: Emblem + Title/Status + Quick Audio & Calm controls
    const head = document.createElement("div");
    head.className = "sng-head";

    const brand = document.createElement("div");
    brand.className = "sng-brand";
    const emblem = document.createElement("div");
    emblem.className = "sng-emblem";
    emblem.appendChild(makeSvgIcon(ICONS.spa, 16));
    const titleWrap = document.createElement("div");
    titleWrap.className = "sng-title-wrap";
    const title = document.createElement("div");
    title.className = "sng-title";
    title.textContent = "Spa Night Glass";
    statusEl = document.createElement("div");
    statusEl.className = "sng-status";
    statusEl.textContent = AI_LABELS[aiState] || AI_LABELS.IDLE;
    titleWrap.appendChild(title);
    titleWrap.appendChild(statusEl);
    brand.appendChild(emblem);
    brand.appendChild(titleWrap);

    const headActions = document.createElement("div");
    headActions.className = "sng-head-actions";
    quickAudioBtn = document.createElement("button");
    quickAudioBtn.type = "button";
    quickAudioBtn.className = "sng-icon-btn";
    quickAudioBtn.addEventListener("click", handleAudioToggle);

    calmBtn = document.createElement("button");
    calmBtn.type = "button";
    calmBtn.className = "sng-calm-btn";
    syncCalmBtn();
    calmBtn.addEventListener("click", () => {
      settings.calm = !settings.calm;
      syncCalmBtn();
      persistSettings();
      if (settings.calm) {
        stopLoop();
        renderFrame(performance.now(), 0.016, true);
      } else {
        startLoop();
      }
    });
    headActions.appendChild(quickAudioBtn);
    headActions.appendChild(calmBtn);

    head.appendChild(brand);
    head.appendChild(headActions);
    popoverEl.appendChild(head);

    // 3-Tab Bar: Scene | Audio | FX
    const tabsBar = document.createElement("div");
    tabsBar.className = "sng-tabs";
    const panels = {};
    const tabBtns = {};

    const switchTab = (key) => {
      activeTab = key;
      Object.keys(panels).forEach((k) => {
        panels[k].classList.toggle("is-active", k === key);
        tabBtns[k].classList.toggle("is-active", k === key);
      });
    };

    const tabDefs = [
      { key: "scene", label: "Scene", icon: ICONS.scene },
      { key: "audio", label: "Audio", icon: ICONS.audioOn },
      { key: "fx", label: "FX", icon: ICONS.fx },
    ];
    tabDefs.forEach((def) => {
      const tb = document.createElement("button");
      tb.type = "button";
      tb.className = "sng-tab-btn" + (def.key === activeTab ? " is-active" : "");
      tb.appendChild(makeSvgIcon(def.icon, 12));
      const sp = document.createElement("span");
      sp.textContent = def.label;
      tb.appendChild(sp);
      tb.addEventListener("click", () => switchTab(def.key));
      tabBtns[def.key] = tb;
      tabsBar.appendChild(tb);

      const panel = document.createElement("div");
      panel.className = "sng-tab-panel" + (def.key === activeTab ? " is-active" : "");
      panels[def.key] = panel;
    });
    popoverEl.appendChild(tabsBar);

    // --- Tab 1: Scene ---
    const moodCard = document.createElement("div");
    moodCard.className = "sng-card";
    const timeLbl = document.createElement("div");
    timeLbl.className = "sng-label-row";
    timeLbl.textContent = "Track Time";
    moodCard.appendChild(timeLbl);
    moodCard.appendChild(
      createSegGroup(
        [
          { label: "Overcast", value: "overcast" },
          { label: "Dusk", value: "dusk" },
          { label: "Night", value: "night" },
        ],
        settings.time,
        (v) => {
          settings.time = v;
          staticCacheKey = "";
          applyRootAttributes();
          persistSettings();
          if (settings.calm) renderFrame(performance.now(), 0.016, true);
        }
      )
    );
    const wxLbl = document.createElement("div");
    wxLbl.className = "sng-label-row";
    wxLbl.style.marginTop = "10px";
    wxLbl.textContent = "Track Condition";
    moodCard.appendChild(wxLbl);
    moodCard.appendChild(
      createSegGroup(
        [
          { label: "Dry", value: "dry" },
          { label: "Inter", value: "inter" },
          { label: "Wet", value: "wet" },
        ],
        settings.weather,
        (v) => {
          settings.weather = v;
          applyRootAttributes();
          updateAudioMix();
          persistSettings();
          if (settings.calm) renderFrame(performance.now(), 0.016, true);
        }
      )
    );
    panels.scene.appendChild(moodCard);

    const gridCard = document.createElement("div");
    gridCard.className = "sng-card";
    gridCard.appendChild(
      createSlider(
        "Drivers on Track",
        0,
        20,
        1,
        settings.drivers,
        (v) => String(Math.round(v)),
        (v) => {
          settings.drivers = Math.round(v);
          updateAudioMix(); // Sync distant circuit hum immediately
          persistSettings();
          if (settings.calm) renderFrame(performance.now(), 0.016, true);
        }
      )
    );
    panels.scene.appendChild(gridCard);

    // --- Tab 2: Audio ---
    const audHeadCard = document.createElement("div");
    audHeadCard.className = "sng-card";
    muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "sng-mute-btn";
    muteBtn.addEventListener("click", handleAudioToggle);
    audHeadCard.appendChild(muteBtn);
    const engLbl = document.createElement("div");
    engLbl.className = "sng-label-row";
    engLbl.style.marginTop = "10px";
    engLbl.textContent = "Engine Character";
    audHeadCard.appendChild(engLbl);
    audHeadCard.appendChild(
      createSegGroup(
        [
          { label: "Warm V6", value: "v6" },
          { label: "Classic V10", value: "v10" },
        ],
        settings.engineMode,
        (v) => {
          settings.engineMode = v;
          persistSettings();
        },
        "sng-seg-2"
      )
    );
    panels.audio.appendChild(audHeadCard);

    const mixCard = document.createElement("div");
    mixCard.className = "sng-card";
    mixCard.appendChild(
      createSlider("Rain on Glass", 0, 1, 0.02, settings.volRain, (v) => Math.round(v * 100) + "%", (v) => {
        settings.volRain = v;
        updateAudioMix();
        persistSettings();
      })
    );
    mixCard.appendChild(
      createSlider("F1 Valley Flyby", 0, 1, 0.02, settings.volFlyby, (v) => Math.round(v * 100) + "%", (v) => {
        settings.volFlyby = v;
        updateAudioMix();
        persistSettings();
      })
    );
    mixCard.appendChild(
      createSlider("Pitlane & Radio", 0, 1, 0.02, settings.volPitlane, (v) => Math.round(v * 100) + "%", (v) => {
        settings.volPitlane = v;
        updateAudioMix();
        persistSettings();
      })
    );
    panels.audio.appendChild(mixCard);

    // --- Tab 3: FX ---
    const fxCard = document.createElement("div");
    fxCard.className = "sng-card";
    const togWrap = document.createElement("div");
    togWrap.className = "sng-toggles";
    togWrap.appendChild(
      createToggle("Rain-Glass Cursor", "Soft mist halo, droplet touch & click ripple", settings.fxCfd, (on) => {
        settings.fxCfd = on;
        persistSettings();
      })
    );
    togWrap.appendChild(
      createToggle("Cockpit Typing FX", "Rev-LED strip, brake glow & trace", settings.fxTyping, (on) => {
        settings.fxTyping = on;
        attachComposerIfNeeded();
        persistSettings();
      })
    );
    togWrap.appendChild(
      createToggle("Scroll Slipstream", "Rain tilt & outer edge reflections", settings.fxScroll, (on) => {
        settings.fxScroll = on;
        if (!on) updateScrollSlipstream(1);
        persistSettings();
      })
    );
    togWrap.appendChild(
      createToggle("Spa Radar", "Minimalist live circuit & sector hover", settings.fxRadar, (on) => {
        settings.fxRadar = on;
        persistSettings();
        if (settings.calm) renderFrame(performance.now(), 0.016, true);
      })
    );
    togWrap.appendChild(
      createToggle("Floodlights & AI Sync", "Beams & marshal LEDs follow AI state", settings.fxFloodlights, (on) => {
        settings.fxFloodlights = on;
        persistSettings();
        if (settings.calm) renderFrame(performance.now(), 0.016, true);
      })
    );
    fxCard.appendChild(togWrap);
    panels.fx.appendChild(fxCard);

    popoverEl.appendChild(panels.scene);
    popoverEl.appendChild(panels.audio);
    popoverEl.appendChild(panels.fx);
    syncMuteBtn();

    hubBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      popoverOpen = !popoverOpen;
      popoverEl.classList.toggle("is-open", popoverOpen);
    });

    hubRoot.appendChild(popoverEl);
    hubRoot.appendChild(hubBtn);
    (document.body || document.documentElement).appendChild(hubRoot);
  }

  function nudgeHubIfOverlapping() {
    if (!hubRoot || !hubBtn) return;
    hubRoot.style.bottom = "14px";
    const br = hubBtn.getBoundingClientRect();
    const blockers = document.querySelectorAll('button[type="submit"], button[aria-label*="Send" i], [data-testid*="send" i]');
    for (let i = 0; i < blockers.length; i++) {
      const el = blockers[i];
      if (!el || el.offsetParent === null || el.closest("#spa-glass-hub-root")) continue;
      const er = el.getBoundingClientRect();
      const overlaps = !(br.right < er.left - 4 || br.left > er.right + 4 || br.bottom < er.top - 4 || br.top > er.bottom + 4);
      if (overlaps) {
        hubRoot.style.bottom = Math.min(120, Math.round(vh - er.top + 12)) + "px";
        break;
      }
    }
  }

  // --------------------------------------------------------------------------
  // 10. Adaptive 60 FPS Main Render Loop (Visibility Pause, Hole Clip)
  // --------------------------------------------------------------------------
  let rafId = null;
  let lastFrameAt = 0;
  let lastErrLogAt = 0;

  function logRenderError(label, err) {
    const t = Date.now();
    if (t - lastErrLogAt < 4000) return;
    lastErrLogAt = t;
    try { console.error("[SpaNightGlass] " + label + ":", err); } catch (_) {}
  }

  function clipVisibleBrowserHoles() {
    const holes = document.querySelectorAll("[data-browser-hole]");
    for (let i = 0; i < holes.length; i++) {
      const el = holes[i];
      if (!el || el.offsetParent === null) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0) continue;
      const hr = el.getBoundingClientRect();
      if (hr.width <= 10 || hr.height <= 10) continue;
      // Defensive guard: never blank the entire viewport for a fullscreen placeholder
      if (hr.width >= vw - 2 && hr.height >= vh - 2) continue;
      ambientCtx.clearRect(hr.left, hr.top, hr.width, hr.height);
      fxCtx.clearRect(hr.left, hr.top, hr.width, hr.height);
    }
  }

  function renderFrame(now, dt, staticOnly) {
    // Self-heal canvas size if resized before resize event fired
    const curW = Math.max(window.innerWidth || 0, (document.documentElement && document.documentElement.clientWidth) || 0, 1280);
    const curH = Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0, 720);
    if (ambientCanvas.width === 0 || ambientCanvas.height === 0 || Math.abs(curW - vw) > 1 || Math.abs(curH - vh) > 1) {
      resizeCanvas();
    }

    try {
      ambientCtx.clearRect(0, 0, vw, vh);
      fxCtx.clearRect(0, 0, vw, vh);
    } catch (err) {
      logRenderError("clear", err);
    }

    if (!staticOnly) {
      try { updateCars(dt); } catch (err) { logRenderError("updateCars", err); }
      try { updateCockpitTypingVisuals(now, dt); } catch (err) { logRenderError("typing", err); }
      try { updateScrollSlipstream(dt); } catch (err) { logRenderError("slipstream", err); }
    }

    // Periodically re-check Home vs Chat & composer/overlap
    if (now - viewCheckTimer > 900) {
      viewCheckTimer = now;
      try { detectHomeView(); } catch (err) { logRenderError("detectHome", err); }
      try { attachComposerIfNeeded(); } catch (err) { logRenderError("composer", err); }
      try { nudgeHubIfOverlapping(); } catch (err) { logRenderError("overlap", err); }
    }

    // Smooth Home ↔ Chat ambient intensity transition (~60% softer in Chat)
    const targetDim = isHomeView ? 1.0 : 0.40;
    currentViewDim = staticOnly ? targetDim : lerp(currentViewDim, targetDim, Math.min(1, dt * 3.5));

    try { drawAtmosphere(now, staticOnly ? 0 : dt); } catch (err) { logRenderError("atmosphere", err); }
    try { drawSpaRadar(now, staticOnly ? 0 : dt); } catch (err) { logRenderError("radar", err); }
    try { drawRainGlassTouch(now, staticOnly ? 0 : dt); } catch (err) { logRenderError("touch", err); }
    if (!staticOnly) {
      try { updateAndDrawSparks(dt); } catch (err) { logRenderError("sparks", err); }
    }
    try { clipVisibleBrowserHoles(); } catch (err) { logRenderError("holes", err); }
  }

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    if (document.visibilityState === "hidden" || settings.calm) return;
    const dt = Math.min(0.05, Math.max(0.004, (now - lastFrameAt) / 1000));
    lastFrameAt = now;
    renderFrame(now, dt, false);
  }

  function startLoop() {
    if (rafId !== null || settings.calm || document.visibilityState === "hidden") return;
    lastFrameAt = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  // --------------------------------------------------------------------------
  // 11. Event Wiring & Clean Teardown
  // --------------------------------------------------------------------------
  function onPointerMove(ev) {
    const now = performance.now();
    if (settings.fxCfd) recordGlassTouch(ev.clientX, ev.clientY, now);
    updateSectorHover(ev.clientX, ev.clientY);
  }

  function onPointerDown(ev) {
    if (audioArmed && !settings.muted) {
      ensureAudioStarted();
    } else if (audioCtx && audioCtx.state === "suspended" && !settings.muted) {
      audioCtx.resume().then(() => { updateAudioMix(); startAudioSchedulers(); }).catch(() => {});
    }
    if (hubRoot && hubRoot.contains && hubRoot.contains(ev.target)) return;
    spawnGlassRipple(ev.clientX, ev.clientY);
  }

  function onDocClick(ev) {
    if (!popoverOpen || !hubRoot) return;
    if (!hubRoot.contains(ev.target)) {
      popoverOpen = false;
      popoverEl.classList.remove("is-open");
    }
  }

  function onGlobalKeyDown(ev) {
    if (audioArmed && !settings.muted) {
      ensureAudioStarted();
    }
    if (ev.key === "Escape" && popoverOpen) {
      popoverOpen = false;
      popoverEl.classList.remove("is-open");
      return;
    }
    onKeyDown(ev);
  }

  function onVisibilityChange() {
    if (document.visibilityState === "hidden") {
      stopLoop();
    } else {
      // Auto-resume AudioContext if OS suspended it while idle
      if (audioCtx && audioCtx.state === "suspended" && !settings.muted) {
        audioCtx.resume().then(() => {
          updateAudioMix();
          startAudioSchedulers();
        }).catch(() => {});
      }
      if (!settings.calm) startLoop();
    }
  }

  function cleanup() {
    stopLoop();
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    if (domCheckTimer) {
      clearTimeout(domCheckTimer);
      domCheckTimer = null;
    }
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    detachComposerFx();
    teardownAudio();
    window.removeEventListener("resize", resizeCanvas);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onGlobalKeyDown, true);
    window.removeEventListener("wheel", onWheelOrScroll);
    window.removeEventListener("scroll", onWheelOrScroll, true);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("beforeunload", cleanup);
    window.__SPA_GLASS_MOUNTED__ = false;
  }

  function init() {
    // Respect OS prefers-reduced-motion if no explicit saved settings exist
    try {
      const hasSaved = Boolean(
        (window.__SPA_GLASS_BOOTSTRAP__ && window.__SPA_GLASS_BOOTSTRAP__.settings) ||
        window.localStorage.getItem(STORAGE_KEY)
      );
      if (!hasSaved && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        settings.calm = true;
      }
    } catch (_) {}

    // If saved as Live (muted:false), mark armed until first user gesture unlocks AudioContext
    audioArmed = !settings.muted;

    applyRootAttributes();
    mountBaseLayers();
    resizeCanvas();
    detectHomeView();
    attachComposerIfNeeded();
    buildControlHub();
    startDomObserver();

    window.addEventListener("resize", resizeCanvas, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    window.addEventListener("keydown", onGlobalKeyDown, true);
    window.addEventListener("wheel", onWheelOrScroll, { passive: true });
    window.addEventListener("scroll", onWheelOrScroll, { capture: true, passive: true });
    document.addEventListener("click", onDocClick);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", cleanup);

    renderFrame(performance.now(), 0.016, settings.calm);
    if (!settings.calm) startLoop();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
