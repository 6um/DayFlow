import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { executeDayflow } from "./dayflow-service.mjs";

const kind = z.enum(["task", "project", "idea", "block", "view"]);
const fields = z
  .object({
    title: z.string(),
    description: z.string().optional(),
    section: z.string().optional(),
    sections: z.string().optional(),
    planDate: z.string().optional().describe("YYYY-MM-DD, or empty to clear"),
    repeat: z
      .string()
      .optional()
      .describe("daily, weekly or monthly; empty to clear"),
    reminder: z.string().optional(),
    monthDay: z.string().optional(),
    rank: z.string().optional(),
    position: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .describe("Manual sibling order, stored as an integer string"),
    color: z.string().optional(),
    status: z.enum(["todo", "doing", "done"]).optional(),
    completedAt: z.string().optional(),
    archived: z.string().optional(),
    duration: z
      .string()
      .optional()
      .describe("Duration in minutes, stored as a string"),
    priority: z.enum(["normal", "low", "high"]).optional(),
    due: z.string().optional(),
    place: z.string().optional(),
    tags: z.string().optional(),
    project: z
      .string()
      .optional()
      .describe("Existing project UUID, or empty to clear"),
    parent: z
      .string()
      .optional()
      .describe("Parent task UUID in the same project"),
    task: z.string().optional().describe("Task UUID required for a block"),
    start: z
      .string()
      .optional()
      .describe("Block start: ISO timestamp with timezone"),
    end: z
      .string()
      .optional()
      .describe("Block end: ISO timestamp with timezone"),
    goal: z.string().optional(),
  })
  .strict();
const id = z.string().uuid();
const revision = z
  .number()
  .int()
  .positive()
  .describe(
    "Current revision from dayflow_list. Re-query on revision_conflict and review before retrying.",
  );

export function createDayflowMcpServer(env = process.env) {
  const server = new McpServer(
    { name: "dayflow", version: "0.1.0" },
    {
      instructions:
        "Manage DayFlow tasks and schedules. Query IDs and revisions before updates. Use dayflow_complete for completion, including recurring tasks. Use quick to create a task and its time block together. Review conflicts before retrying; do not blindly overwrite. Dates use the workspace timezone (default Europe/Berlin). Local mode requires the DayFlow development server.",
    },
  );
  const register = (
    name,
    description,
    inputSchema,
    command,
    argumentsFor,
    readOnly = false,
  ) => {
    server.registerTool(
      `dayflow_${name}`,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: !readOnly,
          openWorldHint: false,
        },
      },
      async (input) => {
        try {
          const result = await executeDayflow(
            command,
            argumentsFor(input),
            env,
          );
          const output = { result };
          return {
            content: [{ type: "text", text: JSON.stringify(output) }],
            structuredContent: output,
          };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text", text: error.message }],
          };
        }
      },
    );
  };
  register(
    "list",
    "Query active records including completed tasks, IDs and current revisions. Search title, tags or place.",
    {
      kind: kind.optional(),
      text: z.string().optional(),
    },
    "list",
    ({ kind, text }) => [kind || "", text || ""],
    true,
  );
  register(
    "progress",
    "Count completed leaf tasks and total leaf tasks per project.",
    {
      projectId: id.optional(),
    },
    "progress",
    ({ projectId }) => (projectId ? [projectId] : []),
    true,
  );
  register(
    "agenda",
    "List time blocks overlapping a date in the workspace timezone. This does not include tasks without blocks; query tasks with dayflow_list too.",
    {
      date: z.string().date(),
    },
    "agenda",
    ({ date }) => [date],
    true,
  );
  register(
    "create",
    "Create a task, project, idea, time block or saved view. A block requires task/start/end. Use quick for atomic task + time block creation.",
    {
      data: fields.extend({ kind }).strict(),
    },
    "create",
    ({ data }) => [JSON.stringify(data)],
  );
  register(
    "quick",
    "Create a task from text using DayFlow date/priority/project parsing. Creates an associated time block in the same transaction when a start time is recognized.",
    {
      text: z.string().trim().min(1),
    },
    "quick",
    ({ text }) => [text],
  );
  register(
    "update",
    "Patch a record at its current revision. Use complete for task completion and recurrence. Changing planDate alone does not move existing blocks; update blocks separately.",
    {
      id,
      revision,
      patch: fields.partial().strict(),
    },
    "update",
    ({ id, revision, patch }) => [id, String(revision), JSON.stringify(patch)],
  );
  register(
    "complete",
    "Complete a task at its current revision; recurring tasks advance to the next occurrence using the shared DayFlow workflow.",
    {
      id,
      revision,
    },
    "complete",
    ({ id, revision }) => [id, String(revision)],
  );
  register(
    "archive",
    "Archive a record at its current revision. Linked records may prevent archiving; inspect references first. Use history and undo to restore.",
    {
      id,
      revision,
    },
    "archive",
    ({ id, revision }) => [id, String(revision)],
  );
  register(
    "history",
    "Query change IDs, changed fields and undo status.",
    {},
    "history",
    () => [],
    true,
  );
  register(
    "undo",
    "Undo a specific change ID from history. Later edits or references may cause a conflict; inspect before retrying.",
    {
      changeId: z.number().int().positive(),
    },
    "undo",
    ({ changeId }) => [String(changeId)],
  );
  return server;
}
