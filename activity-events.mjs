const turnEvents = new Map([
  ["task_started", ["Open turn", "Worker turn started"]],
  ["task_complete", ["Turn finished", "Worker turn finished"]],
  ["task_aborted", ["Turn stopped", "Worker turn stopped"]],
]);
for (const [type, event] of [...turnEvents]) turnEvents.set(type.replace("task_", "turn_"), event);

const requestActions = new Map(Object.entries({
  exec_command: "Run a shell command",
  shell_command: "Run a shell command",
  write_stdin: "Interact with a running command",
  apply_patch: "Apply a file patch",
  view_image: "Open an image",
  web__run: "Search or read a web page",
  mcp__cua_repl__js: "Interact with the browser or desktop",
  mcp__codex_app__read_thread: "Read a Codex session",
  mcp__codex_app__list_threads: "List Codex sessions",
  mcp__codex_app__wait_threads: "Wait for Codex sessions",
  mcp__codex_app__send_message_to_thread: "Send a Codex session update",
  spawn_agent: "Start a subagent",
  send_message: "Send a subagent update",
  followup_task: "Assign a subagent follow-up",
  wait_agent: "Wait for a subagent",
  interrupt_agent: "Interrupt a subagent",
  update_plan: "Update the plan",
  request_user_input: "Ask for user input",
}));

const toolActions = new Map(Object.entries({
  read_thread: "Read a Codex session",
  read_thread_terminal: "Read a Codex session terminal",
  list_threads: "List Codex sessions",
  wait_threads: "Wait for Codex sessions",
  send_message_to_thread: "Send a Codex session update",
  update_running_summary: "Update a Codex session summary",
  get_usage_limits: "Check Codex usage limits",
  spawn: "Start a subagent",
  send_input: "Send a subagent update",
  resume: "Resume a subagent",
  wait: "Wait for a subagent",
  close: "Close a subagent",
}));

const completionLabels = new Map(Object.entries({
  CommandExecution: "Command finished",
  FileChange: "File change recorded",
  McpToolCall: "Connected tool returned",
  DynamicToolCall: "Tool returned",
  CollabAgentToolCall: "Agent handoff recorded",
  AgentMessage: "Worker posted an update",
  Reasoning: "Model activity recorded",
  Plan: "Plan updated",
  WebSearch: "Search returned",
  BrowserUse: "Browser action finished",
  Extension: "Connected action returned",
  SubAgentActivity: "Subagent activity recorded",
  ContextCompaction: "Session context compacted",
}));
const outcomes = new Map([
  ["completed", "Completed"], ["succeeded", "Succeeded"], ["failed", "Failed"],
  ["declined", "Declined"], ["cancelled", "Cancelled"], ["canceled", "Cancelled"],
  ["interrupted", "Interrupted"], ["timed_out", "Timed out"],
]);
const searchActions = new Map([
  ["search", "Search the web"], ["open_page", "Open a web page"],
  ["find_in_page", "Find text on a web page"],
]);
const commands = [
  [/^git(?:\.exe)?\s+status\b/i, "git status"],
  [/^git(?:\.exe)?\s+diff\b/i, "git diff"],
  [/^git(?:\.exe)?\s+(?:log|show|rev-parse)\b/i, "Inspect Git history or revision"],
  [/^git(?:\.exe)?\s+(?:fetch|pull)\b/i, "Update Git references"],
  [/^git(?:\.exe)?\s+push\b/i, "git push"],
  [/^(?:(?:npm|pnpm|yarn)\s+(?:run\s+)?tests?|(?:dotnet|cargo|go|node)\s+(?:test|--test)|(?:python(?:3)?\s+-m\s+)?pytest)\b/i, "Run tests"],
  [/^(?:node\s+--check|(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:lint|typecheck)|tsc)\b/i, "Check syntax or types"],
  [/^(?:dotnet|cargo|go|(?:npm|pnpm|yarn)(?:\s+run)?)\s+build\b/i, "Build project"],
  [/^(?:(?:npm|pnpm|yarn)\s+(?:ci|install)|pip\s+install|dotnet\s+restore)\b/i, "Install dependencies"],
  [/^(?:rg|grep|Select-String)\b/i, "Search files"],
  [/^(?:Get-Content|cat|type)\b/i, "Read files"],
  [/^(?:Get-ChildItem|ls|dir)\b/i, "List files"],
  [/^(?:Invoke-WebRequest|Invoke-RestMethod|curl)(?:\.exe)?\b/i, "Make an HTTP request"],
];

