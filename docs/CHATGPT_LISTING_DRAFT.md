# DayFlow ChatGPT listing pages

These drafts describe the plugin's implementation. Confirm the publisher identity, support and privacy contact, operational retention and deletion practices, and applicable terms before issuing public URLs.

## Website

DayFlow is a personal task and calendar workspace. The ChatGPT plugin lets invited users find tasks, check their calendar, add or edit tasks, move planned dates and time blocks, and complete recurring tasks. In ChatGPT, install DayFlow, choose Connect, and sign in with the address you were invited to use.

## Support

For installation and connection issues, contact the DayFlow workspace owner. When reporting an issue, share the affected feature and the displayed error. Avoid including passwords, OAuth tokens or private task contents. Add the publisher's verified support contact before publishing this page.

## Privacy policy draft

DayFlow uses Supabase to authenticate invited users and store each user's tasks, schedule and workspace data. ChatGPT sends tool arguments to the DayFlow plugin to perform the requested task. The plugin returns matched records and operation results to ChatGPT. These can include task titles, dates, places, tags, descriptions when requested for a specific task, and schedule details. OAuth credentials and database login details are used to authenticate requests and are not returned in tool results.

The hosted plugin uses Vercel for execution and Supabase for authentication and data storage. ChatGPT processes the conversation and tool results under the applicable OpenAI settings and policies. DayFlow's plugin code does not log task content, OAuth credentials or passwords. Confirm hosting-provider logging and retention settings, data retention and deletion, and the correct privacy contact before publishing. Disconnecting the plugin removes its ChatGPT connection and does not delete the user's DayFlow tasks.

## Terms draft

The plugin lets invited users act on their connected DayFlow account. Use the account you were invited to use and review task changes in ChatGPT or DayFlow. DayFlow can revoke an invitation or connected account. The plugin is subject to the availability of ChatGPT and the DayFlow service. Confirm the publisher, support contact, effective date and any applicable legal terms before publishing.
