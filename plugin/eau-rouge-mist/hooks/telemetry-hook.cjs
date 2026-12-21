#!/usr/bin/env node
"use strict";

// Fast (<20ms) fail-open Antigravity lifecycle hook for Eau Rouge Night Pitwall.
// Reads camelCase hook JSON on stdin, writes atomic telemetry snapshot to PLUGIN_DATA,
// and always emits {} on stdout so it never blocks agent execution.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const DATA_DIR =
  (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) ||
  path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "eau-rouge-mist");
const TELEMETRY_PATH = path.join(DATA_DIR, "agent-telemetry.json");

function readPrev() {
  try {
    return JSON.parse(fs.readFileSync(TELEMETRY_PATH, "utf8"));
  } catch {
    return { state: "IDLE", lapCount: 0, history: [] };
  }
}

function nowClock() {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function deriveTelemetry(payload, prev) {
  const event = String(payload.hookEventName || "");
  const toolName =
    (payload.toolCall && payload.toolCall.name && String(payload.toolCall.name)) ||
    (payload.toolName && String(payload.toolName)) ||
    "";
  const now = Date.now();
  let state = prev.state || "IDLE";
  let label = "TRACK CLEAR · STANDBY";
  let detail = "Garage standby";
  let lapCount = Number(prev.lapCount || 0);
  let pendingTool = null;
  let pendingAt = null;
  let completedAt = prev.completedAt || null;

  if (event === "SessionStart") {
    state = "IDLE";
    label = "TRACK CLEAR · STANDBY";
    detail = "Pitwall connected";
  } else if (event === "PreInvocation") {
    state = "WORKING";
    label = "PUSH LAP · AGENT ACTIVE";
    detail = payload.invocationNum > 0 ? `Sector ${payload.invocationNum + 1} thinking` : "Push lap started";
  } else if (event === "PreToolUse") {
    if (toolName === "ask_question" || toolName === "exit_plan_mode") {
      state = "WAITING_FOR_REVIEW";
      label = "YELLOW FLAG · REVIEW NEEDED";
      detail = toolName === "ask_question" ? "Awaiting driver input" : "Plan review ready";
    } else {
      state = "WORKING";
      label = "PUSH LAP · AGENT ACTIVE";
      detail = toolName ? `Running ${toolName}` : "Tool executing";
      pendingTool = toolName || "tool";
      pendingAt = now;
    }
  } else if (event === "PostToolUse") {
    if (payload.error && String(payload.error).trim().length > 0) {
      state = "ERROR";
      label = "RED FLAG · CHECK LOGS";
      detail = toolName ? `${toolName} error` : "Tool error";
    } else {
      state = "WORKING";
      label = "PUSH LAP · AGENT ACTIVE";
      detail = toolName ? `${toolName} clear` : "Step complete";
    }
  } else if (event === "Stop") {
    const reason = String(payload.terminationReason || "");
    const hasErr = Boolean(payload.error && String(payload.error).trim().length > 0);
    if (reason === "ERROR" || hasErr) {
      state = "ERROR";
      label = "RED FLAG · CHECK LOGS";
      detail = "Turn stopped with error";
    } else if (reason === "USER_CANCELED") {
      state = "IDLE";
      label = "TRACK CLEAR · STANDBY";
      detail = "Session paused";
    } else {
      state = "DONE";
      label = "PURPLE SECTOR · TASK COMPLETE";
      detail = "Fastest lap recorded";
      lapCount += 1;
      completedAt = now;
    }
  }

  const history = Array.isArray(prev.history) ? prev.history.slice(0, 5) : [];
  const line = `${nowClock()} ${state} — ${detail}`;
  if (history[0] !== line) {
    history.unshift(line);
  }

  return {
    state,
    label,
    detail,
    tool: toolName || prev.tool || "",
    event,
    lapCount,
    pendingTool,
    pendingAt,
    completedAt,
    updatedAt: now,
    history: history.slice(0, 6),
  };
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  raw += chunk;
});
process.stdin.on("end", () => {
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const prev = readPrev();
    const next = deriveTelemetry(payload, prev);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${TELEMETRY_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next), "utf8");
    fs.renameSync(tmp, TELEMETRY_PATH);
  } catch {
    // Always fail-open so agent workflow is never disrupted
  }
  process.stdout.write("{}");
});
process.stdin.resume();