function shellAction(item) {
  const command = item.command;
  if (typeof command === "string") {
    return commands.find(([pattern]) => pattern.test(command.trim()))?.[1] || "Run a shell command";
  }
  if (!Array.isArray(command)) return "Run a shell command";
  const executable = typeof command[0] === "string" ? command[0].split(/[\\/]/).at(-1).toLowerCase() : "";
  const shell = /^(?:pwsh|powershell|bash|sh|zsh|cmd)(?:\.exe)?$/.test(executable);
  const commandFlag = command.findIndex(arg => typeof arg === "string" && /^(-command|-c|\/c)$/i.test(arg));
  const body = shell && commandFlag >= 0 ? command[commandFlag + 1] : command.join(" ");
  const description = typeof body === "string" && commands.find(([pattern]) => pattern.test(body.trim()))?.[1];
  if (description) return description;
  if (Array.isArray(item.parsed_cmd)) {
    const types = new Set(item.parsed_cmd.map(part => part?.type));
    if (types.size === 1 && types.has("read")) return "Read files";
    if (types.size === 1 && types.has("search")) return "Search files";
    if (types.size === 1 && types.has("list_files")) return "List files";
  }
  if (/^(?:pwsh|powershell)(?:\.exe)?$/.test(executable)) return "Run a PowerShell command";
  return "Run a shell command";
}

function requestDetail(payload) {
  if (payload.name !== "exec") return requestActions.get(payload.name);
  // The functions.exec call can wrap several tool calls. Extract known operation
  // names only, including from a wrapper that builds its arguments dynamically.
  const source = typeof payload.input === "string" ? payload.input : payload.arguments;
  if (typeof source !== "string") return;
  const actions = new Set();
  for (const match of source.matchAll(/\btools\.([a-z_][a-z_0-9]{0,90})\s*\(/gi)) {
    const action = requestActions.get(match[1]);
    if (action) actions.add(action);
    if (actions.size === 3) break;
  }
  return [...actions].join(" · ") || undefined;
}

function elapsedMs(payload, item) {
  const duration = item.duration;
  if (Number.isSafeInteger(duration?.secs) && duration.secs >= 0 &&
      Number.isInteger(duration.nanos) && duration.nanos >= 0 && duration.nanos < 1e9) {
    return Math.round(duration.secs * 1000 + duration.nanos / 1e6);
  }
  if (Number.isSafeInteger(payload.started_at_ms) && Number.isSafeInteger(payload.completed_at_ms) &&
      payload.completed_at_ms >= payload.started_at_ms) {
    return payload.completed_at_ms - payload.started_at_ms;
  }
}

function completionDetail(item) {
  switch (item.type) {
    case "CommandExecution":
      return shellAction(item);
    case "FileChange": {
      const count = Array.isArray(item.changes) ? item.changes.length : Object.keys(item.changes || {}).length;
      if (!count) return "Apply a file patch";
      return count === 1 ? "Patch touched 1 file" : "Patch touched " + count + " files";
    }
    case "McpToolCall":
    case "DynamicToolCall":
      return toolActions.get(item.tool) || requestActions.get(item.tool) || "Call a connected tool";
    case "CollabAgentToolCall":
      return toolActions.get(item.tool) || "Coordinate with a subagent";
    case "WebSearch":
    case "Extension":
      return searchActions.get(item.action?.type);
    case "SubAgentActivity":
      if (item.kind === "completed") return "Subagent finished";
      if (item.kind === "interacted") return "Subagent interaction recorded";
      return;
  }
}

export function projectEvent({type, timestamp, payload}) {
  if (!payload || !Number.isFinite(Date.parse(timestamp))) return;
  const at = new Date(timestamp).toISOString();
  if (type === "response_item" && ["function_call", "custom_tool_call"].includes(payload.type)) {
    const name = typeof payload.name === "string" ? payload.name : "";
    const label = /browser|cua/i.test(name) ? "Browser action requested" :
      /apply_patch/i.test(name) ? "File edit requested" :
      /search|web/i.test(name) ? "Search requested" :
      /agent|send_message/i.test(name) ? "Agent handoff requested" :
      /exec|shell/i.test(name) ? "Command or tool requested" : "Tool requested";
    return {at, label, phase: "request", detail: requestDetail(payload)};
  }
  if (type !== "event_msg") return;
  const turn = turnEvents.get(payload.type);
  if (turn) return {at, state: turn[0], label: turn[1]};
  if (payload.type !== "item_completed") return;
  const item = payload.item;
  const label = completionLabels.get(item?.type);
  if (!label) return;
  if (["AgentMessage", "Reasoning", "Plan", "ContextCompaction"].includes(item.type)) return {at, label};
  return {
    at, label, phase: "result", detail: completionDetail(item), outcome: outcomes.get(item.status),
    durationMs: elapsedMs(payload, item),
    exitCode: item.type === "CommandExecution" && Number.isInteger(item.exit_code) ? item.exit_code : undefined,
  };
}
