import { day, instant } from "../src/model.ts";
import { quickParse } from "../src/workflow.ts";

export function workspaceZone(records) {
  return (
    records.find((r) => r.data?.kind === "pref")?.data.zone || "Europe/Berlin"
  );
}

export function quickTask(text, zone, projects) {
  const { title, fields, clock } = quickParse(
    text,
    day(Date.now(), zone),
    projects,
  );
  const id = crypto.randomUUID();
  const data = {
    kind: "task",
    title,
    status: "todo",
    priority: "low",
    ...fields,
  };
  const ops = [{ id, expected: 0, data }];
  if (clock) {
    const start = instant(data.planDate + "T" + clock, zone);
    ops.push({
      id: crypto.randomUUID(),
      expected: 0,
      data: {
        kind: "block",
        title: "",
        task: id,
        start,
        end: new Date(
          Date.parse(start) + Number(data.duration || 30) * 60000,
        ).toISOString(),
      },
    });
  }
  return ops;
}

export function agendaBlocks(records, date, zone) {
  return records
    .filter(
      (r) =>
        r.data.kind === "block" &&
        day(Date.parse(r.data.start), zone) <= date &&
        day(Date.parse(r.data.end) - 1, zone) >= date,
    )
    .sort((a, b) => a.data.start.localeCompare(b.data.start));
}
