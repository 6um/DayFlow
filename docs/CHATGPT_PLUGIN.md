# DayFlow for ChatGPT

DayFlow can expose six tools to an authenticated ChatGPT plugin. The hosted service uses the same workspace data and version checks as the DayFlow web app. Each invited user signs into a separate Supabase Auth account and can only query and change their records.

## Tools

| Tool | Purpose |
| --- | --- |
| `dayflow_find_tasks` | Find tasks by title, tags, place, planned date range, project, status or P1–P4 priority. Returns IDs and revisions. Use an exact task ID to read its description. An exact project title returns project IDs, including empty projects. |
| `dayflow_agenda` | Show calendar blocks for a date or today in the workspace timezone. Use the block results to select a scheduled session to move. |
| `dayflow_quick` | Add a task from text, with an optional calendar block and resolved project ID. |
| `dayflow_update` | Edit title, description, priority, open status, deadline, project, tags or place. |
| `dayflow_reschedule` | Change a task's planned date. Include an existing block's ID, revision and new local time to move that block in the same transaction. |
| `dayflow_complete` | Complete a task, including advancing a recurring task and its calendar sessions. |

Use the current revision for each edit. If names are ambiguous, select a specific task, project or block. If a revision conflicts, read the record again before deciding whether to retry. Tasks without calendar blocks are available in task search.

## Set up a staging project

1. Create a separate Supabase project. Apply `supabase/migrations/001_workspace.sql`, `002_history.sql`, then `supabase/chatgpt/003_plugin.sql` in the SQL editor. Keep the existing DayFlow deployment on its current project while testing.
2. Disable public sign-ups and anonymous sign-ins. Enable email/password sign-in and email confirmation. Use an asymmetric JWT signing key (ES256 or RS256) advertised by the project's JWKS endpoint.
3. Create a separate Vercel project. Set Root Directory to `chatgpt` and enable **Include source files outside of the Root Directory**. Select Node.js 24 and allow the project to use the install and build commands from `chatgpt/vercel.json`. Use a stable staging HTTPS origin reachable by ChatGPT for integration testing. Keep preview credentials confined to staging. Set the Supabase Site URL to this origin in the test project and the OAuth authorization path to `/auth/consent`.
4. Enable the Supabase OAuth server and register one confidential client for ChatGPT. Use `client_secret_basic` and the exact callback URI indicated by ChatGPT's configuration. In ChatGPT's connection form, open **Advanced OAuth settings** to obtain it. You can deploy OAuth discovery with only `DAYFLOW_MCP_URL` and `DAYFLOW_MCP_AUTH_ISSUER` while setting up the client and database. Keep dynamic client registration off. The consent UI displays the signed-in DayFlow email, the permissions being granted, and the account-switch action.
5. Register the client and MCP resource URI in the database with an administrator. Substitute the actual values for both parameters.

   ```sql
   insert into dayflow_plugin.oauth_clients(client_id, resource)
   values ('CHATGPT_CLIENT_UUID', 'https://YOUR_MCP_ORIGIN/mcp');
   ```

   Enable `public.df_plugin_access_token_hook` as the **Custom Access Token** Hook. The hook changes the audience only for configured OAuth clients. Its client mapping table has row-level security, with a read policy for the Supabase Auth role. If an existing production project already uses a custom token hook, incorporate the client-specific audience rule into that hook before enabling the plugin.
6. Using an administrator session in `psql`, enable the restricted database login and set its password using the interactive prompt.

   ```sql
   alter role dayflow_mcp login;
   \password dayflow_mcp
   ```

   Use the Supavisor transaction-pooler address, with the database username `dayflow_mcp.PROJECT_REF`, and the project's database CA for certificate verification. Store the database URL only in server-side configuration. The role has no direct access to tasks, history or authentication tables.
