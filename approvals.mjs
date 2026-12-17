import { setTimeout as sleep } from "node:timers/promises";

// This URL must point to the App Server that owns the sessions, not a second
// server reading their saved history. Restrict the connection to local endpoints.
const endpoint = process.env.CODEX_ACTIVITY_APPROVALS_URL || "";
const localEndpoint = /^ws:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(endpoint) ? endpoint : "";
const maxAgeMs = 12000;
const timeLimitMs = 4000;
let latest;

export function approvalSnapshot(now = Date.now()) {
  return latest && now - latest.observedAt <= maxAgeMs ? latest : undefined;
}

async function readApprovalSnapshot(knownIds) {
  const socket = new WebSocket(localEndpoint);
  const waiters = new Map();
  let nextId = 0;
  const ready = Promise.withResolvers();
  const timeout = AbortSignal.timeout(timeLimitMs);
  function stop() {
    const failure = new Error("Codex approval connection interrupted");
    ready.reject(failure);
    for (const request of waiters.values()) request.reject(failure);
    waiters.clear();
    if (socket.readyState < WebSocket.CLOSING) socket.close();
  }
  timeout.addEventListener("abort", stop, { once: true });
  socket.addEventListener("open", ready.resolve, { once: true });
  socket.addEventListener("close", stop, { once: true });
  socket.addEventListener("error", stop, { once: true });
  socket.addEventListener("message", event => {
    if (typeof event.data !== "string") return;
    let reply;
    try { reply = JSON.parse(event.data); } catch { return; }
    if (!reply || typeof reply !== "object" || "method" in reply) return;
    const request = waiters.get(reply.id);
    if (!request) return;
    waiters.delete(reply.id);
    if ("error" in reply) request.reject(new Error("Codex approval status read failed"));
    else request.resolve(reply.result);
  });

  function read(method, params) {
    const id = ++nextId;
    socket.send(JSON.stringify({id, method, params}));
    const pending = Promise.withResolvers();
    waiters.set(id, pending);
    return pending.promise;
  }

  try {
    await ready.promise;
    await read("initialize", {clientInfo:{name:"codex_activity_panel",title:"Codex Activity Panel",version:"1.0"}});
    socket.send(JSON.stringify({method:"initialized"}));
    const loaded = await read("thread/loaded/list");
    const ids = [...new Set(loaded?.data?.filter(id => knownIds.has(id)))];
    const pending = new Set();
    let checked = 0;
    for (let start = 0; start < ids.length; start += 8) {
      await Promise.all(ids.slice(start, start + 8).map(async threadId => {
        const {thread} = await read("thread/read", {threadId,includeTurns:false});
        if (thread?.id !== threadId) return;
        const status = thread.status;
        if (!status || status.type === "notLoaded") return;
        checked++;
        if (status.type === "active" && Array.isArray(status.activeFlags) &&
            status.activeFlags.includes("waitingOnApproval")) pending.add(threadId);
      }));
    }
    return {checked,pending,observedAt:Date.now()};
  } finally {
    timeout.removeEventListener("abort", stop);
    socket.close();
  }
}

export async function watchApprovals(getKnownIds) {
  if (!localEndpoint) return;
  for (;;) {
    try {
      latest = await readApprovalSnapshot(getKnownIds());
    } catch {
      latest = undefined;
    }
    await sleep(4000, undefined, {ref:false});
  }
}
