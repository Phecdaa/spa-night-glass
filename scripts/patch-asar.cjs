#!/usr/bin/env node
"use strict";

/**
 * Spa Night Glass — Zero-dependency ASAR patcher & verifier.
 * Safely injects a small, delimited, fail-open loader hook into dist/utils.js
 * while preserving all unpacked entries and recalculating SHA-256 integrity.
 *
 * Usage:
 *   node patch-asar.cjs --check <app.asar>
 *   node patch-asar.cjs --patch <input.asar> <output.asar>
 *   node patch-asar.cjs --verify <app.asar>
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");

const HOOK_START = "// >>> SPA-NIGHT-GLASS-HOOK-START";
const HOOK_END = "// <<< SPA-NIGHT-GLASS-HOOK-END";
const INTEGRITY_BLOCK_SIZE = 4 * 1024 * 1024; // 4 MiB (ASAR standard)

function computeIntegrity(buf) {
  const hash = crypto.createHash("sha256").update(buf).digest("hex");
  const blocks = [];
  if (buf.length === 0) {
    blocks.push(crypto.createHash("sha256").update(Buffer.alloc(0)).digest("hex"));
  } else {
    for (let offset = 0; offset < buf.length; offset += INTEGRITY_BLOCK_SIZE) {
      const slice = buf.subarray(offset, Math.min(offset + INTEGRITY_BLOCK_SIZE, buf.length));
      blocks.push(crypto.createHash("sha256").update(slice).digest("hex"));
    }
  }
  return {
    algorithm: "SHA256",
    hash,
    blockSize: INTEGRITY_BLOCK_SIZE,
    blocks,
  };
}

function buildHookBlock(spaRootDir) {
  const rootExpr = JSON.stringify(path.resolve(spaRootDir));
  return [
    HOOK_START,
    "    (() => {",
    "        try {",
    "            const _sngFs = require('fs');",
    "            const _sngPath = require('path');",
    "            const _sngOs = require('os');",
    "            const _sngHome = _sngOs.homedir();",
    `            const _sngRoot = ${rootExpr};`,
    "            const _sngCssPath = _sngPath.join(_sngRoot, 'bundle', 'spa-glass.css');",
    "            const _sngJsPath = _sngPath.join(_sngRoot, 'bundle', 'spa-glass.js');",
    "            const _sngSettingsPath = _sngPath.join(_sngRoot, 'spa-glass-settings.json');",
    "            const _sngTelemetryPath = _sngPath.join(_sngHome, '.gemini', 'antigravity', 'plugin_data', 'eau-rouge-mist', 'agent-telemetry.json');",
    "            const _sngSyncPrefix = '__SPA_GLASS_SYNC__:';",
    "            let _sngCssKey = null;",
    "            let _sngLastSavedJson = '';",
    "            let _sngPendingJson = null;",
    "            let _sngSaveTimer = null;",
    "            let _sngTelTimer = null;",
    "            let _sngTelPoll = null;",
    "            let _sngTelWatcher = null;",
    "            let _sngLastTelMtime = 0;",
    "            let _sngLastTelRaw = '';",
    "            let _sngDisposed = false;",
    "            const _sngReadJsonSafe = (p) => {",
    "                try {",
    "                    if (!_sngFs.existsSync(p)) return null;",
    "                    return JSON.parse(_sngFs.readFileSync(p, 'utf8'));",
    "                } catch {",
    "                    return null;",
    "                }",
    "            };",
    "            const _sngFlushSettings = () => {",
    "                if (_sngSaveTimer) { clearTimeout(_sngSaveTimer); _sngSaveTimer = null; }",
    "                if (_sngPendingJson === null || _sngPendingJson === _sngLastSavedJson) return;",
    "                const _payload = _sngPendingJson;",
    "                _sngPendingJson = null;",
    "                try {",
    "                    _sngFs.mkdirSync(_sngRoot, { recursive: true });",
    "                    const _tmp = _sngSettingsPath + '.tmp';",
    "                    _sngFs.writeFileSync(_tmp, _payload, 'utf8');",
    "                    _sngFs.renameSync(_tmp, _sngSettingsPath);",
    "                    _sngLastSavedJson = _payload;",
    "                } catch {}",
    "            };",
    "            const _sngScheduleSave = (obj) => {",
    "                try {",
    "                    if (!obj || typeof obj !== 'object') return;",
    "                    const _json = JSON.stringify(obj, null, 2);",
    "                    if (_json === _sngLastSavedJson || _json === _sngPendingJson) return;",
    "                    _sngPendingJson = _json;",
    "                    if (_sngSaveTimer) clearTimeout(_sngSaveTimer);",
    "                    _sngSaveTimer = setTimeout(_sngFlushSettings, 400);",
    "                } catch {}",
    "            };",
    "            const _sngPushTelemetry = (force) => {",
    "                if (_sngDisposed || win.isDestroyed?.() || hubContents.isDestroyed?.()) return;",
    "                if (!force && (win.isMinimized?.() || (typeof win.isVisible === 'function' && !win.isVisible()))) return;",
    "                try {",
    "                    if (!_sngFs.existsSync(_sngTelemetryPath)) return;",
    "                    const _st = _sngFs.statSync(_sngTelemetryPath);",
    "                    if (!force && _st.mtimeMs === _sngLastTelMtime) return;",
    "                    _sngLastTelMtime = _st.mtimeMs;",
    "                    const _raw = _sngFs.readFileSync(_sngTelemetryPath, 'utf8');",
    "                    if (!force && _raw === _sngLastTelRaw) return;",
    "                    const _parsed = JSON.parse(_raw);",
    "                    _sngLastTelRaw = _raw;",
    "                    hubContents.executeJavaScript(",
    "                        'window.__SPA_GLASS_ON_TELEMETRY__ && window.__SPA_GLASS_ON_TELEMETRY__(' + JSON.stringify(_parsed) + ');'",
    "                    ).catch(() => undefined);",
    "                } catch {}",
    "            };",
    "            const _sngInject = async () => {",
    "                if (_sngDisposed || win.isDestroyed?.() || hubContents.isDestroyed?.()) return;",
    "                try {",
    "                    if (_sngFs.existsSync(_sngCssPath)) {",
    "                        const _css = _sngFs.readFileSync(_sngCssPath, 'utf8');",
    "                        const _prevKey = _sngCssKey;",
    "                        const _newKey = await hubContents.insertCSS(_css, { cssOrigin: 'user' }).catch(() => null);",
    "                        if (typeof _newKey === 'string' && _newKey) {",
    "                            _sngCssKey = _newKey;",
    "                            if (_prevKey && _prevKey !== _newKey) {",
    "                                await hubContents.removeInsertedCSS(_prevKey).catch(() => undefined);",
    "                            }",
    "                        }",
    "                    }",
    "                    if (_sngFs.existsSync(_sngJsPath)) {",
    "                        const _settings = _sngReadJsonSafe(_sngSettingsPath);",
    "                        if (_settings) _sngLastSavedJson = JSON.stringify(_settings, null, 2);",
    "                        const _telemetry = _sngReadJsonSafe(_sngTelemetryPath);",
    "                        const _boot = JSON.stringify({ settings: _settings, telemetry: _telemetry });",
    "                        const _js = _sngFs.readFileSync(_sngJsPath, 'utf8');",
    "                        await hubContents.executeJavaScript('window.__SPA_GLASS_BOOTSTRAP__ = ' + _boot + ';\\n' + _js, true).catch(() => undefined);",
    "                    }",
    "                } catch {}",
    "            };",
    "            const _sngOnConsoleMessage = (ev, _lvl, legacyMsg) => {",
    "                try {",
    "                    const _msg = (ev && typeof ev === 'object' && typeof ev.message === 'string') ? ev.message : (typeof legacyMsg === 'string' ? legacyMsg : '');",
    "                    if (!_msg || !_msg.startsWith(_sngSyncPrefix) || _msg.length > 4096) return;",
    "                    const _parsed = JSON.parse(_msg.slice(_sngSyncPrefix.length));",
    "                    if (!_parsed || typeof _parsed !== 'object' || Array.isArray(_parsed)) return;",
    "                    _sngScheduleSave(_parsed);",
    "                } catch {}",
    "            };",
    "            const _sngOnDidFinishLoad = () => { void _sngInject(); };",
    "            hubContents.on('did-finish-load', _sngOnDidFinishLoad);",
    "            hubContents.on('console-message', _sngOnConsoleMessage);",
    "            try {",
    "                const _telDir = _sngPath.dirname(_sngTelemetryPath);",
    "                _sngFs.mkdirSync(_telDir, { recursive: true });",
    "                _sngTelWatcher = _sngFs.watch(_telDir, { persistent: false }, (_event, filename) => {",
    "                    if (filename && String(filename) !== 'agent-telemetry.json') return;",
    "                    if (_sngTelTimer) clearTimeout(_sngTelTimer);",
    "                    _sngTelTimer = setTimeout(() => _sngPushTelemetry(false), 120);",
    "                });",
    "                _sngTelWatcher.on('error', () => {});",
    "            } catch {}",
    "            _sngTelPoll = setInterval(() => _sngPushTelemetry(false), 2500);",
    "            if (typeof _sngTelPoll.unref === 'function') _sngTelPoll.unref();",
    "            win.on('closed', () => {",
    "                _sngDisposed = true;",
    "                _sngFlushSettings();",
    "                if (_sngTelTimer) { clearTimeout(_sngTelTimer); _sngTelTimer = null; }",
    "                if (_sngTelPoll) { clearInterval(_sngTelPoll); _sngTelPoll = null; }",
    "                try { _sngTelWatcher?.close(); } catch {}",
    "                _sngTelWatcher = null;",
    "                hubContents.off?.('did-finish-load', _sngOnDidFinishLoad);",
    "                hubContents.off?.('console-message', _sngOnConsoleMessage);",
    "            });",
    "        } catch {}",
    "    })();",
    HOOK_END,
  ].join("\n");
}

function readAsarHeader(fd) {
  const pre = Buffer.alloc(16);
  const bytesRead = fs.readSync(fd, pre, 0, 16, 0);
  if (bytesRead < 16) throw new Error("Invalid ASAR: truncated header preamble");
  const magic = pre.readUInt32LE(0);
  if (magic !== 4) throw new Error(`Invalid ASAR pickle size marker: ${magic}`);
  const dataSize = pre.readUInt32LE(4);
  const jsonLen = pre.readUInt32LE(12);
  const headerBuf = Buffer.alloc(jsonLen);
  fs.readSync(fd, headerBuf, 0, jsonLen, 16);
  const header = JSON.parse(headerBuf.toString("utf8"));
  const baseOffset = 8 + dataSize;
  return { header, baseOffset, jsonLen, dataSize };
}

function readAsarFile(fd, baseOffset, entry) {
  const size = Number(entry.size);
  const offset = Number(entry.offset);
  const buf = Buffer.alloc(size);
  if (size > 0) {
    fs.readSync(fd, buf, 0, size, baseOffset + offset);
  }
  return buf;
}

function getEntry(header, relPath) {
  const parts = relPath.split("/");
  let node = header;
  for (const part of parts) {
    if (!node || !node.files || !Object.prototype.hasOwnProperty.call(node.files, part)) {
      return null;
    }
    node = node.files[part];
  }
  return node;
}

function injectIntoUtilsJs(src, spaRootDir) {
  const hookBlock = buildHookBlock(spaRootDir);
  const startIdx = src.indexOf(HOOK_START);
  const endIdx = src.indexOf(HOOK_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return src.slice(0, startIdx) + hookBlock + src.slice(endIdx + HOOK_END.length);
  }

  const exactAnchor = "    (0, previewViewers_1.registerPreviewViewer)(hubContents);";
  if (src.includes(exactAnchor)) {
    return src.replace(exactAnchor, exactAnchor + "\n" + hookBlock);
  }

  const fallbackRegex1 = /registerPreviewViewer\)\(hubContents\);/;
  const m1 = fallbackRegex1.exec(src);
  if (m1) {
    const pos = m1.index + m1[0].length;
    return src.slice(0, pos) + "\n" + hookBlock + src.slice(pos);
  }

  const fallbackRegex2 = /hubContents\.on\('did-finish-load',\s*handleDidFinishLoad\);/;
  const m2 = fallbackRegex2.exec(src);
  if (m2) {
    const pos = m2.index + m2[0].length;
    return src.slice(0, pos) + "\n" + hookBlock + src.slice(pos);
  }

  throw new Error("Could not find safe injection anchor inside dist/utils.js");
}

function checkAsar(asarPath) {
  const fd = fs.openSync(asarPath, "r");
  try {
    const { header, baseOffset } = readAsarHeader(fd);
    const utilsEntry = getEntry(header, "dist/utils.js");
    if (!utilsEntry) throw new Error("dist/utils.js not found in ASAR");
    const src = readAsarFile(fd, baseOffset, utilsEntry).toString("utf8");
    const hasStart = src.includes(HOOK_START);
    const hasEnd = src.includes(HOOK_END);
    const pkgEntry = getEntry(header, "package.json");
    let version = "unknown";
    if (pkgEntry) {
      const pkg = JSON.parse(readAsarFile(fd, baseOffset, pkgEntry).toString("utf8"));
      if (pkg && pkg.version) version = String(pkg.version);
    }
    const patched = hasStart && hasEnd;
    console.log(JSON.stringify({ patched, version, file: path.resolve(asarPath) }));
  } finally {
    fs.closeSync(fd);
  }
}

function patchAsar(inputPath, outputPath, spaRootDir) {
  const resolvedRoot = spaRootDir ? path.resolve(spaRootDir) : path.resolve(__dirname, "..");
  const fdIn = fs.openSync(inputPath, "r");
  try {
    const { header, baseOffset } = readAsarHeader(fdIn);
    const utilsEntry = getEntry(header, "dist/utils.js");
    if (!utilsEntry) throw new Error("dist/utils.js not found in ASAR");

    const origUtilsBuf = readAsarFile(fdIn, baseOffset, utilsEntry);
    const patchedUtilsSrc = injectIntoUtilsJs(origUtilsBuf.toString("utf8"), resolvedRoot);
    const patchedUtilsBuf = Buffer.from(patchedUtilsSrc, "utf8");

    // Pre-compile patched dist/utils.js before writing archive
    new vm.Script(patchedUtilsSrc, { filename: "dist/utils.js" });

    // Count hook occurrences to guarantee idempotency
    const startCount = patchedUtilsSrc.split(HOOK_START).length - 1;
    const endCount = patchedUtilsSrc.split(HOOK_END).length - 1;
    if (startCount !== 1 || endCount !== 1) {
      throw new Error(`Hook marker mismatch after patch: start=${startCount}, end=${endCount}`);
    }

    const newHeader = { files: {} };
    const chunksToCopy = [];
    let cursor = 0n;
    let packedCount = 0;
    let unpackedCount = 0;

    function cloneAndPlan(srcNode, dstNode, prefix) {
      for (const [name, entry] of Object.entries(srcNode.files || {})) {
        const relPath = prefix ? prefix + "/" + name : name;
        if (entry.files) {
          dstNode.files[name] = { files: {} };
          cloneAndPlan(entry, dstNode.files[name], relPath);
        } else if (entry.link) {
          dstNode.files[name] = { ...entry };
        } else if (entry.unpacked) {
          unpackedCount += 1;
          dstNode.files[name] = JSON.parse(JSON.stringify(entry));
        } else if (relPath === "dist/utils.js") {
          packedCount += 1;
          const integrity = computeIntegrity(patchedUtilsBuf);
          const nextEntry = {
            size: patchedUtilsBuf.length,
            offset: cursor.toString(),
            integrity,
          };
          if (entry.executable) nextEntry.executable = true;
          dstNode.files[name] = nextEntry;
          chunksToCopy.push({ kind: "buffer", buf: patchedUtilsBuf });
          cursor += BigInt(patchedUtilsBuf.length);
        } else {
          packedCount += 1;
          const size = Number(entry.size);
          const origOffset = Number(entry.offset);
          const nextEntry = JSON.parse(JSON.stringify(entry));
          nextEntry.offset = cursor.toString();
          dstNode.files[name] = nextEntry;
          chunksToCopy.push({ kind: "slice", offset: baseOffset + origOffset, size });
          cursor += BigInt(size);
        }
      }
    }

    cloneAndPlan(header, newHeader, "");

    const jsonBuf = Buffer.from(JSON.stringify(newHeader), "utf8");
    const alignedLen = Math.ceil(jsonBuf.length / 4) * 4;
    const padLen = alignedLen - jsonBuf.length;

    const preamble = Buffer.alloc(16);
    preamble.writeUInt32LE(4, 0);
    preamble.writeUInt32LE(8 + alignedLen, 4);
    preamble.writeUInt32LE(4 + alignedLen, 8);
    preamble.writeUInt32LE(jsonBuf.length, 12);

    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    const fdOut = fs.openSync(outputPath, "w");
    try {
      fs.writeSync(fdOut, preamble, 0, 16);
      fs.writeSync(fdOut, jsonBuf, 0, jsonBuf.length);
      if (padLen > 0) {
        fs.writeSync(fdOut, Buffer.alloc(padLen), 0, padLen);
      }

      const COPY_CHUNK = 1024 * 1024;
      const ioBuf = Buffer.allocUnsafe(COPY_CHUNK);
      for (const item of chunksToCopy) {
        if (item.kind === "buffer") {
          fs.writeSync(fdOut, item.buf, 0, item.buf.length);
        } else {
          let remaining = item.size;
          let readPos = item.offset;
          while (remaining > 0) {
            const toRead = Math.min(remaining, COPY_CHUNK);
            const got = fs.readSync(fdIn, ioBuf, 0, toRead, readPos);
            if (got <= 0) throw new Error(`Unexpected EOF reading original ASAR at ${readPos}`);
            fs.writeSync(fdOut, ioBuf, 0, got);
            remaining -= got;
            readPos += got;
          }
        }
      }
    } finally {
      fs.closeSync(fdOut);
    }

    console.log(JSON.stringify({
      ok: true,
      packedCount,
      unpackedCount,
      output: path.resolve(outputPath),
      utilsSizeBefore: origUtilsBuf.length,
      utilsSizeAfter: patchedUtilsBuf.length,
    }));
  } finally {
    fs.closeSync(fdIn);
  }
}

function verifyAsar(asarPath) {
  const stat = fs.statSync(asarPath);
  const fd = fs.openSync(asarPath, "r");
  try {
    const { header, baseOffset } = readAsarHeader(fd);
    let maxEnd = 0n;
    let totalEntries = 0;
    let packedCount = 0;
    let unpackedCount = 0;
    let symlinkCount = 0;

    function walk(node) {
      for (const entry of Object.values(node.files || {})) {
        if (entry.files) {
          walk(entry);
        } else {
          totalEntries += 1;
          if (entry.link) {
            symlinkCount += 1;
          } else if (entry.unpacked) {
            unpackedCount += 1;
          } else {
            packedCount += 1;
            const end = BigInt(entry.offset) + BigInt(entry.size);
            if (end > maxEnd) maxEnd = end;
          }
        }
      }
    }
    walk(header);

    const expectedSize = BigInt(baseOffset) + maxEnd;
    if (expectedSize !== BigInt(stat.size)) {
      throw new Error(`ASAR size mismatch: expected ${expectedSize}, actual ${stat.size}`);
    }

    const utilsEntry = getEntry(header, "dist/utils.js");
    if (!utilsEntry) throw new Error("dist/utils.js missing");
    const utilsBuf = readAsarFile(fd, baseOffset, utilsEntry);
    const utilsHash = crypto.createHash("sha256").update(utilsBuf).digest("hex");
    if (utilsEntry.integrity && utilsEntry.integrity.hash !== utilsHash) {
      throw new Error(`dist/utils.js SHA-256 mismatch: header=${utilsEntry.integrity.hash}, actual=${utilsHash}`);
    }
    const utilsSrc = utilsBuf.toString("utf8");
    new vm.Script(utilsSrc, { filename: "dist/utils.js" });

    const startCount = utilsSrc.split(HOOK_START).length - 1;
    const endCount = utilsSrc.split(HOOK_END).length - 1;

    // Spot-check package.json integrity as well
    const pkgEntry = getEntry(header, "package.json");
    if (pkgEntry && pkgEntry.integrity) {
      const pkgBuf = readAsarFile(fd, baseOffset, pkgEntry);
      const pkgHash = crypto.createHash("sha256").update(pkgBuf).digest("hex");
      if (pkgEntry.integrity.hash !== pkgHash) {
        throw new Error("package.json SHA-256 mismatch");
      }
    }

    console.log(JSON.stringify({
      ok: true,
      file: path.resolve(asarPath),
      fileSize: stat.size,
      totalEntries,
      packedCount,
      unpackedCount,
      symlinkCount,
      hookCount: startCount === endCount ? startCount : -1,
      utilsSha256: utilsHash,
    }));
  } finally {
    fs.closeSync(fd);
  }
}

function main() {
  const args = process.argv.slice(2);
  const mode = args[0];
  if (mode === "--check" && args[1]) {
    checkAsar(args[1]);
  } else if (mode === "--patch" && args[1] && args[2]) {
    let spaRootDir = null;
    for (let i = 3; i < args.length; i++) {
      if (args[i] === "--root" && args[i + 1]) {
        spaRootDir = args[i + 1];
        i += 1;
      }
    }
    patchAsar(args[1], args[2], spaRootDir);
  } else if (mode === "--verify" && args[1]) {
    verifyAsar(args[1]);
  } else {
    console.error("Usage: node patch-asar.cjs --check <asar> | --patch <in> <out> [--root <dir>] | --verify <asar>");
    process.exit(1);
  }
}

try {
  main();
} catch (err) {
  console.error("ERROR:", err && err.message ? err.message : String(err));
  process.exit(1);
}