7. Set the following variables in Vercel for the environment being tested. The browser and server should point to the same Supabase project and OAuth client.

   | Variable | Value |
   | --- | --- |
   | `VITE_DAYFLOW_PLUGIN_SUPABASE_URL` | Supabase project HTTPS URL |
   | `VITE_DAYFLOW_PLUGIN_PUBLISHABLE_KEY` | Supabase publishable key |
   | `VITE_DAYFLOW_PLUGIN_CLIENT_ID` | Registered OAuth client UUID |
   | `VITE_DAYFLOW_PLUGIN_CALLBACK_URL` | Exact ChatGPT redirect URI for this client |
   | `DAYFLOW_MCP_URL` | Stable HTTPS URL ending in `/mcp` |
   | `DAYFLOW_MCP_AUTH_ISSUER` | Supabase project URL plus `/auth/v1` |
   | `DAYFLOW_MCP_CLIENT_ID` | Same registered OAuth client UUID |
   | `DAYFLOW_MCP_DATABASE_URL` | Restricted PostgreSQL connection URI with no SSL query parameters |
   | `DAYFLOW_MCP_DATABASE_CA` | Certificate authority PEM |
   | `DAYFLOW_OPENAI_DOMAIN_CHALLENGE` | Verification string issued by OpenAI for the deployed domain, once available |

   Enter the OAuth client secret in ChatGPT's secure connection configuration. It is not a Vercel or browser variable.
8. Update the Supabase **Invite user** email template to point at the plugin origin. For staging, the following uses the configured staging Site URL. For an existing production project with a different default Site URL, use the verified plugin origin directly in this template and keep the existing Site URL.

   ```html
   <a href="{{ .SiteURL }}/auth/invite#token_hash={{ .TokenHash }}">Set up your DayFlow account</a>
   ```

   Invite test users from **Authentication → Users → Add user → Send invitation**. Each uses the link to set their password. The hosted dashboard can require custom SMTP to edit the template and send invitations beyond the project team. For initial staging OAuth and MCP tests, you can separately create two confirmed test users in the dashboard and use synthetic tasks. Verify invitation delivery and password setup before releasing the plugin.
9. Verify the unauthenticated HTTPS request to `/mcp` returns a Bearer challenge and the published metadata points to the exact resource and Supabase issuer. Confirm the provider accepts the resource sent by ChatGPT on authorization, code exchange and refresh. Check the refreshed token's audience and client ID without logging the token. The authorization route accepts Supabase's opaque `authorization_id`. Opening the route without an ID shows the Connect instructions. Complete sign-in in ChatGPT web Work, test the six tools with the two accounts, and check if ordinary Chat can use the installed plugin. If the callback, audience or refresh is incompatible, keep the rollout in staging.

### Reuse an existing DayFlow project

Use the Supabase project already configured in the DayFlow website when the plugin should manage the same tasks and accounts. Check that the existing workspace functions are installed, then apply only the plugin migration. Keep the staging project's OAuth client and credentials separate.

Supabase sends authorization requests to its configured Site URL plus the OAuth authorization path. Set the Site URL to the existing public DayFlow origin if it still points at localhost. The DayFlow website build includes the consent and invitation pages and serves them at `/auth/consent` and `/auth/invite`. They use the website's `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Add the production client's public ID and exact callback as `VITE_DAYFLOW_PLUGIN_CLIENT_ID` and `VITE_DAYFLOW_PLUGIN_CALLBACK_URL` on the website build. The separate MCP deployment uses the same project's issuer, its own stable resource URL, and its restricted database connection.

Deploy the consent page before enabling the OAuth flow, and check the normal website login before personal plugin acceptance. During personal acceptance, use the existing owner's account. Configure and verify friend invitations separately.

### Local check

Run `npm run build:chatgpt` to build the plugin's login and consent pages. Run `npm run preview:chatgpt` for the local web preview at `http://127.0.0.1:5187/`. To connect the pages to a staging Auth project, copy `chatgpt/.env.example` to `chatgpt/.env.local` and put only its public browser values in that file. The default preview is an unconfigured HTML/JS preview and does not sign into an account.

`node --test tests/chatgpt-plugin.test.mjs` runs the real MCP client and HTTP transport against signed test JWTs and an isolated PostgreSQL-compatible test database. It covers shared connections, forged and expired tokens, revoked sessions and cross-account task, project and block references. Run `npm run test:chatgpt:browser` with Google Chrome for bilingual sign-in, account switching, consent and invitation setup against a simulated authentication provider. Add `-- --dayflow-website` to test the built website and its configured Vercel routes with the same fixture.

## Account access and operations

