import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { discoverSessions } from "../discovery.mjs";
import { projectEvent } from "../activity-events.mjs";
import { readCloudSnapshot } from "../cloud-snapshot.mjs";

test("cloud snapshots show status as observed and omit prior days and raw fields", t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cloud-snapshot-test-"));
  const filename = path.join(directory, "snapshot.json");
  const checkedAt = "2026-01-10T12:00:00.000Z";
  const id = "00000000-0000-4000-8000-000000000010";
  const old = "00000000-0000-4000-8000-000000000011";
  fs.writeFileSync(filename, JSON.stringify({version:1, checkedAt, sessions:[
    {id, title:"Example cloud session", status:"active", updatedAt:checkedAt, transcript:"synthetic-private-input"},
    {id:old, title:"Old cloud session", status:"idle", updatedAt:"2026-01-08T12:00:00.000Z"},
  ]}));
  t.after(() => { fs.unlinkSync(filename); fs.rmdirSync(directory); });
  const captured = readCloudSnapshot(Date.parse(checkedAt), filename);
  assert.equal(captured.checkedAt,checkedAt);
  assert.deepEqual(captured.workers.map(row => row.id),[id]);
  assert.equal(captured.workers[0].state,"Active at check");
  assert.equal(captured.workers[0].approvalPending,false);
  assert(!JSON.stringify(captured).includes("synthetic-private-input"));
  assert.equal(readCloudSnapshot(Date.parse("2026-01-12T12:00:00.000Z"), filename).workers.length,0);
});

test("recent discovery adds newly indexed sessions and excludes automatic approval reviews", t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "codex-panel-test-"));
  const sessions = path.join(fixture, "sessions");
  const sqlite = path.join(fixture, "state_5.sqlite");
  fs.mkdirSync(sessions);
  const database = new DatabaseSync(sqlite);
  t.after(() => {
    database.close();
    fs.unlinkSync(sqlite);
    fs.rmdirSync(sessions);
    fs.rmdirSync(fixture);
  });
  database.exec("CREATE TABLE threads(id TEXT, name TEXT, project_id TEXT, cwd TEXT, rollout_path TEXT, source TEXT, created_at INTEGER, updated_at INTEGER, archived INTEGER)");
  database.exec("CREATE TABLE projects(id TEXT, name TEXT); CREATE TABLE project_roots(project_id TEXT, path TEXT)");
  database.prepare("INSERT INTO projects VALUES (?, ?)").run("p", "Example Project");
  database.prepare("INSERT INTO project_roots VALUES (?, ?)").run("p", path.join(fixture, "example"));
  const id = "00000000-0000-4000-8000-000000000001";
  const review = "00000000-0000-4000-8000-000000000002";
  const now = Date.now();
  const epoch = Math.floor(now / 1000);
  const insert = database.prepare("INSERT INTO threads VALUES (?,?,NULL,?,?,?, ?,?,0)");
  assert.equal(discoverSessions(sessions, now).length,0);
  insert.run(id, "Example session", path.join(fixture, "example", "src"), "", "{}", epoch, epoch);
  insert.run(review, "Example review", path.join(fixture, "example"), "", '{"subagent":{"other":"guardian"}}', epoch, epoch);
  const found = discoverSessions(sessions, now);
  assert.deepEqual(found.map(row => row.id),[id]);
  assert.equal(found[0].project,"Example Project");
  assert.equal(found[0].createdAt,new Date(epoch*1000).toISOString());
  assert.equal(found[0].file,null);
});

test("tool summaries never copy raw arguments, output, or paths", () => {
  const privateText = "SYNTHETIC_SECRET_DO_NOT_RENDER";
  const timestamp = "2026-01-01T12:00:00.000Z";
  const event = projectEvent({type:"event_msg",timestamp,payload:{
    type:"item_completed",item:{
      type:"CommandExecution", command:["pwsh","-Command","git status -- "+privateText],
      cwd:privateText, aggregated_output:privateText, status:"completed", exit_code:0,
      duration:{secs:1,nanos:250000000},
    },
  }});
  assert.deepEqual(event,{at:timestamp,label:"Command finished",phase:"result",detail:"git status",
    outcome:"Completed",durationMs:1250,exitCode:0});
  assert(!JSON.stringify(event).includes(privateText));
});
