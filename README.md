# DayFlow

A personal workspace for tasks, ideas, and time planning, with calendar views, local storage, optional cloud sync, and CLI/MCP access for AI agents.

[Open DayFlow](https://day-flow-gilt.vercel.app/) to sign in or request an account. The site owner reviews each request and shares a private invitation link if approved.

DayFlow runs in your browser, with a responsive interface for desktops, tablets, and phones. The web interface supports English and Simplified Chinese.

Switch languages at the top right of the sign-in form. After signing in, choose **System**, **Light**, or **Dark** next to the language button (on phones, open **Browse**). System follows your device automatically. Each browser remembers its own choice.

## Features

- **Capture and organize:** collect tasks and ideas in an inbox; organize work into projects, sections, and subtasks with descriptions, tags, locations, and P1–P4 priorities.
- **Plan your day:** use Today and Upcoming views, separate planned dates from deadlines, estimate duration, and schedule multiple work sessions per task.
- **Choose your view:** switch between list, board, table, and calendar layouts, with filters, sorting, grouping, and saved views.
- **Schedule visually:** browse month, week, three-day, and agenda calendars. Drag tasks into the time grid, move work sessions, and resize their duration on desktop. Week and three-day views scroll continuously across dates.
- **Repeat and review:** complete daily, weekly, or monthly recurring tasks, preview future occurrences, track project progress, and review or undo changes with version checks.
- **Work with agents:** manage the same workspace through a JSON CLI or a stdio MCP server.
- **Keep control of your data:** start with a local PGlite database or connect your own Supabase project for access across devices. Export and restore workspace backups.

## Desktop screenshots

**Project board.** Group tasks by status and see their priorities, tags, and deadlines at a glance.

![Studio Website project board with To do, In progress, and Done columns](docs/screenshots/project-board.png)

**Weekly calendar.** See color-coded work sessions across projects. The *Build landing page* task has separate sessions on Monday and Thursday.

![DayFlow weekly calendar showing time blocks for three example projects](docs/screenshots/weekly-calendar.png)

## Quick start

Use **Node.js 24 LTS or newer** and npm.

```sh
git clone https://github.com/6um/DayFlow.git
cd DayFlow
npm ci
npm run dev
```

Open the local URL printed in the terminal (normally `http://127.0.0.1:5173`). Keep the server running while using the web app, CLI, or MCP server in local mode. No cloud account is required.

Local data persists in `.local/postgres`, separate from browser storage. Local mode only accepts loopback access, so it cannot be opened directly from another device. Use the cloud setup below for your phone.

Stop the server with Ctrl+C. Run only one server per database directory. If a database lock remains after an abnormal exit, verify its PID and confirm no server is using that database before removing the lock file. Do not delete `.local/postgres` to resolve a startup problem.

## Using DayFlow

### Capture tasks and ideas

Add a task from Today or Inbox, or press **Q**. Inbox also supports capturing ideas and converting them into tasks. Quick input recognizes dates, times, duration, priority, tags, and existing project names, for example:

```text
Write report tomorrow 14:30 45min p2 @work
```

Use `#ProjectName` for an existing project with a single-word name, or select a project in the task editor. A date in braces, such as `{2026-12-10}`, sets a deadline. Supported recurrence phrases include `every day`, `every week`, and `every month`. Review the parsed properties before saving.

### Organize and schedule

Create projects and sections, then use the task editor for subtasks, dates, priorities, recurrence, reminders, and work sessions. In list or board layouts grouped by section, drag a task above or below a sibling in the same project and section to reorder it. On phones, drag the grip beside the task; a focused grip also supports Up/Down keys. A successful move switches the current view to Manual order. The order is saved with task data, survives reloads, and can be undone; select Manual order in other views or browsers to use it. Moving a parent keeps its children together. Choose Time & priority, Title, Priority, or Due date whenever you want automatic sorting instead. Click a task title or any non-button cell in the table to open its editor. When choosing a start time, selecting the minute closes the picker; you can also use Done, Escape, or click outside. Times can be typed directly as `HH:mm`.

On desktop, collapse the sidebar with its top button and reopen it from the icon in the upper-left corner. Drag its right edge to resize it, or focus the divider and use the arrow keys. Its width and open state are remembered in the current browser.

Project color dots match calendar colors. Use the pencil beside a project in the sidebar, or Edit on its card in Projects, to change project details and color. Archive and restore projects from Projects. On desktop, filters, sorting, grouping, Save view, task count, and search are available in the toolbar. Each view remembers its layout, sorting, and grouping in the current browser. Leaf-task progress is available through the CLI and MCP.

At widths of 800 CSS pixels or less, use **Inbox**, **Today**, **Calendar**, and **Browse** in the bottom bar. Browse opens the sidebar for projects, other views, and settings. Tap **Display** at the top right to choose List, Board, Calendar, or Table, set sorting and filters, or search. Tap **Apply** to update the view. List and Board also offer grouping. The Projects overview uses Display to show archived projects. Narrow layouts remember their settings separately from desktop layouts in the current browser. Use **+** for creation, including **Quick capture** on Today and Inbox. In calendar layouts, Display contains the range and future-occurrence options where applicable, while date navigation stays above the calendar.

The language button shows the current interface language. The date in the mobile calendar toolbar follows that choice. Mobile panels and dialogs follow the device's reduced motion preference.

Use Today for current and overdue work, Upcoming for future dated tasks, and the calendar for time planning. A task can have multiple work sessions. On desktop, drag an unscheduled task into the week or three-day grid; drag a block to reschedule it or its bottom edge to adjust duration. On mobile, open a task to edit its work sessions.

The workspace timezone defaults to `Europe/Berlin` and can be changed in preferences. Completing a recurring task advances it to its next occurrence. Completed tasks remain accessible in applicable views. Use change history or the immediate undo notification to reverse a change; later edits or references can prevent an undo.

Reminders appear **while the DayFlow page is open**. Background push notifications are not supported.

## Access from multiple devices

Cloud mode uses your own Supabase project and an HTTPS static host.

1. Create a Supabase project. Run `001_workspace.sql` and `002_history.sql` from `supabase/migrations/` in order through its SQL editor. If `001_workspace.sql` is already applied, apply only `002_history.sql`.
2. Disable public sign-ups in Supabase Auth and create a personal user with a confirmed email.
3. Copy `.env.example` to `.env.local` and set:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
   ```

   Use a public anon/publishable key. Never use a `service_role` key in the frontend.
4. Run `npm run build` and deploy `dist/` to an HTTPS static host. Alternatively, set the same `VITE_` variables in your hosting environment and build with `npm ci` followed by `npm run build`.
5. Open the hosted URL on each device and sign in with the same account. On iPhone, use Safari's **Add to Home Screen** for convenient access.

Restart the development server or rebuild after changing environment variables. A static build requires cloud configuration for a working data backend; it does not include the local development API.

Local and cloud modes are separate workspaces and do not synchronize with each other. To migrate, export a local backup and restore it into an empty cloud workspace using the CLI.

### Optional account requests on Vercel

Keep public sign-ups disabled. A visitor can choose **Request an account** on the sign-in page and submit an email address and optional introduction. The form creates no account. Sign in as the owner and open **Account requests** in the header or under **Browse** on mobile. Check the address before approving. The introduction is unverified. Choose **Approve and create link**, then **Copy link** before leaving the dialog. Share the link privately only with the verified owner of that email address. Anyone with the one-time link can set the password for the new workspace. DayFlow does not send automated email or store a retrievable copy of the link. Rejection deletes the request.

1. Apply `supabase/migrations/003_access.sql` in the same project. Keep the website route `/auth/invite` enabled. No SMTP configuration is required. Leave `VITE_DAYFLOW_PLUGIN_SUPABASE_URL` unset on this website.
2. In Vercel set `VITE_DAYFLOW_ACCESS_REQUESTS=true` for the build and runtime. Set **server-only** variables `DAYFLOW_OWNER_ID` to your own Auth user UUID and `SUPABASE_SERVICE_ROLE_KEY` to a dedicated secret API key for that project. Keep secrets out of frontend variables and untrusted preview deployments. Only the designated owner's direct session can review requests.
3. Deploy the project including `api/access.mjs`. Static files alone and plain Vite dev do not run the function. Use the canonical production URL when creating links. Disable the feature by setting the flag to false and redeploying.
4. `DAYFLOW_ACCESS_LIMIT` defaults to 5 (1–100). It caps cumulative invitations through this form, including reservations, independently of existing users. Raise it to offer more places. At most 50 requests wait at a time. Duplicate email submissions keep the original request. Each IP can submit five times per rolling hour using [Vercel's forwarded IP](https://vercel.com/docs/headers/request-headers). Keyed IP hashes expire from counting after one hour and are purged on the next submission. Approved rows retain the email for deduplication and clear the note.

If link generation is uncertain, a slot stays reserved to prevent duplicate sends. Inspect `select id,email from public.df_access_requests where status='sending'` in the SQL editor and check Auth for the invited account. For confirmed link creation, run `select public.df_review_access('REQUEST_UUID','sent',5)` with the configured limit. Use `'failed'` only after confirming no invitation was created, to return the request to the queue.

## CLI

From the repository root:

```sh
npm run --silent dayflow -- help
node bin/dayflow.mjs list task
node bin/dayflow.mjs quick "Write report tomorrow 14:30 45min p2 @work"
node bin/dayflow.mjs progress
node bin/dayflow.mjs agenda 2026-12-01
node bin/dayflow.mjs history
```

Commands return JSON. Query the current record ID and `revision` before updating, completing, or archiving it:

```sh
node bin/dayflow.mjs update TASK_ID CURRENT_REVISION '{"title":"Revised title"}'
node bin/dayflow.mjs complete TASK_ID CURRENT_REVISION
node bin/dayflow.mjs archive TASK_ID CURRENT_REVISION
node bin/dayflow.mjs undo CHANGE_ID
```

Use `complete` for recurring tasks so their next occurrence is scheduled correctly. If a write reports a version conflict, query again and review the latest record before retrying. `apply` accepts an array of `{id, expected, data}` operations from a file or standard input (`-`); use the current revision as `expected`, or `0` for a new record.

Local CLI access defaults to `http://127.0.0.1:5173`; override it with `DAYFLOW_LOCAL_URL` if needed. For cloud access, set `DAYFLOW_URL` and `DAYFLOW_ANON_KEY`, plus either `DAYFLOW_ACCESS_TOKEN` or `DAYFLOW_EMAIL` and `DAYFLOW_PASSWORD`. Cloud configuration takes precedence over the local URL. Inject credentials through your shell session or a secret manager; do not commit them.

### Backup and restore

```sh
node bin/dayflow.mjs backup > ~/dayflow-backup.json
node bin/dayflow.mjs restore ~/dayflow-backup.json
```

Backups include active records and preferences, but exclude change history and account credentials. Restore requires an empty workspace. Keep backups outside the repository.

## MCP integration

DayFlow provides 10 structured tools for querying, creating, updating, completing, archiving, and undoing workspace changes. The MCP server uses the same business logic and revision checks as the CLI.

See [MCP setup and tool reference](docs/MCP.md) for client configuration, cloud access, and tool behavior.

For the invitation-only ChatGPT web integration, see [DayFlow for ChatGPT](docs/CHATGPT_PLUGIN.md). The hosted MCP service requires a separate deployment and OAuth configuration.

## Build and test

```sh
npm test
npm run build
npm run test:e2e
```

The end-to-end suite requires Google Chrome installed locally. Tests use isolated temporary or in-memory databases. Run them from a checkout without cloud environment configuration. `npm run build` checks TypeScript and creates the production bundle in `dist/`.

## Technology

React, TypeScript, Vite, PGlite (local PostgreSQL), Supabase (cloud database and authentication), and the Model Context Protocol SDK.

## License

Copyright (C) 2026 6um

DayFlow is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (AGPL-3.0-only). If you modify DayFlow and let others use it over a network, you must offer those users the source code of your modified version under the same license.