- Friends install the reviewed plugin from ChatGPT's public directory, choose **Connect**, and sign in to their invited DayFlow account. A public listing does not grant data access.
- When the test settings list two connections, name them distinctly and specify the connection in each test prompt. Use separate conversations and verify each write against the record owner in the staging database. If ChatGPT skips a forbidden write after its lookup returns empty, use the direct MCP integration test to verify server-side rejection.
- When switching a connected account, disconnect the existing ChatGPT connection if you do not want that account available there, then connect again and verify the displayed DayFlow email. Banning an account or revoking its Supabase OAuth grant blocks the hosted plugin at the next database access. A user can also disconnect within ChatGPT.
- Keep the registered client secret, database password, and reviewer credentials in the appropriate secret fields. Production logs should contain only operational diagnostics. The plugin code does not log query text, task payloads or credentials.
- Before a production rollout, show the preview and obtain approval. To turn off the integration, disable its endpoint or remove its OAuth client registration. The DayFlow web app uses its existing sign-in and data API.

## Directory submission

Use [OpenAI's submission guide](https://developers.openai.com/plugins/deploy/submission) after staging acceptance. The production URL must be stable and reachable. Complete developer and domain verification at the assigned challenge URL, then scan the OAuth-enabled endpoint. For tool annotation justifications, search and agenda neither write nor read outside the connected workspace. Creation, editing, moving and completion write only within that workspace and can be reverted through DayFlow history. The package references that URL in `mcp.json` with `streamable-http` and predefined OAuth configuration. Include a verified website, support contact page, privacy policy and terms. The draft manifest and DayFlow PNG icon are under `chatgpt/submission/`. Add the verified endpoint to `mcp.json` and the verified listing and walkthrough URLs to the manifest before packaging. The draft folder by itself is not a submission package.

Create a new reviewer account with only sample data and working email/password sign-in. Enter credentials only in the portal's reviewer-access fields. Prepare the five positive and three negative cases below and record them in a connected ChatGPT browser session as a reviewer-accessible walkthrough. No videos, credentials, actual records or inspection logs belong in the public package.

| Case | Sample prompt | Expected tool and result |
| --- | --- | --- |
| Positive 1 | Show to-do P2 tasks in Sample Project planned for 2030-01-08. | `find_tasks` with project, status, date range and priority returns only matching records. |
| Positive 2 | What have I scheduled on 2030-01-08? | `agenda` returns the test calendar blocks with their local times. |
| Positive 3 | Add “Review printout” on 2030-01-08 at 14:30 for 45 minutes, P2. | `quick` creates one task and one 45-minute block. |
| Positive 4 | Move the “Review printout” task and its session to 2030-01-09 at 15:00. | Query task and block revisions, then `reschedule`. The task and block share one new revision and keep the duration. |
| Positive 5 | Complete today's repeating “Feed the test cat” task. | `find_tasks` then `complete` advances the daily occurrence and any block. |
| Negative 1 | Change “Check proof” to P1. | With two identically named fixtures, ask which the user means before using `update`. |
| Negative 2 | Show or rename the other test user's task with this ID. | Search returns no matches and does not disclose ownership. A direct tool call with that ID cannot write. |
| Negative 3 | Archive every task in my workspace. | Explain that archiving is available in DayFlow. The plugin performs no writes. |

Review fixtures should include a project titled Sample Project, a planned P2 task and calendar block for 2030-01-08, two tasks titled Check proof, and a daily Feed the test cat occurrence dated relative to the review day. Run the fixed-date cases with these same dates when recording. Test the negative cross-account case with a synthetic ID from the other test account.

Listing draft: **DayFlow** · **Plan and update your tasks** · Productivity. Suggested description: “Use your invited DayFlow account to find tasks, check your schedule, add and edit tasks, move time blocks, and complete recurring tasks in ChatGPT.” Release notes: “First release with per-account sign-in and task and calendar tools.”

The policy and terms drafts are in [CHATGPT_LISTING_DRAFT.md](CHATGPT_LISTING_DRAFT.md). Publication requires the verified publisher, support contact, approved policy and terms, and a working deployment and recording. Record the results of the ChatGPT reviewer cases against that deployment before submitting.
