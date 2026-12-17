import fs from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { dayKey } from "./discovery.mjs";

const snapshotFile = process.env.CODEX_ACTIVITY_CLOUD_SNAPSHOT ||
  path.join(process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"),
    "CodexActivityPanel", "cloud-sessions.json");
const maxSnapshotBytes = 256 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const states = new Map([
  ["active", "Active at check"],
  ["idle", "Idle at check"],
  ["notLoaded", "Unloaded at check"],
  ["systemError", "Error at check"],
]);

function isoDate(value) {
  const milliseconds = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : undefined;
}

function label(value) {
  return typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) : "";
}

export function readCloudSnapshot(now, filename = snapshotFile) {
  let descriptor;
  try {
    descriptor = fs.openSync(filename, "r");
    const info = fs.fstatSync(descriptor);
    if (!info.isFile() || info.size > maxSnapshotBytes) return null;
    const buffer = Buffer.alloc(info.size);
    const size = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
    const snapshot = JSON.parse(buffer.subarray(0, size).toString("utf8"));
    const checkedAt = isoDate(snapshot.checkedAt);
    if (snapshot.version !== 1 || !checkedAt || Date.parse(checkedAt) > now ||
        !Array.isArray(snapshot.sessions)) return null;
    const today = dayKey(now);
    const rows = new Map();
    for (const session of snapshot.sessions.slice(0, 250)) {
      if (typeof session?.id !== "string" || !uuid.test(session.id)) continue;
      const updatedAt = isoDate(session.updatedAt);
      if (!updatedAt || updatedAt > checkedAt) continue;
      if (dayKey(updatedAt) !== today && !(session.status === "active" && dayKey(checkedAt) === today)) continue;
      const id = session.id.toLowerCase();
      rows.set(id, {
        id, name: label(session.title) || "Cloud session " + id.slice(-6),
        project: label(session.project) || "Unassigned", source: "cloud", lane: "Cloud snapshot",
        state: states.get(session.status) || "Status unknown at check",
        at: updatedAt, createdAt: isoDate(session.createdAt), approvalPending: false,
        action: "Last activity reported by Codex", events: [],
        url: "codex://threads/" + id + "?hostId=durable",
      });
    }
    return {checkedAt, workers:[...rows.values()]};
  } catch {
    return null;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}
