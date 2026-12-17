# Codex Activity Panel

A local Windows dashboard for seeing what Codex sessions are doing across projects. Local sessions appear as Codex indexes them. Open a Windows session to see recent results in a separate, scrollable view.

![Session table with project filters and fictional sessions](docs/dashboard.png)

## Run on Windows

Install [Node.js 24 or newer](https://nodejs.org/en/download) and run Codex at least once using the same Windows account.

Open PowerShell or Command Prompt and run:

    git clone https://github.com/greatgosha1-debug/codex-activity-panel.git
    cd codex-activity-panel
    .\start.cmd

Open the address printed in the terminal. The usual address is http://127.0.0.1:53141/. The panel chooses another loopback port if that port is already in use. Keep the terminal open while using the panel. Press Ctrl+C to stop it.

No npm installation or API key is required. To preview the panel with fictional data, run:

    .\start.cmd --demo

## Read the panel

- Filter by project or choose **All projects**. The panel uses the project registered in Codex or the best matching registered folder. Sessions without a project match appear under **Unassigned**.
- **Latest activity** puts the newest recorded actions first. **FIFO** orders sessions by creation time, oldest first. Verified pending approvals come first in either order.
- **View activity** opens a session's recent results. Choose **All activity** for the recorded requests and lifecycle events as well. The panel keeps your place while you read older results.
- **New session** means Codex indexed the session and the panel has yet to see its first recorded action. **Open turn** can include waiting. The panel marks open turns stale after two minutes without recorded activity.

![A fictional session's recent tool results](docs/session-results.png)

## Optional settings

Set these environment variables before launching the panel.

| Variable | Purpose |
| --- | --- |
| **CODEX_ACTIVITY_TIME_ZONE** | IANA time zone for the display and day boundary. Defaults to the Windows time zone recognized by Node.js. |
| **CODEX_ACTIVITY_DATA_DIR** | Codex data folder containing the local session index and logs. Defaults to the current user's .codex folder. |
| **CODEX_ACTIVITY_APPROVALS_URL** | Optional loopback App Server WebSocket URL, for example ws://127.0.0.1:4500. Use the server that owns the sessions. |
| **CODEX_ACTIVITY_CLOUD_SNAPSHOT** | Optional path to a local cloud metadata snapshot. Defaults to %LOCALAPPDATA%\CodexActivityPanel\cloud-sessions.json. |

The panel reads runtime status through the approval connection. It routes you to Codex to act on a request. The standard desktop's internal connection and cloud sessions are outside this feed, so approval status is shown as unavailable when the owning server is inaccessible. [Codex App Server documentation](https://developers.openai.com/codex/app-server)

## Cloud snapshots

The **Source** filter can show cloud sessions alongside Windows sessions when a snapshot is available. Cloud rows display the state reported at the snapshot's check time. Open the session in Codex for current status and activity.

The panel expects a local JSON file with version 1, an ISO timestamp field named checkedAt, and a sessions array. Each session contains id, title, status, and updatedAt. The project and createdAt fields are optional. Use metadata from a Codex session listing you can access. The panel reads the file locally as it refreshes. Keep it outside the Git repository.

## Data and privacy

The app listens on 127.0.0.1 and opens Codex's local index and rollout logs read-only. Refreshes use local records and generate zero model requests. The board shows session names, project labels, timestamps, and structured action summaries. The results view omits raw arguments, command output, prompts, and file contents. Full details remain available in the original Codex session.

Real session and project labels may be private. Use demo mode for screenshots intended for public sharing. Both screenshots in this repository use fictional data.

The local index and rollout formats are Codex implementation details. A Codex update can change which events the panel recognizes.

## Verify

    node --test
