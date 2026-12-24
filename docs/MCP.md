# MCP setup and tool reference

DayFlow provides a stdio MCP server for compatible agent clients. It shares the CLI business logic, local API / Supabase RPC access, quick-input parsing, recurring-task completion, revision checks, and undo behavior. It does not open the local database directly.

## Setup

Use Node.js 24 LTS or newer and run `npm ci` in the repository. For local mode, start `npm run dev` and keep it running.

Configure your client's stdio MCP server with the following example. Replace `/absolute/path/to/DayFlow` with your clone's absolute path:

```json
{
  "mcpServers": {
    "dayflow": {
      "command": "node",
      "args": ["/absolute/path/to/DayFlow/bin/dayflow-mcp.mjs"],
      "env": {
        "DAYFLOW_LOCAL_URL": "http://127.0.0.1:5173"
      }
    }
  }
}
```

If your client cannot find Node, use the absolute executable path from `command -v node`. Clients with a settings interface can use the same command, arguments, and environment values. The server does not depend on the client's working directory.

The client starts and stops the MCP process; the MCP process does not start or stop the DayFlow development server. Direct invocation with `node bin/dayflow-mcp.mjs` waits for an MCP handshake without printing a welcome message. stdout is reserved for the protocol; diagnostics go to stderr. If using npm as the entry point, use `npm run --silent mcp` to suppress startup messages.

## Tools

| Tool | Purpose |
| --- | --- |
| `dayflow_list` | Query records by kind and title/tag/location text; returns IDs, data, and revisions, including completed tasks. |
| `dayflow_progress` | Count completed leaf tasks across all projects or one project. |
| `dayflow_agenda` | Query time blocks intersecting a day in the workspace timezone. |
| `dayflow_create` | Create a task, project, idea, block, or saved view. |
| `dayflow_quick` | Parse a task from text; create its time block in the same transaction when a start time is supplied. |
| `dayflow_update` | Patch a record using its ID and current revision. |
| `dayflow_complete` | Complete a task; recurring tasks advance to the next occurrence. |
| `dayflow_archive` | Archive a record using its ID and revision; references may prevent archiving. |
| `dayflow_history` | Read change IDs, changed fields, and undo status. |
| `dayflow_undo` | Undo a change by `changeId`; later changes may prevent undo. |

Query IDs and current revisions before updating, completing, or archiving records. If a tool reports `revision_conflict`, query again and review the latest state before retrying. Successful responses expose `{ "result": ... }` in both `structuredContent` and text JSON. Operation errors set `isError: true`.

Use `dayflow_complete` to preserve recurring-task behavior. For quick creation, pass `{"text":"Write report tomorrow 14:30 45min p2"}` to `dayflow_quick`. For a manually created time block, use `data.kind=block`, `data.title=""`, an existing task UUID in `data.task`, and timezone-qualified ISO timestamps in `start` and `end`.

Updates are field patches. Changing only `planDate` does not move existing time blocks; update those blocks separately. Use the CLI `apply` command for atomic changes across multiple records. Backup, restore, and preferences are also handled through the CLI. `agenda` returns time blocks; query `list` for tasks without a scheduled session.

Data fields such as `duration` use strings. Tasks may include `position`, an integer string for manual order within the same project, section, and parent level. The Web UI saves sibling reorders atomically with revision checks and undo. If updating several positions through an agent, use CLI `apply` for an atomic batch; the position only controls views using Manual order. Priority values are `high`, `normal`, or `low`; P1–P4 values use `rank=p1/p2/p3/p4`. Quick input sets these values together.

## Cloud access

Set `DAYFLOW_URL` and `DAYFLOW_ANON_KEY` plus either `DAYFLOW_ACCESS_TOKEN` or `DAYFLOW_EMAIL` and `DAYFLOW_PASSWORD` in the server environment. Cloud configuration takes precedence over `DAYFLOW_LOCAL_URL`.

Supply credentials through your client's environment or secret management. Keep them out of the repository and never use a `service_role` key. This client still uses local stdio when accessing cloud data. For the separate hosted OAuth endpoint for ChatGPT, see [DayFlow for ChatGPT](CHATGPT_PLUGIN.md).

## Connection checks

- For `fetch failed`, check that the development server is running and `DAYFLOW_LOCAL_URL` matches its address.
- For immediate disconnection, check the Node version, script path, installed dependencies, and stderr output.
- After connecting, the client should discover the 10 tools above.
