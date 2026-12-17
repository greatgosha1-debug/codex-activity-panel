import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { dayKey, discoverSessions, timeZone } from "./discovery.mjs";
import { approvalSnapshot, watchApprovals } from "./approvals.mjs";
import { projectEvent } from "./activity-events.mjs";
import { demoActivity } from "./demo.mjs";
import { readCloudSnapshot } from "./cloud-snapshot.mjs";

const loopback = "127.0.0.1";
const preferredPort = 53141;
const demoMode = process.argv.includes("--demo");
let host;
const root = path.join(process.env.CODEX_ACTIVITY_DATA_DIR || path.join(homedir(), ".codex"), "sessions");
const tailBytes = 512 * 1024;
const recentEventLimit = 24;
let workers = new Map();
let discoveryConnected = false;
const page = fs.readFileSync(new URL("index.html", import.meta.url),"utf8");
const hash = tag => "'sha256-" + createHash("sha256")
  .update(page.split("<"+tag+">")[1].split("</"+tag+">")[0].replace(/\r\n/g,"\n")).digest("base64") + "'";
const policy = "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; style-src " + hash("style") + "; script-src " + hash("script");
let checkedAt;

function sample(worker) {
  if (!worker.file) { worker.available = false; return; }
  let fd;
  try {
    const base = fs.realpathSync(root);
    const file = fs.realpathSync(path.join(base,worker.file));
    const location = path.relative(base,file);
    if (location === ".." || location.startsWith(".."+path.sep) || path.isAbsolute(location) ||
        !path.basename(file).toLowerCase().endsWith("-" + worker.id.toLowerCase() + ".jsonl")) throw Error();
    const info = fs.statSync(file);
    worker.available = true;
    if (worker.offset !== undefined && worker.size === info.size && worker.mtime === info.mtimeMs && worker.birth === info.birthtimeMs) return;
    fd = fs.openSync(file,"r");
    const stat = fs.fstatSync(fd);
    const seed = worker.offset === undefined || worker.birth !== stat.birthtimeMs ||
      worker.size > stat.size || stat.size-worker.offset > tailBytes ||
      (worker.size === stat.size && worker.mtime !== stat.mtimeMs);
    const start = seed ? Math.max(0,stat.size-tailBytes) : worker.offset;
    const bytes = Buffer.alloc(stat.size-start);
    const data = bytes.subarray(0,fs.readSync(fd,bytes,0,bytes.length,start));
    const end = data.lastIndexOf(10);
    if (seed) { worker.state = undefined; worker.events = []; worker.offset = start; }
    if (end >= 0) {
      const first = seed && start > 0 ? data.indexOf(10)+1 : 0;
      for (const line of data.subarray(first,end+1).toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        let event;
        try { event = projectEvent(JSON.parse(line)); } catch { continue; }
        if (!event) continue;
        if (event.state) worker.state = event.state;
        worker.events.push(event);
        if (worker.events.length > recentEventLimit) worker.events.shift();
      }
      worker.offset = start+end+1;
    }
    worker.size = stat.size;
    worker.mtime = stat.mtimeMs;
    worker.birth = stat.birthtimeMs;
  } catch {
    worker.available = false;
    worker.offset = undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function tick() {
  const now = Date.now();
  try {
    const next = new Map();
    for (const row of discoverSessions(root, now)) {
      const old = workers.get(row.id);
      next.set(row.id, {
        ...(old?.file === row.file ? old : {events:[]}),
        ...row,
      });
    }
    workers = next;
    discoveryConnected = true;
  } catch {
    discoveryConnected = false;
  }
  for (const worker of workers.values()) sample(worker);
  checkedAt = new Date().toISOString();
}

function activity() {
  const now = Date.now();
  const today = dayKey(now);
  if (demoMode) return demoActivity(now,today,timeZone);
  const approvals = approvalSnapshot(now);
  let unverifiedCount = 0;
  const rows = [...workers.values()].flatMap(w => {
    const events = w.events.filter(event => dayKey(event.at) === today && Date.parse(event.at) <= now).reverse();
    const latest = events[0];
    const approvalPending = approvals?.pending.has(w.id) === true;
    const createdToday = w.createdAt && dayKey(w.createdAt) === today && Date.parse(w.createdAt) <= now;
    if (!latest && !approvalPending && !createdToday) {
      if (w.indexedAt && dayKey(w.indexedAt) === today) unverifiedCount++;
      return [];
    }
    const id = w.id;
    let state = w.available && latest ? w.state || "Status unknown" : "Status unknown";
    if (state === "Open turn" && now - Date.parse(latest.at) > 120000) state = "Stale";
    if (!latest && createdToday) state = "New session";
    if (approvalPending) state = "Approval needed";
    return [{id,name:w.name,lane:w.lane,project:w.project,available:w.available,state,approvalPending,createdAt:w.createdAt,
      action:latest?.label || (approvalPending ? "Codex is waiting for a decision" : "Created · awaiting first recorded action"),
      at:latest?.at || (approvalPending ? new Date(approvals.observedAt).toISOString() : w.createdAt),events,
      url:"codex://threads/"+id}];
  }).sort((a,b) => Number(b.approvalPending) - Number(a.approvalPending) ||
    b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  return {checkedAt,today,timeZone,discoveryConnected,unverifiedCount,approvalChecked:approvals?.checked ?? null,
    workers:rows,cloud:readCloudSnapshot(now)};
}

if (!demoMode) {
  tick();
  setInterval(tick,2000).unref();
}
const server = http.createServer((req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy",policy);
  if (req.headers.host !== host || req.headers["sec-fetch-site"] === "cross-site" ||
      (req.headers.origin && req.headers.origin !== "http://"+host)) { res.writeHead(403).end(); return; }
  if (req.method !== "GET") { res.writeHead(405).end(); return; }
  if (req.url === "/") { res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(page); return; }
  if (req.url === "/api/activity") { res.writeHead(200,{"Content-Type":"application/json; charset=utf-8"}).end(JSON.stringify(activity())); return; }
  res.writeHead(404).end();
});
function listen(port) {
  return new Promise((resolve, reject) => {
    function ready() {
      server.off("error", failed);
      resolve();
    }
    function failed(error) {
      server.off("listening", ready);
      reject(error);
    }
    server.once("listening", ready);
    server.once("error", failed);
    server.listen(port, loopback);
  });
}

async function start() {
  try {
    await listen(preferredPort);
  } catch (error) {
    if (error.code !== "EACCES" && error.code !== "EADDRINUSE") throw error;
    await listen(0);
  }
  host = loopback + ":" + server.address().port;
  console.log("Codex Activity Panel: http://" + host);
  console.log("Open that address in your browser. Keep this process running.");
}

try {
  await start();
  if (!demoMode) void watchApprovals(() => new Set(workers.keys()));
} catch (error) {
  console.error("Codex Activity Panel could not listen on " + loopback + ": " + (error.code || error.message));
  process.exitCode = 1;
}
