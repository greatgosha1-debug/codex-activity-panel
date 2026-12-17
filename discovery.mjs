import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const timeZone = new Intl.DateTimeFormat("en-CA", {
  timeZone: process.env.CODEX_ACTIVITY_TIME_ZONE || undefined,
}).resolvedOptions().timeZone;
const day = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});
export const dayKey = instant => day.format(new Date(instant));

function isGuardianReview(source) {
  try {
    return JSON.parse(source)?.subagent?.other === "guardian";
  } catch {
    return false;
  }
}

function normalizePath(value) {
  return typeof value === "string"
    ? value.replaceAll("\\", "/").toLowerCase().replace(/^\/\/\?\//, "").replace(/\/+$/, "")
    : "";
}

function safeLabel(value) {
  return typeof value === "string"
    ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120)
    : "";
}

function projectIndex(database) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
  if (!tables.has("projects")) return {byId:new Map(),roots:[]};
  const byId = new Map(database.prepare("SELECT id,name FROM projects").all().map(row => [row.id,safeLabel(row.name)]));
  if (!tables.has("project_roots")) return {byId,roots:[]};
  const roots = database.prepare("SELECT project_id,path FROM project_roots").all()
    .map(row => ({name:byId.get(row.project_id), directory:normalizePath(row.path)}))
    .filter(root => root.name && root.directory)
    .sort((a,b) => b.directory.length-a.directory.length ||
      Number(b.directory.endsWith("/"+b.name.toLowerCase())) -
      Number(a.directory.endsWith("/"+a.name.toLowerCase())) || a.name.localeCompare(b.name));
  return {byId,roots};
}

function projectLabel(row, projects, worktrees) {
  const explicit = projects.byId.get(row.project_id);
  if (explicit) return explicit;
  const cwd = normalizePath(row.cwd);
  const matchingRoot = projects.roots.find(({directory}) => cwd === directory || cwd.startsWith(directory + "/"));
  if (matchingRoot) return matchingRoot.name;
  if (cwd.startsWith(worktrees + "/")) {
    const repository = cwd.slice(worktrees.length + 1).split("/")[1];
    if (safeLabel(repository)) return safeLabel(repository) + " · worktree";
  }
  return "Unassigned";
}

export function discoverSessions(sessionRoot, now = Date.now()) {
  const database = new DatabaseSync(path.join(sessionRoot, "..", "state_5.sqlite"), {
    readOnly: true, timeout: 100,
  });
  try {
    database.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;");
    const fields = new Set(database.prepare("PRAGMA table_info(threads)").all().map(row => row.name));
    const field = name => fields.has(name) ? name : "NULL";
    const indexed = "COALESCE(" + field("updated_at_ms") + ",updated_at*1000)";
    const created = "COALESCE(" + field("created_at_ms") + ",created_at*1000)";
    const rows = database.prepare(
      "SELECT id,cwd,rollout_path,source," +
      [field("name")+" AS name",field("agent_role")+" AS agent_role",field("agent_nickname")+" AS agent_nickname",
        field("project_id")+" AS project_id",indexed+" AS indexed",created+" AS created"].join(",") +
      " FROM threads WHERE archived=0 AND " + indexed + ">=?",
    ).all(now - 30 * 3600 * 1000);
    const projects = projectIndex(database);
    const worktrees = normalizePath(path.join(sessionRoot, "..", "worktrees"));
    return rows.flatMap(row => {
      if (isGuardianReview(row.source) || !uuid.test(row.id) || !Number.isFinite(row.indexed)) return [];
      const raw = typeof row.rollout_path === "string" ? row.rollout_path : "";
      const absolute = raw.startsWith("\\\\?\\") ? raw.slice(4) : raw;
      const file = absolute && path.isAbsolute(absolute) ? path.relative(sessionRoot, absolute) : "";
      const valid = file && file !== ".." && !file.startsWith(".." + path.sep) && !path.isAbsolute(file) &&
        path.basename(file).toLowerCase().endsWith("-" + row.id.toLowerCase() + ".jsonl");
      const name = safeLabel(row.name) || safeLabel(row.agent_nickname) || "Codex session " + row.id.slice(-6);
      return [{
        id:row.id, name, lane:row.agent_role ? "Subagent" : "Session", project:projectLabel(row,projects,worktrees),
        file:valid ? file : null, indexedAt:new Date(row.indexed).toISOString(),
        createdAt:Number.isFinite(row.created) ? new Date(row.created).toISOString() : undefined,
      }];
    });
  } finally {
    database.close();
  }
}
